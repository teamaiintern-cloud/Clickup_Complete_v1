export function formatRelativeDate(date: Date | null | undefined): {
  label: string;
  tone: "overdue" | "today" | "upcoming" | "none";
} {
  if (!date || Number.isNaN(date.getTime())) {
    return { label: "—", tone: "none" };
  }

  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  );
  const startOfTarget = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  );
  const diffDays = Math.round(
    (startOfTarget.getTime() - startOfToday.getTime()) / 86_400_000
  );

  if (diffDays === 0) return { label: "Today", tone: "today" };
  if (diffDays === 1) return { label: "Tomorrow", tone: "upcoming" };
  if (diffDays === -1) return { label: "Yesterday", tone: "overdue" };
  if (diffDays < -1) return { label: `${Math.abs(diffDays)}d overdue`, tone: "overdue" };
  if (diffDays <= 7) {
    return {
      label: date.toLocaleDateString("en-US", { weekday: "short" }),
      tone: "upcoming",
    };
  }
  return {
    label: date.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
    tone: "upcoming",
  };
}

export function formatMinutesLabel(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes) || minutes <= 0) {
    return "—";
  }
  const total = Math.round(minutes);
  const days = Math.floor(total / 480);
  const remAfterDays = total % 480;
  const hrs = Math.floor(remAfterDays / 60);
  const mins = remAfterDays % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hrs > 0) parts.push(`${hrs}h`);
  if (mins > 0) parts.push(`${mins}m`);
  return parts.join(" ") || "—";
}

/**
 * Parses human time estimate strings into whole minutes (8h = 1 workday).
 * Examples: "30m" -> 30, "2h" -> 120, "1h 30m" -> 90, "1.5h" -> 90, "2d" -> 960,
 * "90" -> 90 (raw minutes), "" -> null. Returns `undefined` for invalid/negative inputs.
 */
export function parseEstimateToMinutes(raw: string | number | null | undefined): number | null | undefined {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0) return undefined;
    return raw === 0 ? null : Math.round(raw);
  }
  const text = raw.trim().toLowerCase();
  if (!text || text === "—" || text === "-" || text === "none" || text === "clear") {
    return null;
  }
  if (/^-/.test(text)) return undefined;

  // Pure number (minutes)
  if (/^\d+(\.\d+)?$/.test(text)) {
    const val = Math.round(Number(text));
    return val === 0 ? null : val;
  }

  // Compound or single-unit duration: e.g. "1d 2h 30m", "1.5h", "45 min", "2 hrs"
  const tokenRegex = /(\d+(?:\.\d+)?)\s*(w|wk|wks|week|weeks|d|day|days|h|hr|hrs|hour|hours|m|min|mins|minute|minutes)\b/g;
  let total = 0;
  let matchedLength = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(text)) !== null) {
    const amount = Number(match[1]);
    const unit = match[2];
    if (!Number.isFinite(amount) || amount < 0) return undefined;
    matchedLength += match[0].length;
    if (unit.startsWith("w")) total += amount * 2400; // 5 workdays * 8h
    else if (unit.startsWith("d")) total += amount * 480; // 8h workday
    else if (unit.startsWith("h")) total += amount * 60;
    else total += amount;
  }

  // Ensure no stray unparsed garbage tokens remain
  const leftover = text.replace(tokenRegex, "").replace(/[\s,]+/g, "");
  if (matchedLength === 0 || leftover.length > 0) {
    return undefined;
  }
  const rounded = Math.round(total);
  return rounded === 0 ? null : rounded;
}

/**
 * Converts a YYYY-MM-DD `<input type="date">` string to a timezone-safe ISO timestamp
 * anchored at 12:00:00Z so it never shifts by ±1 day across UTC-12..UTC+12 timezones.
 */
export function dateInputToIso(raw: string | null | undefined): string | null {
  const cleaned = String(raw ?? "").trim();
  if (!cleaned) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) return null;
  return `${cleaned}T12:00:00.000Z`;
}

/**
 * Converts a stored Date or ISO string back into a YYYY-MM-DD `<input type="date">` value
 * without UTC off-by-one shifts.
 */
export function isoToDateInput(value: Date | string | null | undefined): string {
  if (!value) return "";
  if (typeof value === "string") {
    const isoPrefix = value.match(/^(\d{4}-\d{2}-\d{2})T12:00:00/);
    if (isoPrefix) return isoPrefix[1];
  }
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) return "";
  // For midday-UTC canonical dates, UTC calendar day matches everywhere;
  // for legacy local-stored dates, local calendar day matches user intent.
  if (dt.getUTCHours() === 12 && dt.getUTCMinutes() === 0 && dt.getUTCSeconds() === 0) {
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
  }
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

/** Validates that startDate is not after dueDate when both are set. */
export function validateDateRange(
  startDate: Date | string | null | undefined,
  dueDate: Date | string | null | undefined
): { valid: true } | { valid: false; message: string } {
  const s = isoToDateInput(startDate);
  const d = isoToDateInput(dueDate);
  if (s && d && s > d) {
    return { valid: false, message: "Start date cannot be after due date." };
  }
  return { valid: true };
}

export function relativeDateFromOffset(days: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return new Date(`${yyyy}-${mm}-${dd}T12:00:00.000Z`);
}
