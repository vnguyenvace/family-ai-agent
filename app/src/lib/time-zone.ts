/** The time zone this phone is set to right now, e.g. "America/Los_Angeles". */
export const currentTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** A friendly name for a time zone: "America/Los_Angeles" → "Los Angeles". */
export function placeName(timeZone: string): string {
  const last = timeZone.split('/').pop() ?? timeZone;
  return last.replace(/_/g, ' ');
}

/** Whether two time zones show the same clock time right now (e.g. Bangkok and Ho Chi Minh). */
export function sameClock(a: string, b: string, at = new Date()): boolean {
  if (a === b) return true;
  try {
    const f = (timeZone: string) =>
      new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
    return f(a) === f(b);
  } catch {
    return false;
  }
}
