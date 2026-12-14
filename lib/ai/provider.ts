import {
  DEFAULT_BRAIN_MODEL,
  runBrainSync,
  type BrainChatTurn,
  type BrainCitation,
} from "./brain";

export type AiCompletionResult =
  | { ok: true; text: string; provider: "gemini"; model: string; apiModel: string; connected: boolean }
  | { ok: false; connected: false; error?: string }
  | { ok: false; connected: true; error: string };

/**
 * Shared server-side completion helper used by `/api/ai/summarize` and server actions.
 * Runs the TypeScript LangGraph ClickUp Brain engine directly in-process (zero Python server!).
 */
export async function runAiCompletion(
  systemPrompt: string,
  userContent: string,
  preferredModel?: string,
  options?: {
    mode?: "chat" | "writer" | "fields" | "summarize";
    history?: BrainChatTurn[];
    workspaceContext?: BrainCitation[];
  }
): Promise<AiCompletionResult> {
  try {
    const result = await runBrainSync({
      message: userContent.slice(0, 6000),
      model: preferredModel || DEFAULT_BRAIN_MODEL,
      mode: options?.mode || "chat",
      systemPrompt,
      history: options?.history,
      workspaceContext: options?.workspaceContext,
    });

    return {
      ok: true,
      text: result.reply,
      provider: "gemini",
      model: result.model,
      apiModel: result.apiModel,
      connected: result.connected,
    };
  } catch (err) {
    return {
      ok: false,
      connected: false,
      error: err instanceof Error ? err.message : "ClickUp Brain execution failed.",
    };
  }
}
