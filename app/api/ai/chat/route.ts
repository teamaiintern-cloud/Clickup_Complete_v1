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

  // Gather rich, strictly read-only RLS-scoped workspace context for ClickUp Brain
  const citations: BrainCitation[] = [];
  if (body.workspaceId && UUID_RE.test(body.workspaceId)) {
    const [{ data: spaces }, { data: docs }, { data: dashboards }, { data: goals }, { data: profiles }] =
      await Promise.all([
        supabase
          .from("spaces")
          .select("id, name")
          .eq("workspace_id", body.workspaceId)
          .is("deleted_at", null)
          .limit(8),
        supabase
          .from("docs")
          .select("id, title, is_wiki")
          .eq("workspace_id", body.workspaceId)
          .is("archived_at", null)
          .order("updated_at", { ascending: false })
          .limit(5),
        supabase
          .from("dashboards")
          .select("id, title")
          .eq("workspace_id", body.workspaceId)
          .order("updated_at", { ascending: false })
          .limit(4),
        supabase
          .from("goals")
          .select("id, name")
          .eq("workspace_id", body.workspaceId)
          .order("created_at", { ascending: false })
          .limit(4),
        supabase.rpc("list_workspace_profiles", { p_workspace_id: body.workspaceId }),
      ]);

    const profileMap = new Map<string, string>(
      (Array.isArray(profiles) ? profiles : []).map((p: Record<string, unknown>) => [
        String(p.id ?? ""),
        String(p.full_name || p.email || "Member"),
      ])
    );

    const spaceRows = spaces ?? [];
    const spaceNameById = new Map(spaceRows.map((s) => [String(s.id), String(s.name ?? "Space")]));
    for (const s of spaceRows.slice(0, 4)) {
      citations.push({
        type: "space",
        id: String(s.id),
        title: String(s.name ?? "Space"),
        meta: "Space",
      });
    }

    const spaceIds = spaceRows.map((s) => String(s.id));
    if (spaceIds.length > 0) {
      const { data: lists } = await supabase
        .from("lists")
        .select("id, name, space_id")
        .in("space_id", spaceIds)
        .is("deleted_at", null)
        .limit(15);
      const listRows = lists ?? [];
      const listNameById = new Map(
        listRows.map((l) => [
          String(l.id),
          `${spaceNameById.get(String(l.space_id)) ?? "Space"} / ${String(l.name ?? "List")}`,
        ])
      );
      const listIds = listRows.map((l) => String(l.id));
      if (listIds.length > 0) {
        const { data: tasks } = await supabase
          .from("tasks")
          .select("id, task_name, status, priority, start_date, due_date, list_id")
          .in("list_id", listIds)
          .is("deleted_at", null)
          .is("archived_at", null)
          .order("updated_at", { ascending: false })
          .limit(14);
        const taskRows = tasks ?? [];
        const taskIds = taskRows.map((t) => String(t.id));
        const assigneeNamesByTask = new Map<string, string[]>();
        if (taskIds.length > 0) {
          const { data: taRows } = await supabase
            .from("task_assignees")
            .select("task_id, user_id")
            .in("task_id", taskIds);
          for (const r of taRows ?? []) {
            const tid = String(r.task_id);
            const name = profileMap.get(String(r.user_id)) ?? "Member";
            const arr = assigneeNamesByTask.get(tid) ?? [];
            if (!arr.includes(name)) arr.push(name);
            assigneeNamesByTask.set(tid, arr);
          }
        }
        for (const t of taskRows) {
          const tid = String(t.id);
          const metaParts: string[] = [String(t.status ?? "todo")];
          if (t.priority) metaParts.push(`priority:${t.priority}`);
          if (t.start_date) metaParts.push(`start:${String(t.start_date).slice(0, 10)}`);
          if (t.due_date) metaParts.push(`due:${String(t.due_date).slice(0, 10)}`);
          const assignees = assigneeNamesByTask.get(tid);
          if (assignees && assignees.length > 0) metaParts.push(`assignees:${assignees.join(",")}`);
          const loc = listNameById.get(String(t.list_id));
          if (loc) metaParts.push(loc);
          citations.push({
            type: "task",
            id: tid,
            title: String(t.task_name ?? "Task"),
            meta: metaParts.join(" · "),
          });
        }
      }
    }

    for (const d of docs ?? []) {
      citations.push({
        type: "doc",
        id: String(d.id),
        title: String(d.title ?? "Untitled Doc"),
        meta: d.is_wiki ? "Wiki" : "Doc",
      });
    }
    for (const db of dashboards ?? []) {
      citations.push({
        type: "dashboard",
        id: String(db.id),
        title: String(db.title ?? "Dashboard"),
        meta: "Dashboard",
      });
    }
    for (const g of goals ?? []) {
      citations.push({
        type: "goal",
        id: String(g.id),
        title: String(g.name ?? "Goal"),
        meta: "Goal",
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
    guardReason: result.guardReason,
    citations,
  });
}
