import { spawn } from "node:child_process";
import path from "node:path";

export type BrainChatTurn = {
  role: "user" | "assistant";
  content: string;
};

export type BrainCitation = {
  type: "task" | "doc";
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

const DEFAULT_SYSTEM_PROMPTS: Record<string, string> = {
  chat:
    "You are ClickUp Brain, an intelligent workspace productivity AI assistant built into ClickUp. " +
    "Provide crisp, actionable, well-structured Markdown answers (use bullet lists, bold labels, " +
    "and fenced code blocks when helpful). When workspace tasks or docs are supplied in context, " +
    "reference them naturally by their citation number like [1] or [2].",
  writer:
    "You are ClickUp Brain AI Writer. Produce crisp, executive-ready specs, release notes, " +
    "updates, or project docs formatted cleanly in Markdown.",
  fields:
    "You are ClickUp Brain AI Fields. Extract a concise 3-bullet response containing: " +
    "**Executive Summary**, **Risk Level**, and **Recommended Next Step**.",
  summarize:
    "You are ClickUp Brain. Summarize the provided task clearly in two concise sentences.",
};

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
  const lines = ["Workspace context (grounded on current user's accessible items):"];
  citations.slice(0, 15).forEach((c, idx) => {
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
    `**ClickUp Brain** (\`${uiModel}\` -> \`${apiModel}\`) is ready.`,
    "",
    "To enable live Google Gemini responses, set `GEMINI_API_KEY` in your environment variables (`.env` locally or Vercel Settings -> Environment Variables):",
    "",
    "```env",
    "GEMINI_API_KEY=your_google_ai_studio_api_key",
    "```",
  ];
  if (citations.length > 0) {
    parts.push("");
    parts.push(`**Grounded Workspace Context (${citations.length} items detected for "${preview}"):**`);
    citations.slice(0, 5).forEach((c, idx) => {
      const label = c.type === "doc" ? "Doc" : "Task";
      const meta = c.meta ? ` — \`${c.meta}\`` : "";
      parts.push(`- **[${idx + 1}]** ${label}: **${c.title || "Untitled"}**${meta}`);
    });
  }
  return parts.join("\n");
}

/**
 * Direct Node.js fetch() implementation of the Gemini REST API call.
 * Used automatically on Vercel serverless runtimes (`VERCEL=1`) where Python
 * is not bundled, and as a resilient fallback if Python is unavailable locally.
 */
export async function runDirectNodeGemini(
  payload: PythonGeminiRequest
): Promise<PythonGeminiResponse> {
  const message = (payload.message || "").trim();
  if (!message) {
    return { ok: false, connected: false, error: "Write a message first." };
  }

  const mode = payload.mode || "chat";
  const systemPrompt =
    (payload.systemPrompt || "").trim() ||
    DEFAULT_SYSTEM_PROMPTS[mode] ||
    DEFAULT_SYSTEM_PROMPTS.chat;
  const citations = Array.isArray(payload.workspaceContext)
    ? payload.workspaceContext.slice(0, 15)
    : [];
  const history = Array.isArray(payload.history) ? payload.history.slice(-16) : [];
  const { uiModel, apiModel } = resolveModels(payload.model);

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
          temperature: 0.4,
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
    // Prefer real python.exe or Windows py launcher (avoid Microsoft Store python3 stub)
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
      ? payload.workspaceContext.slice(0, 15)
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

  // Automatic fallback to direct Node fetch() whenever Python is unavailable in the host runtime.
  if (pythonMissingEverywhere) {
    return runDirectNodeGemini(payload);
  }

  return {
    ok: false,
    connected: false,
    error: `ClickUp Brain Python bridge error: ${lastReason}`,
  };
}
