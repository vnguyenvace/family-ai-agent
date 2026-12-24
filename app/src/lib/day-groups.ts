// Group events into one section per local day, like the iOS Calendar list view.
// Pure (no React Native imports) so it can be tested with Deno.

export type DaySection<T> = { date: string; title: string; data: T[] };

const localDate = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);

function addDays(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function dayTitle(date: string, today: string, locale?: string) {
  if (date === today) return 'Today';
  if (date === addDays(today, 1)) return 'Tomorrow';
  return new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
    .format(new Date(`${date}T12:00:00Z`));
}

/** One section per day from today for `days` days (empty days included), events in time order. */
export function groupByDay<T extends { starts_at: string; all_day?: boolean; occurrence_date?: string | null }>(
  events: T[],
  now: Date,
  timeZone: string,
  days = 7,
  locale?: string,
): DaySection<T>[] {
  const today = localDate(now, timeZone);
  const sections: DaySection<T>[] = Array.from({ length: days }, (_, i) => {
    const date = addDays(today, i);
    return { date, title: dayTitle(date, today, locale), data: [] };
  });
  const byDate = new Map(sections.map((s) => [s.date, s]));
  for (const e of [...events].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))) {
    // An all-day event is on its own date (worked out at home), wherever this phone is.
    const date = e.all_day && e.occurrence_date ? e.occurrence_date : localDate(new Date(e.starts_at), timeZone);
    byDate.get(date)?.data.push(e);
  }
  return sections;
}
