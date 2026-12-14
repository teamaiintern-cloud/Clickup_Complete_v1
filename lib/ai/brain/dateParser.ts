/**
 * Natural-Language Date, Range & Time-Estimate Parser (`lib/ai/brain/dateParser.ts`)
 * ==================================================================================
 *
 * Pure, zero-dependency TypeScript parser used both as a deterministic fallback
 * (when offline / in unit tests) and as a validation layer alongside live Gemini
 * structured extraction.
 *
 * CRITICAL FORMAT CONSISTENCY:
 *   Always formats resolved `YYYY-MM-DD` dates through `@/lib/dateHelpers`
 *   `dateInputToIso()` (`YYYY-MM-DDT12:00:00.000Z`) — the EXACT same helper used
 *   by manual List & Task Modal edits so UTC midnight shifts can never shift a date
 *   by ±1 day in the UI.
 */

import { dateInputToIso, parseEstimateToMinutes } from "@/lib/dateHelpers";

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

export const MONTH_PATTERN =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|" +
  "aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";

export const SINGLE_DATE_EXPR =
  `day\\s+after\\s+tomorrow|tomorrow(?:\\s+(?:morning|afternoon|evening|night))?|` +
  `today(?:\\s+(?:morning|afternoon|evening|night))?|tonight|next\\s+week|` +
  `(?:in|after)\\s+\\d+\\s+(?:days?|weeks?)|\\d+\\s+(?:days?|weeks?)\\s+(?:later|from\\s+(?:now|today|tomorrow))|` +
  `(?:next|this)?\\s*(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun)(?:\\s+(?:morning|afternoon|evening))?|` +
  `20\\d{2}-\\d{1,2}-\\d{1,2}|` +
  `\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MONTH_PATTERN})(?:,?\\s+20\\d{2})?|` +
  `(?:${MONTH_PATTERN})\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+20\\d{2})?|` +
  `\\d{1,2}/\\d{1,2}(?:/20\\d{2})?`;

/** Format a local Date object into `YYYY-MM-DD` without UTC drift. */
export function toLocalDateString(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/** Construct a local-calendar Date for (year, month 1..12, day 1..31), returning null on invalid dates like Feb 31. */
function makeValidLocalDate(year: number, month: number, day: number): Date | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(year, month - 1, day, 12, 0, 0, 0);
  if (
    Number.isNaN(d.getTime()) ||
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day
  ) {
    return null;
  }
  return d;
}

function addDays(base: Date, days: number): Date {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 12, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d;
}

function resolveMonthDay(
  month: number,
  day: number,
  yearOverride: number | null,
  today: Date
): Date | null {
  const year = yearOverride ?? today.getFullYear();
  let candidate = makeValidLocalDate(year, month, day);
  if (!candidate) return null;
  if (!yearOverride) {
    const thirtyDaysAgo = addDays(today, -30);
    if (candidate.getTime() < thirtyDaysAgo.getTime()) {
      candidate = makeValidLocalDate(year + 1, month, day);
    }
  }
  return candidate;
}

/** Validate an ISO `YYYY-MM-DD` string represents a real calendar date. */
export function validateIsoDateString(val: string | null | undefined): string | null {
  if (!val) return null;
  const cleaned = val.trim().slice(0, 10);
  const m = cleaned.match(/^(20\d{2})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = makeValidLocalDate(Number(m[1]), Number(m[2]), Number(m[3]));
  return d ? toLocalDateString(d) : null;
}

/**
 * Parse a single natural-language date expression into a local `Date` object.
 * Handles ISO, day-first (`18 december`, `18th dec`), month-first (`Dec 18`),
 * slash dates (`18/12`), relative offsets (`after 3 days`, `in 4 days`, `3 days later`),
 * keywords (`today`, `tomorrow`, `next week`), and weekdays (`next Friday`).
 */
export function parseDateObject(
  text: string | null | undefined,
  referenceDate?: Date
): Date | null {
  if (!text) return null;
  const rawLower = text.trim().toLowerCase();
  const raw = rawLower
    .replace(/\b(morning|afternoon|evening|night|tonight|eod|end\s+of\s+day)\b/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  const ref = referenceDate ?? new Date();
  const today = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate(), 12, 0, 0, 0);

  // 1. Exact ISO date: YYYY-MM-DD
  const isoMatch = raw.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
  if (isoMatch) {
    const valid = makeValidLocalDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
    if (valid) return valid;
  }

  // 2. Day-first: "18 december", "18th dec", "18th of december 2026", "18 Dec 2026"
  const dmRegex = new RegExp(
    `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_PATTERN})(?:,?\\s+(20\\d{2}))?\\b`
  );
  const dmMatch = raw.match(dmRegex);
  if (dmMatch) {
    const day = Number(dmMatch[1]);
    const month = MONTHS[dmMatch[2]];
    const yr = dmMatch[3] ? Number(dmMatch[3]) : null;
    const resolved = resolveMonthDay(month, day, yr, today);
    if (resolved) return resolved;
  }

  // 3. Month-first: "Dec 18", "December 18th", "Dec 18, 2026"
  const mdRegex = new RegExp(
    `\\b(${MONTH_PATTERN})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(20\\d{2}))?\\b`
  );
  const mdMatch = raw.match(mdRegex);
  if (mdMatch) {
    const month = MONTHS[mdMatch[1]];
    const day = Number(mdMatch[2]);
    const yr = mdMatch[3] ? Number(mdMatch[3]) : null;
    const resolved = resolveMonthDay(month, day, yr, today);
    if (resolved) return resolved;
  }

  // 4. Numeric slash date: "18/12", "18/12/2026", "12/18/2026"
  const slashMatch = raw.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(20\d{2}))?\b/);
  if (slashMatch) {
    const a = Number(slashMatch[1]);
    const b = Number(slashMatch[2]);
    const yr = slashMatch[3] ? Number(slashMatch[3]) : null;
    let day = 0;
    let month = 0;
    if (a > 12 && b >= 1 && b <= 12) {
      day = a;
      month = b;
    } else if (b > 12 && a >= 1 && a <= 12) {
      month = a;
      day = b;
    } else if (b >= 1 && b <= 12) {
      day = a;
      month = b;
    }
    if (month >= 1 && month <= 12) {
      const resolved = resolveMonthDay(month, day, yr, today);
      if (resolved) return resolved;
    }
  }

  // 5. Relative offsets: "in N days/weeks", "after N days/weeks", "N days later", "N days from today/tomorrow"
  const relMatch = raw.match(
    /\b(?:(?:in|after)\s+(\d+)\s+(day|days|week|weeks)|(\d+)\s+(day|days|week|weeks)\s+(?:later|from\s+(?:now|today|tomorrow)))\b/
  );
  if (relMatch) {
    const amount = Number(relMatch[1] || relMatch[3]);
    const unit = relMatch[2] || relMatch[4];
    const delta = unit.startsWith("week") ? amount * 7 : amount;
    const base = raw.includes("from tomorrow") ? addDays(today, 1) : today;
    return addDays(base, delta);
  }

  // 6. Relative keywords: today / tomorrow / day after tomorrow / next week
  if (raw.includes("day after tomorrow")) return addDays(today, 2);
  if (raw.includes("tomorrow")) return addDays(today, 1);
  if (raw.includes("today") || rawLower.includes("tonight")) return today;
  if (raw.includes("next week")) return addDays(today, 7);

  // 7. Weekday names ("next Friday", "next Monday", "this Thursday", "Friday")
  const dayMatch = raw.match(
    /\b(?:(next|this)\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun)\b/
  );
  if (dayMatch) {
    const prefix = dayMatch[1] || "";
    const targetWd = WEEKDAYS[dayMatch[2]];
    let daysAhead = (targetWd - today.getDay() + 7) % 7;
    if (daysAhead === 0 || (prefix === "next" && daysAhead <= 2)) {
      daysAhead += 7;
    }
    return addDays(today, daysAhead);
  }

  return null;
}

/**
 * Convert natural language or `YYYY-MM-DD` to canonical ClickUp midday-UTC ISO string
 * (`YYYY-MM-DDT12:00:00.000Z`) via `@/lib/dateHelpers`'s `dateInputToIso()`.
 */
export function parseNaturalDateIso(
  text: string | null | undefined,
  referenceDate?: Date
): string | null {
  const parsed = parseDateObject(text, referenceDate);
  if (!parsed) return null;
  return dateInputToIso(toLocalDateString(parsed));
}

/**
 * Parse multi-day timelines & start+deadline spans (including glued typos like `"itstart today"`)
 * into `{ startDateIso, dueDateIso }`.
 */
export function parseDateRangeIso(
  text: string | null | undefined,
  referenceDate?: Date
): { startDateIso: string | null; dueDateIso: string | null } {
  if (!text) return { startDateIso: null, dueDateIso: null };

  // Normalize glued start typos ("itstart today" -> "it start today")
  const lower = text.trim().toLowerCase().replace(/\bit(starts?|starting)\b/g, "it $1");
  const ref = referenceDate ?? new Date();
  const today = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate(), 12, 0, 0, 0);
  const monthRe = new RegExp(`\\b(${MONTH_PATTERN})\\b`);

  // Pattern A: Explicit start clause + separate deadline/due/end clause with offset or date
  //   e.g. "starts today and its deadline is after 3 days" -> (today, today + 3d)
  //        "starts tomorrow and ends after 5 days"         -> (tomorrow, tomorrow + 5d)
  //        "start tomorrow, due 18 december"               -> (tomorrow, 2026-12-18)
  const splitClause = lower.match(
    /\b(?:start(?:s|ing)?(?:\s+date)?(?:\s+on|\s+is|\s+from)?|begins?(?:\s+on)?|runs?\s+from|from)\s+(.+?)\s*(?:,|;|\band\b)\s*(?:its\s+|the\s+)?(?:deadline|due(?:\s+date)?|end(?:s|ing)?(?:\s+date)?)\s*(?:is|on|at|by|to)?\s*(.+?)(?:[.,!?]|$)/
  );
  if (splitClause) {
    const startD = parseDateObject(splitClause[1], today);
    const endRaw = splitClause[2].trim();
    if (startD) {
      const offsetM = endRaw.match(/\b(?:(?:after|in)\s+(\d+)|(\d+))\s+(days?|weeks?)\b/);
      if (offsetM && !monthRe.test(endRaw)) {
        const amount = Number(offsetM[1] || offsetM[2]);
        const delta = offsetM[3].startsWith("week") ? amount * 7 : amount;
        const dueD = addDays(startD, Math.max(1, delta));
        return {
          startDateIso: dateInputToIso(toLocalDateString(startD)),
          dueDateIso: dateInputToIso(toLocalDateString(dueD)),
        };
      }
      let endD = parseDateObject(endRaw, startD);
      if (endD) {
        if (endD.getTime() < startD.getTime()) endD = addDays(startD, 1);
        return {
          startDateIso: dateInputToIso(toLocalDateString(startD)),
          dueDateIso: dateInputToIso(toLocalDateString(endD)),
        };
      }
    }
  }

  // Pattern B: "<start expr> (till|until|to|for|lasting|spanning|after) <N> (days|weeks)"
  const spanMatch = lower.match(
    /\b(?:from|starting(?:\s+on)?|starts?(?:\s+on)?|runs?\s+from|begins?(?:\s+on)?)\s+(.+?)\s+(?:till|until|to|for|lasting|spanning|after)\s+(?:the\s+next\s+)?(\d+)\s+(days?|weeks?)\b/
  );
  if (spanMatch) {
    const startD = parseDateObject(spanMatch[1], today);
    if (startD) {
      const amount = Number(spanMatch[2]);
      const delta = spanMatch[3].startsWith("week") ? amount * 7 : amount;
      const dueD = addDays(startD, Math.max(1, delta));
      return {
        startDateIso: dateInputToIso(toLocalDateString(startD)),
        dueDateIso: dateInputToIso(toLocalDateString(dueD)),
      };
    }
  }

  // Pattern C: "<start expr> (till|until|to|through|and) <end date expr>"
  const rangeMatch = lower.match(
    /\b(?:from|starting(?:\s+on)?|starts?(?:\s+on)?|runs?\s+from|between)\s+(.+?)\s+(?:till|until|to|through|and)\s+(.+?)(?:[.,!?]|$)/
  );
  if (rangeMatch) {
    const startD = parseDateObject(rangeMatch[1], today);
    let endD = parseDateObject(rangeMatch[2], startD ?? today);
    if (startD && endD) {
      if (endD.getTime() < startD.getTime()) endD = addDays(startD, 1);
      return {
        startDateIso: dateInputToIso(toLocalDateString(startD)),
        dueDateIso: dateInputToIso(toLocalDateString(endD)),
      };
    }
  }

  return { startDateIso: null, dueDateIso: null };
}

/** Parse human time estimate strings ("30m", "2h", "1h 30m", "1.5h", "1d") to integer minutes. */
export function parseDurationMinutes(text: string | null | undefined): number | null {
  if (!text) return null;
  const parsed = parseEstimateToMinutes(text);
  return typeof parsed === "number" && parsed > 0 ? parsed : null;
}
