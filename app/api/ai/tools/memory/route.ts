import { NextResponse } from "next/server";
import { authenticateToolRequest, UUID_RE } from "@/lib/ai/toolAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Authenticated Short-Term & Long-Term Memory Tool API (`POST /api/ai/tools/memory`).
 *
 * Used by the ClickUp Brain UI (`app/(workspace)/[id]/ai/page.tsx`) for the
 * Thread Sidebar (list/create/rename/delete threads) and the Brain Memory drawer.
 *
 * All queries run through the signed-in user's Supabase SSR client under migration 0050 RLS.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    action?:
      | "load"
      | "save_turn"
      | "save_memory"
      | "search_memory"
      | "list_memories"
      | "delete_memory"
      | "list_threads"
      | "get_thread"
      | "create_thread"
      | "rename_thread"
      | "delete_thread";
    workspaceId?: string;
    threadId?: string;
    title?: string;
    query?: string;
    userMessage?: string;
    assistantMessage?: string;
    agentUsed?: string;
    actionCards?: Array<Record<string, unknown>>;
    summary?: string;
    memoryId?: string;
    content?: string;
    scope?: "user" | "workspace";
    category?: string;
    importance?: number;
  };

  const action = body.action ?? "load";
  const auth = await authenticateToolRequest(body.workspaceId);
  if (!auth.ok) return auth.response;
  const { supabase, userId, workspaceId } = auth.ctx;

  // --- SHORT-TERM THREAD MANAGEMENT ---
  if (action === "list_threads") {
    const { data, error } = await supabase
      .from("ai_chat_threads")
      .select("id, title, summary, created_at, updated_at")
      .eq("workspace_id", workspaceId)
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(40);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true, threads: data ?? [] });
  }

  if (action === "create_thread") {
    const title = String(body.title || "New conversation").trim().slice(0, 180) || "New conversation";
    const { data, error } = await supabase
      .from("ai_chat_threads")
      .insert({ workspace_id: workspaceId, user_id: userId, title })
      .select("id, title, summary, created_at, updated_at")
      .single();
    if (error || !data) {
      return NextResponse.json({ ok: false, error: error?.message || "Could not create thread." }, { status: 400 });
    }
    return NextResponse.json({ ok: true, thread: data });
  }

  if (action === "rename_thread") {
    if (!body.threadId || !UUID_RE.test(body.threadId)) {
      return NextResponse.json({ ok: false, error: "Valid threadId is required." }, { status: 400 });
    }
    const title = String(body.title ?? "").trim().slice(0, 180);
    if (!title) return NextResponse.json({ ok: false, error: "Title is required." }, { status: 400 });
    const { data, error } = await supabase
      .from("ai_chat_threads")
      .update({ title })
      .eq("id", body.threadId)
      .eq("user_id", userId)
      .select("id, title, updated_at")
      .single();
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true, thread: data });
  }

  if (action === "delete_thread") {
    if (!body.threadId || !UUID_RE.test(body.threadId)) {
      return NextResponse.json({ ok: false, error: "Valid threadId is required." }, { status: 400 });
    }
    const { error } = await supabase
      .from("ai_chat_threads")
      .delete()
      .eq("id", body.threadId)
      .eq("user_id", userId);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  if (action === "get_thread") {
    if (!body.threadId || !UUID_RE.test(body.threadId)) {
      return NextResponse.json({ ok: false, error: "Valid threadId is required." }, { status: 400 });
    }
    const { data: messages, error } = await supabase
      .from("ai_chat_messages")
      .select("id, role, content, agent_used, action_cards, created_at")
      .eq("thread_id", body.threadId)
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: true })
      .limit(100);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true, messages: messages ?? [] });
  }

  // --- LOAD BOTH SHORT-TERM + ACTIVE ENTITIES + LONG-TERM MEMORY FOR LANGGRAPH ---
  if (action === "load") {
    let shortTermHistory: Array<{
      role: string;
      content: string;
      agent_used?: string;
      action_cards?: Array<Record<string, unknown>>;
    }> = [];
    let threadSummary = "";
    const recentEntities: Array<Record<string, unknown>> = [];

    if (body.threadId && UUID_RE.test(body.threadId)) {
      const [{ data: threadRow }, { data: msgRows }] = await Promise.all([
        supabase
          .from("ai_chat_threads")
          .select("summary")
          .eq("id", body.threadId)
          .eq("user_id", userId)
          .maybeSingle(),
        supabase
          .from("ai_chat_messages")
          .select("role, content, agent_used, action_cards")
          .eq("thread_id", body.threadId)
          .eq("workspace_id", workspaceId)
          .order("created_at", { ascending: false })
          .limit(16),
      ]);
      threadSummary = String(threadRow?.summary ?? "");
      // IMPORTANT: Copy before reversing! `Array.prototype.reverse()` mutates in place,
      // which previously inverted `msgRows` from newest-first (DESC) to oldest-first (ASC)
      // and caused `recentEntities[0]` to point at the OLDEST task instead of the newest!
      const newestFirstRows = Array.isArray(msgRows) ? [...msgRows] : [];
      const ordered = [...newestFirstRows].reverse();
      shortTermHistory = ordered.map((m) => ({
        role: String(m.role),
        content: String(m.content),
        agent_used: String(m.agent_used ?? ""),
        action_cards: Array.isArray(m.action_cards)
          ? (m.action_cards as Array<Record<string, unknown>>)
          : [],
      }));

      // Extract active thread entities strictly newest-first (Index 0 = immediately preceding turn)
      const seenKeys = new Set<string>();
      for (const m of newestFirstRows) {
        const cards = Array.isArray(m.action_cards)
          ? (m.action_cards as Array<Record<string, unknown>>)
          : [];
        for (const card of [...cards].reverse()) {
          const entityType = String(card.entityType ?? "").trim();
          const title = String(card.title ?? "").trim();
          const entityId = String(card.entityId ?? "").trim();
          const href = String(card.href ?? "").trim();
          if (!entityType || entityType === "memory") continue;
          const dedupeKey = `${entityType}:${entityId || title.toLowerCase()}`;
          if (seenKeys.has(dedupeKey)) continue;
          seenKeys.add(dedupeKey);
          recentEntities.push({
            entityType,
            entityId,
            title,
            href,
            status: String(card.status ?? "active"),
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

    const queryTokens = String(body.query ?? "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((tok) => tok.length >= 3);

    const rankedMemories = (allMemories ?? [])
      .map((m) => {
        const lower = String(m.content ?? "").toLowerCase();
        const overlap = queryTokens.reduce((acc, tok) => acc + (lower.includes(tok) ? 1 : 0), 0);
        const score = overlap * 10 + Number(m.importance ?? 3);
        return { row: m, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 12)
      .map((entry) => entry.row);

    return NextResponse.json({
      ok: true,
      threadSummary,
      shortTermHistory,
      recentEntities: recentEntities.slice(0, 12),
      longTermMemories: rankedMemories,
    });
  }

  // --- PERSIST A CONVERSATION TURN (SHORT-TERM MEMORY) ---
  if (action === "save_turn") {
    let threadId = body.threadId && UUID_RE.test(body.threadId) ? body.threadId : "";
    const userMsg = String(body.userMessage ?? "").trim();
    const assistantMsg = String(body.assistantMessage ?? "").trim();

    if (!threadId) {
      const autoTitle = (userMsg || "New conversation").slice(0, 64);
      const { data: createdThread, error: createErr } = await supabase
        .from("ai_chat_threads")
        .insert({
          workspace_id: workspaceId,
          user_id: userId,
          title: autoTitle,
        })
        .select("id")
        .single();
      if (createErr || !createdThread) {
        return NextResponse.json(
          { ok: false, error: createErr?.message || "Could not create chat thread." },
          { status: 400 }
        );
      }
      threadId = String(createdThread.id);
    }

    const nowMs = Date.now();
    const toInsert: Array<Record<string, unknown>> = [];
    if (userMsg) {
      toInsert.push({
        thread_id: threadId,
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
        thread_id: threadId,
        workspace_id: workspaceId,
        user_id: userId,
        role: "assistant",
        content: assistantMsg.slice(0, 15000),
        agent_used: String(body.agentUsed || "Brain Assistant").slice(0, 80),
        action_cards: Array.isArray(body.actionCards) ? body.actionCards.slice(0, 10) : [],
        created_at: new Date(nowMs + 5).toISOString(),
      });
    }

    if (toInsert.length > 0) {
      const { error: msgErr } = await supabase.from("ai_chat_messages").insert(toInsert);
      if (msgErr) return NextResponse.json({ ok: false, error: msgErr.message }, { status: 400 });
    }

    // Update thread timestamp, optional rolling summary, and auto-title blank new chats
    const threadPatch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof body.summary === "string" && body.summary.trim()) {
      threadPatch.summary = body.summary.trim().slice(0, 3800);
    }
    if (userMsg) {
      const { data: existingThread } = await supabase
        .from("ai_chat_threads")
        .select("title")
        .eq("id", threadId)
        .eq("user_id", userId)
        .maybeSingle();
      if (existingThread?.title === "New conversation" || existingThread?.title === "New Brain Chat") {
        threadPatch.title = userMsg.slice(0, 64);
      }
    }
    await supabase.from("ai_chat_threads").update(threadPatch).eq("id", threadId).eq("user_id", userId);

    return NextResponse.json({ ok: true, threadId });
  }

  // --- LONG-TERM MEMORY OPERATIONS ---
  if (action === "list_memories" || action === "search_memory") {
    const { data, error } = await supabase
      .from("ai_long_term_memories")
      .select("id, scope, category, content, importance, created_at, updated_at")
      .eq("workspace_id", workspaceId)
      .order("importance", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(50);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });

    const needle = String(body.query ?? "").trim().toLowerCase();
    const filtered = needle
      ? (data ?? []).filter(
          (row) =>
            String(row.content).toLowerCase().includes(needle) ||
            String(row.category).toLowerCase().includes(needle)
        )
      : data ?? [];

    return NextResponse.json({ ok: true, memories: filtered });
  }

  if (action === "save_memory") {
    const content = String(body.content ?? "").trim().slice(0, 1800);
    if (!content) {
      return NextResponse.json({ ok: false, error: "Memory content is required." }, { status: 400 });
    }
    const scope = body.scope === "workspace" ? "workspace" : "user";
    const category = String(body.category || "preference").trim().slice(0, 50) || "preference";
    const importance = Math.max(1, Math.min(5, Math.round(Number(body.importance ?? 4))));

    // Deduplicate near-identical memory entries in this workspace
    const { data: existing } = await supabase
      .from("ai_long_term_memories")
      .select("id, content")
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
      return NextResponse.json({ ok: true, memory: updated ?? existing[0], deduplicated: true });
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
      .select("id, scope, category, content, importance, created_at, updated_at")
      .single();

    if (error || !created) {
      return NextResponse.json(
        { ok: false, error: error?.message || "Could not save memory." },
        { status: 400 }
      );
    }
    return NextResponse.json({ ok: true, memory: created, deduplicated: false });
  }

  if (action === "delete_memory") {
    if (!body.memoryId || !UUID_RE.test(body.memoryId)) {
      return NextResponse.json({ ok: false, error: "Valid memoryId is required." }, { status: 400 });
    }
    const { error } = await supabase
      .from("ai_long_term_memories")
      .delete()
      .eq("id", body.memoryId)
      .eq("workspace_id", workspaceId);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ ok: false, error: "Unsupported memory action." }, { status: 400 });
}
