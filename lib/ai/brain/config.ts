/**
 * Gemini Model Configuration & LangChain Failover Helpers (`lib/ai/brain/config.ts`)
 * ==================================================================================
 *
 * Centralizes:
 *   1. Active Gemini Lite model resolution (`gemini-3.5-flash-lite` primary with
 *      automatic failover to `gemini-2.5-flash-lite` on 429 quota / 404 / timeout).
 *   2. `invokeChatModel()` — synchronous live Gemini invocation via `@langchain/google-genai`.
 *   3. `invokeStructuredModel()` — Zod structured output (`llm.withStructuredOutput(schema)`)
 *      used as the PRIMARY extractor in specialist agents when `GEMINI_API_KEY` is present.
 *   4. `streamChatModel()` — true token-by-token AsyncGenerator streaming via `llm.stream()`.
 */

import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import type { BaseMessage } from "@langchain/core/messages";
import type { z } from "zod";
import {
  DEFAULT_BRAIN_MODEL,
  SUPPORTED_BRAIN_MODELS,
  getGeminiApiKey,
  getModelFallbackChain,
  resolveConfiguredBrainModel,
  resolveModels,
} from "./models";

export {
  DEFAULT_BRAIN_MODEL,
  SUPPORTED_BRAIN_MODELS,
  getGeminiApiKey,
  getModelFallbackChain,
  resolveConfiguredBrainModel,
  resolveModels,
};

export function createChatModel(apiModel?: string, temperature = 0.65): ChatGoogleGenerativeAI | null {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;
  return new ChatGoogleGenerativeAI({
    model: apiModel || resolveModels().apiModel,
    apiKey,
    temperature,
    maxRetries: 0,
  });
}

function extractChunkText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) {
          return String((part as { text?: unknown }).text ?? "");
        }
        return "";
      })
      .join("");
  }
  return "";
}

/** Invoke live Gemini with automatic Lite failover; returns null reply cleanly if offline. */
export async function invokeChatModel(
  messages: BaseMessage[],
  primaryModel?: string | null,
  temperature = 0.65
): Promise<{ reply: string | null; usedModel: string }> {
  const fallbackName = primaryModel || resolveModels().apiModel;
  if (!getGeminiApiKey()) return { reply: null, usedModel: fallbackName };

  for (const candidate of getModelFallbackChain(primaryModel)) {
    const llm = createChatModel(candidate, temperature);
    if (!llm) continue;
    try {
      const response = await llm.invoke(messages);
      const text = extractChunkText(response.content).trim();
      if (text) return { reply: text, usedModel: candidate };
    } catch {
      continue;
    }
  }
  return { reply: null, usedModel: fallbackName };
}

/**
 * Invoke live Gemini with strict Zod structured output (`llm.withStructuredOutput(schema)`).
 * Primary extractor for Task/Whiteboard/Dashboard specialists when `GEMINI_API_KEY` is set.
 */
export async function invokeStructuredModel<T extends z.ZodTypeAny>(
  schema: T,
  messages: BaseMessage[],
  primaryModel?: string | null,
  temperature = 0
): Promise<{ parsed: z.infer<T> | null; usedModel: string }> {
  const fallbackName = primaryModel || resolveModels().apiModel;
  if (!getGeminiApiKey()) return { parsed: null, usedModel: fallbackName };

  for (const candidate of getModelFallbackChain(primaryModel)) {
    const llm = createChatModel(candidate, temperature);
    if (!llm) continue;
    try {
      const structured = llm.withStructuredOutput(schema);
      const parsed = await structured.invoke(messages);
      if (parsed) return { parsed: parsed as z.infer<T>, usedModel: candidate };
    } catch {
      continue;
    }
  }
  return { parsed: null, usedModel: fallbackName };
}

/** True token-by-token live Gemini streaming generator with pre-first-token failover. */
export async function* streamChatModel(
  messages: BaseMessage[],
  primaryModel?: string | null,
  temperature = 0.65
): AsyncGenerator<{ piece: string; usedModel: string }> {
  if (!getGeminiApiKey()) return;

  for (const candidate of getModelFallbackChain(primaryModel)) {
    const llm = createChatModel(candidate, temperature);
    if (!llm) continue;
    let emittedAny = false;
    try {
      const stream = await llm.stream(messages);
      for await (const chunk of stream) {
        const piece = extractChunkText(chunk.content);
        if (piece) {
          emittedAny = true;
          yield { piece, usedModel: candidate };
        }
      }
      if (emittedAny) return;
    } catch {
      if (emittedAny) return;
      continue;
    }
  }
}
