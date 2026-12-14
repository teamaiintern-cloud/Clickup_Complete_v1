/**
 * Short-Term & Long-Term Memory Manager (`lib/ai/brain/memory.ts`)
 * ================================================================
 *
 * Direct in-process Supabase persistence (zero HTTP loopback!) backing both
 * ClickUp Brain memory layers from migration `0050_ai_brain_memory.sql`:
 *
 *   1. Short-Term Memory (`public.ai_chat_threads` + `public.ai_chat_messages`):
 *      Loads the last 16 turns, keeps `recentEntities` strictly **newest-first**
 *      (Index 0 = entity created/updated in the immediately preceding turn!),
 *      and saves completed user + assistant turns with deterministic timestamps.
 *   2. Long-Term Memory (`public.ai_long_term_memories`):
 *      Recalls relevant user & workspace facts ranked by keyword overlap +
 *      importance + recency, and automatically extracts durable facts from
 *      statements like `"Remember that ..."` or `"My team always runs ..."`.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { UUID_RE } from "@/lib/ai/toolAuth";
import type {
  ActiveEntity,
  BrainActionCard,
  BrainChatTurn,
  LongTermMemoryItem,
} from "./types";

export const EXPLICIT_REMEMBER_RE =
  /^(?:please\s+)?(?:remember(?:\s+that)?|keep\s+in\s+mind(?:\s+that)?|note\s+that|save\s+(?:to\s+)?memory(?:\s+that)?|don'?t\s+forget(?:\s+that)?)\s*[:,-]?\s*(.+)$/i;

const PREFERENCE_STATEMENT_RE =
  /\b(?:i\s+(?:always\s+)?prefer|my\s+team\s+(?:always\s+)?(?:runs|meets|uses|prefers|works)|our\s+(?:sprint|sprints|standup|demos?|releases?|deployments?|workflow)\s+(?:always\s+)?(?:starts?|runs?|happens?|is|are))\b(.+)/i;

export const MEMORY_RECALL_RE =
  /\b(what\s+do\s+you\s+remember|show\s+(?:me\s+)?(?:my\s+)?memor(?:y|ies)|list\s+(?:my\s+)?memor(?:y|ies)|what\s+have\s+i\s+told\s+you)\b/i;

/** Extract durable user/workspace facts from a user message for Long-Term Memory. */
export function extractLongTermFacts(userText: string): LongTermMemoryItem[] {
  const clean = (userText || "").trim();
  if (!clean || clean.endsWith("?")) return [];

  const explicit = clean.match(EXPLICIT_REMEMBER_RE);
  if (explicit?.[1]) {
    const factText = explicit[1].trim().replace(/\.+$/, "");
    if (factText.length >= 5) {
      const lower = factText.toLowerCase();
      const isTeam = /(team|sprint|workspace|our |weekly|demo|standup|release)/.test(lower);
      return [
        {
          content: factText,
          scope: isTeam ? "workspace" : "user",
          category: isTeam ? "team_convention" : "preference",
          importance: 5,
        },
      ];
    }
    return [];
  }

  if (PREFERENCE_STATEMENT_RE.test(clean) && clean.length <= 300) {
    const lower = clean.toLowerCase();
    const isTeam = /(team|our |sprint|demo|standup)/.test(lower);
    return [
      {
        content: clean.replace(/\.+$/, ""),
        scope: isTeam ? "workspace" : "user",
        category: isTeam ? "team_convention" : "preference",
        importance: 4,
      },
    ];
  }

  return [];
}

/**
 * Build a deduplicated list of active entities sorted STRICTLY newest-first
 * (Index 0 = the entity acted on in the immediately preceding turn!).
 * Never mutates caller arrays in place.
 */
export function extractRecentEntities(
  history: BrainChatTurn[],
  loadedEntities: ActiveEntity[] = []
): ActiveEntity[] {
  const merged: ActiveEntity[] = [];
  const seen = new Set<string>();

  const add = (raw: Partial<ActiveEntity> | Partial<BrainActionCard>) => {
    const entityType = String(raw.entityType ?? "").trim().toLowerCase();
    const title = String(raw.title ?? "").trim();
    let entityId = String(raw.entityId ?? "").trim();
    const href = String(raw.href ?? "").trim();
    if (!entityType || entityType === "memory") return;

    if (!entityId && href) {
      const allUuids =
        href.match(/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/gi) ??
        [];
      if (allUuids.length >= 2) {
        entityId = allUuids[allUuids.length - 1];
      } else if (allUuids.length === 1 && href.startsWith("/t/")) {
        entityId = allUuids[0];
      }
    }

    const key = `${entityType}:${entityId || title.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    merged.push({
      entityType,
      entityId,
      title,
      href,
      status: raw.status === "deleted" ? "deleted" : "active",
    });
  };

  // 1. Loaded entities from DB are already newest-first
  for (const ent of loadedEntities) add(ent);

  // 2. Scan history from newest turn backwards (non-mutating)
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const turn = history[i];
    const cards = Array.isArray(turn.action_cards) ? turn.action_cards : [];
    for (let j = cards.length - 1; j >= 0; j -= 1) {
      add(cards[j]);
    }
  }

  return merged.slice(0, 12);
}

/** Return the most recent non-deleted active entity (optionally filtered by entityType). */
export function getLatestEntity(
  recentEntities: ActiveEntity[],
  entityType?: string
): ActiveEntity | null {
  for (const ent of recentEntities) {
    if (ent.status === "deleted") continue;
    if (entityType && ent.entityType !== entityType) continue;
    return ent;
  }
  return null;
}

export function formatActiveEntitiesBlock(recentEntities: ActiveEntity[]): string {
  const active = recentEntities.filter((e) => e.status !== "deleted");
  if (active.length === 0) return "";
  const lines = ["Recently created or updated items in this conversation (newest first):"];
  for (const ent of active.slice(0, 6)) {
    const kind = ent.entityType.charAt(0).toUpperCase() + ent.entityType.slice(1);
    lines.push(`- ${kind}: ${ent.title || "Untitled"}`);
  }
  return lines.join("\n");
}

export function formatMemoryPromptBlock(
  longTermMemories: LongTermMemoryItem[],
  threadSummary = ""
): string {
  const parts: string[] = [];
  if (threadSummary) parts.push(`Earlier thread summary: ${threadSummary}`);
  if (longTermMemories.length > 0) {
    const lines = ["Remembered facts & preferences (Long-Term Memory):"];
    for (const mem of longTermMemories.slice(0, 10)) {
      const scope = mem.scope === "workspace" ? "Workspace" : "Personal";
      const content = String(mem.content ?? "").trim();
      if (content) lines.push(`- (${scope}) ${content}`);
    }
    parts.push(lines.join("\n"));
  }
  return parts.join("\n\n");
}

/** Lightweight relevance matcher used for offline memory/history Q&A fallback. */
export function findMatchingMemoryOrHistory(
  question: string,
  shortTermHistory: BrainChatTurn[],
  longTermMemories: LongTermMemoryItem[]
): string[] {
  const stopWords = new Set([
    "what", "when", "where", "who", "why", "how", "does", "did", "are", "the",
    "and", "for", "with", "that", "this", "from", "our", "your", "you", "about",
    "have", "has", "been", "into", "will", "would", "could", "should", "tell",
    "remember", "know", "said", "earlier", "team", "project", "launching", "run", "runs",
  ]);
  const rawTokens = (question || "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const allTokens = rawTokens.filter(
    (t) =>
      t.length >= 3 &&
      !new Set(["what", "when", "where", "does", "the", "and", "are", "for", "with", "our", "you", "did"]).has(t)
  );
  const strongTokens = rawTokens.filter((t) => t.length >= 3 && !stopWords.has(t));
  const tokens = strongTokens.length > 0 ? strongTokens : allTokens;
  if (tokens.length === 0) return [];

  const scored: Array<{ score: number; text: string }> = [];

  for (const mem of longTermMemories) {
    const text = String(mem.content ?? "").trim();
    if (!text) continue;
    const lower = text.toLowerCase();
    const hits = tokens.filter((t) => lower.includes(t)).length;
    const broadHits = allTokens.filter((t) => lower.includes(t)).length;
    if (hits > 0 || broadHits >= 2) {
      scored.push({ score: hits * 4 + broadHits * 2 + Number(mem.importance ?? 3), text });
    }
  }

  for (let i = shortTermHistory.length - 1; i >= 0; i -= 1) {
    const msg = shortTermHistory[i];
    if (msg.role !== "user") continue;
    const text = String(msg.content ?? "").trim();
    if (!text || text.endsWith("?")) continue;
    const lower = text.toLowerCase();
    const hits = tokens.filter((t) => lower.includes(t)).length;
    const broadHits = allTokens.filter((t) => lower.includes(t)).length;
    if (hits > 0 || broadHits >= 2) {
      scored.push({ score: hits * 4 + broadHits * 2 + 4, text });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const unique: string[] = [];
  for (const item of scored) {
    if (!unique.includes(item.text)) unique.push(item.text);
  }
  return unique.slice(0, 5);
}

/**
 * Load Short-Term thread messages, strictly newest-first Active Entities,
 * and ranked Long-Term memories directly via the caller's Supabase client.
 */
export async function loadMemoryContext(params: {
  supabase?: SupabaseClient | null;
  workspaceId: string;
  userId: string;
  threadId: string;
  userQuery: string;
  fallbackHistory: BrainChatTurn[];
  fallbackEntities?: ActiveEntity[];
  fallbackMemories?: LongTermMemoryItem[];
}): Promise<{
  shortTermHistory: BrainChatTurn[];
  threadSummary: string;
  longTermMemories: LongTermMemoryItem[];
  recentEntities: ActiveEntity[];
}> {
  const { supabase, workspaceId, userId, threadId, userQuery, fallbackHistory } = params;

  if (!supabase || !UUID_RE.test(workspaceId)) {
    const history = [...fallbackHistory];
    return {
      shortTermHistory: history,
      threadSummary: "",
      longTermMemories: [...(params.fallbackMemories ?? [])],
      recentEntities: extractRecentEntities(history, params.fallbackEntities ?? []),
    };
  }

  let shortTermHistory: BrainChatTurn[] = [...fallbackHistory];
  let threadSummary = "";
  const loadedEntities: ActiveEntity[] = [...(params.fallbackEntities ?? [])];

  if (threadId && UUID_RE.test(threadId)) {
    const [{ data: threadRow }, { data: msgRows }] = await Promise.all([
      supabase
        .from("ai_chat_threads")
        .select("summary")
        .eq("id", threadId)
        .eq("user_id", userId)
        .maybeSingle(),
      supabase
        .from("ai_chat_messages")
        .select("role, content, agent_used, action_cards")
        .eq("thread_id", threadId)
        .eq("workspace_id", workspaceId)
        .order("created_at", { ascending: false })
        .limit(16),
    ]);

    threadSummary = String(threadRow?.summary ?? "");
    // IMPORTANT: Keep `newestFirstRows` strictly DESC (never mutate in-place!)
    const newestFirstRows = Array.isArray(msgRows) ? [...msgRows] : [];
    const chronological = [...newestFirstRows].reverse();

    if (chronological.length > 0) {
      shortTermHistory = chronological.map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: String(m.content ?? ""),
        agent_used: String(m.agent_used ?? ""),
        action_cards: Array.isArray(m.action_cards)
          ? (m.action_cards as BrainActionCard[])
          : [],
      }));
    }

    // Extract active entities strictly newest-first (Index 0 = immediately preceding turn)
    const seen = new Set<string>();
    for (const m of newestFirstRows) {
      const cards = Array.isArray(m.action_cards) ? (m.action_cards as BrainActionCard[]) : [];
      for (let j = cards.length - 1; j >= 0; j -= 1) {
        const card = cards[j];
        const etype = String(card.entityType ?? "").trim().toLowerCase();
        const title = String(card.title ?? "").trim();
        const eid = String(card.entityId ?? "").trim();
        if (!etype || etype === "memory") continue;
        const key = `${etype}:${eid || title.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        loadedEntities.push({
          entityType: etype,
          entityId: eid,
          title,
          href: String(card.href ?? ""),
          status: card.status === "deleted" ? "deleted" : "active",
        });
      }
    }
  }

  // Recall Long-Term Memories ranked by keyword relevance + importance + recency
  const { data: allMemories } = await supabase
    .from("ai_long_term_memories")
    .select("id, scope, category, content, importance, updated_at")
    .eq("workspace_id", workspaceId)
    .order("importance", { ascending: false })
    .order("updated_at", { ascending: false })
    .limit(40);

  const queryTokens = (userQuery || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length >= 3);

  const rankedMemories: LongTermMemoryItem[] = (allMemories ?? [])
    .map((m) => {
      const lower = String(m.content ?? "").toLowerCase();
      const overlap = queryTokens.reduce((acc, tok) => acc + (lower.includes(tok) ? 1 : 0), 0);
      return { row: m, score: overlap * 10 + Number(m.importance ?? 3) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map((e) => ({
      id: String(e.row.id),
      scope: String(e.row.scope ?? "user"),
      category: String(e.row.category ?? "preference"),
      content: String(e.row.content ?? ""),
      importance: Number(e.row.importance ?? 3),
      updated_at: e.row.updated_at ? String(e.row.updated_at) : undefined,
    }));

  return {
    shortTermHistory,
    threadSummary,
    longTermMemories:
      rankedMemories.length > 0 ? rankedMemories : [...(params.fallbackMemories ?? [])],
    recentEntities: extractRecentEntities(shortTermHistory, loadedEntities),
  };
}

/** Save a single Long-Term Memory fact directly to Supabase with deduplication. */
export async function saveLongTermMemoryRow(params: {
  supabase?: SupabaseClient | null;
  workspaceId: string;
  userId: string;
  fact: LongTermMemoryItem;
}): Promise<{ ok: boolean; memory?: LongTermMemoryItem; error?: string }> {
  const { supabase, workspaceId, userId, fact } = params;
  const content = String(fact.content ?? "").trim().slice(0, 1800);
  if (!content) return { ok: false, error: "Memory content is required." };
  const scope = fact.scope === "workspace" ? "workspace" : "user";
  const category = String(fact.category || "preference").trim().slice(0, 50) || "preference";
  const importance = Math.max(1, Math.min(5, Math.round(Number(fact.importance ?? 4))));

  if (!supabase || !UUID_RE.test(workspaceId)) {
    return { ok: true, memory: { content, scope, category, importance } };
  }

  const { data: existing } = await supabase
    .from("ai_long_term_memories")
    .select("id, content, scope, category, importance")
    .eq("workspace_id", workspaceId)
    .eq("scope", scope)
    .ilike("content", content)
    .limit(1);

  if (existing && existing.length > 0) {
    const { data: updated } = await supabase
      .from("ai_long_term_memories")
      .update({ importance, category, last_accessed_at: new Date().toISOString() })
      .eq("id", existing[0].id)
      .select("id, scope, category, content, importance, updated_at")
      .single();
    return { ok: true, memory: (updated as LongTermMemoryItem) ?? (existing[0] as LongTermMemoryItem) };
  }

  const { data: created, error } = await supabase
    .from("ai_long_term_memories")
    .insert({
      workspace_id: workspaceId,
      user_id: userId,
      scope,
      category,
      content,
      importance,
    })
    .select("id, scope, category, content, importance, updated_at")
    .single();

  if (error || !created) {
    return { ok: false, error: error?.message || "Could not save memory." };
  }
  return { ok: true, memory: created as LongTermMemoryItem };
}

/** Persist the completed user + assistant turn & newly extracted Long-Term memories directly in Supabase. */
export async function saveTurnAndMemories(params: {
  supabase?: SupabaseClient | null;
  workspaceId: string;
  userId: string;
  threadId: string;
  userMessage: string;
  assistantMessage: string;
  agentUsed: string;
  actionCards: BrainActionCard[];
  candidateFacts: LongTermMemoryItem[];
  existingHistory: BrainChatTurn[];
}): Promise<{ threadId: string; savedMemories: LongTermMemoryItem[] }> {
  const { supabase, workspaceId, userId } = params;
  const savedMemories: LongTermMemoryItem[] = [];
  let resolvedThreadId = params.threadId && UUID_RE.test(params.threadId) ? params.threadId : "";

  if (!supabase || !UUID_RE.test(workspaceId)) {
    return { threadId: resolvedThreadId, savedMemories: params.candidateFacts };
  }

  // 1. Persist any newly extracted Long-Term memories
  for (const fact of params.candidateFacts) {
    const saved = await saveLongTermMemoryRow({ supabase, workspaceId, userId, fact });
    if (saved.ok && saved.memory) savedMemories.push(saved.memory);
  }

  // 2. Create thread on first message if needed
  const userMsg = params.userMessage.trim();
  const assistantMsg = params.assistantMessage.trim();
  if (!resolvedThreadId) {
    const autoTitle = (userMsg || "New conversation").slice(0, 64);
    const { data: createdThread } = await supabase
      .from("ai_chat_threads")
      .insert({ workspace_id: workspaceId, user_id: userId, title: autoTitle })
      .select("id")
      .single();
    if (createdThread?.id) resolvedThreadId = String(createdThread.id);
  }

  if (!resolvedThreadId) {
    return { threadId: "", savedMemories };
  }

  // 3. Insert user & assistant messages with deterministic +5ms ordering
  const nowMs = Date.now();
  const toInsert: Array<Record<string, unknown>> = [];
  if (userMsg) {
    toInsert.push({
      thread_id: resolvedThreadId,
      workspace_id: workspaceId,
      user_id: userId,
      role: "user",
      content: userMsg.slice(0, 15000),
      agent_used: "User",
      action_cards: [],
      created_at: new Date(nowMs).toISOString(),
    });
  }
  if (assistantMsg) {
    toInsert.push({
      thread_id: resolvedThreadId,
      workspace_id: workspaceId,
      user_id: userId,
      role: "assistant",
      content: assistantMsg.slice(0, 15000),
      agent_used: (params.agentUsed || "Brain Assistant").slice(0, 80),
      action_cards: params.actionCards.slice(0, 10),
      created_at: new Date(nowMs + 5).toISOString(),
    });
  }
  if (toInsert.length > 0) {
    await supabase.from("ai_chat_messages").insert(toInsert);
  }

  // 4. Rolling thread summary + auto-title blank new chats
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (params.existingHistory.length >= 14) {
    const topics = params.existingHistory
      .slice(-6)
      .filter((m) => m.role === "user")
      .map((m) => m.content.slice(0, 90));
    if (topics.length > 0) {
      patch.summary = `Recent discussion topics: ${topics.join(" | ")}`.slice(0, 3800);
    }
  }
  if (userMsg) {
    const { data: existingThread } = await supabase
      .from("ai_chat_threads")
      .select("title")
      .eq("id", resolvedThreadId)
      .eq("user_id", userId)
      .maybeSingle();
    if (
      existingThread?.title === "New conversation" ||
      existingThread?.title === "New Brain Chat"
    ) {
      patch.title = userMsg.slice(0, 64);
    }
  }
  await supabase
    .from("ai_chat_threads")
    .update(patch)
    .eq("id", resolvedThreadId)
    .eq("user_id", userId);

  return { threadId: resolvedThreadId, savedMemories };
}
