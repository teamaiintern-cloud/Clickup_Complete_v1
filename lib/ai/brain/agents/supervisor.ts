/**
 * Supervisor / Context-Aware Intent Router (`lib/ai/brain/agents/supervisor.ts`)
 * ==============================================================================
 *
 * Entry routing node of the LangGraph `StateGraph`. Inspects:
 *   - `userInput`        (current user prompt)
 *   - `mode`             ("chat" | "writer" | "fields" | "summarize" | "skill")
 *   - `recentEntities`   (strictly newest-first active thread entities)
 *   - `shortTermHistory` (recent turns for retry / correction continuity)
 *   - `workspaceContext` (live workspace tasks/docs with whole-word safety)
 *
 * ANTI-HALLUCINATION ROUTING GUARANTEE:
 *   Any prompt requesting a mutation, date/Gantt timeline edit, retry/correction
 *   ("do this for the above task", "it is still not done, do it"), or pronoun
 *   follow-up ("Make this due date to 18 december") ALWAYS routes to its owning
 *   specialist Action Agent — NEVER to read-only `conversation_agent`.
 */

import { EXPLICIT_REMEMBER_RE, MEMORY_RECALL_RE, getLatestEntity } from "../memory";
import type { BrainGraphState } from "../state";
import type { ActiveEntity, BrainChatTurn, BrainCitation, BrainMode } from "../types";

const HOW_TO_RE =
  /^\s*(?:how\s+(?:do|can|to|should)\s+i|how\s+to|explain\s+how|steps\s+to|what\s+is\s+the\s+way\s+to|can\s+you\s+explain)\b/i;

const ACTION_VERB_RE =
  /\b(create|add|make|build|generate|draw|design|set\s+up|spin\s+up|schedule|reschedule|book|plan|update|change|set|edit|modify|shift|push|extend|upgrade|rename|mark|complete|assign|reassign|move|delete|remove|drop|comment|post|remember|save|forget|fix|do\s+this|do\s+it)\b/i;

const PRONOUN_REF_RE =
  /\b(it|its|this\s+(?:one|task|due\s+date|deadline|start\s+date|whiteboard|board|diagram|dashboard|doc|document)|that\s+(?:one|task|due\s+date|deadline|start\s+date|whiteboard|board|diagram|dashboard|doc|document)|make\s+this\b|set\s+this\b|change\s+this\b|shift\s+(?:this|its|the)\b|(?:my\s+|the\s+)?(?:recently\s+(?:made|created)|latest\s+(?:made|created)?|last\s+created|just\s+(?:made|created))\s+task|(?:the\s+)?(?:above|previous|last|earlier)\s+(?:one|task|whiteboard|board|diagram|dashboard|doc|item)?)\b/i;

const CORRECTION_OR_RETRY_RE =
  /\b(still\s+not\s+(?:done|updated|scheduled|changed|created|fixed|applied)|not\s+(?:scheduled|updated|changed|done|applied|set)\s*(?:accordingly|properly|yet|correctly)?|didn'?t\s+(?:update|schedule|change|work|apply|do\s+it)|do\s+(?:this|it)\s+(?:for|on)\s+(?:the\s+)?(?:above|previous|last|that|this)|do\s+it\b|try\s+again|fix\s+(?:it|that|this)|actually\s+(?:update|schedule|do|change|edit))\b/i;

const GANTT_OR_TIMELINE_RE =
  /\b(gantt(?:\s+chart|\s+view|\s+timeline)?|timeline|runs?\s+from|schedule\s+(?:it\s+|this\s+|that\s+|the\s+)?.*?from\b|from\s+(?:today|tomorrow|next|this|monday|tuesday|wednesday|thursday|friday|saturday|sunday|20\d{2}|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b.*?\b(?:till|until|to|for)\b)\b/i;

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesKnownEntity(
  lowerPrompt: string,
  recentEntities: ActiveEntity[],
  workspaceContext: BrainCitation[]
): string | null {
  for (const ent of recentEntities) {
    const title = (ent.title || "").trim().toLowerCase();
    if (title.length >= 2 && new RegExp(`(?<!\\w)${escapeRegex(title)}(?!\\w)`).test(lowerPrompt)) {
      return ent.entityType || "task";
    }
  }
  for (const item of workspaceContext) {
    const title = (item.title || "").trim().toLowerCase();
    if (title.length >= 3 && new RegExp(`(?<!\\w)${escapeRegex(title)}(?!\\w)`).test(lowerPrompt)) {
      return item.type || "task";
    }
  }
  return null;
}

export function classifyIntent(params: {
  userInput: string;
  mode?: BrainMode;
  recentEntities?: ActiveEntity[];
  shortTermHistory?: BrainChatTurn[];
  workspaceContext?: BrainCitation[];
}): { selectedAgent: string; intent: string } {
  const mode = params.mode ?? "chat";
  if (mode === "summarize" || mode === "writer" || mode === "fields" || mode === "skill") {
    return { selectedAgent: "conversation_agent", intent: mode };
  }

  const text = (params.userInput || "").trim();
  const lower = text.toLowerCase();
  if (!text) return { selectedAgent: "conversation_agent", intent: "empty" };

  const entities = params.recentEntities ?? [];
  const history = params.shortTermHistory ?? [];
  const wsCtx = params.workspaceContext ?? [];
  const latestAny = getLatestEntity(entities);
  const latestTask = getLatestEntity(entities, "task");
  const matchedKnownType = matchesKnownEntity(lower, entities, wsCtx);

  // 1. Explicit Long-Term Memory instructions
  if (EXPLICIT_REMEMBER_RE.test(text)) return { selectedAgent: "workspace_agent", intent: "save_memory" };
  if (MEMORY_RECALL_RE.test(text)) return { selectedAgent: "workspace_agent", intent: "recall_memory" };
  if (/\b(forget|delete|remove)\b.*\bmemor(?:y|ies)\b/i.test(lower)) {
    return { selectedAgent: "workspace_agent", intent: "delete_memory" };
  }

  // 2. Pure informational how-to questions stay conversational
  if (HOW_TO_RE.test(text)) return { selectedAgent: "conversation_agent", intent: "howto" };

  const hasAction = ACTION_VERB_RE.test(lower);
  const hasPronoun = PRONOUN_REF_RE.test(lower);
  const isRetry = CORRECTION_OR_RETRY_RE.test(lower);
  const hasGanttTimeline = GANTT_OR_TIMELINE_RE.test(lower);

  // 3. Gantt chart / multi-day timeline scheduling
  if (hasGanttTimeline && (hasAction || hasPronoun || matchedKnownType === "task" || latestTask !== null)) {
    if (
      /\b(new|create)\s+(?:a\s+)?(?:new\s+)?task\b/i.test(lower) &&
      !hasPronoun &&
      !/\b(previous|above|this\s+task|that\s+task)\b/i.test(lower)
    ) {
      return { selectedAgent: "task_agent", intent: "create_task" };
    }
    return { selectedAgent: "task_agent", intent: "schedule_gantt" };
  }

  // 4. Whiteboard CRUD
  const mentionsWhiteboard = ["whiteboard", "diagram", "flowchart", "flow chart", "architecture board", "mind map", "canvas"].some((k) => lower.includes(k));
  const mentionsCanvasNode = /\b(node|shape|box|sticky|arrow|connector|connected\s+to|linked\s+to)\b/i.test(lower);

  if (hasAction && mentionsWhiteboard) {
    if (/\brename\b/i.test(lower)) return { selectedAgent: "whiteboard_agent", intent: "rename_whiteboard" };
    if (/\b(delete|remove)\b/i.test(lower) && mentionsCanvasNode) {
      return { selectedAgent: "whiteboard_agent", intent: "delete_whiteboard_node" };
    }
    if (/\b(delete|remove)\b/i.test(lower)) return { selectedAgent: "whiteboard_agent", intent: "delete_whiteboard" };
    if (
      /\b(upgrade|extend|add|connect|append|update|modify|edit)\b/i.test(lower) &&
      (hasPronoun || getLatestEntity(entities, "whiteboard") !== null) &&
      !/\b(create|new|spin\s+up)\s+(?:a\s+|an\s+)?(?:new\s+)?.*?(?:whiteboard|diagram|flowchart)/i.test(lower)
    ) {
      return { selectedAgent: "whiteboard_agent", intent: "upgrade_whiteboard" };
    }
    return { selectedAgent: "whiteboard_agent", intent: "create_whiteboard" };
  }

  if (hasAction && mentionsCanvasNode && (hasPronoun || latestAny?.entityType === "whiteboard")) {
    if (/\b(delete|remove)\b/i.test(lower)) return { selectedAgent: "whiteboard_agent", intent: "delete_whiteboard_node" };
    return { selectedAgent: "whiteboard_agent", intent: "upgrade_whiteboard" };
  }

  // 5. Dashboard CRUD
  const mentionsDashboard = ["dashboard", "kpi board", "analytics board"].some((k) => lower.includes(k));
  const mentionsWidget = /\b(widget|widgets|chart\s+widget|kpi\s+card|breakdown\s+chart)\b/i.test(lower);

  if (hasAction && mentionsDashboard) {
    if (/\brename\b/i.test(lower)) return { selectedAgent: "dashboard_agent", intent: "rename_dashboard" };
    if (/\b(remove|delete)\b/i.test(lower) && mentionsWidget) {
      return { selectedAgent: "dashboard_agent", intent: "remove_dashboard_widget" };
    }
    if (/\b(delete|remove)\b/i.test(lower)) return { selectedAgent: "dashboard_agent", intent: "delete_dashboard" };
    if (
      /\b(add|append|upgrade|update|edit)\b/i.test(lower) &&
      (mentionsWidget || hasPronoun) &&
      !/\b(create|build|make|new)\s+(?:a\s+|an\s+)?.*?\bdashboard\b/i.test(lower)
    ) {
      return { selectedAgent: "dashboard_agent", intent: "add_dashboard_widgets" };
    }
    return { selectedAgent: "dashboard_agent", intent: "create_dashboard" };
  }

  if (hasAction && mentionsWidget && (hasPronoun || getLatestEntity(entities, "dashboard") !== null)) {
    if (/\b(remove|delete)\b/i.test(lower)) return { selectedAgent: "dashboard_agent", intent: "remove_dashboard_widget" };
    return { selectedAgent: "dashboard_agent", intent: "add_dashboard_widgets" };
  }

  // 6. Workspace Productivity CRUD (Automations, Meetings, Goals, Docs)
  if (hasAction && ["automation", "workflow rule", "auto-trigger"].some((k) => lower.includes(k))) {
    return { selectedAgent: "workspace_agent", intent: "create_automation" };
  }
  if (hasAction && ["meeting", "syncup", "sync-up", "standup call"].some((k) => lower.includes(k))) {
    return { selectedAgent: "workspace_agent", intent: "schedule_meeting" };
  }
  if (hasAction && /\b(goal|okr)\b/i.test(lower)) {
    return { selectedAgent: "workspace_agent", intent: "create_goal" };
  }
  if (hasAction && /\b(doc|document|prd|sop|wiki\s+page)\b/i.test(lower) && !/\b(task|subtask)\b/i.test(lower)) {
    if (/\b(update|rename|append|edit)\b/i.test(lower) && (hasPronoun || getLatestEntity(entities, "doc") !== null)) {
      return { selectedAgent: "workspace_agent", intent: "update_doc" };
    }
    return { selectedAgent: "workspace_agent", intent: "create_doc" };
  }

  // 7. Task CRUD, follow-ups & retries
  if (
    hasAction &&
    /\b(subtasks?|checklist)\b/i.test(lower) &&
    (hasPronoun || /\bto\s+(?:it|that|this|the\s+task|the\s+above)\b/i.test(lower) || latestTask !== null)
  ) {
    return { selectedAgent: "task_agent", intent: "add_subtasks" };
  }

  if (hasAction && /\bcomment\b/i.test(lower) && (hasPronoun || /\btask\b/i.test(lower))) {
    return { selectedAgent: "task_agent", intent: "add_comment" };
  }

  if (/\b(delete|remove)\b/i.test(lower) && (/\b(task|ticket|bug)\b/i.test(lower) || matchedKnownType === "task")) {
    return { selectedAgent: "task_agent", intent: "delete_task" };
  }

  if (hasAction && (/\b(task|tasks|todo|to-do|ticket|bug)\b/i.test(lower) || matchedKnownType === "task")) {
    const isExplicitCreate =
      /\b(create|make|add|spin\s+up|schedule|open)\s+(?:a\s+|an\s+|me\s+a\s+)?(?:new\s+|high\s+priority\s+|urgent\s+|low\s+priority\s+)?(?:task|todo|ticket|bug)\b/i.test(lower);
    const isExplicitEdit =
      /\b(edit|update|mark|change|set|rename|complete|close|reassign|move|reschedule|shift|push|do\s+this\s+for|above\s+task|previous|this\s+task|that\s+task|recently\s+(?:made|created)|just\s+created)\b/i.test(lower);
    if (isExplicitEdit && !isExplicitCreate) return { selectedAgent: "task_agent", intent: "update_task" };
    if (isExplicitCreate) return { selectedAgent: "task_agent", intent: "create_task" };
    if (matchedKnownType === "task") return { selectedAgent: "task_agent", intent: "update_task" };
    return { selectedAgent: "task_agent", intent: "create_task" };
  }

  // Retry / Correction follow-ups
  if (isRetry && (latestAny !== null || history.length > 0)) {
    const recentUserText = history
      .slice(-6)
      .filter((m) => m.role === "user")
      .map((m) => m.content)
      .join(" ")
      .toLowerCase();
    const ttype = latestAny?.entityType;
    if (ttype === "whiteboard" || recentUserText.includes("whiteboard")) {
      return { selectedAgent: "whiteboard_agent", intent: "upgrade_whiteboard" };
    }
    if (ttype === "dashboard" || recentUserText.includes("dashboard")) {
      return { selectedAgent: "dashboard_agent", intent: "add_dashboard_widgets" };
    }
    if (/(gantt|schedule|till|days)/.test(recentUserText)) {
      return { selectedAgent: "task_agent", intent: "schedule_gantt" };
    }
    return { selectedAgent: "task_agent", intent: "update_task" };
  }

  // Pronoun-based Task attribute updates ("Make this due date to 18 december", "Change its priority to Urgent")
  if ((hasAction || hasPronoun) && (hasPronoun || latestAny?.entityType === "task")) {
    if (
      /\b(priority|urgent|high|low|normal|estimate|time\s+estimate|due\s+date|start\s+date|deadline|schedule|scheduled|reschedule|tomorrow|status|in\s+progress|completed|done|assign|reassign)\b/i.test(lower) &&
      !text.endsWith("?")
    ) {
      return { selectedAgent: "task_agent", intent: hasGanttTimeline ? "schedule_gantt" : "update_task" };
    }
  }

  // Generic pronoun rename/delete
  if (hasPronoun && latestAny) {
    const etype = latestAny.entityType;
    if (/\brename\b/i.test(lower)) {
      if (etype === "whiteboard") return { selectedAgent: "whiteboard_agent", intent: "rename_whiteboard" };
      if (etype === "dashboard") return { selectedAgent: "dashboard_agent", intent: "rename_dashboard" };
      if (etype === "doc") return { selectedAgent: "workspace_agent", intent: "update_doc" };
      if (etype === "task") return { selectedAgent: "task_agent", intent: "update_task" };
    }
    if (/\b(delete|remove)\b/i.test(lower)) {
      if (etype === "task") return { selectedAgent: "task_agent", intent: "delete_task" };
      if (etype === "whiteboard") return { selectedAgent: "whiteboard_agent", intent: "delete_whiteboard" };
      if (etype === "dashboard") return { selectedAgent: "dashboard_agent", intent: "delete_dashboard" };
    }
  }

  if (/\b(assign|reassign)\b/i.test(lower) && !text.endsWith("?")) {
    return { selectedAgent: "task_agent", intent: "assign_task" };
  }

  if (/\b(find|search|list|show)\s+(?:all\s+|my\s+)?(overdue|urgent|high\s+priority|open|assigned)\s+tasks?\b/i.test(lower)) {
    return { selectedAgent: "task_agent", intent: "search_tasks" };
  }

  return { selectedAgent: "conversation_agent", intent: "chat" };
}

const AGENT_LABELS: Record<string, string> = {
  task_agent: "Task Agent",
  whiteboard_agent: "Whiteboard Agent",
  dashboard_agent: "Dashboard Agent",
  workspace_agent: "Workspace Agent",
  conversation_agent: "Brain Assistant",
};

/** LangGraph Node: `supervisor` */
export async function supervisorRouterNode(state: BrainGraphState): Promise<Partial<BrainGraphState>> {
  const { selectedAgent, intent } = classifyIntent({
    userInput: state.userInput,
    mode: state.mode,
    recentEntities: state.recentEntities,
    shortTermHistory: state.shortTermHistory,
    workspaceContext: state.workspaceContext,
  });

  return {
    selectedAgent,
    intent,
    agentLabel: AGENT_LABELS[selectedAgent] ?? "Brain Assistant",
  };
}
