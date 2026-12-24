// The "Next up" card children see on Today, and the emoji that make events easy to spot.
// Pure (no React Native imports) so it can be tested with Deno.

type EventLike = { title: string; type: string; starts_at: string; ends_at: string | null; all_day: boolean; occurrence_date?: string | null };

// First match wins, so specific words come before general ones. Each matches at the start of a word.
const BY_WORD: [RegExp, string][] = [
  [/\b(?:swim|pool)/i, '🏊'],
  [/\b(?:football|soccer|futsal)/i, '⚽'],
  [/\b(?:basketball|netball)/i, '🏀'],
  [/\b(?:tennis|badminton)/i, '🎾'],
  [/\b(?:cricket)/i, '🏏'],
  [/\b(?:rugby|afl)/i, '🏉'],
  [/\b(?:karate|judo|taekwondo|martial)/i, '🥋'],
  [/\b(?:ballet)/i, '🩰'],
  [/\b(?:danc)/i, '💃'],
  [/\b(?:gym|yoga|run|athletic)/i, '🏃'],
  [/\b(?:piano|keyboard)/i, '🎹'],
  [/\b(?:guitar)/i, '🎸'],
  [/\b(?:violin|cello)/i, '🎻'],
  [/\b(?:sing|choir|music|band|drum|concert|recital)/i, '🎵'],
  [/\b(?:art\b|draw|paint)/i, '🎨'],
  [/\b(?:chess)/i, '♟️'],
  [/\b(?:dentist)/i, '🦷'],
  [/\b(?:doctor|gp|clinic|hospital|vaccin)/i, '🩺'],
  [/\b(?:haircut|hairdress|barber)/i, '💇'],
  [/\b(?:birthday)/i, '🎂'],
  [/\b(?:sleepover)/i, '🛌'],
  [/\b(?:party)/i, '🎉'],
  [/\b(?:playdate|play date)/i, '🧸'],
  [/\b(?:movie|cinema|film)/i, '🎬'],
  [/\b(?:library|book|reading)/i, '📚'],
  [/\b(?:exam|test|quiz|homework|assignment)/i, '📝'],
  [/\b(?:excursion|camp|trip)/i, '🎒'],
  [/\b(?:holiday|flight|airport)/i, '✈️'],
  [/\b(?:bus)\b/i, '🚌'],
  [/\b(?:school|class|teacher|drop-off|pickup|pick-up)/i, '🏫'],
];
const BY_TYPE: Record<string, string> = { school: '🏫', sport: '🏅', appointment: '🩺', social: '🎉', other: '📅' };

export function eventEmoji(e: Pick<EventLike, 'title' | 'type'>): string {
  return BY_WORD.find(([re]) => re.test(e.title))?.[1] ?? BY_TYPE[e.type] ?? '📅';
}

const HOUR = 3600_000;
const endOf = (e: EventLike) =>
  e.ends_at ? Date.parse(e.ends_at) : Date.parse(e.starts_at) + (e.all_day ? 24 * HOUR : HOUR);

/** What's happening now or next: timed events first; an all-day event only if nothing timed is left today. */
export function nextUp<T extends EventLike>(events: T[], now: Date): T | null {
  const t = now.getTime();
  const upcoming = events
    .filter((e) => !e.all_day && endOf(e) > t)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  if (upcoming.length) return upcoming[0];
  return events.find((e) => e.all_day && endOf(e) > t) ?? null;
}

/** "Now", "in 25 min", "in 2 hours", "today at 4:00 PM", "tomorrow at 7:45 AM", "Wednesday at 4:00 PM". */
export function whenLabel(e: EventLike, now: Date, timeZone: string, locale?: string): string {
  const start = Date.parse(e.starts_at);
  const t = now.getTime();
  const day = (ms: number) =>
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
  const today = day(t);
  const tomorrow = day(t + 24 * HOUR); // fine for labels, even across a DST change
  if (e.all_day) {
    // Its own date (worked out at home), not home's midnight converted to this phone's zone.
    const date = e.occurrence_date ?? day(start);
    if (date <= today) return 'Today';
    if (date === tomorrow) return 'Tomorrow';
    return new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
  }
  if (start <= t) return 'Now';
  const mins = Math.round((start - t) / 60_000);
  if (mins < 60) return `in ${Math.max(mins, 1)} min`;
  if (mins < 4 * 60 && day(start) === today) {
    const h = Math.round(mins / 60);
    return `in ${h} hour${h === 1 ? '' : 's'}`;
  }
  const time = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone }).format(start);
  if (day(start) === today) return `today at ${time}`;
  if (day(start) === tomorrow) return `tomorrow at ${time}`;
  return `${new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone }).format(start)} at ${time}`;
}
