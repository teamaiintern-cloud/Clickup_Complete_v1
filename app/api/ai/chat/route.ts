import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { runPythonGeminiAgent, type BrainChatTurn, type BrainCitation } from "@/lib/ai/pythonBridge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return NextResponse.json({ error: "Sign in to use ClickUp Brain." }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    message?: string;
    model?: string;
    provider?: string;
    workspaceId?: string;
    mode?: "chat" | "writer" | "fields";
    history?: Array<{ role?: string; content?: string }>;
  };

  const message = (body.message ?? "").trim();
  if (!message) {
    return NextResponse.json({ error: "Write a message first." }, { status: 400 });
  }

  // Gather lightweight workspace RAG citations (respects RLS for the authenticated user)
  const citations: BrainCitation[] = [];
  if (body.workspaceId && UUID_RE.test(body.workspaceId)) {
    const { data: spaces } = await supabase
      .from("spaces")
      .select("id")
      .eq("workspace_id", body.workspaceId);
    const spaceIds = (spaces ?? []).map((s) => String(s.id));
    if (spaceIds.length > 0) {
      const { data: lists } = await supabase.from("lists").select("id").in("space_id", spaceIds);
      const listIds = (lists ?? []).map((l) => String(l.id));
      if (listIds.length > 0) {
        const { data: tasks } = await supabase
          .from("tasks")
          .select("id, task_name, status, priority")
          .in("list_id", listIds)
          .is("deleted_at", null)
          .order("updated_at", { ascending: false })
          .limit(10);
        for (const t of tasks ?? []) {
          citations.push({
            type: "task",
            id: String(t.id),
            title: String(t.task_name ?? "Task"),
            meta: `${String(t.status ?? "todo")}${t.priority ? ` · ${t.priority}` : ""}`,
          });
        }
      }
    }
    const { data: docs } = await supabase
      .from("docs")
      .select("id, title, is_wiki")
      .eq("workspace_id", body.workspaceId)
      .is("archived_at", null)
      .order("updated_at", { ascending: false })
      .limit(5);
    for (const d of docs ?? []) {
      citations.push({
        type: "doc",
        id: String(d.id),
        title: String(d.title ?? "Untitled Doc"),
        meta: d.is_wiki ? "Wiki" : "Doc",
      });
    }
  }

  const sanitizedHistory: BrainChatTurn[] = Array.isArray(body.history)
    ? body.history
        .filter((h) => h && typeof h.content === "string" && h.content.trim().length > 0)
        .slice(-16)
        .map((h) => ({
          role: h.role === "assistant" ? "assistant" : "user",
          content: String(h.content).slice(0, 4000),
        }))
    : [];

  const result = await runPythonGeminiAgent({
    message: message.slice(0, 4500),
    model: body.model || "gemini-flash-3.5",
    mode: body.mode || "chat",
    history: sanitizedHistory,
    workspaceContext: citations,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error || "ClickUp Brain request failed." },
      { status: result.connected ? 502 : 500 }
    );
  }

  return NextResponse.json({
    reply: result.reply,
    model: result.model,
    apiModel: result.apiModel,
    provider: "gemini",
    connected: result.connected,
    citations,
  });
}
