/**
 * Supabase `pgvector` Hybrid Knowledge Retriever (`lib/ai/brain/rag.ts`)
 * ======================================================================
 *
 * Queries `public.ai_knowledge_vectors` directly via `supabase.rpc("match_ai_knowledge")`
 * (migration `0051_ai_vector_rag_and_fixes.sql`), combining:
 *   - Lightweight 768-dim Google `gemini-embedding-001` REST embeddings (zero local ML!)
 *   - PostgreSQL full-text hybrid fallback (`ts_rank_cd`) when offline or embedding fails
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { RagChunk } from "./types";

export const EMBEDDING_MODEL = "gemini-embedding-001";
export const EMBEDDING_DIM = 768;

const GREETING_ONLY_RE =
  /^\s*(hi|hello|hey|yo|sup|good\s+(morning|afternoon|evening)|thanks|thank\s+you|ok|okay|cool|nice)\b[!.?]*\s*$/i;

/** Skip unnecessary vector queries on trivial greetings or ultra-short inputs. */
export function shouldQueryKnowledgeBase(userInput: string): boolean {
  const clean = (userInput || "").trim();
  if (clean.length < 4) return false;
  if (GREETING_ONLY_RE.test(clean)) return false;
  return true;
}

/**
 * Generate a 768-dim embedding via Google's lightweight REST endpoint (`gemini-embedding-001`).
 * Returns null gracefully when `GEMINI_API_KEY` is unset or unreachable.
 */
export async function embedText(
  text: string,
  taskType: "RETRIEVAL_QUERY" | "RETRIEVAL_DOCUMENT" = "RETRIEVAL_QUERY"
): Promise<number[] | null> {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  const clean = (text || "").trim();
  if (!apiKey || !clean) return null;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${EMBEDDING_MODEL}:embedContent?key=${encodeURIComponent(apiKey)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: { parts: [{ text: clean.slice(0, 6000) }] },
        taskType,
        outputDimensionality: EMBEDDING_DIM,
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { embedding?: { values?: unknown } };
    const values = data.embedding?.values;
    if (Array.isArray(values) && values.length === EMBEDDING_DIM) {
      return values.map((v) => Number(v));
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Retrieve top-K semantic + full-text chunks directly from Supabase `pgvector`. */
export async function retrieveKnowledgeChunks(params: {
  supabase?: SupabaseClient | null;
  query: string;
  matchCount?: number;
}): Promise<RagChunk[]> {
  const { supabase, query, matchCount = 5 } = params;
  if (!supabase || !shouldQueryKnowledgeBase(query)) return [];

  try {
    const vec = await embedText(query, "RETRIEVAL_QUERY");
    const vectorLiteral =
      vec && vec.length === EMBEDDING_DIM
        ? `[${vec.map((n) => n.toFixed(6)).join(",")}]`
        : null;

    const { data, error } = await supabase.rpc("match_ai_knowledge", {
      p_query_text: query.slice(0, 1200),
      p_query_embedding: vectorLiteral,
      p_match_count: Math.max(1, Math.min(8, matchCount)),
    });
    if (error || !Array.isArray(data)) return [];

    return (data as Array<Record<string, unknown>>).map((row) => ({
      id: String(row.id ?? ""),
      sourceType: String(row.source_type ?? ""),
      sourcePath: String(row.source_path ?? ""),
      title: String(row.title ?? "ClickUp Knowledge"),
      content: String(row.content ?? ""),
      score: Number(row.combined_score ?? 0),
    }));
  } catch {
    return [];
  }
}

/** Format retrieved `pgvector` chunks into clean LLM system-prompt grounding context. */
export function formatRagPromptBlock(chunks: RagChunk[]): string {
  if (!chunks || chunks.length === 0) return "";
  const lines = [
    "Authoritative ClickUp Knowledge Base excerpts (retrieved via Supabase pgvector RAG — synthesize naturally without numeric [1] brackets):",
  ];
  for (const ch of chunks.slice(0, 5)) {
    const title = (ch.title || "ClickUp Guide").trim();
    const body = (ch.content || "").trim().slice(0, 700);
    if (body) lines.push(`- **${title}**: ${body}`);
  }
  return lines.join("\n");
}
