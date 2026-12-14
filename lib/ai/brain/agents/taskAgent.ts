/**
 * Task Specialist Agent (`lib/ai/brain/agents/taskAgent.ts`)
 * ==========================================================
 *
 * LangGraph specialist node owning all ClickUp Task CRUD operations:
 *   - Create Task (title, description, Start Date, Due Date, priority, estimate, assignees, subtasks, list/space)
 *   - Update / Reschedule / Schedule Gantt Timeline (surgical column-only patch + strict DB read-back verification)
 *   - Add Subtasks or Checklists
 *   - Post Task Comments
 *   - Soft-Delete Task (strictly enforces Owner/Admin or creator RBAC)
 *   - Search Workspace Tasks
 *
 * EXTRACTION ARCHITECTURE:
 *   1. PRIMARY (when `GEMINI_API_KEY` is configured): `gemini-3.5-flash-lite` structured
 *      Zod extraction (`llm.withStructuredOutput(TaskActionPlanSchema)`), grounded with:
 *        - Today's exact ISO date + day of week
 *        - Strictly ordered `recentEntities` (Index 0 = `[MOST RECENTLY ACTED ON]`)
 *        - Recent workspace tasks ordered by `created_at DESC`
 *        - Last 4 conversation turns (`shortTermHistory`)
 *   2. DETERMINISTIC FALLBACK (offline / unit tests / API failover): hardened parser
 *      supporting day-first (`18 december`), month-first (`Dec 18`), slash (`18/12`),
 *      glued typos (`itstart today ... after 3 days`), and multi-turn retry recovery.
 *   3. ANTI-SILENT-NO-OP GUARD: Never silently sends an empty update or defaults an
 *      unparseable date to today!
 */

import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { z } from "zod";
import { dateInputToIso } from "@/lib/dateHelpers";
import { invokeStructuredModel } from "../config";
import {
  SINGLE_DATE_EXPR,
  parseDateRangeIso,
  parseDurationMinutes,
  parseNaturalDateIso,
  toLocalDateString,
  validateIsoDateString,
} from "../dateParser";
import { getLatestEntity } from "../memory";
import type { BrainGraphState } from "../state";
import {
  addSubtasksOrChecklistTool,
  addTaskCommentTool,
  createTaskTool,
  deleteTaskTool,
  searchTasksTool,
  updateTaskTool,
} from "../tools/taskTools";
import type { ActiveEntity, BrainActionCard, BrainChatTurn, RecentWorkspaceTask } from "../types";

// ---------------------------------------------------------------------------
// Zod Structured Extraction Schema (Primary LLM Path)
// ---------------------------------------------------------------------------

export const TaskActionPlanSchema = z.object({
  operation: z
    .enum(["create", "update", "schedule_gantt", "delete", "search", "add_subtasks", "comment"])
    .describe("The exact task operation requested by the user."),
  targetTaskId: z
    .string()
    .nullable()
    .optional()
    .describe("Exact UUID of the target task if identified from RECENT_ENTITIES or RECENT_WORKSPACE_TASKS."),
  targetTaskTitle: z
    .string()
    .nullable()
    .optional()
    .describe("Exact title of the existing task to update/delete/comment on, if named."),
  useMostRecentlyCreated: z
    .boolean()
    .optional()
    .describe("True ONLY when the user explicitly asks for their most recently created/made task."),
  useLastReferenced: z
    .boolean()
    .optional()
    .describe("True when the user says 'this', 'it', 'that task', 'this due date', 'the above task'."),
  title: z
    .string()
    .nullable()
    .optional()
    .describe("Clean task title for creation or renaming (never include date phrases)."),
  startDate: z
    .string()
    .nullable()
    .optional()
    .describe("ISO YYYY-MM-DD start date if requested (e.g. '2026-12-14'), else null."),
  dueDate: z
    .string()
    .nullable()
    .optional()
    .describe("ISO YYYY-MM-DD due/deadline date if requested (e.g. '2026-12-18'), else null."),
  priority: z
    .enum(["urgent", "high", "normal", "low"])
    .nullable()
    .optional()
    .describe("Priority level ONLY if explicitly requested, else null."),
  status: z
    .enum(["todo", "in_progress", "completed"])
    .nullable()
    .optional()
    .describe("Status ONLY if explicitly requested, else null."),
  timeEstimateMinutes: z
    .number()
    .int()
    .positive()
    .nullable()
    .optional()
    .describe("Time estimate in integer minutes ONLY if explicitly requested, else null."),
  assignees: z
    .array(z.string())
    .optional()
    .describe("List of member names/emails to assign if explicitly mentioned."),
  subtasks: z.array(z.string()).optional().describe("Subtask titles if explicitly requested."),
  checklistItems: z.array(z.string()).optional().describe("Checklist items if explicitly requested."),
  listName: z.string().nullable().optional().describe("Target List name if mentioned."),
  spaceName: z.string().nullable().optional().describe("Target Space name if mentioned."),
  comment: z.string().nullable().optional().describe("Comment text if operation is 'comment'."),
  details: z.string().nullable().optional().describe("Task description if explicitly provided."),
  dateParseFailed: z
    .boolean()
    .optional()
    .describe("True if the user asked to change a date/deadline but gave an invalid or unreadable date."),
});

export type TaskActionPlan = z.infer<typeof TaskActionPlanSchema>;

// ---------------------------------------------------------------------------
// Reference-Type Detectors (Shared by LLM Guardrails & Deterministic Parser)
// ---------------------------------------------------------------------------

export const MOST_RECENTLY_CREATED_RE =
  /\b(?:my\s+|the\s+)?(?:recently\s+(?:made|created|added)|most\s+recently\s+(?:made|created)|latest\s+(?:made|created)?|last\s+(?:made|created)|just\s+(?:made|created)|newest)\s+(?:task|ticket|item)\b/i;

export const LAST_REFERENCED_PRONOUN_RE =
  /\b(this\s+(?:task|one|due\s+date|deadline|start\s+date|item)|that\s+(?:task|one|due\s+date|deadline|start\s+date|item)|make\s+this\b|set\s+this\b|change\s+this\b|update\s+this\b|shift\s+(?:this|its)\b|its\s+(?:due\s+date|deadline|start\s+date|priority|status|estimate|timeline)|(?:for|on|to)\s+it\b|delete\s+it\b|remove\s+it\b|(?:the\s+)?(?:above|previous|earlier)\s+(?:task|one)?)\b/i;

const DATE_CHANGE_INTENT_RE =
  /\b(due\s+date|deadline|start\s+date|schedule|reschedule|gantt|timeline|date\s+to|starts?\s+|itstarts?\s+)\b/i;

const RETRY_WITHOUT_DETAILS_RE =
  /^\s*(?:it\s+is\s+)?(?:still\s+not\s+(?:done|updated|scheduled|changed|fixed)|do\s+(?:this|it)(?:\s+for\s+(?:the\s+)?(?:above|previous|last|that|this)\s*(?:task|one)?)?|try\s+again|fix\s+(?:it|that|this)|not\s+(?:scheduled|updated)\s*(?:accordingly|yet)?)[.!?\s]*$/i;

function resolveEffectiveRetryPrompt(userText: string, history: BrainChatTurn[]): string {
  const clean = (userText || "").trim();
  const hasExplicitDates =
    Boolean(parseDateRangeIso(clean).startDateIso) ||
    Boolean(parseNaturalDateIso(clean)) ||
    /\b(urgent|high|low|normal|completed|in\s+progress|assign|rename|subtask|estimate)\b/i.test(clean);

  if (hasExplicitDates && !RETRY_WITHOUT_DETAILS_RE.test(clean)) return clean;

  const isBareFollowup =
    RETRY_WITHOUT_DETAILS_RE.test(clean) ||
    /\b(do\s+this\s+for|still\s+not\s+(?:done|scheduled|updated)|not\s+scheduled\s+accordingly)\b/i.test(clean);
  if (!isBareFollowup) return clean;

  for (let i = history.length - 1; i >= Math.max(0, history.length - 8); i -= 1) {
    const turn = history[i];
    if (turn.role !== "user") continue;
    const prev = (turn.content || "").trim();
    if (!prev || prev.toLowerCase() === clean.toLowerCase() || RETRY_WITHOUT_DETAILS_RE.test(prev)) {
      continue;
    }
    if (
      parseDateRangeIso(prev).startDateIso ||
      parseNaturalDateIso(prev) ||
      /\b(gantt|schedule|timeline|priority|assign|subtask|estimate|rename|status)\b/i.test(prev)
    ) {
      return `${clean} — previous request: ${prev}`;
    }
  }
  return clean;
}

// ---------------------------------------------------------------------------
// Deterministic Task Parser (Offline Fallback + Unit-Test Surface)
// ---------------------------------------------------------------------------

export type ParsedTaskFields = {
  title: string;
  targetQuery: string;
  priority: "urgent" | "high" | "normal" | "low" | null;
  status: "todo" | "in_progress" | "completed" | null;
  startDateIso: string | null;
  dueDateIso: string | null;
  estimate: string | null;
  estimateMinutes: number | null;
  assignees: string[];
  listName: string | null;
  spaceName: string | null;
  subtasks: string[];
  checklistItems: string[];
  comment: string | null;
  preferMostRecentlyCreated: boolean;
  wantsDateChange: boolean;
};

export function parseTaskRequest(userText: string, referenceDate?: Date): ParsedTaskFields {
  const clean = (userText || "").trim();
  const normalizedForDates = clean.replace(/\bit(starts?|starting)\b/gi, "it $1");
  const lower = normalizedForDates.toLowerCase();

  // 1. Priority
  let priority: ParsedTaskFields["priority"] = null;
  if (/\b(urgent|critical|p1)\b/i.test(lower)) priority = "urgent";
  else if (/\bhigh(?:\s+priority)?\b/i.test(lower)) priority = "high";
  else if (/\blow(?:\s+priority)?\b/i.test(lower)) priority = "low";
  else if (/\bnormal(?:\s+priority)?\b/i.test(lower)) priority = "normal";

  // 2. Status
  let status: ParsedTaskFields["status"] = null;
  if (/\b(completed|complete|done|closed)\b/i.test(lower) && !/\bnot\s+done\b/i.test(lower)) {
    status = "completed";
  } else if (/\bin\s*progress\b/i.test(lower)) {
    status = "in_progress";
  } else if (/\bto\s*do\b/i.test(lower)) {
    status = "todo";
  }

  // 3. Date Range FIRST ("itstart today and its deadline is after 3 days", "from tomorrow till 3 days")
  let { startDateIso, dueDateIso } = parseDateRangeIso(normalizedForDates, referenceDate);

  // 4. Separate explicit Start Date / Due Date clauses (never overwrite range!)
  if (!startDateIso) {
    const startMatch = normalizedForDates.match(
      new RegExp(
        `\\b(?:start(?:s|ing)?(?:\\s+date)?(?:\\s+(?:is|on|at|to|from))?|begins?(?:\\s+on)?)\\s+(${SINGLE_DATE_EXPR})\\b`,
        "i"
      )
    );
    if (startMatch?.[1]) {
      startDateIso = parseNaturalDateIso(startMatch[1], referenceDate);
    }
  }

  if (!dueDateIso) {
    const dueMatch = normalizedForDates.match(
      new RegExp(
        `\\b(?:due(?:\\s+date)?(?:\\s+(?:is|on|at|by|to))?|deadline(?:\\s+(?:is|on|at|by|to))?|by|before|ends?(?:\\s+on)?)\\s+(${SINGLE_DATE_EXPR})\\b`,
        "i"
      )
    );
    if (dueMatch?.[1]) {
      // Only interpret relative "after N days" relative to startDateIso if startDateIso was found!
      const refForDue = startDateIso ? new Date(startDateIso) : referenceDate;
      dueDateIso = parseNaturalDateIso(dueMatch[1], refForDue);
    }
  }

  // 5. Standalone single date fallback ("Make a new task for tomorrow named AI", "set date to 18 december")
  //    CRITICAL: Only fall back when NO startDateIso was explicitly parsed, so "starts today" NEVER becomes dueDate!
  if (!dueDateIso && !startDateIso) {
    const forDate = normalizedForDates.match(
      new RegExp(`\\b(?:for|on|to|until|till)\\s+(${SINGLE_DATE_EXPR})\\b`, "i")
    );
    if (forDate?.[1]) {
      dueDateIso = parseNaturalDateIso(forDate[1], referenceDate);
    } else if (/\b(due|deadline|date|schedule|reschedule|tomorrow|today)\b/i.test(lower)) {
      const anySingle = normalizedForDates.match(new RegExp(`\\b(${SINGLE_DATE_EXPR})\\b`, "i"));
      if (anySingle?.[1]) {
        dueDateIso = parseNaturalDateIso(anySingle[1], referenceDate);
      }
    }
  }

  // 6. Time estimate
  let estimate: string | null = null;
  let estimateMinutes: number | null = null;
  const estMatch = clean.match(
    /\b(?:estimate(?:d)?(?:\s+at|\s+of|\s+to)?|time\s+estimate(?:\s+to)?|est\.?|duration(?:\s+of)?)\s*(?:is\s+|to\s+)?(\d+(?:\.\d+)?\s*(?:h|hr|hrs|hours?|m|min|mins|minutes?|d|day|days)(?:\s+\d+\s*(?:m|min|mins|minutes?))?)\b/i
  );
  if (estMatch?.[1]) {
    estimate = estMatch[1].trim();
    estimateMinutes = parseDurationMinutes(estimate);
  }

  // 7. Assignees
  const assignees: string[] = [];
  const assignMatch = clean.match(
    /\b(?:assign(?:ed)?(?:\s+it|\s+this|\s+that)?\s+to|reassign(?:\s+it)?\s+to)\s+([A-Za-z0-9._%+-@ ]+?)(?=\s+(?:with|due|start|by|in\s+|on\s+|for\s+|and\s+(?:set|add|due|change|move|estimate))|[.,!?]|$)/i
  );
  if (assignMatch?.[1]) {
    for (const part of assignMatch[1].split(/\s*(?:,|&|\band\b)\s*/i)) {
      const trimmed = part.trim();
      if (trimmed) assignees.push(trimmed);
    }
  }

  // 8. List / Space hints
  const listMatch = clean.match(/\bin\s+(?:the\s+)?["']?([A-Za-z0-9 _-]{2,40})["']?\s+list\b/i);
  const spaceMatch = clean.match(/\bin\s+(?:the\s+)?["']?([A-Za-z0-9 _-]{2,40})["']?\s+space\b/i);

  // 9. Subtasks & Checklists
  const subtasks: string[] = [];
  const checklistItems: string[] = [];
  const subMatch = clean.match(
    /\b(?:subtasks?|sub-tasks?)(?:\s+to\s+(?:it|this|that|the\s+task))?\s*[:\-]\s*(.+)$/i
  );
  if (subMatch?.[1]) {
    for (const item of subMatch[1].split(/\s*(?:,|;|\band\b)\s*/i)) {
      const t = item.trim().replace(/^["']|["'.]+$/g, "");
      if (t) subtasks.push(t);
    }
  }
  const clMatch = clean.match(/\bchecklist(?:\s+items?)?\s*[:\-]\s*(.+)$/i);
  if (clMatch?.[1]) {
    for (const item of clMatch[1].split(/\s*(?:,|;|\band\b)\s*/i)) {
      const t = item.trim().replace(/^["']|["'.]+$/g, "");
      if (t) checklistItems.push(t);
    }
  }

  // 10. Comment text
  let comment: string | null = null;
  const commentMatch = clean.match(/\bcomment(?:\s+on\s+[^:"']+)?\s*[:\-]\s*["']?(.+?)["']?$/i);
  if (commentMatch?.[1]) comment = commentMatch[1].trim();

  // 11. Extract Task Title cleanly (strip date/priority/assignee modifiers)
  let title = "";
  const quoted = clean.match(/["']([^"']{2,140})["']/);
  if (quoted?.[1]) {
    title = quoted[1].trim();
  } else {
    const named = clean.match(
      /\b(?:called|named|titled)\s+(.+?)(?=\s+(?:due|start(?:s|ing)?|from\s+|for\s+\d|for\s+(?:today|tomorrow)|with\s+|assign|in\s+the\s+|estimate|priority)|[.,!?]|$)/i
    );
    if (named?.[1]) {
      title = named[1].trim();
    } else {
      const created = clean.match(
        /\b(?:create|add|make|open|spin\s+up)\s+(?:a\s+|an\s+|me\s+a\s+)?(?:new\s+)?(?:(?:urgent|high|low|normal)\s+(?:priority\s+)?)?(?:task|todo|to-do|ticket|bug)(?:\s+(?:for|on)\s+(?:today|tomorrow|next\s+\w+))?(?:\s+(?:called|named|titled|to|for|:|-))?\s+(.+?)(?=\s+(?:due|start(?:s|ing)?|from\s+|with\s+|assign|in\s+the\s+|estimate|priority)|[.,!?]|$)/i
      );
      if (created?.[1]) {
        title = created[1].trim();
      }
    }
  }
  // Strip stray leading/trailing prepositions or date words from title
  title = title
    .replace(/^(?:called|named|titled|to|for)\s+/i, "")
    .replace(/\s+(?:due|by|on|for)\s+(?:today|tomorrow|next\s+\w+).*$/i, "")
    .trim();

  // 12. Target Query for updates/deletes when naming an existing task
  let targetQuery = "";
  const renameMatch = clean.match(/\brename\s+(?:the\s+)?(?:task\s+)?(.+?)\s+to\s+(.+)$/i);
  if (renameMatch?.[1] && renameMatch?.[2]) {
    targetQuery = renameMatch[1].trim().replace(/^["']|["']$/g, "");
    title = renameMatch[2].trim().replace(/^["']|["']$/g, "");
  } else {
    const editNamed = clean.match(
      /\b(?:edit|update|reschedule|schedule|delete|remove|assign|mark|change)\s+(?:the\s+)?(?:previous\s+|above\s+|existing\s+)?(?:task\s+)?["']?([A-Za-z0-9 _-]{2,60})["']?(?=\s+(?:to|from|due|start|as|priority|status|estimate)|[.,!?]|$)/i
    );
    if (editNamed?.[1]) {
      const candidate = editNamed[1].trim();
      const generic =
        /^(?:it|this|that|this\s+task|that\s+task|this\s+due\s+date|the\s+task|my\s+recently\s+made\s+task|my\s+latest\s+task|my\s+last\s+task|above\s+task|previous\s+task|its\s+\w+|due\s+date|start\s+date|priority|status|deadline)$/i;
      if (!generic.test(candidate)) {
        targetQuery = candidate;
      }
    }
  }

  return {
    title,
    targetQuery,
    priority,
    status,
    startDateIso,
    dueDateIso,
    estimate,
    estimateMinutes,
    assignees,
    listName: listMatch?.[1]?.trim() ?? null,
    spaceName: spaceMatch?.[1]?.trim() ?? null,
    subtasks,
    checklistItems,
    comment,
    preferMostRecentlyCreated: MOST_RECENTLY_CREATED_RE.test(clean),
    wantsDateChange: DATE_CHANGE_INTENT_RE.test(normalizedForDates),
  };
}

// ---------------------------------------------------------------------------
// Primary LLM Structured Extraction Prompt Builder
// ---------------------------------------------------------------------------

async function extractTaskPlanWithLlm(params: {
  userInput: string;
  intent: string;
  apiModel: string;
  recentEntities: ActiveEntity[];
  recentTasks: RecentWorkspaceTask[];
  shortTermHistory: BrainChatTurn[];
  todayDate?: Date;
}): Promise<TaskActionPlan | null> {
  const today = params.todayDate ?? new Date();
  const weekday = today.toLocaleDateString("en-US", { weekday: "long" });
  const isoToday = toLocalDateString(today);

  const entitiesBlock =
    params.recentEntities
      .filter((e) => e.status !== "deleted" && e.entityType === "task")
      .slice(0, 6)
      .map((e, idx) =>
        idx === 0
          ? `0. [MOST RECENTLY ACTED ON] id=${e.entityId || "unknown"} | title="${e.title}"`
          : `${idx}. id=${e.entityId || "unknown"} | title="${e.title}"`
      )
      .join("\n") || "None";

  const recentTasksBlock =
    params.recentTasks
      .slice(0, 10)
      .map(
        (t, idx) =>
          `${idx}. id=${t.id} | title="${t.title}" | created_at=${t.createdAt ?? "unknown"} | start=${t.startDate ?? "none"} | due=${t.dueDate ?? "none"}`
      )
      .join("\n") || "None";

  const historyBlock =
    params.shortTermHistory
      .slice(-4)
      .map((h) => `${h.role.toUpperCase()}: ${h.content.slice(0, 260)}`)
      .join("\n") || "None";

  const systemPrompt = `You are a precision ClickUp Task Action Extractor.
Today is ${weekday}, ${isoToday}.

Extract the user's exact task action into the JSON schema following these STRICT rules:
1. TARGET RESOLUTION:
   - If the user says "this", "it", "this task", "that task", "this due date", "its deadline", or "the above task", ALWAYS set useLastReferenced=true and targetTaskId to RECENT_ENTITIES index 0 ([MOST RECENTLY ACTED ON])! NEVER switch to a different task.
   - If the user says "my recently made task", "my latest created task", or "the last task I created", ALWAYS set useMostRecentlyCreated=true and targetTaskId to RECENT_WORKSPACE_TASKS index 0 (newest created_at DESC).
2. DATE EXTRACTION (YYYY-MM-DD):
   - Convert ALL natural dates (day-first like "18 december", month-first like "Dec 18", relative like "today", "tomorrow", "after 3 days", "for 3 days", "next Friday", or typos like "itstart today") into exact YYYY-MM-DD strings grounded on today = ${isoToday}.
   - "starts today and deadline is after 3 days" -> startDate="${isoToday}", dueDate = today + 3 days. NEVER put startDate into dueDate!
   - If the user asks to change ONLY dueDate (e.g., "Make this due date to 18 december"), set startDate=null and dueDate="2026-12-18" so the existing start_date is preserved!
   - If the user asks to set an impossible or unreadable date (e.g. "32 February" or "someday blurg"), set startDate=null, dueDate=null, dateParseFailed=true.
3. SURGICAL FIELDS:
   - Leave priority, status, timeEstimateMinutes, title as null unless explicitly requested in the prompt.

RECENT_ENTITIES (strictly newest-first):
${entitiesBlock}

RECENT_WORKSPACE_TASKS (ordered by created_at DESC):
${recentTasksBlock}

RECENT_CONVERSATION (last 4 turns):
${historyBlock}`;

  const { parsed } = await invokeStructuredModel(
    TaskActionPlanSchema,
    [
      new SystemMessage(systemPrompt),
      new HumanMessage(`Supervisor intent hint: ${params.intent}\nUser message: ${params.userInput}`),
    ],
    params.apiModel,
    0
  );
  return parsed;
}

// ---------------------------------------------------------------------------
// Action Card Formatting Helpers
// ---------------------------------------------------------------------------

function buildTaskActionCard(params: {
  task: NonNullable<Awaited<ReturnType<typeof updateTaskTool>>["task"]>;
  subtitle: string;
  preferGantt?: boolean;
  deleted?: boolean;
}): BrainActionCard {
  const { task, subtitle, preferGantt, deleted } = params;
  const details: Record<string, string> = {
    Status: task.status,
    Priority: task.priority,
  };
  if (task.startDate) details["Start Date"] = task.startDate;
  if (task.dueDate) details["Due Date"] = task.dueDate;
  if (task.timeEstimate) details["Time Estimate"] = task.timeEstimate;
  if (task.spaceName && task.listName) {
    details["Location"] = `${task.spaceName} / ${task.listName}`;
  } else if (task.listName) {
    details["List"] = task.listName;
  }
  if (task.assignees && task.assignees.length > 0) {
    details["Assignees"] = task.assignees.join(", ");
  }
  if (task.subtasks && task.subtasks.length > 0) {
    details["Subtasks"] = String(task.subtasks.length);
  }
  if (preferGantt) {
    details["View"] = "Gantt View";
  }

  const badges: string[] = [task.priority];
  if (task.startDate) badges.push(`Start: ${task.startDate}`);
  if (task.dueDate) badges.push(`Due: ${task.dueDate}`);
  if (task.timeEstimate) badges.push(task.timeEstimate);
  if (preferGantt) badges.push("Gantt Scheduled");

  return {
    entityId: task.id,
    entityType: "task",
    title: task.title,
    subtitle,
    href: preferGantt && task.ganttHref ? task.ganttHref : task.href,
    badges,
    details,
    status: deleted ? "deleted" : "active",
  };
}

// ---------------------------------------------------------------------------
// LangGraph Node: `task_agent`
// ---------------------------------------------------------------------------

export async function taskAgentNode(state: BrainGraphState): Promise<Partial<BrainGraphState>> {
  const ctx = state.execCtx;
  if (!ctx || !ctx.supabase) {
    return {
      agentLabel: "Task Agent",
      finalResponse:
        "I couldn't reach your workspace database session to execute this task action. Please refresh and try again.",
      executedActions: [],
      connected: false,
    };
  }

  const rawInput = state.userInput || "";
  const effectivePrompt = resolveEffectiveRetryPrompt(rawInput, state.shortTermHistory);
  const recentTasks = state.workspaceMeta.recentTasks ?? [];
  const latestTaskEntity = getLatestEntity(state.recentEntities, "task");

  // 1. Run deterministic parser as baseline & validation layer
  const det = parseTaskRequest(effectivePrompt);

  // 2. Run primary Gemini Zod structured extraction when API key is available
  const llmPlan = await extractTaskPlanWithLlm({
    userInput: effectivePrompt,
    intent: state.intent,
    apiModel: state.apiModel,
    recentEntities: state.recentEntities,
    recentTasks,
    shortTermHistory: state.shortTermHistory,
  });

  // 3. Merge LLM plan + hard deterministic invariants
  //    CRITICAL INVARIANT A: Explicit "my recently made task" ALWAYS targets newest created_at DESC!
  //    CRITICAL INVARIANT B: Explicit pronoun ("this", "it", "this due date") ALWAYS targets recentEntities[0]!
  const explicitlyRecentlyMade = det.preferMostRecentlyCreated || Boolean(llmPlan?.useMostRecentlyCreated);
  const explicitlyPronounRef =
    !explicitlyRecentlyMade &&
    (LAST_REFERENCED_PRONOUN_RE.test(rawInput) || Boolean(llmPlan?.useLastReferenced));

  let operation: TaskActionPlan["operation"] = llmPlan?.operation ?? "update";
  if (!llmPlan) {
    if (state.intent === "create_task") operation = "create";
    else if (state.intent === "delete_task") operation = "delete";
    else if (state.intent === "search_tasks") operation = "search";
    else if (state.intent === "add_subtasks") operation = "add_subtasks";
    else if (state.intent === "add_comment") operation = "comment";
    else if (state.intent === "schedule_gantt") operation = "schedule_gantt";
    else operation = "update";
  } else {
    // Respect explicit supervisor overrides on delete / Gantt / create when unambiguous
    if (state.intent === "delete_task") operation = "delete";
    else if (state.intent === "schedule_gantt" && operation === "search") operation = "schedule_gantt";
    else if (state.intent === "create_task" && /\b(create|make|add)\s+(?:a\s+)?(?:new\s+)?task\b/i.test(rawInput)) {
      operation = "create";
    }
  }

  // Resolve validated ISO dates (LLM primary, deterministic fallback)
  const llmStartIso = llmPlan?.startDate ? dateInputToIso(validateIsoDateString(llmPlan.startDate) ?? "") : null;
  const llmDueIso = llmPlan?.dueDate ? dateInputToIso(validateIsoDateString(llmPlan.dueDate) ?? "") : null;

  // Guard: If deterministic parser found an explicit multi-day range ("starts today and deadline is after 3 days")
  // and LLM accidentally collapsed only one date, keep BOTH dates from the deterministic range!
  let finalStartIso = llmStartIso || det.startDateIso;
  let finalDueIso = llmDueIso || det.dueDateIso;
  if (det.startDateIso && det.dueDateIso && (!llmStartIso || !llmDueIso)) {
    finalStartIso = det.startDateIso;
    finalDueIso = det.dueDateIso;
  }

  // Resolve target task strictly:
  let targetTaskId: string | null = null;
  let targetQuery = det.targetQuery || llmPlan?.targetTaskTitle || "";
  if (explicitlyRecentlyMade) {
    targetTaskId = recentTasks[0]?.id ?? null;
    targetQuery = "";
  } else if (explicitlyPronounRef && latestTaskEntity?.entityId) {
    targetTaskId = latestTaskEntity.entityId;
    targetQuery = "";
  } else if (llmPlan?.targetTaskId && !targetQuery) {
    targetTaskId = llmPlan.targetTaskId;
  } else if (!targetQuery && latestTaskEntity?.entityId && operation !== "create" && operation !== "search") {
    targetTaskId = latestTaskEntity.entityId;
  }

  const finalPriority = llmPlan?.priority ?? det.priority;
  const finalStatus = llmPlan?.status ?? det.status;
  const finalEstimateMinutes = llmPlan?.timeEstimateMinutes ?? det.estimateMinutes;
  const finalAssignees =
    llmPlan?.assignees && llmPlan.assignees.length > 0 ? llmPlan.assignees : det.assignees;
  const finalSubtasks =
    llmPlan?.subtasks && llmPlan.subtasks.length > 0 ? llmPlan.subtasks : det.subtasks;
  const finalChecklist =
    llmPlan?.checklistItems && llmPlan.checklistItems.length > 0
      ? llmPlan.checklistItems
      : det.checklistItems;

  // -------------------------------------------------------------------------
  // Dispatch to Direct In-Process Supabase Task Tools
  // -------------------------------------------------------------------------

  // 1. CREATE TASK
  if (operation === "create") {
    const title = (llmPlan?.title || det.title || "New Workspace Task").trim();
    const res = await createTaskTool(ctx, {
      title,
      description: llmPlan?.details ?? "",
      priority: finalPriority,
      status: finalStatus,
      startDate: finalStartIso,
      dueDate: finalDueIso,
      timeEstimateMinutes: finalEstimateMinutes,
      assignees: finalAssignees,
      listName: llmPlan?.listName ?? det.listName,
      spaceName: llmPlan?.spaceName ?? det.spaceName,
      subtasks: finalSubtasks,
    });

    if (!res.ok || !res.task) {
      return {
        agentLabel: "Task Agent",
        finalResponse: res.error || "I couldn't create that task right now.",
        executedActions: [],
        connected: Boolean(llmPlan),
      };
    }

    const t = res.task;
    const card = buildTaskActionCard({
      task: t,
      subtitle: `Created in ${t.spaceName ?? "Space"} / ${t.listName ?? "List"}`,
    });
    const summaryBits = [`Priority: **${t.priority}**`];
    if (t.startDate) summaryBits.push(`Start Date: **${t.startDate}**`);
    if (t.dueDate) summaryBits.push(`Due Date: **${t.dueDate}**`);
    if (t.timeEstimate) summaryBits.push(`Estimate: **${t.timeEstimate}**`);
    if (t.assignees && t.assignees.length > 0) summaryBits.push(`Assigned to: **${t.assignees.join(", ")}**`);

    return {
      agentLabel: "Task Agent",
      finalResponse: `Created the ClickUp task **${t.title}** in **${t.spaceName ?? "Space"} / ${t.listName ?? "List"}** (${summaryBits.join(" · ")}).`,
      executedActions: [card],
      connected: Boolean(llmPlan),
    };
  }

  // 2. SEARCH TASKS
  if (operation === "search") {
    const res = await searchTasksTool(ctx, {
      query: targetQuery || undefined,
      status: finalStatus,
      priority: finalPriority,
    });
    if (!res.ok) {
      return {
        agentLabel: "Task Agent",
        finalResponse: res.error || "Could not search tasks right now.",
        executedActions: [],
        connected: Boolean(llmPlan),
      };
    }
    const items = res.tasks ?? [];
    if (items.length === 0) {
      return {
        agentLabel: "Task Agent",
        finalResponse: "No matching active tasks were found in this workspace.",
        executedActions: [],
        connected: Boolean(llmPlan),
      };
    }
    const lines = items.slice(0, 10).map((t) => {
      const dates = [t.startDate ? `Start ${t.startDate}` : null, t.dueDate ? `Due ${t.dueDate}` : null]
        .filter(Boolean)
        .join(" → ");
      return `- **${t.title}** (${t.status} · ${t.priority}${dates ? ` · ${dates}` : ""}) in *${t.listName}*`;
    });
    return {
      agentLabel: "Task Agent",
      finalResponse: `Found **${items.length}** active task${items.length === 1 ? "" : "s"}:\n${lines.join("\n")}`,
      executedActions: [],
      connected: Boolean(llmPlan),
    };
  }

  // 3. ADD SUBTASKS / CHECKLIST
  if (operation === "add_subtasks") {
    if (finalSubtasks.length === 0 && finalChecklist.length === 0) {
      return {
        agentLabel: "Task Agent",
        finalResponse:
          "Please list the subtask or checklist items you'd like me to add (for example: `Add subtasks: Write API docs, Run load tests`).",
        executedActions: [],
        connected: Boolean(llmPlan),
      };
    }
    const res = await addSubtasksOrChecklistTool(ctx, {
      taskId: targetTaskId,
      query: targetQuery,
      subtasks: finalSubtasks,
      checklistItems: finalChecklist,
    });
    if (!res.ok || !res.task) {
      return {
        agentLabel: "Task Agent",
        finalResponse: res.error || "Could not attach subtasks to that task.",
        executedActions: [],
        connected: Boolean(llmPlan),
      };
    }
    const t = res.task;
    const count = (t.subtasksAdded?.length ?? 0) + (t.checklistItemsAdded?.length ?? 0);
    const card = buildTaskActionCard({
      task: t,
      subtitle: `Added ${count} item${count === 1 ? "" : "s"}`,
    });
    return {
      agentLabel: "Task Agent",
      finalResponse: `Added **${count}** item${count === 1 ? "" : "s"} to **${t.title}**.`,
      executedActions: [card],
      connected: Boolean(llmPlan),
    };
  }

  // 4. POST COMMENT
  if (operation === "comment") {
    const commentBody = llmPlan?.comment || det.comment;
    if (!commentBody) {
      return {
        agentLabel: "Task Agent",
        finalResponse: "Please include the comment text you want me to post on the task.",
        executedActions: [],
        connected: Boolean(llmPlan),
      };
    }
    const res = await addTaskCommentTool(ctx, {
      taskId: targetTaskId,
      query: targetQuery,
      comment: commentBody,
    });
    if (!res.ok || !res.task) {
      return {
        agentLabel: "Task Agent",
        finalResponse: res.error || "Could not post comment on that task.",
        executedActions: [],
        connected: Boolean(llmPlan),
      };
    }
    const card = buildTaskActionCard({
      task: res.task,
      subtitle: "Comment added",
    });
    return {
      agentLabel: "Task Agent",
      finalResponse: `Posted your comment on **${res.task.title}**.`,
      executedActions: [card],
      connected: Boolean(llmPlan),
    };
  }

  // 5. DELETE TASK (RBAC enforced)
  if (operation === "delete") {
    const res = await deleteTaskTool(ctx, {
      taskId: targetTaskId,
      query: targetQuery,
    });
    if (!res.ok || !res.task) {
      return {
        agentLabel: "Task Agent",
        finalResponse: res.error || "Could not delete that task.",
        executedActions: [],
        connected: Boolean(llmPlan),
      };
    }
    const card = buildTaskActionCard({
      task: res.task,
      subtitle: "Moved to Trash",
      deleted: true,
    });
    return {
      agentLabel: "Task Agent",
      finalResponse: `Deleted task **${res.task.title}** (moved to workspace Trash).`,
      executedActions: [card],
      connected: Boolean(llmPlan),
    };
  }

  // 6. UPDATE / SCHEDULE GANTT TASK
  const isRename = /\brename\b/i.test(rawInput);
  const newTitle = isRename ? llmPlan?.title || det.title || null : null;

  const hasAnyUpdateField = Boolean(
    newTitle ||
      finalStatus ||
      finalPriority ||
      finalStartIso ||
      finalDueIso ||
      finalEstimateMinutes ||
      finalAssignees.length > 0 ||
      llmPlan?.listName ||
      det.listName ||
      llmPlan?.details
  );

  // ANTI-SILENT-NO-OP GUARD: If the user asked to update a date/field and nothing parsed cleanly,
  // NEVER fake an update or fall back to today's date!
  if (!hasAnyUpdateField || llmPlan?.dateParseFailed) {
    return {
      agentLabel: "Task Agent",
      finalResponse:
        det.wantsDateChange || llmPlan?.dateParseFailed
          ? "I couldn't clearly parse the exact date you want to set. Please specify a clear date (for example, `18 December`, `2026-12-18`, or `from tomorrow for 3 days`) and I'll update the task right away."
          : "I couldn't tell which field you'd like me to change on that task. Let me know the exact update (such as a Start Date, Due Date, Priority, Estimate, Status, or Assignee).",
      executedActions: [],
      connected: Boolean(llmPlan),
    };
  }

  const res = await updateTaskTool(ctx, {
    taskId: targetTaskId,
    query: targetQuery,
    preferMostRecentlyCreated: explicitlyRecentlyMade,
    newTitle,
    status: finalStatus,
    priority: finalPriority,
    startDate: finalStartIso,
    dueDate: finalDueIso,
    timeEstimateMinutes: finalEstimateMinutes,
    description: llmPlan?.details ?? null,
    listName: llmPlan?.listName ?? det.listName,
    assignees: finalAssignees,
  });

  if (!res.ok || !res.task) {
    return {
      agentLabel: "Task Agent",
      finalResponse: res.error || "Could not update that task right now.",
      executedActions: [],
      connected: Boolean(llmPlan),
    };
  }

  const t = res.task;
  const preferGantt = operation === "schedule_gantt" || /\bgantt\b/i.test(effectivePrompt);
  const card = buildTaskActionCard({
    task: t,
    subtitle: preferGantt
      ? `Scheduled on Gantt (${t.spaceName ?? "Space"} / ${t.listName ?? "List"})`
      : `Updated in ${t.spaceName ?? "Space"} / ${t.listName ?? "List"}`,
    preferGantt,
  });

  const summaryBits: string[] = [];
  if (t.startDate) summaryBits.push(`Start Date: **${t.startDate}**`);
  if (t.dueDate) summaryBits.push(`Due Date: **${t.dueDate}**`);
  if (finalPriority) summaryBits.push(`Priority: **${t.priority}**`);
  if (finalStatus) summaryBits.push(`Status: **${t.status}**`);
  if (t.timeEstimate && finalEstimateMinutes) summaryBits.push(`Estimate: **${t.timeEstimate}**`);
  if (t.assignees && t.assignees.length > 0) summaryBits.push(`Assigned to: **${t.assignees.join(", ")}**`);

  const headline = preferGantt
    ? `Scheduled **${t.title}** on the Gantt timeline`
    : `Updated the ClickUp task **${t.title}**`;

  return {
    agentLabel: "Task Agent",
    finalResponse: `${headline} in **${t.spaceName ?? "Space"} / ${t.listName ?? "List"}**${summaryBits.length > 0 ? ` (${summaryBits.join(" · ")})` : ""}.`,
    executedActions: [card],
    connected: Boolean(llmPlan),
  };
}
