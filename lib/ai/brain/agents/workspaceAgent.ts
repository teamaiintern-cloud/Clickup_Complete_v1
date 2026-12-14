/**
 * Workspace Productivity & Memory Agent (`lib/ai/brain/agents/workspaceAgent.ts`)
 * ===============================================================================
 *
 * Handles Docs, Meetings (with live invitee notifications), Goals, Automations
 * (strictly Owner/Admin only via `lib/permissions/rbac.ts`), and explicit
 * Long-Term Memory save/recall/delete.
 */

import { hasWorkspacePermission } from "@/lib/permissions/rbac";
import { EXPLICIT_REMEMBER_RE, getLatestEntity } from "../memory";
import type { BrainGraphState } from "../state";
import {
  createAutomationTool,
  createDocTool,
  createGoalTool,
  manageMemoryTool,
  scheduleMeetingTool,
  updateDocTool,
} from "../tools/workspaceTools";
import type { BrainActionCard } from "../types";

function extractQuotedOrAfter(prompt: string, keywords: string, fallback: string): string {
  const quoted = prompt.match(/["']([^"']{2,120})["']/);
  if (quoted?.[1]) return quoted[1].trim();
  const re = new RegExp(
    `\\b(?:${keywords})\\s+(?:called|named|titled|about|for|on)?\\s*(.+?)(?:\\s+(?:with|at|tomorrow|today|next|when|where|and\\s+invite|invite)\\b|[.,!?]|$)`,
    "i"
  );
  const m = prompt.match(re);
  if (m?.[1]) {
    const cand = m[1].replace(/^[\s:-]+|[\s:-]+$/g, "");
    if (cand.length >= 2) return cand.slice(0, 100);
  }
  return fallback;
}

/** LangGraph Node: `workspace_agent` */
export async function workspaceAgentNode(state: BrainGraphState): Promise<Partial<BrainGraphState>> {
  const prompt = state.userInput.trim();
  const intent = state.intent || "create_doc";
  const ctx = state.execCtx;
  const meta = state.workspaceMeta ?? {};
  const roleStr = String(meta.userRole || ctx?.role || "EMPLOYEE").toUpperCase();

  // 1. SAVE LONG-TERM MEMORY
  if (intent === "save_memory") {
    const m = prompt.match(EXPLICIT_REMEMBER_RE);
    const factText = (m?.[1] || prompt).trim().replace(/\.+$/, "");
    const lower = factText.toLowerCase();
    const isTeam = /(team|sprint|workspace|our |weekly|demo|standup|release)/.test(lower);
    const fact = {
      content: factText,
      scope: (isTeam ? "workspace" : "user") as "workspace" | "user",
      category: isTeam ? "team_convention" : "preference",
      importance: 5,
    };
    const scopeLabel = isTeam ? "Workspace Fact" : "Personal Preference";
    const res = ctx
      ? await manageMemoryTool(ctx, { action: "save", fact })
      : { ok: true, memory: fact };

    const card: BrainActionCard = {
      entityType: "memory",
      title: "Saved to Brain Memory",
      subtitle: scopeLabel,
      href: "",
      badges: [scopeLabel, "Long-Term Memory"],
      details: { Remembered: factText },
    };
    return {
      memoriesSaved: [...state.memoriesSaved, res.memory ?? fact],
      executedActions: [card],
      finalResponse:
        `Got it — I've saved that to your **Long-Term Brain Memory** (${scopeLabel}):\n\n` +
        `- **${factText}**\n\n` +
        `I'll remember this across future conversations and new chats. You can view or remove saved memories anytime in the **Brain Memory** panel.`,
    };
  }

  // 2. RECALL LONG-TERM MEMORY
  if (intent === "recall_memory") {
    let memories = [...state.longTermMemories];
    if (ctx?.supabase) {
      const res = await manageMemoryTool(ctx, { action: "list" });
      if (res.ok && res.memories) memories = res.memories;
    }
    if (memories.length === 0) {
      return {
        finalResponse:
          "I don't have any saved Long-Term Memories for you yet.\n\n" +
          'You can teach me preferences or team habits anytime by saying *"Remember that my team runs weekly sprint demos on Thursdays at 2 PM"*, or add them in the **Brain Memory** panel.',
      };
    }
    const lines = ["Here is what I currently remember for you and this workspace:"];
    for (const mem of memories.slice(0, 15)) {
      const tag = mem.scope === "workspace" ? "Workspace" : "Personal";
      if (mem.content?.trim()) lines.push(`- **${tag}:** ${mem.content.trim()}`);
    }
    lines.push("\nYou can add, edit, or delete any of these anytime in the **Brain Memory** panel.");
    return { finalResponse: lines.join("\n") };
  }

  // 3. DELETE LONG-TERM MEMORY
  if (intent === "delete_memory") {
    let memories = [...state.longTermMemories];
    if (ctx?.supabase) {
      const res = await manageMemoryTool(ctx, { action: "list" });
      if (res.ok && res.memories) memories = res.memories;
    }
    const tokens = prompt.toLowerCase().match(/[a-z0-9]{4,}/g) ?? [];
    const target =
      memories.find((m) => tokens.some((t) => m.content.toLowerCase().includes(t))) ?? memories[0];
    if (!target?.id || !ctx) {
      return { finalResponse: "I didn't find a matching Long-Term Memory to delete." };
    }
    const del = await manageMemoryTool(ctx, { action: "delete", memoryId: target.id });
    if (del.ok) return { finalResponse: `Removed **${target.content}** from your Long-Term Brain Memory.` };
    return { finalResponse: `I couldn't remove that memory: **${del.error || "Unknown error"}**` };
  }

  // 4. CREATE AUTOMATION (STRICTLY OWNER / ADMIN ONLY!)
  if (intent === "create_automation") {
    const isAllowed = ctx
      ? hasWorkspacePermission(ctx.role, "automations.manage")
      : roleStr === "OWNER" || roleStr === "ADMIN";
    if (!isAllowed) {
      return {
        finalResponse:
          "Creating or modifying workspace automations requires **Workspace Owner** or **Admin** permissions, " +
          "and your current role in this workspace is **Employee**.\n\n" +
          "No automation rule was created. If you'd like, I can draft the trigger, conditions, and actions for you " +
          "so a Workspace Owner or Admin can activate it in **Automations**:\n\n" +
          "- **Suggested Trigger:** When task status changes\n" +
          "- **Suggested Action:** Update priority, assign owner, or post a status comment\n\n" +
          "You can still ask me to create tasks, docs, whiteboards, dashboards, or save memories anytime!",
      };
    }
    if (!ctx) return { finalResponse: "Workspace session is unavailable right now." };

    const lower = prompt.toLowerCase();
    let triggerKind = "status_changed";
    if (lower.includes("created")) triggerKind = "task_created";
    else if (lower.includes("priority") && lower.includes("when") && (!lower.includes("then") || lower.indexOf("priority") < lower.indexOf("then"))) {
      triggerKind = "priority_changed";
    }
    let toStatus = "in_progress";
    if (lower.includes("completed") || lower.includes("done")) toStatus = "completed";
    else if (lower.includes("review")) toStatus = "review";
    else if (lower.includes("to do") || lower.includes("todo")) toStatus = "todo";

    const conditions = {
      match: "all",
      rules: triggerKind === "status_changed" ? [{ field: "status", op: "equals", value: toStatus }] : [],
    };
    const autoActions: Array<Record<string, unknown>> = [];
    if (lower.includes("urgent")) autoActions.push({ kind: "set_priority", priority: "urgent" });
    else if (lower.includes("high")) autoActions.push({ kind: "set_priority", priority: "high" });
    if (lower.includes("comment") || lower.includes("notify") || autoActions.length === 0) {
      autoActions.push({
        kind: "post_comment",
        body: `Automation triggered: task moved to ${toStatus.replace(/_/g, " ")}.`,
      });
    }
    const title = extractQuotedOrAfter(
      prompt,
      "automation|workflow rule",
      `Auto-handle ${toStatus.replace(/_/g, " ")} tasks`
    );

    const res = await createAutomationTool(ctx, { title, triggerKind, conditions, actions: autoActions });
    if (res.code === "FORBIDDEN_RBAC" || res.status === 403) {
      return {
        finalResponse:
          "Creating workspace automations requires **Workspace Owner** or **Admin** permissions. Your request was safely blocked, and no automation was created.",
      };
    }
    if (!res.ok || !res.automation) {
      return { finalResponse: `I couldn't create the automation right now: ${res.error || "Unknown error"}.` };
    }
    return {
      executedActions: [
        {
          entityId: res.automation.id,
          entityType: "automation",
          title: res.automation.title,
          subtitle: `Trigger: ${triggerKind.replace(/_/g, " ")}`,
          href: res.automation.href,
          badges: ["Automation Created", "Enabled"],
          details: { Actions: `${autoActions.length} configured action(s)` },
        },
      ],
      finalResponse:
        `I've created and enabled the automation **${res.automation.title}**.\n\n` +
        `- **Trigger:** ${triggerKind.replace(/_/g, " ")}\n` +
        `- **Actions:** ${autoActions.length} configured action(s)\n\n` +
        `Click **Open in Workspace** below to inspect or customize the rule in Automations.`,
    };
  }

  if (!ctx) return { finalResponse: "Workspace session is unavailable right now." };

  // 5. SCHEDULE MEETING
  if (intent === "schedule_meeting") {
    const title = extractQuotedOrAfter(prompt, "meeting|syncup|sync-up|standup call", "Team Sync Meeting");
    const lower = prompt.toLowerCase();
    const invitees = (meta.members ?? [])
      .map((m) => m.name.trim())
      .filter((n) => n && lower.includes(n.toLowerCase()));
    const res = await scheduleMeetingTool(ctx, {
      title,
      startsAtText: prompt,
      durationMinutes: 30,
      agenda: `Scheduled via ClickUp Brain: ${prompt}`,
      invitees,
    });
    if (!res.ok || !res.meeting) {
      return { finalResponse: `I couldn't schedule the meeting right now: ${res.error || "Unknown error"}.` };
    }
    return {
      executedActions: [
        {
          entityId: res.meeting.id,
          entityType: "meeting",
          title: res.meeting.title,
          subtitle: `${res.meeting.durationMinutes} min · SyncUp ready`,
          href: res.meeting.href,
          badges: invitees.length ? ["Meeting Scheduled", `${invitees.length} Invitees`] : ["Meeting Scheduled"],
          details: { Invitees: invitees.length ? invitees.join(", ") : "Workspace Host" },
        },
      ],
      finalResponse: `I've scheduled **${res.meeting.title}** with a SyncUp meeting room${invitees.length ? ` and notified **${invitees.join(", ")}**` : ""}. Click **Open in Workspace** below to view or join the meeting.`,
    };
  }

  // 6. CREATE GOAL
  if (intent === "create_goal") {
    const title = extractQuotedOrAfter(prompt, "goal|okr", "Quarterly Delivery Goal");
    const res = await createGoalTool(ctx, {
      title,
      description: `Created by ClickUp Brain from request: ${prompt}`,
      targetName: "Key Deliverable Completion",
      targetValue: 100,
    });
    if (!res.ok || !res.goal) {
      return { finalResponse: `I couldn't create the Goal right now: ${res.error || "Unknown error"}.` };
    }
    return {
      executedActions: [
        {
          entityId: res.goal.id,
          entityType: "goal",
          title: res.goal.title,
          subtitle: "Workspace Goal",
          href: res.goal.href,
          badges: ["Goal Created"],
          details: { Target: "Key Deliverable Completion (100%)" },
        },
      ],
      finalResponse: `I've created the Goal **${res.goal.title}** with a measurable progress target. Click **Open in Workspace** below to link tasks and track progress.`,
    };
  }

  // 7. UPDATE DOC
  if (intent === "update_doc") {
    const latest = getLatestEntity(state.recentEntities, "doc");
    const renameM = prompt.match(/\brename\b.*?\bto\s+["']?([^"'.!?]{2,140})["']?/i);
    const newTitle = renameM?.[1]?.trim() || null;
    const appended = prompt.includes(":") ? prompt.split(":", 2)[1].trim() : newTitle ? "" : prompt;
    const res = await updateDocTool(ctx, { docId: latest?.entityId, newTitle, content: appended });
    if (!res.ok || !res.doc) {
      return { finalResponse: `I couldn't update that Doc right now: ${res.error || "Unknown error"}.` };
    }
    return {
      executedActions: [
        {
          entityId: res.doc.id,
          entityType: "doc",
          title: res.doc.title,
          subtitle: "Doc Updated",
          href: res.doc.href,
          badges: ["Doc Updated"],
          details: { Title: res.doc.title },
        },
      ],
      finalResponse: `Updated the ClickUp Doc **${res.doc.title}**.`,
    };
  }

  // 8. CREATE DOC
  const title = extractQuotedOrAfter(prompt, "doc|document|prd|sop|wiki page", "Project Specification Doc");
  const content =
    `# ${title}\n\n## Overview\nDrafted by ClickUp Brain based on your request: ${prompt}\n\n` +
    `## Goals & Deliverables\n- Clarify project scope, key milestones, and success metrics\n- Assign clear owners and review checkpoints\n- Track execution across Lists, Sprints, and Dashboards\n\n` +
    `## Next Steps\n- Review and refine requirements with stakeholders\n- Convert key milestones into prioritized ClickUp tasks\n`;
  const res = await createDocTool(ctx, { title, content });
  if (!res.ok || !res.doc) {
    return { finalResponse: `I couldn't create the Doc right now: ${res.error || "Unknown error"}.` };
  }
  return {
    executedActions: [
      {
        entityId: res.doc.id,
        entityType: "doc",
        title: res.doc.title,
        subtitle: "Workspace Doc",
        href: res.doc.href,
        badges: ["Doc Created"],
        details: { Title: res.doc.title },
      },
    ],
    finalResponse: `I've created the ClickUp Doc **${res.doc.title}** with structured sections ready for your team. Click **Open in Workspace** below to start editing.`,
  };
}
