import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  resolveConfiguredBrainModel,
  runBrainSync,
  SUPPORTED_BRAIN_MODELS,
  type BrainChatTurn,
  type BrainCitation,
  type BrainExecutionContext,
  type BrainWorkspaceMetadata,
} from "@/lib/ai/brain";
import { formatPriorityLabel, formatStatusLabel } from "@/lib/formatLabels";
import {
  normalizeWorkspaceRole,
  roleDisplayLabel,
  type WorkspaceRole,
} from "@/lib/permissions/rbac";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Expose the active configured ClickUp Brain model dynamically so the UI
 * (`app/(workspace)/[id]/ai/page.tsx` & `features/skills/SkillsHub.tsx`)
 * always displays the exact live backend Gemini model (`gemini-3.5-flash-lite`).
 */
export async function GET() {
  const activeModel = resolveConfiguredBrainModel();
  return NextResponse.json({
    ok: true,
    provider: "gemini",
    engine: "langgraph-ts",
    model: activeModel,
    models: Array.from(SUPPORTED_BRAIN_MODELS),
  });
}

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
    threadId?: string;
    mode?: "chat" | "writer" | "fields" | "skill";
    skillTitle?: string;
    selectedTaskIds?: string[];
    selectedDocId?: string;
    selectedSpaceId?: string;
    history?: Array<{ role?: string; content?: string }>;
  };

  const message = (body.message ?? "").trim();
  if (!message) {
    return NextResponse.json({ error: "Write a message first." }, { status: 400 });
  }

  const citations: BrainCitation[] = [];
  let callerRole: WorkspaceRole = "employee";
  let callerRoleLabel = "Employee";

  const workspaceMeta: BrainWorkspaceMetadata = {
    userId: userData.user.id,
    userName: String(
      userData.user.user_metadata?.full_name ||
        userData.user.user_metadata?.name ||
        userData.user.email?.split("@")[0] ||
        "You"
    ),
    userRole: "EMPLOYEE",
    members: [],
    spaces: [],
    lists: [],
    recentTasks: [],
  };

  if (body.workspaceId && UUID_RE.test(body.workspaceId)) {
    workspaceMeta.workspaceId = body.workspaceId;
    const [
      { data: wsRow },
      { data: memberRow },
      { data: profileRow },
      { data: spaces },
      { data: docs },
      { data: dashboards },
      { data: goals },
      { data: profiles },
    ] = await Promise.all([
      supabase.from("workspaces").select("id, name").eq("id", body.workspaceId).maybeSingle(),
      supabase
        .from("workspace_members")
        .select("role")
        .eq("workspace_id", body.workspaceId)
        .eq("user_id", userData.user.id)
        .maybeSingle(),
      supabase.from("profiles").select("full_name, email").eq("id", userData.user.id).maybeSingle(),
      supabase
        .from("spaces")
        .select("id, name")
        .eq("workspace_id", body.workspaceId)
        .is("deleted_at", null)
        .limit(12),
      supabase
        .from("docs")
        .select("id, title, is_wiki")
        .eq("workspace_id", body.workspaceId)
        .is("archived_at", null)
        .order("updated_at", { ascending: false })
        .limit(6),
      supabase
        .from("dashboards")
        .select("id, title")
        .eq("workspace_id", body.workspaceId)
        .order("updated_at", { ascending: false })
        .limit(5),
      supabase
        .from("goals")
        .select("id, name")
        .eq("workspace_id", body.workspaceId)
        .order("created_at", { ascending: false })
        .limit(5),
      supabase.rpc("list_workspace_profiles", { p_workspace_id: body.workspaceId }),
    ]);

    workspaceMeta.workspaceName = String(wsRow?.name ?? "Workspace");
    const dbRole = String(memberRow?.role ?? "MEMBER").toUpperCase();
    callerRole = normalizeWorkspaceRole(dbRole);
    callerRoleLabel = roleDisplayLabel(callerRole);
    workspaceMeta.userRole = callerRoleLabel.toUpperCase();
    if (profileRow?.full_name) {
      workspaceMeta.userName = String(profileRow.full_name);
    }

    const profileRows = Array.isArray(profiles) ? (profiles as Array<Record<string, unknown>>) : [];
    workspaceMeta.members = profileRows.map((p) => ({
      id: String(p.id ?? ""),
      name: String(p.full_name || p.email || "Member"),
      email: String(p.email ?? ""),
    }));

    const profileMap = new Map<string, string>(
      workspaceMeta.members.map((p) => [p.id, p.name])
    );

    const spaceRows = spaces ?? [];
    workspaceMeta.spaces = spaceRows.map((s) => ({
      id: String(s.id),
      name: String(s.name ?? "Space"),
    }));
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
        .select("id, name, space_id, is_personal")
        .in("space_id", spaceIds)
        .is("deleted_at", null)
        .limit(20);
      const listRows = (lists ?? []).filter((l) => !l.is_personal);
      workspaceMeta.lists = listRows.map((l) => ({
        id: String(l.id),
        name: String(l.name ?? "List"),
        spaceName: spaceNameById.get(String(l.space_id)) ?? "Space",
      }));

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
          .select("id, task_name, status, priority, start_date, due_date, created_at, list_id")
          .in("list_id", listIds)
          .is("deleted_at", null)
          .is("archived_at", null)
          .order("created_at", { ascending: false })
          .limit(20);
        const taskRows = tasks ?? [];
        workspaceMeta.recentTasks = taskRows.map((t) => ({
          id: String(t.id),
          title: String(t.task_name ?? "Task"),
          createdAt: t.created_at ? String(t.created_at) : null,
          startDate: t.start_date ? String(t.start_date).slice(0, 10) : null,
          dueDate: t.due_date ? String(t.due_date).slice(0, 10) : null,
          priority: t.priority ? String(t.priority) : null,
          status: t.status ? String(t.status) : null,
          listId: String(t.list_id),
        }));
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
          if (
            Array.isArray(body.selectedTaskIds) &&
            body.selectedTaskIds.length > 0 &&
            !body.selectedTaskIds.includes(tid)
          ) {
            continue;
          }
          const metaParts: string[] = [formatStatusLabel(String(t.status ?? "todo"))];
          if (t.priority) metaParts.push(`${formatPriorityLabel(String(t.priority))} Priority`);
          if (t.start_date) metaParts.push(`Start ${String(t.start_date).slice(0, 10)}`);
          if (t.due_date) metaParts.push(`Due ${String(t.due_date).slice(0, 10)}`);
          const assignees = assigneeNamesByTask.get(tid);
          if (assignees && assignees.length > 0) metaParts.push(`Assignees: ${assignees.join(", ")}`);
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

  const execCtx: BrainExecutionContext | null =
    body.workspaceId && UUID_RE.test(body.workspaceId)
      ? {
          supabase,
          workspaceId: body.workspaceId,
          userId: userData.user.id,
          role: callerRole,
          roleLabel: callerRoleLabel,
        }
      : null;

  try {
    const result = await runBrainSync(
      {
        message: message.slice(0, 4500),
        model: body.model || resolveConfiguredBrainModel(),
        mode: body.mode || "chat",
        skillTitle: body.skillTitle || "",
        threadId: body.threadId && UUID_RE.test(body.threadId) ? body.threadId : "",
        history: sanitizedHistory,
        workspaceContext: citations,
        workspaceMeta,
      },
      execCtx
    );

    return NextResponse.json({
      reply: result.reply,
      answer: result.reply,
      provider: "gemini",
      model: result.model,
      apiModel: result.apiModel,
      connected: result.connected,
      sample: !result.connected,
      threadId: result.threadId || body.threadId || "",
      agentUsed: result.agentUsed || "Brain Assistant",
      actionCards: result.actionCards ?? [],
      memoriesSaved: result.memoriesSaved ?? [],
      guardReason: result.guardReason,
      citations,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ClickUp Brain encountered an error." },
      { status: 502 }
    );
  }
}
