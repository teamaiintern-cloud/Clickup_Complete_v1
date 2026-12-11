#!/usr/bin/env python3
"""
ClickUp Brain — Standalone ClickUp-Only, Read-Only Gemini AI Agent
==================================================================

Architecture:
- Uses Python's standard library ONLY (`json`, `os`, `re`, `sys`, `urllib`) —
  zero pip dependencies, zero virtual environment required.
- Structured as a clean, LangGraph-style functional state graph:
      AgentState
        -> node_scope_guard()    (Strict ClickUp & workspace-only guardrail)
        -> node_action_guard()   (Strict read-only guardrail; no mutations)
        -> node_build_prompt()   (Grounded RLS workspace context + prompt)
        -> node_call_gemini()    (Google Gemini REST API / graceful no-key mode)
      run_agent(payload)

=== HOW TO ACTIVATE LIVE GEMINI RESPONSES (FREE API KEY) ===
1. Get a free API key from Google AI Studio: https://aistudio.google.com/apikey
2. Add the following line to your project `.env` (or `.env.local`) file:

       GEMINI_API_KEY=your_google_ai_studio_api_key_here

3. (Optional) Override the upstream Gemini REST API model ID in `.env`:

       GEMINI_MODEL=gemini-3.5-flash

By default, the UI's `gemini-flash-3.5` selection maps cleanly to `gemini-3.5-flash`.
"""

from __future__ import annotations

import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Callable, Dict, List, TypedDict

DEFAULT_UI_MODEL = "gemini-flash-3.5"
DEFAULT_API_MODEL = "gemini-3.5-flash"

# Maps ClickUp Brain UI model selector values -> valid Google Gemini REST API model IDs.
UI_TO_API_MODEL_MAP: Dict[str, str] = {
    "gemini-flash-3.5": "gemini-3.5-flash",
    "gemini-3.5-flash": "gemini-3.5-flash",
}

STRICT_CLICKUP_RULES = (
    "STRICT POLICY — YOU MUST ALWAYS FOLLOW THESE RULES:\n"
    "1. SCOPE: Only answer questions about ClickUp, project management inside this workspace, "
    "and the user's supplied workspace data (Spaces, Folders, Lists, Tasks, Subtasks, Assignees, "
    "Start/Due Dates, Docs, Dashboards, Whiteboards, Chat, Goals, Sprints, Forms, Posts, Skills, "
    "Timesheets, Planner, Automations, Clips, SyncUps). If a request is unrelated to ClickUp or "
    "workspace productivity, politely decline and guide the user back to ClickUp topics.\n"
    "2. READ-ONLY MODE: You are strictly informational and read-only. NEVER execute or claim to "
    "have executed any write/mutation action (creating, editing, deleting, assigning, moving, "
    "archiving, or sending messages). If asked to perform an action, explain that you are in "
    "read-only mode and provide clear, concise steps to do it in the ClickUp UI.\n"
    "3. ACCURACY: Base workspace answers strictly on the supplied Workspace Context below. "
    "Reference items naturally by citation number like [1] or [2]. Format cleanly in Markdown."
)

DEFAULT_SYSTEM_PROMPTS: Dict[str, str] = {
    "chat": (
        "You are ClickUp Brain, an intelligent, read-only ClickUp workspace AI assistant. "
        + STRICT_CLICKUP_RULES
    ),
    "writer": (
        "You are ClickUp Brain AI Writer. Draft crisp ClickUp specs, release notes, standups, "
        "or project docs formatted cleanly in Markdown. "
        + STRICT_CLICKUP_RULES
    ),
    "fields": (
        "You are ClickUp Brain AI Fields. Extract a concise 3-bullet response containing: "
        "**Executive Summary**, **Risk Level**, and **Recommended Next Step**. "
        + STRICT_CLICKUP_RULES
    ),
    "summarize": (
        "You are ClickUp Brain. Summarize the provided ClickUp task, doc, or meeting notes "
        "clearly in two concise sentences."
    ),
}

REQUEST_TIMEOUT_SECONDS = 22

# Keywords indicating the query is within ClickUp / workspace productivity scope.
CLICKUP_SCOPE_KEYWORDS = (
    "clickup", "brain", "workspace", "space", "spaces", "folder", "folders", "list", "lists",
    "task", "tasks", "subtask", "subtasks", "assignee", "assignees", "assigned", "assign",
    "due", "deadline", "deadlines", "overdue", "start date", "priority", "priorities", "urgent",
    "status", "statuses", "todo", "to do", "in progress", "completed", "backlog", "roadmap",
    "sprint", "sprints", "velocity", "burndown", "burnup", "milestone", "milestones",
    "doc", "docs", "document", "wiki", "page", "pages", "dashboard", "dashboards", "widget",
    "card", "chart", "metric", "metrics", "whiteboard", "whiteboards", "canvas", "sticky",
    "chat", "channel", "channels", "dm", "message", "messages", "mention", "thread",
    "form", "forms", "post", "posts", "skill", "skills", "goal", "goals", "okr", "target",
    "timesheet", "timesheets", "time track", "time tracking", "tracked", "billable", "hours",
    "planner", "calendar", "gantt", "kanban", "board", "table", "timeline", "workload",
    "automation", "automations", "trigger", "clip", "clips", "syncup", "meeting", "meetings",
    "project", "projects", "team", "teams", "member", "members", "owner", "guest", "role",
    "comment", "comments", "checklist", "custom field", "dependency", "dependencies", "blocker",
    "blockers", "view", "views", "filter", "filters", "group by", "sort", "report", "standup",
    "summary", "summarize", "update", "weekly", "daily", "today", "this week", "next week",
    "schedule", "estimate", "inbox", "notification", "notifications", "reminder", "reminders",
    "template", "templates", "artifact", "artifacts", "notepad", "archive", "trash",
    "deploy", "release", "spec", "prd", "bug", "issue", "ticket", "workflow", "progress",
    "serverless", "smoke", "vercel", "netlify", "lambda",
)

# Short conversational greetings / meta-queries about ClickUp Brain itself.
GREETING_OR_META_RE = re.compile(
    r"^(hi|hello|hey|yo|ping|help|menu|start|good\s+(morning|afternoon|evening)|"
    r"who\s+are\s+you|what\s+can\s+you\s+do|what\s+do\s+you\s+do|how\s+can\s+you\s+help)[\s!?.,]*$",
    re.IGNORECASE,
)

# Patterns that clearly indicate an informational "how to" question (NOT a mutation command).
INFORMATIONAL_HOWTO_RE = re.compile(
    r"\b(how\s+(do|can|to|should)\s+i|how\s+to|steps\s+to|explain\s+how|guide\s+to|"
    r"where\s+(do|can)\s+i|what\s+is\s+the\s+way\s+to|can\s+you\s+explain|tell\s+me\s+how)\b",
    re.IGNORECASE,
)

# Imperative mutation patterns requesting the AI to execute a write action in ClickUp.
MUTATION_ACTION_RE = re.compile(
    r"\b("
    r"(create|add|make|open|spin\s+up)\s+(a\s+|an\s+|me\s+a\s+|new\s+|the\s+)?(new\s+)?(urgent\s+|high\s+|low\s+)?(task|subtask|space|folder|list|doc|whiteboard|dashboard|form|post|skill|goal|channel|meeting|syncup|automation|reminder|comment|checklist)"
    r"|(delete|remove|trash|purge|wipe|clear)\s+(my\s+|all\s+|the\s+|this\s+|overdue\s+|completed\s+)?(overdue\s+|completed\s+|open\s+)?(task|tasks|subtask|subtasks|space|folder|list|doc|whiteboard|dashboard|form|post|skill|goal|channel|message|messages|comment|comments)"
    r"|(assign|reassign|unassign)\s+.{1,60}?\b(to|from)\b"
    r"|(update|change|set|modify|edit|rename|move|archive|close|complete)\s+(my\s+|the\s+|this\s+|all\s+)?(task|tasks|status|priority|due\s+date|start\s+date|assignee|space|folder|list|doc|dashboard|whiteboard)"
    r"|mark\s+.{1,60}?\b(as\s+)?(done|complete|completed|closed|in\s+progress|todo|urgent|high)"
    r"|(send|post|publish|broadcast)\s+(a\s+|this\s+)?(message|dm|post|announcement|reply)\s+(to|in)\b"
    r")\b",
    re.IGNORECASE,
)


class AgentState(TypedDict, total=False):
    message: str
    mode: str
    requested_model: str
    ui_model: str
    api_model: str
    custom_system_prompt: str
    system_prompt: str
    history: List[Dict[str, Any]]
    workspace_context: List[Dict[str, Any]]
    contents: List[Dict[str, Any]]
    blocked: bool
    guard_reason: str
    ok: bool
    connected: bool
    reply: str
    error: str


def resolve_models(requested_ui_model: str | None) -> tuple[str, str]:
    """Resolve both the normalized UI model ID and the Gemini REST API model ID."""
    ui_model = (requested_ui_model or DEFAULT_UI_MODEL).strip().lower()
    if ui_model not in UI_TO_API_MODEL_MAP:
        ui_model = DEFAULT_UI_MODEL
    env_override = (os.environ.get("GEMINI_MODEL") or "").strip()
    api_model = env_override if env_override else UI_TO_API_MODEL_MAP.get(ui_model, DEFAULT_API_MODEL)
    return DEFAULT_UI_MODEL, api_model


def format_workspace_context(items: List[Dict[str, Any]]) -> str:
    if not items:
        return ""
    lines = ["Workspace context (read-only snapshot of current user's accessible ClickUp items):"]
    for idx, item in enumerate(items[:30], start=1):
        item_type = str(item.get("type") or "item")
        title = str(item.get("title") or "Untitled").strip()
        meta = str(item.get("meta") or "").strip()
        suffix = f" ({meta})" if meta else ""
        lines.append(f"[{idx}] {item_type.upper()}: {title}{suffix}")
    return "\n".join(lines)


def _matches_workspace_item(text_lower: str, items: List[Dict[str, Any]]) -> bool:
    for item in items[:30]:
        title = str(item.get("title") or "").strip().lower()
        if len(title) >= 4 and title in text_lower:
            return True
    return False


CLICKUP_SCOPE_RE = re.compile(
    r"\b(?:" + "|".join(re.escape(kw) for kw in CLICKUP_SCOPE_KEYWORDS) + r")\b",
    re.IGNORECASE,
)


def _is_in_clickup_scope(message: str, items: List[Dict[str, Any]], history: List[Dict[str, Any]]) -> bool:
    clean = message.strip()
    if not clean:
        return False
    if GREETING_OR_META_RE.match(clean):
        return True
    lower = clean.lower()
    if CLICKUP_SCOPE_RE.search(lower):
        return True
    if _matches_workspace_item(lower, items):
        return True
    # Allow brief contextual follow-ups ("tell me more", "what about the second one?", "elaborate")
    # ONLY if there is prior in-scope conversation history and no obvious off-topic keywords.
    if history and len(clean.split()) <= 8:
        follow_up_re = re.compile(
            r"\b(more|details|elaborate|why|which\s+one|second|first|next|above|that|those|them|it)\b",
            re.IGNORECASE,
        )
        if follow_up_re.search(clean):
            return True
    return False


def _build_out_of_scope_reply() -> str:
    return (
        "I'm **ClickUp Brain**, focused strictly on your **ClickUp workspace** and **ClickUp features**.\n\n"
        "I can't help with unrelated topics outside ClickUp, but I can help you right now with:\n"
        "- **Workspace insights:** Summarize your open tasks, priorities, assignees, or upcoming start/due dates\n"
        "- **Navigation & features:** Explain how to use Spaces, Lists, Views (Board, Gantt, Calendar, Table), Docs, Whiteboards, Dashboards, Chat, Forms, or Automations\n"
        "- **Project updates:** Draft read-only status summaries grounded on your live workspace data\n\n"
        "What would you like to check in your ClickUp workspace?"
    )


def _build_read_only_action_reply(message: str) -> str:
    lower = message.lower()
    if "assign" in lower:
        steps = (
            "1. Open your **Space**, **Folder**, or **List** view (or click into the task).\n"
            "2. Click the **Assignee** icon on the task row or in the Task Detail header.\n"
            "3. Select one or more workspace members to assign them immediately."
        )
    elif "due" in lower or "start date" in lower or "date" in lower:
        steps = (
            "1. Open the task in your **Space**, **List**, **Table**, **Gantt**, or **Calendar** view.\n"
            "2. Use the inline **Start** or **Due** date picker (or edit it at the top of Task Detail) to save the new date."
        )
    elif "delete" in lower or "remove" in lower or "archive" in lower:
        steps = (
            "1. Navigate to the item in your **List**, **Space**, or Hub (Docs, Whiteboards, Dashboards, Forms, Skills, Posts).\n"
            "2. Open the item's menu (`...`) or click its **Delete / Archive** action button to confirm."
        )
    elif "message" in lower or "dm" in lower or "channel" in lower:
        steps = (
            "1. Open **Chat** from the left navigation rail.\n"
            "2. Pick a channel or Direct Message, type your message (use `@` to mention teammates), and click **Send**."
        )
    else:
        steps = (
            "1. Click **+ Create** in the sidebar or **+ New Task** in the top bar (or use the inline quick-add bar inside any Space or List).\n"
            "2. Fill in the name, target List, Assignees, Start/Due dates, and Priority, then click **Create**."
        )
    return (
        "ClickUp Brain is currently in **read-only informational mode**, so I cannot create, edit, "
        "assign, delete, or modify items in your workspace directly.\n\n"
        "**How to do this in ClickUp right now:**\n"
        f"{steps}\n\n"
        "If you'd like, I can still summarize your existing tasks, deadlines, or workspace data to help you prepare!"
    )


# ---------------------------------------------------------------------------
# Functional State Graph Nodes (LangGraph-style sequential pipeline)
# ---------------------------------------------------------------------------

def node_scope_guard(state: AgentState) -> AgentState:
    """Node 1: Enforce strict ClickUp & workspace-only scope."""
    if state.get("blocked"):
        return state
    mode = state.get("mode", "chat")
    if mode in ("summarize", "fields", "writer"):
        return state
    if not _is_in_clickup_scope(
        state.get("message", ""),
        state.get("workspace_context", []),
        state.get("history", []),
    ):
        state["blocked"] = True
        state["guard_reason"] = "out_of_scope"
        state["ok"] = True
        state["connected"] = False
        state["reply"] = _build_out_of_scope_reply()
    return state


def node_action_guard(state: AgentState) -> AgentState:
    """Node 2: Enforce strict read-only informational mode (no workspace mutations)."""
    if state.get("blocked"):
        return state
    mode = state.get("mode", "chat")
    if mode != "chat":
        return state
    msg = state.get("message", "")
    if INFORMATIONAL_HOWTO_RE.search(msg):
        return state
    if MUTATION_ACTION_RE.search(msg):
        state["blocked"] = True
        state["guard_reason"] = "read_only_action"
        state["ok"] = True
        state["connected"] = False
        state["reply"] = _build_read_only_action_reply(msg)
    return state


def node_build_prompt(state: AgentState) -> AgentState:
    """Node 3: Build grounded system instruction and multi-turn Gemini payload."""
    if state.get("blocked"):
        return state
    mode = state.get("mode", "chat")
    custom_sys = state.get("custom_system_prompt", "").strip()
    state["system_prompt"] = custom_sys or DEFAULT_SYSTEM_PROMPTS.get(mode, DEFAULT_SYSTEM_PROMPTS["chat"])

    context_block = format_workspace_context(state.get("workspace_context", []))
    history = state.get("history", [])
    message = state.get("message", "")

    contents: List[Dict[str, Any]] = []
    for turn in history[-16:]:
        if not isinstance(turn, dict):
            continue
        raw_role = str(turn.get("role") or "").strip().lower()
        text = str(turn.get("content") or turn.get("body") or "").strip()
        if not text:
            continue
        role = "model" if raw_role in ("assistant", "model") else "user"
        contents.append({"role": role, "parts": [{"text": text[:4000]}]})

    final_user_text = message[:4500]
    if context_block:
        final_user_text = f"{final_user_text}\n\n{context_block}"

    if contents and contents[-1]["role"] == "user" and contents[-1]["parts"][0]["text"].strip() == message.strip():
        contents[-1]["parts"][0]["text"] = final_user_text
    else:
        contents.append({"role": "user", "parts": [{"text": final_user_text}]})

    state["contents"] = contents
    return state


def build_no_key_reply(
    message: str,
    ui_model: str,
    api_model: str,
    citations: List[Dict[str, Any]],
) -> str:
    """Friendly, helpful HTTP-200 response when GEMINI_API_KEY is not configured yet."""
    preview = message.strip().replace("\n", " ")[:140]
    parts: List[str] = [
        f"**ClickUp Brain** (`{ui_model}` -> `{api_model}`, read-only ClickUp assistant) is active via `ai/gemini_agent.py`.",
        "",
        "To enable live Google Gemini responses, paste your free Google AI Studio API key into `.env`:",
        "",
        "```env",
        "GEMINI_API_KEY=your_google_ai_studio_api_key",
        "```",
        "",
        "Then restart the server (`npm run dev` or `npm run start`).",
    ]
    if citations:
        parts.append("")
        parts.append(f"**Grounded Workspace Context ({len(citations)} items detected for \"{preview}\"):**")
        for idx, c in enumerate(citations[:8], start=1):
            c_type = str(c.get("type") or "item").capitalize()
            c_title = str(c.get("title") or "Untitled")
            c_meta = str(c.get("meta") or "")
            meta_str = f" — `{c_meta}`" if c_meta else ""
            parts.append(f"- **[{idx}]** {c_type}: **{c_title}**{meta_str}")
    return "\n".join(parts)


def node_call_gemini(state: AgentState) -> AgentState:
    """Node 4: Invoke Google Gemini REST API (or return graceful no-key summary)."""
    if state.get("blocked"):
        return state

    ui_model = state["ui_model"]
    api_model = state["api_model"]
    api_key = (os.environ.get("GEMINI_API_KEY") or "").strip()
    is_placeholder = not api_key or api_key.lower().startswith("your_") or api_key == "changeme"
    if is_placeholder:
        state["ok"] = True
        state["connected"] = False
        state["reply"] = build_no_key_reply(
            state.get("message", ""),
            ui_model,
            api_model,
            state.get("workspace_context", []),
        )
        return state

    safe_model = urllib.parse.quote(api_model, safe="-._")
    endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/{safe_model}:generateContent"

    body_dict = {
        "systemInstruction": {"parts": [{"text": state.get("system_prompt", "")}]},
        "contents": state.get("contents", []),
        "generationConfig": {
            "temperature": 0.35,
            "maxOutputTokens": 2048,
        },
    }
    encoded = json.dumps(body_dict).encode("utf-8")

    req = urllib.request.Request(
        endpoint,
        data=encoded,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": api_key,
        },
    )

    try:
        with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT_SECONDS) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            data = json.loads(raw)
    except urllib.error.HTTPError as err:
        err_body = ""
        try:
            err_body = err.read().decode("utf-8", errors="replace")[:400]
        except Exception:
            pass
        detail = ""
        try:
            parsed = json.loads(err_body)
            detail = parsed.get("error", {}).get("message", "")
        except Exception:
            detail = err_body
        state["ok"] = False
        state["connected"] = True
        state["error"] = f"Gemini API returned HTTP {err.code}: {detail or err.reason}"
        return state
    except urllib.error.URLError as err:
        state["ok"] = False
        state["connected"] = True
        state["error"] = f"Could not reach Google Gemini API: {err.reason}"
        return state
    except Exception as err:
        state["ok"] = False
        state["connected"] = True
        state["error"] = f"Unexpected Gemini request error: {err}"
        return state

    candidates = data.get("candidates") or []
    reply_chunks: List[str] = []
    if candidates and isinstance(candidates[0], dict):
        parts = candidates[0].get("content", {}).get("parts") or []
        for p in parts:
            if isinstance(p, dict) and isinstance(p.get("text"), str):
                reply_chunks.append(p["text"])

    reply = "".join(reply_chunks).strip()
    if not reply:
        state["ok"] = False
        state["connected"] = True
        state["error"] = "Gemini returned an empty response."
        return state

    state["ok"] = True
    state["connected"] = True
    state["reply"] = reply
    return state


STATE_GRAPH: List[Callable[[AgentState], AgentState]] = [
    node_scope_guard,
    node_action_guard,
    node_build_prompt,
    node_call_gemini,
]


def run_agent(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Execute the ClickUp Brain functional state graph."""
    message = str(payload.get("message") or "").strip()
    if not message:
        return {
            "ok": False,
            "connected": False,
            "error": "Write a message first.",
        }

    ui_model, api_model = resolve_models(payload.get("model"))
    state: AgentState = {
        "message": message,
        "mode": str(payload.get("mode") or "chat").strip().lower(),
        "requested_model": str(payload.get("model") or DEFAULT_UI_MODEL),
        "ui_model": ui_model,
        "api_model": api_model,
        "custom_system_prompt": str(payload.get("systemPrompt") or ""),
        "history": payload.get("history") if isinstance(payload.get("history"), list) else [],
        "workspace_context": (
            payload.get("workspaceContext")
            if isinstance(payload.get("workspaceContext"), list)
            else []
        ),
        "blocked": False,
        "guard_reason": "",
    }

    for node in STATE_GRAPH:
        state = node(state)
        if state.get("blocked"):
            break

    if not state.get("ok"):
        return {
            "ok": False,
            "connected": bool(state.get("connected")),
            "model": ui_model,
            "apiModel": api_model,
            "error": state.get("error") or "ClickUp Brain request failed.",
        }

    result: Dict[str, Any] = {
        "ok": True,
        "connected": bool(state.get("connected")),
        "model": ui_model,
        "apiModel": api_model,
        "reply": state.get("reply", ""),
    }
    if state.get("guard_reason"):
        result["guardReason"] = state["guard_reason"]
    return result


# Backwards-compatible alias
handle_payload = run_agent


def main() -> int:
    try:
        raw_input = sys.stdin.read()
        payload = json.loads(raw_input) if raw_input.strip() else {}
        if not isinstance(payload, dict):
            payload = {}
    except Exception as err:
        sys.stdout.write(json.dumps({"ok": False, "connected": False, "error": f"Invalid JSON input: {err}"}))
        return 0

    output = run_agent(payload)
    sys.stdout.write(json.dumps(output, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
