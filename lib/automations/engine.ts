/**
 * ClickUp Automations Engine (Pure Evaluation, Dry-Run Simulation, Variable Interpolation,
 * Relative Due Dates, Loop Depth Guard, and Plain-English Rule Summaries).
 */

import { formatMinutesLabel } from "@/lib/dateHelpers";
import {
  formatActionLabel,
  formatFieldLabel,
  formatOperatorLabel,
  formatPriorityLabel,
  formatStatusLabel,
} from "@/lib/formatLabels";

export const MAX_AUTOMATION_DEPTH = 3;

export type AutomationTriggerKind =
  | "task_created"
  | "status_changed"
  | "priority_changed"
  | "assignee_changed"
  | "due_date_changed"
  | "due_date_arrived"
  | "start_date_changed"
  | "estimate_changed"
  | "tag_added"
  | "tag_removed"
  | "comment_added"
  | "subtasks_completed"
  | "task_moved";

export type AutomationConditionField =
  | "status"
  | "priority"
  | "list_id"
  | "task_name"
  | "assignee"
  | "tag"
  | "due_date"
  | "time_estimate_minutes";

export type AutomationConditionOperator =
  | "eq"
  | "neq"
  | "contains"
  | "not_contains"
  | "gt"
  | "lt"
  | "is_set"
  | "is_empty";

export type AutomationConditionRule = {
  field: AutomationConditionField;
  operator: AutomationConditionOperator;
  value: string;
};

export type AutomationConditionsV2 = {
  combinator: "AND" | "OR";
  rules: AutomationConditionRule[];
  triggerFrom?: string;
  triggerTo?: string;
};

export type AutomationActionV2 =
  | { type: "assign"; user_id: string }
  | { type: "set_status"; status: string }
  | { type: "set_priority"; priority: string }
  | { type: "comment"; body: string }
  | { type: "add_tag"; tag: string }
  | { type: "remove_tag"; tag: string }
  | { type: "set_due_date"; due_date: string }
  | { type: "set_estimate"; minutes: number }
  | { type: "move_list"; list_id: string }
  | { type: "create_subtask"; name: string }
  | { type: "inbox"; user_id: string; title: string };

export type AutomationScopeType = "workspace" | "space" | "folder" | "list";

export type EvaluatableTask = {
  id: string;
  taskName: string;
  status: string;
  priority: string;
  listId: string;
  spaceId?: string | null;
  folderId?: string | null;
  dueDate?: string | null;
  startDate?: string | null;
  timeEstimateMinutes?: number | null;
  assigneeIds?: string[];
  tags?: string[];
};

export type ConditionEvalDetail = {
  rule: AutomationConditionRule;
  label: string;
  actual: string;
  passed: boolean;
};

export type DryRunResult = {
  scopeMatched: boolean;
  conditionsMatched: boolean;
  wouldExecute: boolean;
  conditionDetails: ConditionEvalDetail[];
  predictedActions: string[];
  beforeSummary: Record<string, string>;
  afterSummary: Record<string, string>;
};

export const TRIGGER_CATALOG: Array<{
  kind: AutomationTriggerKind;
  category: string;
  label: string;
  shortLabel: string;
}> = [
  { kind: "status_changed", category: "Status & Workflow", label: "When task status changes", shortLabel: "Status changes" },
  { kind: "task_created", category: "Status & Workflow", label: "When a task is created", shortLabel: "Task created" },
  { kind: "task_moved", category: "Status & Workflow", label: "When a task moves to a list", shortLabel: "Task moved" },
  { kind: "subtasks_completed", category: "Status & Workflow", label: "When all subtasks are completed", shortLabel: "All subtasks done" },
  { kind: "priority_changed", category: "Priority & Tags", label: "When task priority changes", shortLabel: "Priority changes" },
  { kind: "tag_added", category: "Priority & Tags", label: "When a tag is added", shortLabel: "Tag added" },
  { kind: "tag_removed", category: "Priority & Tags", label: "When a tag is removed", shortLabel: "Tag removed" },
  { kind: "assignee_changed", category: "People & Collaboration", label: "When assignee changes", shortLabel: "Assignee changes" },
  { kind: "comment_added", category: "People & Collaboration", label: "When a comment is added", shortLabel: "Comment added" },
  { kind: "due_date_changed", category: "Dates & Estimates", label: "When due date changes", shortLabel: "Due date changes" },
  { kind: "start_date_changed", category: "Dates & Estimates", label: "When start date changes", shortLabel: "Start date changes" },
  { kind: "estimate_changed", category: "Dates & Estimates", label: "When time estimate changes", shortLabel: "Time estimate changes" },
];

/**
 * Resolves relative due date expressions ("today", "tomorrow", "+2d", "+1w")
 * or exact "YYYY-MM-DD" strings into canonical midday-UTC ISO timestamps.
 */
export function resolveRelativeDueDate(spec: string, now = new Date()): string | null {
  const cleaned = String(spec ?? "").trim().toLowerCase();
  if (!cleaned) return null;

  const base = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12, 0, 0));
  if (cleaned === "today") return base.toISOString();
  if (cleaned === "tomorrow" || cleaned === "+1d") {
    base.setUTCDate(base.getUTCDate() + 1);
    return base.toISOString();
  }
  const dayMatch = cleaned.match(/^\+(\d+)d$/);
  if (dayMatch) {
    base.setUTCDate(base.getUTCDate() + Number(dayMatch[1]));
    return base.toISOString();
  }
  const weekMatch = cleaned.match(/^\+(\d+)w$/);
  if (weekMatch) {
    base.setUTCDate(base.getUTCDate() + Number(weekMatch[1]) * 7);
    return base.toISOString();
  }
  const isoMatch = cleaned.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]}T12:00:00.000Z`;
  }
  return null;
}

/**
 * Interpolates ClickUp automation tokens cleanly into human prose with zero leaked `{{...}}`.
 */
export function interpolateAutomationTemplate(
  template: string,
  task: Pick<EvaluatableTask, "taskName" | "status" | "priority" | "dueDate" | "timeEstimateMinutes">
): string {
  const dueStr = task.dueDate ? String(task.dueDate).slice(0, 10) : "Unscheduled";
  const estStr =
    task.timeEstimateMinutes && task.timeEstimateMinutes > 0
      ? formatMinutesLabel(task.timeEstimateMinutes)
      : "No estimate";

  return String(template ?? "")
    .replace(/\{\{\s*task_name\s*\}\}/gi, task.taskName || "Task")
    .replace(/\{\{\s*status\s*\}\}/gi, formatStatusLabel(task.status))
    .replace(/\{\{\s*priority\s*\}\}/gi, formatPriorityLabel(task.priority))
    .replace(/\{\{\s*due_date\s*\}\}/gi, dueStr)
    .replace(/\{\{\s*estimate\s*\}\}/gi, estStr)
    .replace(/\{\{[^}]+\}\}/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function evaluateScopeMatch(
  scopeType: AutomationScopeType,
  scopeId: string | null | undefined,
  task: Pick<EvaluatableTask, "listId" | "spaceId" | "folderId">
): boolean {
  if (!scopeId || scopeType === "workspace") return true;
  if (scopeType === "list") return task.listId === scopeId;
  if (scopeType === "folder") return task.folderId === scopeId;
  if (scopeType === "space") return task.spaceId === scopeId;
  return true;
}

/** Evaluates a single condition rule and returns both boolean pass and human-readable trace. */
export function evaluateSingleRule(
  rule: AutomationConditionRule,
  task: EvaluatableTask
): ConditionEvalDetail {
  const field = rule.field;
  const op = rule.operator || "eq";
  const val = String(rule.value ?? "").trim();
  const fieldLabel = formatFieldLabel(field);
  const opLabel =
    op === "is_set"
      ? "is set"
      : op === "is_empty"
        ? "is empty"
        : formatOperatorLabel(op);
  const valueLabel =
    op === "is_set" || op === "is_empty"
      ? ""
      : field === "status"
        ? formatStatusLabel(val)
        : field === "priority"
          ? formatPriorityLabel(val)
          : field === "time_estimate_minutes"
            ? formatMinutesLabel(Number(val))
            : val;
  const label = valueLabel ? `${fieldLabel} ${opLabel} ${valueLabel}` : `${fieldLabel} ${opLabel}`;

  if (field === "assignee") {
    const ids = task.assigneeIds ?? [];
    const actual = ids.length > 0 ? `${ids.length} assigned` : "Unassigned";
    let passed = false;
    if (op === "is_set") passed = ids.length > 0;
    else if (op === "is_empty") passed = ids.length === 0;
    else if (op === "neq") passed = !ids.includes(val);
    else passed = ids.includes(val);
    return { rule, label, actual, passed };
  }

  if (field === "tag") {
    const tags = (task.tags ?? []).map((t) => t.toLowerCase());
    const actual = tags.length > 0 ? (task.tags ?? []).join(", ") : "No tags";
    let passed = false;
    if (op === "is_set") passed = tags.length > 0;
    else if (op === "is_empty") passed = tags.length === 0;
    else if (op === "neq" || op === "not_contains") passed = !tags.includes(val.toLowerCase());
    else if (op === "contains") passed = tags.some((t) => t.includes(val.toLowerCase()));
    else passed = tags.includes(val.toLowerCase());
    return { rule, label, actual, passed };
  }

  if (field === "time_estimate_minutes") {
    const mins = task.timeEstimateMinutes ?? 0;
    const target = Number(val) || 0;
    const actual = mins > 0 ? formatMinutesLabel(mins) : "No estimate";
    let passed = false;
    if (op === "is_set") passed = mins > 0;
    else if (op === "is_empty") passed = mins === 0;
    else if (op === "gt") passed = mins > target;
    else if (op === "lt") passed = mins < target;
    else if (op === "neq") passed = mins !== target;
    else passed = mins === target;
    return { rule, label, actual, passed };
  }

  if (field === "due_date") {
    const actualDay = task.dueDate ? String(task.dueDate).slice(0, 10) : "";
    const actual = actualDay || "Unscheduled";
    let passed = false;
    if (op === "is_set") passed = Boolean(actualDay);
    else if (op === "is_empty") passed = !actualDay;
    else if (op === "gt") passed = Boolean(actualDay) && actualDay > val;
    else if (op === "lt") passed = Boolean(actualDay) && actualDay < val;
    else if (op === "neq") passed = actualDay !== val;
    else passed = actualDay === val;
    return { rule, label, actual, passed };
  }

  let rawActual = "";
  let actual = "";
  if (field === "status") {
    rawActual = task.status || "todo";
    actual = formatStatusLabel(rawActual);
  } else if (field === "priority") {
    rawActual = task.priority || "";
    actual = formatPriorityLabel(rawActual);
  } else if (field === "list_id") {
    rawActual = task.listId || "";
    actual = rawActual ? "Matched list" : "No list";
  } else {
    rawActual = task.taskName || "";
    actual = rawActual || "Untitled Task";
  }

  let passed = false;
  if (op === "is_set") passed = rawActual.trim().length > 0;
  else if (op === "is_empty") passed = rawActual.trim().length === 0;
  else if (op === "neq") passed = rawActual.toLowerCase() !== val.toLowerCase();
  else if (op === "contains") passed = rawActual.toLowerCase().includes(val.toLowerCase());
  else if (op === "not_contains") passed = !rawActual.toLowerCase().includes(val.toLowerCase());
  else passed = rawActual.toLowerCase() === val.toLowerCase();

  return { rule, label, actual, passed };
}

export function evaluateAutomationConditions(
  conditions: AutomationConditionsV2,
  task: EvaluatableTask
): { matched: boolean; details: ConditionEvalDetail[] } {
  const rules = conditions.rules ?? [];
  if (rules.length === 0) {
    return { matched: true, details: [] };
  }
  const details = rules.map((r) => evaluateSingleRule(r, task));
  const matched =
    conditions.combinator === "OR"
      ? details.some((d) => d.passed)
      : details.every((d) => d.passed);
  return { matched, details };
}

/** Recursion depth guard for chained automation runs. */
export function canRunAtDepth(depth: number): boolean {
  return Number.isFinite(depth) && depth >= 0 && depth < MAX_AUTOMATION_DEPTH;
}

export function formatActionHuman(
  action: AutomationActionV2,
  lookups?: { peopleById?: Map<string, string>; listsById?: Map<string, string> }
): string {
  switch (action.type) {
    case "set_status":
      return `Set Status to ${formatStatusLabel(action.status)}`;
    case "set_priority":
      return `Set Priority to ${formatPriorityLabel(action.priority)}`;
    case "add_tag":
      return `Add Tag "${action.tag}"`;
    case "remove_tag":
      return `Remove Tag "${action.tag}"`;
    case "assign":
      return `Assign to ${lookups?.peopleById?.get(action.user_id) ?? "Team Member"}`;
    case "set_due_date":
      return `Set Due Date to ${action.due_date === "today" ? "Today" : action.due_date}`;
    case "set_estimate":
      return `Set Time Estimate to ${formatMinutesLabel(action.minutes)}`;
    case "move_list":
      return `Move to List "${lookups?.listsById?.get(action.list_id) ?? "Target List"}"`;
    case "create_subtask":
      return `Create Subtask "${action.name}"`;
    case "comment":
      return `Post Comment`;
    case "inbox":
      return `Notify ${lookups?.peopleById?.get(action.user_id) ?? "Team Member"}`;
    default:
      return formatActionLabel((action as { type: string }).type);
  }
}

/** Builds a clean plain-English preview sentence for the Visual Flow Builder banner. */
export function describeAutomationRule(input: {
  triggerKind: AutomationTriggerKind;
  scopeType: AutomationScopeType;
  scopeName?: string;
  conditions: AutomationConditionsV2;
  actions: AutomationActionV2[];
  peopleById?: Map<string, string>;
  listsById?: Map<string, string>;
}): string {
  const triggerMeta =
    TRIGGER_CATALOG.find((t) => t.kind === input.triggerKind)?.label ?? "When a task updates";
  const transitionParts: string[] = [];
  if (input.conditions.triggerFrom) {
    const f =
      input.triggerKind === "status_changed"
        ? formatStatusLabel(input.conditions.triggerFrom)
        : formatPriorityLabel(input.conditions.triggerFrom);
    transitionParts.push(`from ${f}`);
  }
  if (input.conditions.triggerTo) {
    const t =
      input.triggerKind === "status_changed"
        ? formatStatusLabel(input.conditions.triggerTo)
        : formatPriorityLabel(input.conditions.triggerTo);
    transitionParts.push(`to ${t}`);
  }
  const scopePart =
    input.scopeType === "workspace"
      ? "in this Workspace"
      : `in ${input.scopeType.charAt(0).toUpperCase() + input.scopeType.slice(1)} "${input.scopeName || "Selected"}"`;

  const condPart =
    input.conditions.rules.length > 0
      ? ` if ${input.conditions.rules
          .map((r) => {
            const val =
              r.operator === "is_set" || r.operator === "is_empty"
                ? ""
                : r.field === "status"
                  ? formatStatusLabel(r.value)
                  : r.field === "priority"
                    ? formatPriorityLabel(r.value)
                    : r.field === "list_id"
                      ? input.listsById?.get(r.value) ?? "selected list"
                      : r.field === "assignee"
                        ? input.peopleById?.get(r.value) ?? "selected member"
                        : r.value;
            const opTxt =
              r.operator === "is_set"
                ? "is set"
                : r.operator === "is_empty"
                  ? "is empty"
                  : formatOperatorLabel(r.operator);
            return val ? `${formatFieldLabel(r.field)} ${opTxt} ${val}` : `${formatFieldLabel(r.field)} ${opTxt}`;
          })
          .join(` ${input.conditions.combinator} `)}`
      : "";

  const actionPart =
    input.actions.length > 0
      ? input.actions
          .map((a) => formatActionHuman(a, { peopleById: input.peopleById, listsById: input.listsById }))
          .join(", then ")
      : "no actions configured";

  return `${triggerMeta}${transitionParts.length ? ` ${transitionParts.join(" ")}` : ""} ${scopePart}${condPart} → ${actionPart}.`;
}

/** Simulates a rule against a real task without mutating Supabase (Dry-Run Evaluation). */
export function simulateAutomationDryRun(
  rule: {
    scopeType: AutomationScopeType;
    scopeId: string | null;
    conditions: AutomationConditionsV2;
    actions: AutomationActionV2[];
  },
  task: EvaluatableTask,
  lookups?: { peopleById?: Map<string, string>; listsById?: Map<string, string> }
): DryRunResult {
  const scopeMatched = evaluateScopeMatch(rule.scopeType, rule.scopeId, task);
  const { matched: conditionsMatched, details } = evaluateAutomationConditions(rule.conditions, task);
  const wouldExecute = scopeMatched && conditionsMatched;

  const beforeSummary: Record<string, string> = {
    Status: formatStatusLabel(task.status),
    Priority: formatPriorityLabel(task.priority),
    "Due Date": task.dueDate ? String(task.dueDate).slice(0, 10) : "Unscheduled",
    Estimate: task.timeEstimateMinutes ? formatMinutesLabel(task.timeEstimateMinutes) : "None",
  };
  const afterSummary: Record<string, string> = { ...beforeSummary };

  const predictedActions = rule.actions.map((act) => {
    if (act.type === "set_status") afterSummary.Status = formatStatusLabel(act.status);
    else if (act.type === "set_priority") afterSummary.Priority = formatPriorityLabel(act.priority);
    else if (act.type === "set_due_date") {
      const iso = resolveRelativeDueDate(act.due_date);
      afterSummary["Due Date"] = iso ? iso.slice(0, 10) : act.due_date;
    } else if (act.type === "set_estimate") {
      afterSummary.Estimate = formatMinutesLabel(act.minutes);
    } else if (act.type === "comment") {
      return `Post Comment: "${interpolateAutomationTemplate(act.body, task)}"`;
    }
    return formatActionHuman(act, lookups);
  });

  return {
    scopeMatched,
    conditionsMatched,
    wouldExecute,
    conditionDetails: details,
    predictedActions,
    beforeSummary,
    afterSummary,
  };
}
