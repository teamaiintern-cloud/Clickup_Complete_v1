import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  resolveConfiguredBrainModel,
  runBrainStream,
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
 * True Server-Sent Events (SSE) Streaming Endpoint (`POST /api/ai/chat/stream`).
 *
 * Runs the TypeScript `@langchain/langgraph` ClickUp Brain engine directly inside
 * the Next.js Node.js runtime (100% single-shot Netlify OpenNext compatible — ZERO
 * Python subprocesses, ZERO separate microservice, ZERO HTTP loopback!).
 *
 * Streams live events (`meta`, `status`, `action`, `token`, `done`) immediately to
 * the browser as `data: {...}\n\n`.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return NextResponse.json({ error: "Sign in to use ClickUp Brain." }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    message?: string;
    model?: string;
    workspaceId?: string;
    threadId?: string;
    mode?: "chat" | "writer" | "fields" | "skill";
    skillTitle?: string;
    selectedTaskIds?: string[];
    selectedDocId?: string;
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
        .select("id, title")
        .eq("workspace_id", body.workspaceId)
        .is("archived_at", null)
        .order("updated_at", { ascending: false })
        .limit(6),
      supabase.rpc("list_workspace_profiles", { p_workspace_id: body.workspaceId }),
    ]);

    workspaceMeta.workspaceName = String(wsRow?.name ?? "Workspace");
    const dbRole = String(memberRow?.role ?? "MEMBER").toUpperCase();
    callerRole = normalizeWorkspaceRole(dbRole);
    callerRoleLabel = roleDisplayLabel(callerRole);
    workspaceMeta.userRole = callerRoleLabel.toUpperCase();
    if (profileRow?.full_name) workspaceMeta.userName = String(profileRow.full_name);

    const profileRows = Array.isArray(profiles) ? (profiles as Array<Record<string, unknown>>) : [];
    workspaceMeta.members = profileRows.map((p) => ({
      id: String(p.id ?? ""),
      name: String(p.full_name || p.email || "Member"),
      email: String(p.email ?? ""),
    }));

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
        .limit(24);
      const listRows = lists ?? [];
      workspaceMeta.lists = listRows
        .filter((l) => !l.is_personal)
        .map((l) => ({
          id: String(l.id),
          name: String(l.name ?? "List"),
          spaceName: spaceNameById.get(String(l.space_id)) ?? "Space",
        }));

      const listIds = listRows.map((l) => String(l.id));
      if (listIds.length > 0) {
        const selectedTaskIds = (body.selectedTaskIds ?? []).filter((id) => UUID_RE.test(id));
        const taskQuery = supabase
          .from("tasks")
          .select("id, task_name, status, priority, start_date, due_date, created_at, list_id")
          .in("list_id", listIds)
          .is("deleted_at", null)
          .is("archived_at", null)
          .order("created_at", { ascending: false })
          .limit(20);
        const { data: taskRows } =
          selectedTaskIds.length > 0 ? await taskQuery.in("id", selectedTaskIds) : await taskQuery;
        workspaceMeta.recentTasks = (taskRows ?? []).map((t) => ({
          id: String(t.id),
          title: String(t.task_name ?? "Untitled Task"),
          createdAt: t.created_at ? String(t.created_at) : null,
          startDate: t.start_date ? String(t.start_date).slice(0, 10) : null,
          dueDate: t.due_date ? String(t.due_date).slice(0, 10) : null,
          priority: t.priority ? String(t.priority) : null,
          status: t.status ? String(t.status) : null,
          listId: String(t.list_id),
        }));
        for (const t of taskRows ?? []) {
          const parts = [formatStatusLabel(String(t.status ?? "todo"))];
          if (t.priority) parts.push(`${formatPriorityLabel(String(t.priority))} Priority`);
          if (t.start_date) parts.push(`Start ${String(t.start_date).slice(0, 10)}`);
          if (t.due_date) parts.push(`Due ${String(t.due_date).slice(0, 10)}`);
          citations.push({
            type: "task",
            id: String(t.id),
            title: String(t.task_name ?? "Untitled Task"),
            meta: parts.join(" · "),
          });
        }
      }
    }

    for (const d of docs ?? []) {
      citations.push({
        type: "doc",
        id: String(d.id),
        title: String(d.title ?? "Untitled Doc"),
        meta: "Doc",
      });
    }
  }

  const history: BrainChatTurn[] = Array.isArray(body.history)
    ? body.history
        .filter((h) => h && typeof h.content === "string" && h.content.trim().length > 0)
        .slice(-14)
        .map((h) => ({
          role: h.role === "assistant" ? "assistant" : "user",
          content: String(h.content).slice(0, 4000),
        }))
    : [];

  const activeModel = body.model || resolveConfiguredBrainModel();
  const threadId = body.threadId && UUID_RE.test(body.threadId) ? body.threadId : "";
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

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const sendEvent = (obj: Record<string, unknown>) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
        } catch {
          closed = true;
        }
      };
      const closeStream = () => {
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // ignore already closed
          }
        }
      };

      try {
        // Emit citations & live active model immediately so the UI badge stays synced
        sendEvent({ type: "meta", citations, model: activeModel });

        for await (const event of runBrainStream(
          {
            message: message.slice(0, 4500),
            model: activeModel,
            mode: body.mode ?? "chat",
            skillTitle: body.skillTitle ?? "",
            threadId,
            history,
            workspaceContext: citations,
            workspaceMeta,
          },
          execCtx
        )) {
          sendEvent(event as unknown as Record<string, unknown>);
        }
      } catch (err) {
        sendEvent({
          type: "error",
          error: err instanceof Error ? err.message : "ClickUp Brain encountered an error.",
        });
      } finally {
        closeStream();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
