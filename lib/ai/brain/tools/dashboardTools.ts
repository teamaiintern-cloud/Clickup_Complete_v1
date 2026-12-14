/**
 * Direct In-Process ClickUp Dashboard Tools (`lib/ai/brain/tools/dashboardTools.ts`)
 * ==================================================================================
 *
 * Creates and updates real 12-column analytical ClickUp Dashboards directly in
 * Supabase (`dashboards` + `dashboard_widgets`) with non-overlapping row placement
 * and strict Owner/Admin/Creator RBAC on deletion.
 */

import { hasWorkspacePermission } from "@/lib/permissions/rbac";
import { UUID_RE } from "@/lib/ai/toolAuth";
import type { BrainExecutionContext } from "../types";

export type DashboardWidgetSpec = {
  kind: string;
  title: string;
  w?: number;
  h?: number;
  x?: number;
  y?: number;
};

export type DashboardToolResult = {
  ok: boolean;
  code?: string;
  status?: number;
  error?: string;
  deleted?: boolean;
  removedWidget?: string;
  dashboard?: {
    id: string;
    title: string;
    widgetCount?: number;
    widgets?: Array<{ id: string; kind: string; title: string }>;
    href: string;
  };
};

const ALLOWED_WIDGET_KINDS = new Set([
  "bar", "line", "pie", "calculation", "task_list", "assignee", "priority", "status",
  "tag", "burndown", "velocity", "tracked_time", "pie_status", "pie_priority",
  "line_created", "area_cumulative", "battery", "calc_completed", "calc_overdue",
  "calc_billable", "sprint_velocity", "sprint_burndown", "sprint_burnup",
  "time_reporting", "workload", "recent_activity", "markdown",
]);

/** Choose a curated 12-column widget set based on dashboard focus. */
export function selectDashboardWidgets(focus: string): DashboardWidgetSpec[] {
  const lower = (focus || "").toLowerCase();
  if (/(sprint|velocity|burndown|agile|scrum)/.test(lower)) {
    return [
      { kind: "calc_completed", title: "Completed Tasks", w: 4, h: 3 },
      { kind: "calc_overdue", title: "Overdue Tasks", w: 4, h: 3 },
      { kind: "battery", title: "Sprint Progress", w: 4, h: 3 },
      { kind: "sprint_velocity", title: "Sprint Velocity", w: 6, h: 5 },
      { kind: "sprint_burndown", title: "Sprint Burndown", w: 6, h: 5 },
      { kind: "task_list", title: "Sprint Backlog Tasks", w: 12, h: 5 },
    ];
  }
  if (/(workload|team|capacity|time)/.test(lower)) {
    return [
      { kind: "calc_completed", title: "Completed Tasks", w: 4, h: 3 },
      { kind: "calc_overdue", title: "Overdue Tasks", w: 4, h: 3 },
      { kind: "calc_billable", title: "Tracked Hours", w: 4, h: 3 },
      { kind: "workload", title: "Team Workload", w: 6, h: 5 },
      { kind: "pie_status", title: "Tasks by Status", w: 6, h: 5 },
      { kind: "task_list", title: "Assigned Work", w: 12, h: 5 },
    ];
  }
  return [
    { kind: "calc_completed", title: "Completed Tasks", w: 4, h: 3 },
    { kind: "calc_overdue", title: "Overdue Tasks", w: 4, h: 3 },
    { kind: "battery", title: "Completion Progress", w: 4, h: 3 },
    { kind: "pie_status", title: "Tasks by Status", w: 6, h: 5 },
    { kind: "pie_priority", title: "Tasks by Priority", w: 6, h: 5 },
    { kind: "task_list", title: "Active Workspace Tasks", w: 12, h: 5 },
  ];
}

/** Pick a single targeted widget spec from a follow-up prompt ("Add a Priority Breakdown chart widget"). */
export function pickSingleWidgetSpec(prompt: string): DashboardWidgetSpec[] {
  const lower = (prompt || "").toLowerCase();
  if (lower.includes("priority")) return [{ kind: "pie_priority", title: "Priority Breakdown", w: 6, h: 5 }];
  if (lower.includes("burndown")) return [{ kind: "sprint_burndown", title: "Sprint Burndown", w: 6, h: 5 }];
  if (lower.includes("velocity")) return [{ kind: "sprint_velocity", title: "Sprint Velocity", w: 6, h: 5 }];
  if (lower.includes("workload") || lower.includes("capacity")) return [{ kind: "workload", title: "Team Workload", w: 6, h: 5 }];
  if (lower.includes("overdue")) return [{ kind: "calc_overdue", title: "Overdue Tasks", w: 4, h: 3 }];
  if (lower.includes("completed") || lower.includes("progress")) return [{ kind: "battery", title: "Completion Progress", w: 4, h: 3 }];
  if (lower.includes("task list") || lower.includes("tasks")) return [{ kind: "task_list", title: "Active Tasks", w: 12, h: 5 }];
  return [{ kind: "pie_status", title: "Tasks by Status", w: 6, h: 5 }];
}

async function resolveDashboard(
  ctx: BrainExecutionContext,
  opts: { dashboardId?: string | null; title?: string | null; ignoreTitle?: boolean }
) {
  if (!ctx.supabase) return null;
  if (opts.dashboardId && UUID_RE.test(opts.dashboardId)) {
    const { data } = await ctx.supabase
      .from("dashboards")
      .select("id, title, created_by")
      .eq("id", opts.dashboardId)
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle();
    if (data) return data;
  }
  let q = ctx.supabase
    .from("dashboards")
    .select("id, title, created_by")
    .eq("workspace_id", ctx.workspaceId)
    .order("updated_at", { ascending: false })
    .limit(1);
  if (opts.title && !opts.ignoreTitle) q = q.ilike("title", `%${opts.title.trim()}%`);
  const { data: rows } = await q;
  return rows?.[0] ?? null;
}

export async function createOrAddWidgetsDashboardTool(
  ctx: BrainExecutionContext,
  input: {
    action: "create_dashboard" | "add_widgets";
    dashboardId?: string | null;
    title?: string | null;
    widgets: DashboardWidgetSpec[];
  }
): Promise<DashboardToolResult> {
  if (!ctx.supabase) return { ok: false, error: "Supabase client unavailable." };
  if (!hasWorkspacePermission(ctx.role, "docs_whiteboards.collaborate")) {
    return { ok: false, code: "FORBIDDEN_RBAC", status: 403, error: "Permission denied." };
  }

  let dashboardId = "";
  let dashboardTitle = String(input.title || "Executive Project Dashboard").trim().slice(0, 150);
  let startY = 0;
  let basePosition = 0;

  if (input.action === "add_widgets") {
    const existing = await resolveDashboard(ctx, { dashboardId: input.dashboardId, title: input.title });
    if (!existing) return { ok: false, status: 404, error: "Dashboard not found." };
    dashboardId = String(existing.id);
    dashboardTitle = String(existing.title);

    const { data: existingWidgets } = await ctx.supabase
      .from("dashboard_widgets")
      .select("position, layout")
      .eq("dashboard_id", dashboardId);
    for (const w of existingWidgets ?? []) {
      basePosition = Math.max(basePosition, Number(w.position ?? 0) + 1);
      const lyt = (w.layout ?? {}) as { y?: number; h?: number };
      startY = Math.max(startY, Number(lyt.y ?? 0) + Number(lyt.h ?? 4));
    }
  } else {
    const { data: created, error } = await ctx.supabase
      .from("dashboards")
      .insert({
        workspace_id: ctx.workspaceId,
        created_by: ctx.userId,
        title: dashboardTitle,
        is_private: false,
      })
      .select("id, title")
      .single();
    if (error || !created) return { ok: false, error: error?.message || "Could not create dashboard." };
    dashboardId = String(created.id);
    dashboardTitle = String(created.title);
  }

  let cursorX = 0;
  let cursorY = startY;
  let rowMaxH = 0;
  const createdWidgets: Array<{ id: string; kind: string; title: string }> = [];

  for (let i = 0; i < input.widgets.slice(0, 12).length; i += 1) {
    const raw = input.widgets[i];
    const kind = ALLOWED_WIDGET_KINDS.has(raw.kind) ? raw.kind : "status";
    const w = Math.max(3, Math.min(12, Math.round(raw.w ?? 6)));
    const h = Math.max(2, Math.min(8, Math.round(raw.h ?? 4)));
    let x = typeof raw.x === "number" ? raw.x : cursorX;
    let y = typeof raw.y === "number" ? raw.y : cursorY;

    if (typeof raw.x !== "number") {
      if (cursorX + w > 12) {
        cursorX = 0;
        cursorY += Math.max(rowMaxH, 4);
        rowMaxH = 0;
        x = 0;
        y = cursorY;
      }
      cursorX += w;
      rowMaxH = Math.max(rowMaxH, h);
    }

    const { data: wRow, error: wErr } = await ctx.supabase
      .from("dashboard_widgets")
      .insert({
        dashboard_id: dashboardId,
        kind,
        title: String(raw.title || "Widget").slice(0, 120),
        position: basePosition + i,
        layout: { x, y, w, h },
        config: {},
      })
      .select("id, kind, title")
      .single();
    if (!wErr && wRow) {
      createdWidgets.push({ id: String(wRow.id), kind: String(wRow.kind), title: String(wRow.title) });
    }
  }

  return {
    ok: true,
    dashboard: {
      id: dashboardId,
      title: dashboardTitle,
      widgetCount: createdWidgets.length,
      widgets: createdWidgets,
      href: `/${ctx.workspaceId}/dashboards/${dashboardId}`,
    },
  };
}

export async function updateDashboardMetaTool(
  ctx: BrainExecutionContext,
  input: {
    action: "rename_dashboard" | "remove_widget" | "delete_dashboard";
    dashboardId?: string | null;
    title?: string | null;
    newTitle?: string | null;
    widgetTitle?: string | null;
  }
): Promise<DashboardToolResult> {
  if (!ctx.supabase) return { ok: false, error: "Supabase client unavailable." };
  const existing = await resolveDashboard(ctx, {
    dashboardId: input.dashboardId,
    title: input.title,
    ignoreTitle: input.action === "rename_dashboard",
  });
  if (!existing) return { ok: false, status: 404, error: "Dashboard not found." };

  if (input.action === "rename_dashboard") {
    const nextTitle = String(input.newTitle || "").trim().slice(0, 150);
    if (!nextTitle) return { ok: false, error: "New dashboard title is required." };
    const { data, error } = await ctx.supabase
      .from("dashboards")
      .update({ title: nextTitle })
      .eq("id", existing.id)
      .select("id, title")
      .single();
    if (error || !data) return { ok: false, error: error?.message || "Could not rename dashboard." };
    return {
      ok: true,
      dashboard: { id: String(data.id), title: String(data.title), href: `/${ctx.workspaceId}/dashboards/${data.id}` },
    };
  }

  if (input.action === "remove_widget") {
    const { data: widgets } = await ctx.supabase
      .from("dashboard_widgets")
      .select("id, title")
      .eq("dashboard_id", existing.id);
    const needle = String(input.widgetTitle ?? "").trim().toLowerCase();
    const target = (widgets ?? []).find((w) => needle && String(w.title ?? "").toLowerCase().includes(needle));
    if (!target) return { ok: false, status: 404, error: "Matching widget not found." };
    await ctx.supabase.from("dashboard_widgets").delete().eq("id", target.id);
    return {
      ok: true,
      removedWidget: String(target.title),
      dashboard: { id: String(existing.id), title: String(existing.title), href: `/${ctx.workspaceId}/dashboards/${existing.id}` },
    };
  }

  const canDelete = hasWorkspacePermission(ctx.role, "workspace_assets.delete_shared") || existing.created_by === ctx.userId;
  if (!canDelete) {
    return {
      ok: false,
      code: "FORBIDDEN_RBAC",
      status: 403,
      error: "Deleting dashboards created by other teammates requires Workspace Owner or Admin permissions.",
    };
  }
  const { error } = await ctx.supabase.from("dashboards").delete().eq("id", existing.id);
  if (error) return { ok: false, error: error.message };
  return {
    ok: true,
    deleted: true,
    dashboard: { id: String(existing.id), title: String(existing.title), href: `/${ctx.workspaceId}/dashboards` },
  };
}
