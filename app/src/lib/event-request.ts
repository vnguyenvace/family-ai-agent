// Day and time choices for a helper's event request, and turning a choice into times.
// Pure (no React Native imports) so it can be tested with Deno.

const dayFmt = (locale?: string) => new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' });
const timeFmt = (locale?: string) => new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' });

/**
 * Day buttons ("Today", "Tomorrow", "Thu, Dec 24"…) for the next 14 days, and time buttons
 * from 6:00 to 21:30 every half hour. `include` adds an existing event's day and time
 * (e.g. 30 days ahead, or 7:45) so editing it starts on the right buttons.
 */
export function requestTimes(now: Date, locale?: string, include: { dayOffset?: number; minutes?: number } = {}) {
  const first = Math.min(0, include.dayOffset ?? 0);
  const last = Math.max(13, (include.dayOffset ?? 0) + 3);
  const days = Array.from({ length: last - first + 1 }, (_, i) => {
    const offset = first + i;
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    return { offset, label: offset === 0 ? 'Today' : offset === 1 ? 'Tomorrow' : dayFmt(locale).format(d) };
  });
  const minutesList = Array.from({ length: 32 }, (_, i) => 6 * 60 + i * 30);
  if (include.minutes !== undefined && !minutesList.includes(include.minutes)) minutesList.push(include.minutes);
  const times = minutesList
    .sort((a, b) => a - b)
    .map((minutes) => ({ minutes, label: timeFmt(locale).format(new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60)) }));
  return { days, times };
}

/** An existing event as button choices: day offset from today, start minute, length in minutes. */
export function choicesFor(now: Date, startsAt: string, endsAt: string | null) {
  const start = new Date(startsAt);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const dayOffset = Math.round((day.getTime() - today.getTime()) / 86_400_000);
  const minutes = start.getHours() * 60 + start.getMinutes();
  const length = endsAt ? Math.max(15, Math.round((Date.parse(endsAt) - start.getTime()) / 60_000)) : 60;
  return { dayOffset, minutes, length };
}

/** Start and end (ISO) for a day offset, a start time in minutes after midnight and a length, on this phone's clock. */
export function requestWhen(now: Date, dayOffset: number, startMinutes: number, lengthMinutes: number) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, 0, startMinutes);
  const end = new Date(start.getTime() + lengthMinutes * 60_000);
  return { starts_at: start.toISOString(), ends_at: end.toISOString() };
}
