"use client";

/**
 * Shared Browser SSE Client for ClickUp Brain Streaming (`POST /api/ai/chat/stream`)
 * ---------------------------------------------------------------------------------
 * Used by both ClickUp Brain (`/[id]/ai`) and Skills Studio (`/[id]/skills`) to
 * receive live thinking status updates, token-by-token text chunks, Action Cards,
 * and completion metadata without waiting for the entire response.
 */

export type StreamActionCard = {
  entityId?: string;
  entityType: string;
  title: string;
  subtitle?: string;
  href?: string;
  badges?: string[];
  details?: Record<string, string>;
};

export type StreamCitation = {
  type: "task" | "doc" | "space" | "list" | "dashboard" | "goal";
  id: string;
  title: string;
  meta: string;
};

export type StreamDoneEvent = {
  ok: boolean;
  connected?: boolean;
  model?: string;
  apiModel?: string;
  reply?: string;
  threadId?: string;
  agentUsed?: string;
  actionCards?: StreamActionCard[];
  memoriesSaved?: Array<{ id?: string; content: string; scope?: string; category?: string }>;
  ragSources?: Array<{ title: string; sourcePath: string }>;
};

export async function streamBrainChat(
  body: Record<string, unknown>,
  handlers: {
    onMeta?: (citations: StreamCitation[], activeModel?: string) => void;
    onStatus?: (statusText: string) => void;
    onToken?: (chunkText: string) => void;
    onAction?: (card: StreamActionCard) => void;
    onDone?: (done: StreamDoneEvent) => void;
  }
): Promise<StreamDoneEvent> {
  const res = await fetch("/api/ai/chat/stream", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errJson = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errJson.error || `ClickUp Brain request failed (${res.status}).`);
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new Error("Streaming response body is unavailable.");
  }

  const decoder = new TextDecoder();
  let buffer = "";
  let finalDone: StreamDoneEvent | null = null;
  let accumulatedText = "";
  const accumulatedCards: StreamActionCard[] = [];

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    // SSE frames are delimited by blank lines ("\n\n")
    const frames = buffer.split(/\r?\n\r?\n/);
    buffer = frames.pop() ?? "";

    for (const frame of frames) {
      const dataLines = frame
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trim());
      if (dataLines.length === 0) continue;

      let event: Record<string, unknown>;
      try {
        event = JSON.parse(dataLines.join("\n")) as Record<string, unknown>;
      } catch {
        continue;
      }

      const type = String(event.type || "");
      if (type === "meta" && Array.isArray(event.citations)) {
        handlers.onMeta?.(
          event.citations as StreamCitation[],
          typeof event.model === "string" ? event.model : undefined
        );
      } else if (type === "status" && typeof event.text === "string") {
        handlers.onStatus?.(event.text);
      } else if (type === "token" && typeof event.text === "string") {
        accumulatedText += event.text;
        handlers.onToken?.(event.text);
      } else if (type === "action" && event.card && typeof event.card === "object") {
        const card = event.card as StreamActionCard;
        accumulatedCards.push(card);
        handlers.onAction?.(card);
      } else if (type === "error") {
        throw new Error(String(event.error || "ClickUp Brain encountered an error."));
      } else if (type === "done") {
        finalDone = event as unknown as StreamDoneEvent;
        handlers.onDone?.(finalDone);
      }
    }
  }

  if (finalDone) return finalDone;
  if (accumulatedText) {
    return {
      ok: true,
      reply: accumulatedText,
      actionCards: accumulatedCards,
    };
  }
  throw new Error("ClickUp Brain stream closed without a response.");
}
