/**
 * Dashboard Specialist Agent (`lib/ai/brain/agents/dashboardAgent.ts`)
 * ====================================================================
 *
 * Builds, extends, renames, and deletes real 12-column analytical ClickUp
 * Dashboards directly via Supabase + RBAC.
 */

import { getLatestEntity } from "../memory";
import type { BrainGraphState } from "../state";
import {
  createOrAddWidgetsDashboardTool,
  pickSingleWidgetSpec,
  selectDashboardWidgets,
  updateDashboardMetaTool,
} from "../tools/dashboardTools";
import type { BrainActionCard } from "../types";

function extractDashboardTitle(prompt: string): string {
  const text = prompt.trim();
  const quoted = text.match(/["']([^"']{2,100})["']/);
  if (quoted?.[1]) return quoted[1].trim();
  const before = text.match(/(?:create|build|make|design|generate|set\s+up)\s+(?:a\s+|an\s+|new\s+)?(.+?)\s+dashboard\b/i);
  if (before?.[1] && before[1].trim().length >= 2) {
    return `${before[1].trim().replace(/\b\w/g, (c) => c.toUpperCase())} Dashboard`;
  }
  const after = text.match(/dashboard\s+(?:called|named|titled|for)\s+(.+?)(?:\s+with\b|[.,!?]|$)/i);
  if (after?.[1]) return after[1].trim().replace(/\b\w/g, (c) => c.toUpperCase());
  return "Executive Project Dashboard";
}

function resolveActiveDashboard(state: BrainGraphState, prompt: string): { dashId: string | null; dashTitle: string | null } {
  const lower = prompt.toLowerCase();
  for (const ent of state.recentEntities) {
    if (ent.entityType === "dashboard" && ent.status !== "deleted") {
      const t = (ent.title || "").trim();
      if (t && lower.includes(t.toLowerCase())) return { dashId: ent.entityId || null, dashTitle: t };
    }
  }
  const latest = getLatestEntity(state.recentEntities, "dashboard");
  return { dashId: latest?.entityId || null, dashTitle: latest?.title || null };
}

/** LangGraph Node: `dashboard_agent` */
export async function dashboardAgentNode(state: BrainGraphState): Promise<Partial<BrainGraphState>> {
  const prompt = state.userInput.trim();
  const intent = state.intent || "create_dashboard";
  const ctx = state.execCtx;
  if (!ctx) return { finalResponse: "Workspace session is unavailable right now." };

  const actions: BrainActionCard[] = [...state.executedActions];
  const { dashId, dashTitle } = resolveActiveDashboard(state, prompt);

  if (intent === "add_dashboard_widgets") {
    const widgets = pickSingleWidgetSpec(prompt);
    const res = await createOrAddWidgetsDashboardTool(ctx, {
      action: "add_widgets",
      dashboardId: dashId,
      title: dashTitle,
      widgets,
    });
    if (!res.ok || !res.dashboard) {
      return { finalResponse: `I couldn't add that widget right now: **${res.error || "Unknown error"}**` };
    }
    const addedNames = (res.dashboard.widgets ?? widgets).map((w) => w.title);
    actions.push({
      entityId: res.dashboard.id,
      entityType: "dashboard",
      title: res.dashboard.title,
      subtitle: `Added ${addedNames.length} widget(s)`,
      href: res.dashboard.href,
      badges: ["Dashboard Updated", `+${addedNames.length} Widget(s)`],
      details: { "Added Widgets": addedNames.join(", ") },
    });
    return {
      executedActions: actions,
      finalResponse:
        `Updated the ClickUp Dashboard **${res.dashboard.title}** by adding:\n\n` +
        addedNames.map((n) => `- **${n}**`).join("\n") +
        `\n\nClick **Open in Workspace** below to view your updated layout.`,
    };
  }

  if (intent === "rename_dashboard") {
    const m = prompt.match(/\bto\s+["']?([^"'.!?]{2,140})["']?\s*$/i);
    const newTitle = m?.[1]?.trim() || "Updated Dashboard";
    const res = await updateDashboardMetaTool(ctx, {
      action: "rename_dashboard",
      dashboardId: dashId,
      title: dashTitle,
      newTitle,
    });
    if (!res.ok || !res.dashboard) {
      return { finalResponse: `I couldn't rename that dashboard: **${res.error || "Unknown error"}**` };
    }
    actions.push({
      entityId: res.dashboard.id,
      entityType: "dashboard",
      title: res.dashboard.title,
      subtitle: "Dashboard Renamed",
      href: res.dashboard.href,
      badges: ["Dashboard Updated", "Renamed"],
      details: { "New Title": res.dashboard.title },
    });
    return {
      executedActions: actions,
      finalResponse: `Renamed the ClickUp Dashboard to **${res.dashboard.title}**.`,
    };
  }

  if (intent === "remove_dashboard_widget") {
    const m = prompt.match(/\b(?:remove|delete)\s+(?:the\s+)?(.+?)\s+(?:widget|card|chart)\b/i);
    const widgetTitle = m?.[1]?.trim() || "";
    const res = await updateDashboardMetaTool(ctx, {
      action: "remove_widget",
      dashboardId: dashId,
      title: dashTitle,
      widgetTitle,
    });
    if (!res.ok || !res.dashboard) {
      return { finalResponse: `I couldn't remove that widget: **${res.error || "Unknown error"}**` };
    }
    const removed = res.removedWidget || widgetTitle;
    actions.push({
      entityId: res.dashboard.id,
      entityType: "dashboard",
      title: res.dashboard.title,
      subtitle: `Removed ${removed}`,
      href: res.dashboard.href,
      badges: ["Dashboard Updated"],
      details: { "Removed Widget": removed },
    });
    return {
      executedActions: actions,
      finalResponse: `Removed the **${removed}** widget from **${res.dashboard.title}**.`,
    };
  }

  if (intent === "delete_dashboard") {
    const res = await updateDashboardMetaTool(ctx, {
      action: "delete_dashboard",
      dashboardId: dashId,
      title: dashTitle,
    });
    if (res.code === "FORBIDDEN_RBAC" || res.status === 403) {
      return {
        finalResponse:
          "Deleting dashboards created by other teammates requires **Workspace Owner** or **Admin** permissions.",
      };
    }
    if (!res.ok || !res.dashboard) {
      return { finalResponse: `I couldn't delete that dashboard: **${res.error || "Unknown error"}**` };
    }
    actions.push({
      entityId: res.dashboard.id,
      entityType: "dashboard",
      title: res.dashboard.title,
      subtitle: "Dashboard Deleted",
      href: res.dashboard.href,
      badges: ["Dashboard Deleted"],
      details: { Status: "Deleted" },
      status: "deleted",
    });
    return {
      executedActions: actions,
      finalResponse: `Deleted the ClickUp Dashboard **${res.dashboard.title}**.`,
    };
  }

  // Create new Dashboard
  const title = extractDashboardTitle(prompt);
  const widgets = selectDashboardWidgets(prompt);
  const res = await createOrAddWidgetsDashboardTool(ctx, {
    action: "create_dashboard",
    title,
    widgets,
  });
  if (!res.ok || !res.dashboard) {
    return { finalResponse: `I couldn't build that dashboard right now: **${res.error || "Unknown error"}**` };
  }
  const names = (res.dashboard.widgets ?? widgets).map((w) => w.title);
  actions.push({
    entityId: res.dashboard.id,
    entityType: "dashboard",
    title: res.dashboard.title,
    subtitle: `${names.length} live analytical widgets`,
    href: res.dashboard.href,
    badges: ["Dashboard Created", `${names.length} Widgets`],
    details: { Widgets: names.slice(0, 6).join(", ") },
  });
  return {
    executedActions: actions,
    finalResponse:
      `Created the ClickUp Dashboard **${res.dashboard.title}** with **${names.length}** live widgets:\n\n` +
      names.map((n) => `- **${n}**`).join("\n") +
      `\n\nClick **Open in Workspace** below to view your charts and KPI cards.`,
  };
}
