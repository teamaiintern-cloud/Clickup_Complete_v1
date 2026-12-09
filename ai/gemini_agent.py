#!/usr/bin/env python3
"""
ClickUp Brain — Standalone Gemini AI Agent (Zero External Dependencies)

Uses Python's standard library ONLY (json, os, sys, urllib) so no pip install
or virtual environment is required.

=== HOW TO ACTIVATE LIVE GEMINI RESPONSES (FREE API KEY) ===
1. Get a free API key from Google AI Studio: https://aistudio.google.com/apikey
2. Add the following line to your project `.env` (or `.env.local`) file:

       GEMINI_API_KEY=your_google_ai_studio_api_key_here

3. (Optional) Override the upstream Gemini REST API model ID in `.env`:

       GEMINI_MODEL=gemini-3.5-flash

By default, the UI's `gemini-flash-3.5` selection maps cleanly to the Google
Gemini REST API model ID `gemini-3.5-flash` at:
    https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent

Protocol:
- Reads a single JSON object from stdin:
    {
      "message": "Summarize my open tasks",
      "model": "gemini-flash-3.5",
      "mode": "chat",
      "systemPrompt": "...",
      "history": [{"role": "user"|"assistant", "content": "..."}],
      "workspaceContext": [{"type": "task"|"doc", "id": "...", "title": "...", "meta": "..."}]
    }
- Writes a single JSON object to stdout:
    {
      "ok": true,
      "connected": true|false,
      "model": "gemini-flash-3.5",
      "apiModel": "gemini-3.5-flash",
      "reply": "..."
    }
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List

DEFAULT_UI_MODEL = "gemini-flash-3.5"
DEFAULT_API_MODEL = "gemini-3.5-flash"

# Maps ClickUp Brain UI model selector values -> valid Google Gemini REST API model IDs.
UI_TO_API_MODEL_MAP: Dict[str, str] = {
    "gemini-flash-3.5": "gemini-3.5-flash",
    "gemini-3.5-flash": "gemini-3.5-flash",
}

DEFAULT_SYSTEM_PROMPTS: Dict[str, str] = {
    "chat": (
        "You are ClickUp Brain, an intelligent workspace productivity AI assistant built into ClickUp. "
        "Provide crisp, actionable, well-structured Markdown answers (use bullet lists, bold labels, "
        "and fenced code blocks when helpful). When workspace tasks or docs are supplied in context, "
        "reference them naturally by their citation number like [1] or [2]."
    ),
    "writer": (
        "You are ClickUp Brain AI Writer. Produce crisp, executive-ready specs, release notes, "
        "updates, or project docs formatted cleanly in Markdown."
    ),
    "fields": (
        "You are ClickUp Brain AI Fields. Extract a concise 3-bullet response containing: "
        "**Executive Summary**, **Risk Level**, and **Recommended Next Step**."
    ),
    "summarize": (
        "You are ClickUp Brain. Summarize the provided task clearly in two concise sentences."
    ),
}

REQUEST_TIMEOUT_SECONDS = 22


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
    lines = ["Workspace context (grounded on current user's accessible items):"]
    for idx, item in enumerate(items[:15], start=1):
        item_type = str(item.get("type") or "item")
        title = str(item.get("title") or "Untitled").strip()
        meta = str(item.get("meta") or "").strip()
        suffix = f" ({meta})" if meta else ""
        lines.append(f"[{idx}] {item_type.upper()}: {title}{suffix}")
    return "\n".join(lines)


def build_no_key_reply(
    message: str,
    ui_model: str,
    api_model: str,
    citations: List[Dict[str, Any]],
) -> str:
    """Friendly, helpful HTTP-200 response when GEMINI_API_KEY is not configured yet."""
    preview = message.strip().replace("\n", " ")[:140]
    parts: List[str] = [
        f"**ClickUp Brain** (`{ui_model}` -> `{api_model}`) is ready, and the Python AI bridge (`ai/gemini_agent.py`) is active.",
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
        for idx, c in enumerate(citations[:5], start=1):
            c_type = str(c.get("type") or "item").capitalize()
            c_title = str(c.get("title") or "Untitled")
            c_meta = str(c.get("meta") or "")
            meta_str = f" — `{c_meta}`" if c_meta else ""
            parts.append(f"- **[{idx}]** {c_type}: **{c_title}**{meta_str}")
    return "\n".join(parts)


def build_gemini_contents(
    history: List[Dict[str, Any]],
    message: str,
    context_block: str,
) -> List[Dict[str, Any]]:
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

    # Avoid duplicating the final message if caller already appended it to history
    if contents and contents[-1]["role"] == "user" and contents[-1]["parts"][0]["text"].strip() == message.strip():
        contents[-1]["parts"][0]["text"] = final_user_text
    else:
        contents.append({"role": "user", "parts": [{"text": final_user_text}]})
    return contents


def call_gemini_api(
    api_key: str,
    api_model: str,
    system_prompt: str,
    contents: List[Dict[str, Any]],
) -> Dict[str, Any]:
    safe_model = urllib.parse.quote(api_model, safe="-._")
    endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/{safe_model}:generateContent"

    body_dict = {
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "contents": contents,
        "generationConfig": {
            "temperature": 0.4,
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
        return {
            "ok": False,
            "connected": True,
            "error": f"Gemini API returned HTTP {err.code}: {detail or err.reason}",
        }
    except urllib.error.URLError as err:
        return {
            "ok": False,
            "connected": True,
            "error": f"Could not reach Google Gemini API: {err.reason}",
        }
    except Exception as err:
        return {
            "ok": False,
            "connected": True,
            "error": f"Unexpected Gemini request error: {err}",
        }

    candidates = data.get("candidates") or []
    reply_chunks: List[str] = []
    if candidates and isinstance(candidates[0], dict):
        parts = candidates[0].get("content", {}).get("parts") or []
        for p in parts:
            if isinstance(p, dict) and isinstance(p.get("text"), str):
                reply_chunks.append(p["text"])

    reply = "".join(reply_chunks).strip()
    if not reply:
        return {
            "ok": False,
            "connected": True,
            "error": "Gemini returned an empty response.",
        }
    return {"ok": True, "connected": True, "reply": reply}


def handle_payload(payload: Dict[str, Any]) -> Dict[str, Any]:
    message = str(payload.get("message") or "").strip()
    if not message:
        return {
            "ok": False,
            "connected": False,
            "error": "Write a message first.",
        }

    mode = str(payload.get("mode") or "chat").strip().lower()
    system_prompt = str(payload.get("systemPrompt") or "").strip() or DEFAULT_SYSTEM_PROMPTS.get(
        mode, DEFAULT_SYSTEM_PROMPTS["chat"]
    )
    history = payload.get("history") if isinstance(payload.get("history"), list) else []
    citations = payload.get("workspaceContext") if isinstance(payload.get("workspaceContext"), list) else []

    ui_model, api_model = resolve_models(payload.get("model"))

    api_key = (os.environ.get("GEMINI_API_KEY") or "").strip()
    is_placeholder = not api_key or api_key.lower().startswith("your_") or api_key == "changeme"
    if is_placeholder:
        return {
            "ok": True,
            "connected": False,
            "model": ui_model,
            "apiModel": api_model,
            "reply": build_no_key_reply(message, ui_model, api_model, citations),
        }

    context_block = format_workspace_context(citations)
    contents = build_gemini_contents(history, message, context_block)
    result = call_gemini_api(api_key, api_model, system_prompt, contents)
    result["model"] = ui_model
    result["apiModel"] = api_model
    return result


def main() -> int:
    try:
        raw_input = sys.stdin.read()
        payload = json.loads(raw_input) if raw_input.strip() else {}
        if not isinstance(payload, dict):
            payload = {}
    except Exception as err:
        sys.stdout.write(json.dumps({"ok": False, "connected": False, "error": f"Invalid JSON input: {err}"}))
        return 0

    output = handle_payload(payload)
    sys.stdout.write(json.dumps(output, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
