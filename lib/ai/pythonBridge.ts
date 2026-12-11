import { spawn } from "node:child_process";
import path from "node:path";

export type BrainChatTurn = {
  role: "user" | "assistant";
  content: string;
};

export type BrainCitation = {
  type: "task" | "doc" | "space" | "list" | "dashboard" | "goal";
  id: string;
  title: string;
  meta: string;
};

export type PythonGeminiRequest = {
  message: string;
  model?: string;
  mode?: "chat" | "writer" | "fields" | "summarize";
  systemPrompt?: string;
  history?: BrainChatTurn[];
  workspaceContext?: BrainCitation[];
};

export type PythonGeminiResponse =
  | {
      ok: true;
      connected: boolean;
      model: string;
      apiModel: string;
      reply: string;
      guardReason?: string;
    }
  | {
      ok: false;
      connected: boolean;
      model?: string;
      apiModel?: string;
      error: string;
    };

const AGENT_SCRIPT = path.resolve(process.cwd(), "ai", "gemini_agent.py");
const TIMEOUT_MS = 25000;
const DEFAULT_UI_MODEL = "gemini-flash-3.5";
const DEFAULT_API_MODEL = "gemini-3.5-flash";

const UI_TO_API_MODEL_MAP: Record<string, string> = {
  "gemini-flash-3.5": "gemini-3.5-flash",
  "gemini-3.5-flash": "gemini-3.5-flash",
};

const STRICT_CLICKUP_RULES =
  "STRICT POLICY — YOU MUST ALWAYS FOLLOW THESE RULES:\n" +
  "1. SCOPE: Only answer questions about ClickUp, project management inside this workspace, " +
  "and the user's supplied workspace data (Spaces, Folders, Lists, Tasks, Subtasks, Assignees, " +
  "Start/Due Dates, Docs, Dashboards, Whiteboards, Chat, Goals, Sprints, Forms, Posts, Skills, " +
  "Timesheets, Planner, Automations, Clips, SyncUps). If a request is unrelated to ClickUp or " +
  "workspace productivity, politely decline and guide the user back to ClickUp topics.\n" +
  "2. READ-ONLY MODE: You are strictly informational and read-only. NEVER execute or claim to " +
  "have executed any write/mutation action (creating, editing, deleting, assigning, moving, " +
  "archiving, or sending messages). If asked to perform an action, explain that you are in " +
  "read-only mode and provide clear, concise steps to do it in the ClickUp UI.\n" +
  "3. ACCURACY: Base workspace answers strictly on the supplied Workspace Context below. " +
  "Reference items naturally by citation number like [1] or [2]. Format cleanly in Markdown.";

const DEFAULT_SYSTEM_PROMPTS: Record<string, string> = {
  chat:
    "You are ClickUp Brain, an intelligent, read-only ClickUp workspace AI assistant. " +
    STRICT_CLICKUP_RULES,
  writer:
    "You are ClickUp Brain AI Writer. Draft crisp ClickUp specs, release notes, standups, " +
    "or project docs formatted cleanly in Markdown. " +
    STRICT_CLICKUP_RULES,
  fields:
    "You are ClickUp Brain AI Fields. Extract a concise 3-bullet response containing: " +
    "**Executive Summary**, **Risk Level**, and **Recommended Next Step**. " +
    STRICT_CLICKUP_RULES,
  summarize:
    "You are ClickUp Brain. Summarize the provided ClickUp task, doc, or meeting notes " +
    "clearly in two concise sentences.",
};

const CLICKUP_SCOPE_KEYWORDS = [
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
];

const GREETING_OR_META_RE =
  /^(hi|hello|hey|yo|ping|help|menu|start|good\s+(morning|afternoon|evening)|who\s+are\s+you|what\s+can\s+you\s+do|what\s+do\s+you\s+do|how\s+can\s+you\s+help)[\s!?.,]*$/i;

const INFORMATIONAL_HOWTO_RE =
  /\b(how\s+(do|can|to|should)\s+i|how\s+to|steps\s+to|explain\s+how|guide\s+to|where\s+(do|can)\s+i|what\s+is\s+the\s+way\s+to|can\s+you\s+explain|tell\s+me\s+how)\b/i;

const MUTATION_ACTION_RE =
  /\b((create|add|make|open|spin\s+up)\s+(a\s+|an\s+|me\s+a\s+|new\s+|the\s+)?(new\s+)?(urgent\s+|high\s+|low\s+)?(task|subtask|space|folder|list|doc|whiteboard|dashboard|form|post|skill|goal|channel|meeting|syncup|automation|reminder|comment|checklist)|(delete|remove|trash|purge|wipe|clear)\s+(my\s+|all\s+|the\s+|this\s+|overdue\s+|completed\s+)?(overdue\s+|completed\s+|open\s+)?(task|tasks|subtask|subtasks|space|folder|list|doc|whiteboard|dashboard|form|post|skill|goal|channel|message|messages|comment|comments)|(assign|reassign|unassign)\s+.{1,60}?\b(to|from)\b|(update|change|set|modify|edit|rename|move|archive|close|complete)\s+(my\s+|the\s+|this\s+|all\s+)?(task|tasks|status|priority|due\s+date|start\s+date|assignee|space|folder|list|doc|dashboard|whiteboard)|mark\s+.{1,60}?\b(as\s+)?(done|complete|completed|closed|in\s+progress|todo|urgent|high)|(send|post|publish|broadcast)\s+(a\s+|this\s+)?(message|dm|post|announcement|reply)\s+(to|in)\b)\b/i;

const CLICKUP_SCOPE_RE = new RegExp(
  `\\b(?:${CLICKUP_SCOPE_KEYWORDS.map((kw) => kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`,
  "i"
);

function isInClickUpScope(
  message: string,
  citations: BrainCitation[],
  history: BrainChatTurn[]
): boolean {
  const clean = message.trim();
  if (!clean) return false;
  if (GREETING_OR_META_RE.test(clean)) return true;
  const lower = clean.toLowerCase();
  if (CLICKUP_SCOPE_RE.test(lower)) return true;
  for (const c of citations.slice(0, 30)) {
    const t = (c.title || "").trim().toLowerCase();
    if (t.length >= 4 && lower.includes(t)) return true;
  }
  if (history.length > 0 && clean.split(/\s+/).length <= 8) {
    if (/\b(more|details|elaborate|why|which\s+one|second|first|next|above|that|those|them|it)\b/i.test(clean)) {
      return true;
    }
  }
  return false;
}

function buildOutOfScopeReply(): string {
  return (
    "I'm **ClickUp Brain**, focused strictly on your **ClickUp workspace** and **ClickUp features**.\n\n" +
    "I can't help with unrelated topics outside ClickUp, but I can help you right now with:\n" +
    "- **Workspace insights:** Summarize your open tasks, priorities, assignees, or upcoming start/due dates\n" +
    "- **Navigation & features:** Explain how to use Spaces, Lists, Views (Board, Gantt, Calendar, Table), Docs, Whiteboards, Dashboards, Chat, Forms, or Automations\n" +
    "- **Project updates:** Draft read-only status summaries grounded on your live workspace data\n\n" +
    "What would you like to check in your ClickUp workspace?"
  );
}

function buildReadOnlyActionReply(message: string): string {
  const lower = message.toLowerCase();
  let steps: string;
  if (lower.includes("assign")) {
    steps =
      "1. Open your **Space**, **Folder**, or **List** view (or click into the task).\n" +
      "2. Click the **Assignee** icon on the task row or in the Task Detail header.\n" +
      "3. Select one or more workspace members to assign them immediately.";
  } else if (lower.includes("due") || lower.includes("start date") || lower.includes("date")) {
    steps =
      "1. Open the task in your **Space**, **List**, **Table**, **Gantt**, or **Calendar** view.\n" +
      "2. Use the inline **Start** or **Due** date picker (or edit it at the top of Task Detail) to save the new date.";
  } else if (lower.includes("delete") || lower.includes("remove") || lower.includes("archive")) {
    steps =
      "1. Navigate to the item in your **List**, **Space**, or Hub (Docs, Whiteboards, Dashboards, Forms, Skills, Posts).\n" +
      "2. Open the item's menu (`...`) or click its **Delete / Archive** action button to confirm.";
  } else if (lower.includes("message") || lower.includes("dm") || lower.includes("channel")) {
    steps =
      "1. Open **Chat** from the left navigation rail.\n" +
      "2. Pick a channel or Direct Message, type your message (use `@` to mention teammates), and click **Send**.";
  } else {
    steps =
      "1. Click **+ Create** in the sidebar or **+ New Task** in the top bar (or use the inline quick-add bar inside any Space or List).\n" +
      "2. Fill in the name, target List, Assignees, Start/Due dates, and Priority, then click **Create**.";
  }
  return (
    "ClickUp Brain is currently in **read-only informational mode**, so I cannot create, edit, " +
    "assign, delete, or modify items in your workspace directly.\n\n" +
    "**How to do this in ClickUp right now:**\n" +
    `${steps}\n\n` +
    "If you'd like, I can still summarize your existing tasks, deadlines, or workspace data to help you prepare!"
  );
}

function resolveModels(requested?: string): { uiModel: string; apiModel: string } {
  const normalized = (requested || DEFAULT_UI_MODEL).trim().toLowerCase();
  const mapped = UI_TO_API_MODEL_MAP[normalized] || DEFAULT_API_MODEL;
  const envOverride = (process.env.GEMINI_MODEL || "").trim();
  return {
    uiModel: DEFAULT_UI_MODEL,
    apiModel: envOverride || mapped,
  };
}

function formatWorkspaceContext(citations: BrainCitation[]): string {
  if (!citations.length) return "";
  const lines = ["Workspace context (read-only snapshot of current user's accessible ClickUp items):"];
  citations.slice(0, 30).forEach((c, idx) => {
    const suffix = c.meta ? ` (${c.meta})` : "";
    lines.push(`[${idx + 1}] ${c.type.toUpperCase()}: ${c.title || "Untitled"}${suffix}`);
  });
  return lines.join("\n");
}

function buildNoKeyReply(
  message: string,
  uiModel: string,
  apiModel: string,
  citations: BrainCitation[]
): string {
  const preview = message.trim().replace(/\n/g, " ").slice(0, 140);
  const parts: string[] = [
    `**ClickUp Brain** (\`${uiModel}\` -> \`${apiModel}\`, read-only ClickUp assistant) is active.`,
    "",
    "To enable live Google Gemini responses, set `GEMINI_API_KEY` in your environment variables (`.env` locally or Netlify/Vercel Environment Variables):",
    "",
    "```env",
    "GEMINI_API_KEY=your_google_ai_studio_api_key",
    "```",
  ];
  if (citations.length > 0) {
    parts.push("");
    parts.push(`**Grounded Workspace Context (${citations.length} items detected for "${preview}"):**`);
    citations.slice(0, 8).forEach((c, idx) => {
      const label = c.type.charAt(0).toUpperCase() + c.type.slice(1);
      const meta = c.meta ? ` — \`${c.meta}\`` : "";
      parts.push(`- **[${idx + 1}]** ${label}: **${c.title || "Untitled"}**${meta}`);
    });
  }
  return parts.join("\n");
}

/**
 * Direct Node.js fetch() implementation mirroring `ai/gemini_agent.py` 1:1.
 * Used automatically on Netlify (`NETLIFY=true`), Vercel (`VERCEL=1`), and
 * AWS Lambda where Python is not bundled, and as a resilient fallback locally.
 */
export async function runDirectNodeGemini(
  payload: PythonGeminiRequest
): Promise<PythonGeminiResponse> {
  const message = (payload.message || "").trim();
  if (!message) {
    return { ok: false, connected: false, error: "Write a message first." };
  }

  const mode = payload.mode || "chat";
  const citations = Array.isArray(payload.workspaceContext)
    ? payload.workspaceContext.slice(0, 30)
    : [];
  const history = Array.isArray(payload.history) ? payload.history.slice(-16) : [];
  const { uiModel, apiModel } = resolveModels(payload.model);

  // Node 1: Strict ClickUp-only scope guard
  if (mode === "chat" && !isInClickUpScope(message, citations, history)) {
    return {
      ok: true,
      connected: false,
      model: uiModel,
      apiModel,
      reply: buildOutOfScopeReply(),
      guardReason: "out_of_scope",
    };
  }

  // Node 2: Strict read-only action guard
  if (mode === "chat" && !INFORMATIONAL_HOWTO_RE.test(message) && MUTATION_ACTION_RE.test(message)) {
    return {
      ok: true,
      connected: false,
      model: uiModel,
      apiModel,
      reply: buildReadOnlyActionReply(message),
      guardReason: "read_only_action",
    };
  }

  // Node 3: Build prompt & grounded context
  const systemPrompt =
    (payload.systemPrompt || "").trim() ||
    DEFAULT_SYSTEM_PROMPTS[mode] ||
    DEFAULT_SYSTEM_PROMPTS.chat;

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  const isPlaceholder =
    !apiKey || apiKey.toLowerCase().startsWith("your_") || apiKey === "changeme";
  if (isPlaceholder) {
    return {
      ok: true,
      connected: false,
      model: uiModel,
      apiModel,
      reply: buildNoKeyReply(message, uiModel, apiModel, citations),
    };
  }

  const contextBlock = formatWorkspaceContext(citations);
  const contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> = [];
  for (const turn of history) {
    const text = (turn?.content || "").trim();
    if (!text) continue;
    contents.push({
      role: turn.role === "assistant" ? "model" : "user",
      parts: [{ text: text.slice(0, 4000) }],
    });
  }

  const finalUserText = contextBlock
    ? `${message.slice(0, 4500)}\n\n${contextBlock}`
    : message.slice(0, 4500);

  const lastTurn = contents[contents.length - 1];
  if (lastTurn && lastTurn.role === "user" && lastTurn.parts[0].text.trim() === message) {
    lastTurn.parts[0].text = finalUserText;
  } else {
    contents.push({ role: "user", parts: [{ text: finalUserText }] });
  }

  // Node 4: Call Google Gemini REST API
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    apiModel
  )}:generateContent`;

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      signal: AbortSignal.timeout(22000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: {
          temperature: 0.35,
          maxOutputTokens: 2048,
        },
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      let detail = response.statusText;
      try {
        const parsed = JSON.parse(errText) as { error?: { message?: string } };
        if (parsed?.error?.message) detail = parsed.error.message;
      } catch {
        if (errText) detail = errText.slice(0, 300);
      }
      return {
        ok: false,
        connected: true,
        model: uiModel,
        apiModel,
        error: `Gemini API returned HTTP ${response.status}: ${detail}`,
      };
    }

    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const reply = (data.candidates?.[0]?.content?.parts ?? [])
      .map((p) => (typeof p?.text === "string" ? p.text : ""))
      .join("")
      .trim();

    if (!reply) {
      return {
        ok: false,
        connected: true,
        model: uiModel,
        apiModel,
        error: "Gemini returned an empty response.",
      };
    }

    return {
      ok: true,
      connected: true,
      model: uiModel,
      apiModel,
      reply,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Could not reach Google Gemini API.";
    return {
      ok: false,
      connected: true,
      model: uiModel,
      apiModel,
      error: `Could not reach Google Gemini API: ${msg}`,
    };
  }
}

function getCandidatePythonBinaries(): Array<{ cmd: string; args: string[] }> {
  const explicit = (process.env.PYTHON_BIN || "").trim();
  const candidates: Array<{ cmd: string; args: string[] }> = [];
  if (explicit) {
    candidates.push({ cmd: explicit, args: [AGENT_SCRIPT] });
  }
  if (process.platform === "win32") {
    candidates.push({ cmd: "python", args: [AGENT_SCRIPT] });
    candidates.push({ cmd: "py", args: ["-3", AGENT_SCRIPT] });
  } else {
    candidates.push({ cmd: "python3", args: [AGENT_SCRIPT] });
    candidates.push({ cmd: "python", args: [AGENT_SCRIPT] });
  }
  return candidates;
}

function invokeBinary(
  cmd: string,
  args: string[],
  stdinJson: string
): Promise<{ ok: true; stdout: string } | { ok: false; missing: boolean; reason: string }> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (
      res: { ok: true; stdout: string } | { ok: false; missing: boolean; reason: string }
    ) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };

    const child = spawn(cmd, args, {
      shell: false,
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONIOENCODING: "utf-8",
        PYTHONUTF8: "1",
      },
      stdio: ["pipe", "pipe", "pipe"],
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];

    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // Ignore kill error
      }
      finish({ ok: false, missing: false, reason: "Python AI agent timed out." });
    }, TIMEOUT_MS);

    child.stdout.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderrChunks.push(chunk));

    child.on("error", (err: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      finish({
        ok: false,
        missing: err.code === "ENOENT",
        reason: err.message || "Failed to spawn Python.",
      });
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      const stdout = Buffer.concat(stdoutChunks).toString("utf8").trim();
      const stderr = Buffer.concat(stderrChunks).toString("utf8").trim();
      if (code === 0 && stdout) {
        finish({ ok: true, stdout });
        return;
      }
      const looksMissing =
        code === 9009 ||
        /python was not found|is not recognized|no such file or directory/i.test(stderr) ||
        /python was not found|is not recognized/i.test(stdout);
      finish({
        ok: false,
        missing: looksMissing,
        reason: stderr || stdout || `Python exited with code ${code ?? "unknown"}.`,
      });
    });

    try {
      child.stdin.write(stdinJson, "utf8");
      child.stdin.end();
    } catch {
      // Handled by close/error listeners
    }
  });
}

export async function runPythonGeminiAgent(
  payload: PythonGeminiRequest
): Promise<PythonGeminiResponse> {
  // On Netlify / Vercel / AWS Lambda serverless functions (no Python binary),
  // call the Google Gemini REST API directly via native Node fetch().
  if (
    process.env.NETLIFY === "true" ||
    process.env.VERCEL === "1" ||
    process.env.VERCEL === "true" ||
    Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME) ||
    process.env.AI_FORCE_NODE_BRIDGE === "1"
  ) {
    return runDirectNodeGemini(payload);
  }

  const stdinJson = JSON.stringify({
    message: payload.message,
    model: payload.model || DEFAULT_UI_MODEL,
    mode: payload.mode || "chat",
    systemPrompt: payload.systemPrompt || "",
    history: Array.isArray(payload.history) ? payload.history.slice(-16) : [],
    workspaceContext: Array.isArray(payload.workspaceContext)
      ? payload.workspaceContext.slice(0, 30)
      : [],
  });

  let pythonMissingEverywhere = true;
  let lastReason = "Python runtime was not found on PATH.";
  for (const candidate of getCandidatePythonBinaries()) {
    const run = await invokeBinary(candidate.cmd, candidate.args, stdinJson);
    if (run.ok) {
      try {
        const parsed = JSON.parse(run.stdout) as PythonGeminiResponse;
        if (parsed && typeof parsed.ok === "boolean") {
          return parsed;
        }
      } catch {
        return {
          ok: false,
          connected: false,
          error: "Invalid JSON output from ai/gemini_agent.py.",
        };
      }
    } else {
      lastReason = run.reason;
      if (!run.missing) {
        pythonMissingEverywhere = false;
        break;
      }
    }
  }

  if (pythonMissingEverywhere) {
    return runDirectNodeGemini(payload);
  }

  return {
    ok: false,
    connected: false,
    error: `ClickUp Brain Python bridge error: ${lastReason}`,
  };
}
