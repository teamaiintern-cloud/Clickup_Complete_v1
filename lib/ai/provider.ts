import { runPythonGeminiAgent, type BrainChatTurn, type BrainCitation } from "./pythonBridge";

export type AiCompletionResult =
  | { ok: true; text: string; provider: "gemini"; model: string; apiModel: string; connected: boolean }
  | { ok: false; connected: false; error?: string }
  | { ok: false; connected: true; error: string };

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
  const result = await runPythonGeminiAgent({
    message: userContent.slice(0, 6000),
    model: preferredModel || "gemini-flash-3.5",
    mode: options?.mode || "chat",
    systemPrompt,
    history: options?.history,
    workspaceContext: options?.workspaceContext,
  });

  if (!result.ok) {
    if (!result.connected) {
      return { ok: false, connected: false, error: result.error };
    }
    return { ok: false, connected: true, error: result.error };
  }

  return {
    ok: true,
    text: result.reply,
    provider: "gemini",
    model: result.model,
    apiModel: result.apiModel,
    connected: result.connected,
  };
}
