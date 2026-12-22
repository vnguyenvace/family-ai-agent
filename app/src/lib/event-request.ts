// Day and time choices for a helper's event request, and turning a choice into times.
// Pure (no React Native imports) so it can be tested with Deno.

const dayFmt = (locale?: string) => new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' });
const timeFmt = (locale?: string) => new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' });

/** The next 14 days ("Today", "Tomorrow", "Thu, Dec 24"…) and times from 6:00 to 21:30 every half hour. */
export function requestTimes(now: Date, locale?: string) {
  const days = Array.from({ length: 14 }, (_, offset) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    return { offset, label: offset === 0 ? 'Today' : offset === 1 ? 'Tomorrow' : dayFmt(locale).format(d) };
  });
  const times = Array.from({ length: 32 }, (_, i) => {
    const minutes = 6 * 60 + i * 30;
    return { minutes, label: timeFmt(locale).format(new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60)) };
  });
  return { days, times };
}

/** Start and end (ISO) for a day offset, a start time in minutes after midnight and a length, on this phone's clock. */
export function requestWhen(now: Date, dayOffset: number, startMinutes: number, lengthMinutes: number) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, 0, startMinutes);
  const end = new Date(start.getTime() + lengthMinutes * 60_000);
  return { starts_at: start.toISOString(), ends_at: end.toISOString() };
}
