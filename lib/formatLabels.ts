/**
 * Shared human-readable formatting helpers for ClickUp workspace UI.
 * Prevents raw enum keys (snake_case / SCREAMING_SNAKE_CASE), UUIDs,
 * bracketed tags, JSON dumps, or undefined/NaN strings from appearing in UI.
 */

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const KNOWN_ACRONYMS = new Set([
  "ai",
  "api",
  "csv",
  "dm",
  "html",
  "id",
  "json",
  "kpi",
  "mcp",
  "okr",
  "pdf",
  "prd",
  "qa",
  "rls",
  "sop",
  "sql",
  "sso",
  "ui",
  "url",
  "ux",
]);

const STATUS_LABELS: Record<string, string> = {
  todo: "To Do",
  to_do: "To Do",
  "to do": "To Do",
  open: "Open",
  not_started: "Not Started",
  backlog: "Backlog",
  in_progress: "In Progress",
  "in progress": "In Progress",
  in_review: "In Review",
  review: "In Review",
  blocked: "Blocked",
  waiting: "Waiting",
  completed: "Completed",
  complete: "Completed",
  done: "Done",
  closed: "Closed",
  cancelled: "Cancelled",
  canceled: "Cancelled",
  draft: "Draft",
  submitted: "Submitted",
  approved: "Approved",
  rejected: "Rejected",
  pending: "Pending",
  undone: "Undone",
  planned: "Planned",
  active: "Active",
  paused: "Paused",
  succeeded: "Succeeded",
  success: "Succeeded",
  skipped: "Skipped",
  failed: "Failed",
  error: "Failed",
  archived: "Archived",
};

const PRIORITY_LABELS: Record<string, string> = {
  urgent: "Urgent",
  high: "High",
  high_priority: "High",
  normal: "Normal",
  medium: "Medium",
  low: "Low",
  none: "None",
};

const ROLE_LABELS: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
  guest: "Guest",
  limited_member: "Limited Member",
  viewer: "Viewer",
  editor: "Editor",
};

const ACTION_LABELS: Record<string, string> = {
  // Automation triggers
  task_created: "Task Created",
  status_changed: "Status Changed",
  priority_changed: "Priority Changed",
  assignee_changed: "Assignee Changed",
  due_date_changed: "Due Date Changed",
  due_date_arrived: "Due Date Arrived",
  start_date_changed: "Start Date Changed",
  estimate_changed: "Time Estimate Changed",
  tag_added: "Tag Added",
  tag_removed: "Tag Removed",
  comment_added: "Comment Added",
  subtasks_completed: "All Subtasks Completed",
  task_moved: "Task Moved to List",
  // Automation actions
  comment: "Post Comment",
  set_priority: "Change Priority",
  set_status: "Change Status",
  add_tag: "Add Tag",
  remove_tag: "Remove Tag",
  assign: "Assign Member",
  inbox: "Send Notification",
  move_list: "Move to List",
  set_due_date: "Set Due Date",
  set_estimate: "Set Time Estimate",
  create_subtask: "Create Subtask",
  // AI proposals & audit log actions
  update_task_status: "Update Task Status",
  update_task_priority: "Update Task Priority",
  update_task_details: "Update Task Details",
  create_task: "Create Task",
  triage_inbox: "Triage Inbox",
  task_updated: "Task Updated",
  task_deleted: "Task Deleted",
  task_archived: "Task Archived",
  comment_created: "Comment Posted",
  member_invited: "Member Invited",
  member_removed: "Member Removed",
  role_updated: "Role Updated",
  workspace_updated: "Workspace Updated",
  automation_ran: "Automation Executed",
  doc_created: "Doc Created",
  doc_updated: "Doc Updated",
};

const OPERATOR_LABELS: Record<string, string> = {
  eq: "is",
  neq: "is not",
  contains: "contains",
  not_contains: "does not contain",
  gt: "is greater than",
  lt: "is less than",
};

const FIELD_LABELS: Record<string, string> = {
  status: "Status",
  priority: "Priority",
  task_name: "Task Name",
  task_type: "Task Type",
  assignee: "Assignee",
  assignee_id: "Assignee",
  due_date: "Due Date",
  start_date: "Start Date",
  time_estimate: "Time Estimate",
  time_estimate_minutes: "Time Estimate",
  list_id: "List",
  tag: "Tag",
  true_false: "Yes / No",
  number: "Number",
  currency: "Currency",
  percentage: "Percentage",
  tasks: "Tasks",
  sprint_burndown: "Sprint Burndown",
  sprint_burnup: "Sprint Burnup",
  sprint_velocity: "Sprint Velocity",
  time_in_status: "Time in Status",
  tasks_by_status: "Tasks by Status",
  tasks_by_priority: "Tasks by Priority",
  tasks_by_assignee: "Tasks by Assignee",
  workload: "Workload",
  time_tracked: "Time Tracked",
  kpi_card: "KPI Card",
  text_block: "Text Block",
  workspace: "Workspace",
  private: "Private",
  public: "Public",
  team: "Team",
};

export function isUuid(value: unknown): boolean {
  if (typeof value !== "string") return false;
  return UUID_PATTERN.test(value.trim());
}

export function formatEnumLabel(raw: string | null | undefined, fallback = ""): string {
  const cleaned = String(raw ?? "").trim();
  if (!cleaned || cleaned === "undefined" || cleaned === "null" || cleaned === "NaN") {
    return fallback;
  }
  if (isUuid(cleaned)) {
    return fallback || "Item";
  }
  const normalized = cleaned.toLowerCase().replace(/[\s-]+/g, "_");
  if (STATUS_LABELS[normalized]) return STATUS_LABELS[normalized];
  if (PRIORITY_LABELS[normalized]) return PRIORITY_LABELS[normalized];
  if (ACTION_LABELS[normalized]) return ACTION_LABELS[normalized];
  if (FIELD_LABELS[normalized]) return FIELD_LABELS[normalized];
  if (ROLE_LABELS[normalized]) return ROLE_LABELS[normalized];

  return cleaned
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .trim()
    .split(/\s+/)
    .map((word) => {
      const lower = word.toLowerCase();
      if (KNOWN_ACRONYMS.has(lower)) return lower.toUpperCase();
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

export function formatStatusLabel(status: string | null | undefined): string {
  const cleaned = String(status ?? "").trim();
  if (!cleaned) return "To Do";
  const key = cleaned.toLowerCase().replace(/[\s-]+/g, "_");
  return STATUS_LABELS[key] ?? formatEnumLabel(cleaned, "To Do");
}

export function formatPriorityLabel(priority: string | null | undefined): string {
  const cleaned = String(priority ?? "").trim();
  if (!cleaned) return "None";
  const key = cleaned.toLowerCase().replace(/[\s-]+/g, "_");
  return PRIORITY_LABELS[key] ?? formatEnumLabel(cleaned, "None");
}

export function formatRoleLabel(role: string | null | undefined): string {
  const cleaned = String(role ?? "").trim();
  if (!cleaned) return "Member";
  const key = cleaned.toLowerCase().replace(/[\s-]+/g, "_");
  return ROLE_LABELS[key] ?? formatEnumLabel(cleaned, "Member");
}

export function formatActionLabel(action: string | null | undefined): string {
  const cleaned = String(action ?? "").trim();
  if (!cleaned) return "Update";
  const key = cleaned.toLowerCase().replace(/[\s-]+/g, "_");
  return ACTION_LABELS[key] ?? formatEnumLabel(cleaned, "Update");
}

export function formatOperatorLabel(op: string | null | undefined): string {
  const key = String(op ?? "").trim().toLowerCase();
  return OPERATOR_LABELS[key] ?? formatEnumLabel(key, "is");
}

export function formatFieldLabel(field: string | null | undefined): string {
  const cleaned = String(field ?? "").trim();
  if (!cleaned) return "Field";
  const key = cleaned.toLowerCase().replace(/[\s-]+/g, "_");
  return FIELD_LABELS[key] ?? formatEnumLabel(cleaned, "Field");
}

export function formatEntityTitle(
  name: string | null | undefined,
  fallback = "Untitled"
): string {
  const cleaned = String(name ?? "").trim();
  if (
    !cleaned ||
    cleaned === "undefined" ||
    cleaned === "null" ||
    cleaned === "NaN" ||
    cleaned === "[object Object]" ||
    isUuid(cleaned)
  ) {
    return fallback;
  }
  return cleaned;
}

export function safeDisplayText(value: unknown, fallback = ""): string {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "number") {
    return Number.isNaN(value) ? fallback : String(value);
  }
  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (
      !trimmed ||
      trimmed === "undefined" ||
      trimmed === "null" ||
      trimmed === "NaN" ||
      trimmed === "[object Object]"
    ) {
      return fallback;
    }
    return trimmed;
  }
  if (Array.isArray(value)) {
    const items = value
      .map((item) => safeDisplayText(item))
      .filter(Boolean);
    return items.length > 0 ? items.join(", ") : fallback;
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const candidate = obj.label ?? obj.name ?? obj.title ?? obj.value;
    if (candidate !== undefined) return safeDisplayText(candidate, fallback);
    return fallback;
  }
  return fallback;
}

/**
 * Parses legacy bracket-prefixed strings like "[Announcement] Shipped v2"
 * into structured { category: "Announcement", body: "Shipped v2" } so UI renders
 * a clean badge instead of literal square brackets.
 */
export function parseBracketTag(raw: string): { category: string | null; body: string } {
  const text = String(raw ?? "").trim();
  const match = text.match(/^\[([^[\]]{1,40})\]\s*([\s\S]*)$/);
  if (!match) {
    return { category: null, body: text };
  }
  return {
    category: formatEnumLabel(match[1], match[1].trim()),
    body: match[2].trim(),
  };
}

/**
 * Converts a structured state diff object (e.g., AI proposal beforeState/afterState)
 * into clean human-readable key/value pairs instead of raw JSON strings.
 */
export function formatKeyValueSummary(
  state: Record<string, unknown> | null | undefined
): Array<{ label: string; value: string }> {
  if (!state || typeof state !== "object") return [];
  const rows: Array<{ label: string; value: string }> = [];
  for (const [key, rawVal] of Object.entries(state)) {
    if (rawVal === undefined || rawVal === null || rawVal === "") continue;
    const label = formatFieldLabel(key);
    let value: string;
    if (key === "status") {
      value = formatStatusLabel(String(rawVal));
    } else if (key === "priority") {
      value = formatPriorityLabel(String(rawVal));
    } else if (isUuid(rawVal)) {
      value = "Linked item";
    } else {
      value = safeDisplayText(rawVal, "Updated");
    }
    rows.push({ label, value });
  }
  return rows;
}

const HASH_ID_PATTERN = /\b(?:cu|task|usr|ws|doc|wb)[-_][0-9a-f]{4,}\b/gi;
const INLINE_UUID_PATTERN =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi;
const STANDALONE_HEX_HASH_PATTERN = /(^|\s)#[0-9a-f]{6,12}\b/gi;

/**
 * Strips robotic / AI-looking artifacts from rendered user-facing text:
 * - Markdown links `[Label](https://...)` -> `Label`
 * - Markdown bold/code `**text**` / `` `text` `` -> `text`
 * - Leading or inline bracketed tokens like `[TODO]`, `[Draft]`, `[High]`
 * - Uninterpolated template placeholders `{{var}}`
 * - Raw UUIDs and truncated hex hashes
 */
export function stripUiArtifacts(raw: string | null | undefined, fallback = ""): string {
  const input = String(raw ?? "").trim();
  if (!input || input === "undefined" || input === "null" || input === "NaN" || input === "[object Object]") {
    return fallback;
  }
  const cleaned = input
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\{\{[^}]+\}\}/g, "")
    .replace(INLINE_UUID_PATTERN, "")
    .replace(HASH_ID_PATTERN, "")
    .replace(STANDALONE_HEX_HASH_PATTERN, "$1")
    .replace(/^\s*\[[^\]]{1,40}\]\s*/g, "")
    .replace(/\[([^\]]+)\]/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned || fallback;
}

/** Resolves a member's human-readable label without ever falling back to a raw UUID slice. */
export function formatMemberFallback(
  fullName?: string | null,
  email?: string | null,
  fallback = "Team Member"
): string {
  const name = safeDisplayText(fullName);
  if (name && !isUuid(name)) return name;
  const mail = safeDisplayText(email);
  if (mail && !isUuid(mail)) return mail;
  return fallback;
}

/** Formats an ISO timestamp as a concise human-readable relative label ("Just now", "5m ago", "2h ago", "Dec 14"). */
export function formatRelativeShort(iso?: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 45) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
