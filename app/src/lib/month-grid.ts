// Date helpers for the Full calendar screen (month grid, year view, events per day).
// Pure (no React Native imports) so it can be tested with Deno.
// Dates are 'YYYY-MM-DD' strings in the device's time zone.

/** The local calendar date of an instant, as 'YYYY-MM-DD'. */
export const localDate = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);

export function addDays(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday. */
export const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

const pad = (n: number) => String(n).padStart(2, '0');

/** First day of a month; month is 1–12 and may run past either end of the year. */
export function monthStart(year: number, month: number) {
  const d = new Date(Date.UTC(year, month - 1, 1, 12));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-01`;
}

/**
 * The weeks shown for a month (4 to 6 rows of 7 dates), starting on `weekStartsOn`
 * (0 = Sunday, 1 = Monday). Days from the months either side fill the first and last rows.
 */
export function monthGrid(year: number, month: number, weekStartsOn = 1): string[][] {
  const first = monthStart(year, month);
  const next = monthStart(year, month + 1);
  let day = addDays(first, -((weekday(first) - weekStartsOn + 7) % 7));
  const weeks: string[][] = [];
  while (day < next) {
    const week = Array.from({ length: 7 }, (_, i) => addDays(day, i));
    weeks.push(week);
    day = addDays(day, 7);
  }
  return weeks;
}

type Dated = { starts_at: string; all_day?: boolean; occurrence_date?: string | null };

/**
 * The day an event is on, for someone in `timeZone`. An all-day event is on its own date
 * (worked out at home), not on whatever day home's midnight falls on where this phone is.
 */
export const dayOf = (e: Dated, timeZone: string) =>
  e.all_day && e.occurrence_date ? e.occurrence_date : localDate(new Date(e.starts_at), timeZone);

/** Events grouped by the local day they start on, each day in time order. */
export function byLocalDate<T extends Dated>(events: T[], timeZone: string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const e of [...events].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))) {
    const date = dayOf(e, timeZone);
    const list = out.get(date);
    if (list) list.push(e);
    else out.set(date, [e]);
  }
  return out;
}
