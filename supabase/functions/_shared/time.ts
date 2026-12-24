// Time-zone helpers. The agent speaks in household-local times ("2026-12-03T17:00");
// the database stores UTC.

/** Bad input from the model: the message is safe and useful to show it. */
export class InputError extends Error {}

const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/;

/** Minutes the time zone is ahead of UTC at this instant. */
export function tzOffsetMinutes(at: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - at.getTime()) / 60000);
}

/** "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM" in `timezone` -> the UTC instant. Throws on invalid input. */
export function localToUtc(local: string, timezone: string): Date {
  const m = LOCAL_RE.exec(local);
  if (!m) throw new InputError(`"${local}" is not a date like 2026-12-03 or 2026-12-03T17:00`);
  const [y, mo, d, h = "0", mi = "0"] = m.slice(1);
  const naive = Date.UTC(+y, +mo - 1, +d, +h, +mi);
  const check = new Date(naive);
  if (check.getUTCMonth() !== +mo - 1 || check.getUTCDate() !== +d || +h > 23 || +mi > 59) {
    throw new InputError(`"${local}" is not a real date/time`);
  }
  // Two passes so instants near a DST change resolve to the right offset.
  let utc = naive - tzOffsetMinutes(new Date(naive), timezone) * 60000;
  const second = tzOffsetMinutes(new Date(utc), timezone);
  utc = naive - second * 60000;
  return new Date(utc);
}

/** The local calendar date ("YYYY-MM-DD") of an instant. */
export function localDate(at: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(at);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

const yearOf = (at: Date, timezone: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: timezone, year: "numeric" }).format(at);
/** Include the year only when it differs from the current one, so a wrong year stands out. */
const yearIfNotCurrent = (at: Date, timezone: string) =>
  yearOf(at, timezone) === yearOf(new Date(), timezone) ? {} : { year: "numeric" as const };

/** "Thu 3 Dec, 17:00" (or "Wed 3 Dec 2025, 17:00" outside the current year) */
export function fmtDateTime(at: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    weekday: "short",
    day: "numeric",
    month: "short",
    ...yearIfNotCurrent(at, timezone),
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(at);
}

/** "Thu 3 Dec" (with the year outside the current one) */
export function fmtDate(at: Date | string, timezone: string): string {
  const d = typeof at === "string" ? new Date(`${at}T12:00:00Z`) : at;
  const tz = typeof at === "string" ? "UTC" : timezone;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    weekday: "short",
    day: "numeric",
    month: "short",
    ...yearIfNotCurrent(d, tz),
  }).format(d);
}

/** "17:00" */
export function fmtTime(at: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(at);
}

/** "Thu 3 Dec, 17:00–18:00", or "Thu 3 Dec (all day)" */
export function fmtSpan(start: Date, end: Date | null, timezone: string, allDay = false): string {
  if (allDay) return `${fmtDate(start, timezone)} (all day)`;
  const s = fmtDateTime(start, timezone);
  if (!end) return s;
  return localDate(start, timezone) === localDate(end, timezone)
    ? `${s}–${fmtTime(end, timezone)}`
    : `${s} – ${fmtDateTime(end, timezone)}`;
}

export const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;
export type Weekday = (typeof WEEKDAYS)[number];
const WEEKDAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** ISO weekday numbers (1 = Mon) for a list like ["TU","TH"]. */
export const isoDays = (days: readonly Weekday[]) => [...new Set(days.map((d) => WEEKDAYS.indexOf(d) + 1))].sort();

const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

/** "every month on the 10th" (31 means the last day in shorter months). */
export function describeMonthly(monthDay: number, until: string | null): string {
  return `every month on the ${ordinal(monthDay)}${until ? ` until ${fmtDate(until, "UTC")}` : ""}`;
}

export function describeRepeat(days: number[] | null, everyWeeks: number, until: string | null): string {
  if (!days?.length) return "";
  const which = days.length === 7 ? "every day" : `every ${days.map((d) => WEEKDAY_NAMES[d - 1]).join(", ")}`;
  const cadence = everyWeeks > 1 ? ` (every ${everyWeeks} weeks)` : "";
  return `${which}${cadence}${until ? ` until ${fmtDate(until, "UTC")}` : ""}`;
}

/** A real IANA time zone name, or null. */
export function validTimeZone(tz: unknown): string | null {
  if (typeof tz !== "string" || !tz || tz.length > 64) return null;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return tz;
  } catch {
    return null;
  }
}

/** "Asia/Bangkok" -> "Bangkok time". */
export const zoneLabel = (tz: string) => `${(tz.split("/").pop() ?? tz).replace(/_/g, " ")} time`;

/** Whether two zones show the same clock time right now (and so need no "their time" note). */
export const sameClock = (a: string, b: string, at = new Date()) =>
  a === b || fmtDateTime(at, a) === fmtDateTime(at, b);

/**
 * When an occurrence is, for a person in `timezone`. An all-day event is a date (its
 * occurrence_date, worked out in the event's own zone), not midnight somewhere converted.
 */
export function fmtOccurrence(
  o: { starts_at: string; ends_at?: string | null; all_day: boolean; occurrence_date?: string | null },
  timezone: string,
): string {
  if (o.all_day && o.occurrence_date) return `${fmtDate(o.occurrence_date, "UTC")} (all day)`;
  return fmtSpan(new Date(o.starts_at), o.ends_at ? new Date(o.ends_at) : null, timezone, o.all_day);
}
