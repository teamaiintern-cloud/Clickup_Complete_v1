/**
 * Direct In-Process ClickUp Task Tools (`lib/ai/brain/tools/taskTools.ts`)
 * ========================================================================
 *
 * Executes ClickUp Task CRUD directly through the authenticated caller's
 * Supabase server client + `lib/permissions/rbac.ts` (ZERO HTTP loopback!):
 *   - `createTaskTool`         -> Creates task with Start/Due dates (`dateInputToIso`), priority, estimate, assignees & notifications
 *   - `updateTaskTool`         -> Surgical column-only patch + strict DB read-back verification (NEVER fakes success on 0 rows!)
 *   - `addSubtasksOrChecklist` -> Attaches subtasks or checklist items to an existing task
 *   - `addTaskCommentTool`     -> Posts a real comment onto an existing task
 *   - `deleteTaskTool`         -> Soft-deletes a task (strictly enforces Owner/Admin or task creator RBAC)
 *   - `searchTasksTool`        -> Searches active non-deleted tasks inside the workspace
 */

import { dateInputToIso, formatMinutesLabel, isoToDateInput } from "@/lib/dateHelpers";
import { formatPriorityLabel, formatStatusLabel } from "@/lib/formatLabels";
import { hasWorkspacePermission } from "@/lib/permissions/rbac";
import { UUID_RE } from "@/lib/ai/toolAuth";
import { parseDurationMinutes, parseNaturalDateIso } from "../dateParser";
import type { BrainExecutionContext } from "../types";

export type TaskToolResult = {
  ok: boolean;
  code?: string;
  status?: number;
  error?: string;
  deleted?: boolean;
  task?: {
    id: string;
    title: string;
    status: string;
    priority: string;
    startDate: string | null;
    dueDate: string | null;
    timeEstimate: string | null;
    timeEstimateMinutes?: number | null;
    listId?: string;
    listName?: string;
    spaceName?: string;
    assignees?: string[];
    subtasks?: string[];
    subtasksAdded?: string[];
    checklistItemsAdded?: string[];
    comment?: string;
    href: string;
    ganttHref?: string;
    taskHref?: string;
  };
  tasks?: Array<{
    id: string;
    title: string;
    status: string;
    priority: string;
    startDate: string | null;
    dueDate: string | null;
    timeEstimate: string | null;
    listName: string;
    href: string;
  }>;
};

type TaskRow = {
  id: string;
  task_name: string;
  status: string;
  priority: string | null;
  start_date: string | null;
  due_date: string | null;
  time_estimate_minutes: number | null;
  list_id: string;
  creator_id: string | null;
};

function normalizeStatusDb(input?: string | null): "todo" | "in_progress" | "completed" {
  const s = String(input ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (s === "in_progress" || s === "progress" || s === "working" || s === "active") return "in_progress";
  if (s === "completed" || s === "complete" || s === "done" || s === "closed") return "completed";
  return "todo";
}

function normalizePriorityDb(input?: string | null): "urgent" | "high" | "normal" | "low" {
  const p = String(input ?? "").trim().toLowerCase();
  if (p === "urgent" || p === "critical" || p === "p1") return "urgent";
  if (p === "high" || p === "p2") return "high";
  if (p === "low" || p === "p4") return "low";
  return "normal";
}

/** Resolve canonical midday-UTC ISO string from either `YYYY-MM-DD`, ISO timestamp, or natural language. */
function toCanonicalDateIso(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return dateInputToIso(trimmed);
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) return dateInputToIso(trimmed.slice(0, 10));
  return parseNaturalDateIso(trimmed);
}

async function resolveWorkspaceList(
  ctx: BrainExecutionContext,
  opts: { listId?: string; listName?: string; spaceName?: string }
): Promise<{ id: string; name: string; spaceId: string; spaceName: string } | null> {
  const supabase = ctx.supabase;
  if (!supabase) return null;

  const { data: spaces } = await supabase
    .from("spaces")
    .select("id, name")
    .eq("workspace_id", ctx.workspaceId)
    .is("deleted_at", null)
    .is("archived_at", null)
    .order("position", { ascending: true });
  const spaceRows = spaces ?? [];
  if (spaceRows.length === 0) return null;

  const spaceNameMap = new Map(spaceRows.map((s) => [String(s.id), String(s.name ?? "Space")]));
  const spaceIds = spaceRows.map((s) => String(s.id));

  const { data: lists } = await supabase
    .from("lists")
    .select("id, name, space_id, is_personal")
    .in("space_id", spaceIds)
    .is("deleted_at", null)
    .is("archived_at", null)
    .order("position", { ascending: true });
  const nonPersonal = (lists ?? []).filter((l) => !l.is_personal);
  if (nonPersonal.length === 0) return null;

  const toResult = (l: (typeof nonPersonal)[number]) => ({
    id: String(l.id),
    name: String(l.name ?? "List"),
    spaceId: String(l.space_id),
    spaceName: spaceNameMap.get(String(l.space_id)) ?? "Space",
  });

  if (opts.listId && UUID_RE.test(opts.listId)) {
    const exact = nonPersonal.find((l) => String(l.id) === opts.listId);
    if (exact) return toResult(exact);
  }
  if (opts.listName) {
    const needle = opts.listName.trim().toLowerCase();
    const match = nonPersonal.find((l) => String(l.name ?? "").toLowerCase().includes(needle));
    if (match) return toResult(match);
  }
  if (opts.spaceName) {
    const needle = opts.spaceName.trim().toLowerCase();
    const matchSpace = spaceRows.find((s) => String(s.name ?? "").toLowerCase().includes(needle));
    if (matchSpace) {
      const inSpace = nonPersonal.find((l) => String(l.space_id) === String(matchSpace.id));
      if (inSpace) return toResult(inSpace);
    }
  }
  return toResult(nonPersonal[0]);
}

async function resolveListLocation(
  ctx: BrainExecutionContext,
  listId: string
): Promise<{ listName: string; spaceName: string }> {
  if (!ctx.supabase || !UUID_RE.test(listId)) return { listName: "List", spaceName: "Space" };
  const { data: listRow } = await ctx.supabase
    .from("lists")
    .select("name, space_id")
    .eq("id", listId)
    .maybeSingle();
  if (!listRow) return { listName: "List", spaceName: "Space" };
  const { data: spaceRow } = listRow.space_id
    ? await ctx.supabase.from("spaces").select("name").eq("id", listRow.space_id).maybeSingle()
    : { data: null };
  return {
    listName: String(listRow.name ?? "List"),
    spaceName: String(spaceRow?.name ?? "Space"),
  };
}

async function resolveMemberIds(
  ctx: BrainExecutionContext,
  namesOrEmails: string[]
): Promise<Array<{ id: string; name: string }>> {
  if (!ctx.supabase || namesOrEmails.length === 0) return [];
  const { data: profiles } = await ctx.supabase.rpc("list_workspace_profiles", {
    p_workspace_id: ctx.workspaceId,
  });
  const rows = Array.isArray(profiles) ? (profiles as Array<Record<string, unknown>>) : [];
  const matched: Array<{ id: string; name: string }> = [];
  const seen = new Set<string>();

  for (const raw of namesOrEmails) {
    const needle = String(raw ?? "").trim().toLowerCase();
    if (!needle) continue;
    if (needle === "me" || needle === "myself") {
      const self = rows.find((p) => String(p.id) === ctx.userId);
      if (!seen.has(ctx.userId)) {
        seen.add(ctx.userId);
        matched.push({ id: ctx.userId, name: String(self?.full_name || self?.email || "You") });
      }
      continue;
    }
    const hit = rows.find(
      (p) =>
        String(p.id) === raw ||
        String(p.full_name ?? "").toLowerCase().includes(needle) ||
        String(p.email ?? "").toLowerCase().includes(needle)
    );
    if (hit && !seen.has(String(hit.id))) {
      seen.add(String(hit.id));
      matched.push({ id: String(hit.id), name: String(hit.full_name || hit.email || "Member") });
    }
  }
  return matched;
}

async function resolveTargetTask(
  ctx: BrainExecutionContext,
  opts: { taskId?: string | null; query?: string; preferMostRecentlyCreated?: boolean }
): Promise<TaskRow | null> {
  const supabase = ctx.supabase;
  if (!supabase) return null;

  // Scope strictly to accessible non-deleted lists inside the active workspace
  const { data: spaces } = await supabase
    .from("spaces")
    .select("id")
    .eq("workspace_id", ctx.workspaceId)
    .is("deleted_at", null);
  const spaceIds = (spaces ?? []).map((s) => String(s.id));
  if (spaceIds.length === 0) return null;

  const { data: lists } = await supabase
    .from("lists")
    .select("id")
    .in("space_id", spaceIds)
    .is("deleted_at", null);
  const listIds = (lists ?? []).map((l) => String(l.id));
  if (listIds.length === 0) return null;

  if (opts.taskId && UUID_RE.test(opts.taskId)) {
    const { data } = await supabase
      .from("tasks")
      .select("id, task_name, status, priority, start_date, due_date, time_estimate_minutes, list_id, creator_id")
      .eq("id", opts.taskId)
      .in("list_id", listIds)
      .is("deleted_at", null)
      .is("archived_at", null)
      .maybeSingle();
    if (data) return data as TaskRow;
  }

  const orderCol = opts.preferMostRecentlyCreated ? "created_at" : "updated_at";
  const cleanNeedle = String(opts.query ?? "").trim();

  if (cleanNeedle && !opts.preferMostRecentlyCreated) {
    const { data: exactSub } = await supabase
      .from("tasks")
      .select("id, task_name, status, priority, start_date, due_date, time_estimate_minutes, list_id, creator_id")
      .in("list_id", listIds)
      .is("deleted_at", null)
      .is("archived_at", null)
      .ilike("task_name", `%${cleanNeedle}%`)
      .order("updated_at", { ascending: false })
      .limit(5);
    if (exactSub && exactSub.length > 0) return exactSub[0] as TaskRow;

    const { data: recent } = await supabase
      .from("tasks")
      .select("id, task_name, status, priority, start_date, due_date, time_estimate_minutes, list_id, creator_id")
      .in("list_id", listIds)
      .is("deleted_at", null)
      .is("archived_at", null)
      .order("updated_at", { ascending: false })
      .limit(20);
    const ignore = new Set([
      "the", "previous", "above", "last", "task", "for", "my",
      "recent", "recently", "made", "created", "latest",
    ]);
    const tokens = cleanNeedle
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2 && !ignore.has(t));
    if (recent && recent.length > 0 && tokens.length > 0) {
      const scored = recent
        .map((row) => ({
          row: row as TaskRow,
          hits: tokens.filter((t) => String(row.task_name ?? "").toLowerCase().includes(t)).length,
        }))
        .filter((item) => item.hits > 0)
        .sort((a, b) => b.hits - a.hits);
      if (scored.length > 0) return scored[0].row;
    }
    return null;
  }

  const { data: found } = await supabase
    .from("tasks")
    .select("id, task_name, status, priority, start_date, due_date, time_estimate_minutes, list_id, creator_id")
    .in("list_id", listIds)
    .is("deleted_at", null)
    .is("archived_at", null)
    .order(orderCol, { ascending: false })
    .limit(1);
  return found && found.length > 0 ? (found[0] as TaskRow) : null;
}

export async function createTaskTool(
  ctx: BrainExecutionContext,
  input: {
    title: string;
    description?: string;
    priority?: string | null;
    status?: string | null;
    startDate?: string | null;
    dueDate?: string | null;
    estimate?: string | null;
    timeEstimateMinutes?: number | null;
    assignees?: string[];
    listName?: string | null;
    spaceName?: string | null;
    subtasks?: string[];
  }
): Promise<TaskToolResult> {
  if (!ctx.supabase) return { ok: false, error: "Supabase client unavailable." };
  if (!hasWorkspacePermission(ctx.role, "tasks.create")) {
    return { ok: false, code: "FORBIDDEN_RBAC", status: 403, error: "You do not have permission to create tasks." };
  }

  const title = input.title.trim();
  if (!title) return { ok: false, error: "Task title is required." };

  const targetList = await resolveWorkspaceList(ctx, {
    listName: input.listName ?? undefined,
    spaceName: input.spaceName ?? undefined,
  });
  if (!targetList) return { ok: false, error: "No accessible List was found in this workspace." };

  const startIso = toCanonicalDateIso(input.startDate);
  const dueIso = toCanonicalDateIso(input.dueDate);
  const estMinutes =
    typeof input.timeEstimateMinutes === "number" && input.timeEstimateMinutes > 0
      ? Math.round(input.timeEstimateMinutes)
      : parseDurationMinutes(input.estimate);

  const { data: inserted, error } = await ctx.supabase
    .from("tasks")
    .insert({
      list_id: targetList.id,
      creator_id: ctx.userId,
      task_name: title.slice(0, 200),
      details: String(input.description ?? "").slice(0, 4000),
      status: normalizeStatusDb(input.status),
      priority: normalizePriorityDb(input.priority),
      start_date: startIso,
      due_date: dueIso,
      time_estimate_minutes: estMinutes,
    })
    .select("id, task_name, status, priority, start_date, due_date, time_estimate_minutes, list_id")
    .single();

  if (error || !inserted) {
    return { ok: false, error: error?.message || "Could not create task." };
  }

  const taskId = String(inserted.id);
  const resolvedAssignees = await resolveMemberIds(ctx, input.assignees ?? []);
  for (const member of resolvedAssignees) {
    await ctx.supabase
      .from("task_assignees")
      .upsert({ task_id: taskId, user_id: member.id }, { onConflict: "task_id,user_id", ignoreDuplicates: true });
    if (member.id !== ctx.userId) {
      await ctx.supabase.rpc("notify_workspace_member", {
        p_workspace_id: ctx.workspaceId,
        p_recipient_id: member.id,
        p_kind: "task_assigned",
        p_title: `Assigned to "${title.slice(0, 120)}"`,
        p_body: "You have been assigned a task created by ClickUp Brain.",
        p_href: `/${ctx.workspaceId}/my-tasks`,
        p_metadata: { task_id: taskId, list_id: targetList.id },
      });
    }
  }

  const createdSubtasks: string[] = [];
  for (let i = 0; i < Math.min((input.subtasks ?? []).length, 10); i += 1) {
    const subName = String(input.subtasks?.[i] ?? "").trim();
    if (!subName) continue;
    const { error: subErr } = await ctx.supabase.from("subtasks").insert({
      task_id: taskId,
      name: subName.slice(0, 180),
      status: "todo",
      position: i,
    });
    if (!subErr) createdSubtasks.push(subName);
  }

  const finalStart = isoToDateInput(inserted.start_date as string | null) || null;
  const finalDue = isoToDateInput(inserted.due_date as string | null) || null;

  return {
    ok: true,
    task: {
      id: taskId,
      title: String(inserted.task_name),
      status: formatStatusLabel(String(inserted.status)),
      priority: inserted.priority ? formatPriorityLabel(String(inserted.priority)) : "Normal",
      startDate: finalStart,
      dueDate: finalDue,
      timeEstimate: estMinutes ? formatMinutesLabel(estMinutes) : null,
      timeEstimateMinutes: estMinutes,
      listId: targetList.id,
      listName: targetList.name,
      spaceName: targetList.spaceName,
      assignees: resolvedAssignees.map((m) => m.name),
      subtasks: createdSubtasks,
      href: `/${ctx.workspaceId}/l/${targetList.id}`,
      ganttHref: `/${ctx.workspaceId}/l/${targetList.id}?view=gantt`,
      taskHref: `/t/${taskId}`,
    },
  };
}

export async function updateTaskTool(
  ctx: BrainExecutionContext,
  input: {
    taskId?: string | null;
    query?: string;
    preferMostRecentlyCreated?: boolean;
    newTitle?: string | null;
    status?: string | null;
    priority?: string | null;
    startDate?: string | null;
    dueDate?: string | null;
    estimate?: string | null;
    timeEstimateMinutes?: number | null;
    description?: string | null;
    listName?: string | null;
    assignees?: string[];
    subtasks?: string[];
    comment?: string | null;
  }
): Promise<TaskToolResult> {
  if (!ctx.supabase) return { ok: false, error: "Supabase client unavailable." };
  if (!hasWorkspacePermission(ctx.role, "tasks.edit")) {
    return { ok: false, code: "FORBIDDEN_RBAC", status: 403, error: "You do not have permission to edit tasks." };
  }

  const target = await resolveTargetTask(ctx, {
    taskId: input.taskId,
    query: input.query,
    preferMostRecentlyCreated: input.preferMostRecentlyCreated,
  });
  if (!target) {
    return { ok: false, status: 404, error: "Could not find a matching active task to update." };
  }

  // Surgical column-only patch: ONLY patch explicitly provided valid fields so updating
  // due_date NEVER overwrites an existing start_date (and vice-versa)!
  const patch: Record<string, unknown> = {};
  if (input.newTitle && input.newTitle.trim()) patch.task_name = input.newTitle.trim().slice(0, 200);
  if (input.status) patch.status = normalizeStatusDb(input.status);
  if (input.priority) patch.priority = normalizePriorityDb(input.priority);

  const canonicalStart = toCanonicalDateIso(input.startDate);
  const canonicalDue = toCanonicalDateIso(input.dueDate);
  if (canonicalStart) patch.start_date = canonicalStart;
  if (canonicalDue) patch.due_date = canonicalDue;

  const estMin =
    typeof input.timeEstimateMinutes === "number" && input.timeEstimateMinutes >= 0
      ? Math.round(input.timeEstimateMinutes)
      : parseDurationMinutes(input.estimate);
  if (estMin !== null && estMin !== undefined) patch.time_estimate_minutes = estMin;
  if (input.description && input.description.trim()) patch.details = input.description.trim().slice(0, 4000);

  if (input.listName) {
    const moved = await resolveWorkspaceList(ctx, { listName: input.listName });
    if (moved) patch.list_id = moved.id;
  }

  const hasSideEffects =
    (input.assignees?.length ?? 0) > 0 ||
    (input.subtasks?.length ?? 0) > 0 ||
    Boolean(input.comment?.trim());

  if (Object.keys(patch).length === 0 && !hasSideEffects) {
    return {
      ok: false,
      code: "NO_CHANGES",
      status: 400,
      error: "No valid task fields were parsed to update. Please specify the exact change (for example, '18 December' or 'Urgent priority').",
    };
  }

  let updatedRow: TaskRow = target;
  if (Object.keys(patch).length > 0) {
    const { data, error } = await ctx.supabase
      .from("tasks")
      .update(patch)
      .eq("id", target.id)
      .select("id, task_name, status, priority, start_date, due_date, time_estimate_minutes, list_id, creator_id")
      .single();
    if (error || !data) {
      return {
        ok: false,
        status: 400,
        error: error?.message || "Task update matched 0 rows or was blocked by workspace permissions.",
      };
    }
    updatedRow = data as TaskRow;

    // Strict DB read-back verification: ensure dates actually persisted!
    if (canonicalStart && isoToDateInput(updatedRow.start_date) !== isoToDateInput(canonicalStart)) {
      return { ok: false, error: "Start Date write could not be confirmed in the database." };
    }
    if (canonicalDue && isoToDateInput(updatedRow.due_date) !== isoToDateInput(canonicalDue)) {
      return { ok: false, error: "Due Date write could not be confirmed in the database." };
    }
  }

  const resolvedAssignees = await resolveMemberIds(ctx, input.assignees ?? []);
  for (const member of resolvedAssignees) {
    await ctx.supabase
      .from("task_assignees")
      .upsert({ task_id: target.id, user_id: member.id }, { onConflict: "task_id,user_id", ignoreDuplicates: true });
    if (member.id !== ctx.userId) {
      await ctx.supabase.rpc("notify_workspace_member", {
        p_workspace_id: ctx.workspaceId,
        p_recipient_id: member.id,
        p_kind: "task_assigned",
        p_title: `Assigned to "${updatedRow.task_name}"`,
        p_body: "You have been assigned a task via ClickUp Brain.",
        p_href: `/${ctx.workspaceId}/my-tasks`,
        p_metadata: { task_id: target.id },
      });
    }
  }

  const loc = await resolveListLocation(ctx, updatedRow.list_id);
  const est =
    typeof updatedRow.time_estimate_minutes === "number" && updatedRow.time_estimate_minutes > 0
      ? formatMinutesLabel(updatedRow.time_estimate_minutes)
      : null;

  return {
    ok: true,
    task: {
      id: target.id,
      title: String(updatedRow.task_name),
      status: formatStatusLabel(String(updatedRow.status)),
      priority: updatedRow.priority ? formatPriorityLabel(String(updatedRow.priority)) : "Normal",
      startDate: isoToDateInput(updatedRow.start_date) || null,
      dueDate: isoToDateInput(updatedRow.due_date) || null,
      timeEstimate: est,
      timeEstimateMinutes: updatedRow.time_estimate_minutes,
      listId: updatedRow.list_id,
      listName: loc.listName,
      spaceName: loc.spaceName,
      assignees: resolvedAssignees.map((m) => m.name),
      href: `/${ctx.workspaceId}/l/${updatedRow.list_id}`,
      ganttHref: `/${ctx.workspaceId}/l/${updatedRow.list_id}?view=gantt`,
      taskHref: `/t/${target.id}`,
    },
  };
}

export async function addSubtasksOrChecklistTool(
  ctx: BrainExecutionContext,
  input: {
    taskId?: string | null;
    query?: string;
    subtasks?: string[];
    checklistName?: string | null;
    checklistItems?: string[];
  }
): Promise<TaskToolResult> {
  if (!ctx.supabase) return { ok: false, error: "Supabase client unavailable." };
  if (!hasWorkspacePermission(ctx.role, "tasks.edit")) {
    return { ok: false, code: "FORBIDDEN_RBAC", status: 403, error: "Permission denied." };
  }
  const target = await resolveTargetTask(ctx, { taskId: input.taskId, query: input.query });
  if (!target) return { ok: false, status: 404, error: "Could not find a matching task." };

  const addedSubtasks: string[] = [];
  const addedChecklistItems: string[] = [];

  if (input.subtasks && input.subtasks.length > 0) {
    const { count } = await ctx.supabase
      .from("subtasks")
      .select("id", { count: "exact", head: true })
      .eq("task_id", target.id);
    const base = count ?? 0;
    for (let i = 0; i < Math.min(input.subtasks.length, 12); i += 1) {
      const name = String(input.subtasks[i] ?? "").trim();
      if (!name) continue;
      const { error } = await ctx.supabase.from("subtasks").insert({
        task_id: target.id,
        name: name.slice(0, 180),
        status: "todo",
        position: base + i,
      });
      if (!error) addedSubtasks.push(name);
    }
  }

  if (input.checklistItems && input.checklistItems.length > 0) {
    const { data: cl } = await ctx.supabase
      .from("checklists")
      .insert({ task_id: target.id, name: (input.checklistName || "Checklist").slice(0, 120) })
      .select("id")
      .single();
    if (cl?.id) {
      for (let i = 0; i < Math.min(input.checklistItems.length, 15); i += 1) {
        const content = String(input.checklistItems[i] ?? "").trim();
        if (!content) continue;
        const { error } = await ctx.supabase.from("checklist_items").insert({
          checklist_id: cl.id,
          content: content.slice(0, 240),
          is_resolved: false,
          position: i,
        });
        if (!error) addedChecklistItems.push(content);
      }
    }
  }

  return {
    ok: true,
    task: {
      id: target.id,
      title: target.task_name,
      status: formatStatusLabel(target.status),
      priority: target.priority ? formatPriorityLabel(target.priority) : "Normal",
      startDate: isoToDateInput(target.start_date) || null,
      dueDate: isoToDateInput(target.due_date) || null,
      timeEstimate: target.time_estimate_minutes ? formatMinutesLabel(target.time_estimate_minutes) : null,
      subtasksAdded: addedSubtasks,
      checklistItemsAdded: addedChecklistItems,
      href: `/${ctx.workspaceId}/l/${target.list_id}`,
      taskHref: `/t/${target.id}`,
    },
  };
}

export async function addTaskCommentTool(
  ctx: BrainExecutionContext,
  input: { taskId?: string | null; query?: string; comment: string }
): Promise<TaskToolResult> {
  if (!ctx.supabase) return { ok: false, error: "Supabase client unavailable." };
  const target = await resolveTargetTask(ctx, { taskId: input.taskId, query: input.query });
  if (!target) return { ok: false, status: 404, error: "Could not find a matching task." };
  const text = input.comment.trim().slice(0, 4000);
  if (!text) return { ok: false, error: "Comment text is required." };

  const { error } = await ctx.supabase.from("task_comments").insert({
    task_id: target.id,
    author_id: ctx.userId,
    body_text: text,
    body_html: `<p>${text.replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>`,
  });
  if (error) return { ok: false, error: error.message };

  return {
    ok: true,
    task: {
      id: target.id,
      title: target.task_name,
      status: formatStatusLabel(target.status),
      priority: target.priority ? formatPriorityLabel(target.priority) : "Normal",
      startDate: isoToDateInput(target.start_date) || null,
      dueDate: isoToDateInput(target.due_date) || null,
      timeEstimate: null,
      comment: text,
      href: `/${ctx.workspaceId}/l/${target.list_id}`,
      taskHref: `/t/${target.id}`,
    },
  };
}

export async function deleteTaskTool(
  ctx: BrainExecutionContext,
  input: { taskId?: string | null; query?: string }
): Promise<TaskToolResult> {
  if (!ctx.supabase) return { ok: false, error: "Supabase client unavailable." };
  const target = await resolveTargetTask(ctx, { taskId: input.taskId, query: input.query });
  if (!target) return { ok: false, status: 404, error: "Could not find a matching task to delete." };

  const isAdminOrOwner = hasWorkspacePermission(ctx.role, "tasks.bulk_delete");
  const isCreator = target.creator_id === ctx.userId;
  if (!isAdminOrOwner && !isCreator) {
    return {
      ok: false,
      code: "FORBIDDEN_RBAC",
      status: 403,
      error: "Deleting tasks created by other teammates requires Workspace Owner or Admin permissions.",
    };
  }

  const { error } = await ctx.supabase
    .from("tasks")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", target.id);
  if (error) return { ok: false, error: error.message };

  return {
    ok: true,
    deleted: true,
    task: {
      id: target.id,
      title: target.task_name,
      status: "Deleted",
      priority: target.priority ? formatPriorityLabel(target.priority) : "Normal",
      startDate: null,
      dueDate: null,
      timeEstimate: null,
      href: `/${ctx.workspaceId}/trash`,
    },
  };
}

export async function searchTasksTool(
  ctx: BrainExecutionContext,
  input: { query?: string; status?: string | null; priority?: string | null }
): Promise<TaskToolResult> {
  if (!ctx.supabase) return { ok: false, error: "Supabase client unavailable." };
  const { data: spaces } = await ctx.supabase
    .from("spaces")
    .select("id")
    .eq("workspace_id", ctx.workspaceId)
    .is("deleted_at", null);
  const spaceIds = (spaces ?? []).map((s) => String(s.id));
  if (spaceIds.length === 0) return { ok: true, tasks: [] };

  const { data: lists } = await ctx.supabase
    .from("lists")
    .select("id, name")
    .in("space_id", spaceIds)
    .is("deleted_at", null);
  const listMap = new Map((lists ?? []).map((l) => [String(l.id), String(l.name ?? "List")]));
  const listIds = Array.from(listMap.keys());
  if (listIds.length === 0) return { ok: true, tasks: [] };

  let q = ctx.supabase
    .from("tasks")
    .select("id, task_name, status, priority, start_date, due_date, time_estimate_minutes, list_id")
    .in("list_id", listIds)
    .is("deleted_at", null)
    .is("archived_at", null)
    .order("updated_at", { ascending: false })
    .limit(25);

  if (input.query?.trim()) q = q.ilike("task_name", `%${input.query.trim()}%`);
  if (input.status) q = q.eq("status", normalizeStatusDb(input.status));
  if (input.priority) q = q.eq("priority", normalizePriorityDb(input.priority));

  const { data: rows, error } = await q;
  if (error) return { ok: false, error: error.message };

  return {
    ok: true,
    tasks: (rows ?? []).map((r) => ({
      id: String(r.id),
      title: String(r.task_name ?? "Task"),
      status: formatStatusLabel(String(r.status ?? "todo")),
      priority: r.priority ? formatPriorityLabel(String(r.priority)) : "Normal",
      startDate: isoToDateInput(r.start_date as string | null) || null,
      dueDate: isoToDateInput(r.due_date as string | null) || null,
      timeEstimate:
        typeof r.time_estimate_minutes === "number" && r.time_estimate_minutes > 0
          ? formatMinutesLabel(r.time_estimate_minutes)
          : null,
      listName: listMap.get(String(r.list_id)) ?? "List",
      href: `/${ctx.workspaceId}/l/${String(r.list_id)}`,
    })),
  };
}
