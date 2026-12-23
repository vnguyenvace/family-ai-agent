// "Plan my day": fit to-dos into the free time between events. Pure, so it can be tested with Deno.

export const STEP_MIN = 15; // the timeline snaps to quarter hours
export const DEFAULT_MINUTES = 30;
const MIN = 60_000;

export type Span = { start: number; end: number }; // ms since epoch
export type PlanItem = { id: string; minutes: number; start: number | null; due: number | null };

/** Round a time up to the next quarter hour. */
export const ceilStep = (t: number) => Math.ceil(t / (STEP_MIN * MIN)) * STEP_MIN * MIN;
/** Snap a time to the nearest quarter hour. */
export const snap = (t: number) => Math.round(t / (STEP_MIN * MIN)) * STEP_MIN * MIN;

const overlaps = (a: Span, b: Span) => a.start < b.end && b.start < a.end;

/**
 * Give every unplanned item a start time in the first free gap that fits, between `from` and `to`.
 * Events and items already planned are kept clear of; a short breather is left after each event.
 * Items due soonest go first. Returns the new start for each item that found a place.
 */
export function fitIn(busy: Span[], items: PlanItem[], from: number, to: number, breatherMin = 10): Map<string, number> {
  const taken: Span[] = [
    ...busy.map((b) => ({ start: b.start, end: b.end + breatherMin * MIN })),
    ...items.filter((i) => i.start !== null).map((i) => ({ start: i.start!, end: i.start! + i.minutes * MIN })),
  ];
  const placed = new Map<string, number>();
  const waiting = items
    .filter((i) => i.start === null)
    .sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity));
  for (const item of waiting) {
    for (let t = ceilStep(from); t + item.minutes * MIN <= to; t += STEP_MIN * MIN) {
      const slot = { start: t, end: t + item.minutes * MIN };
      if (taken.some((s) => overlaps(s, slot))) continue;
      placed.set(item.id, t);
      taken.push(slot);
      break;
    }
  }
  return placed;
}

/** The part of the day the planner offers: from now (today) or the morning (another day) until the evening. */
export function planWindow(dayStart: number, now: number, isToday: boolean, startHour = 7, endHour = 21): Span {
  const morning = dayStart + startHour * 60 * MIN;
  const evening = dayStart + endHour * 60 * MIN;
  return { start: isToday ? Math.max(morning, ceilStep(now)) : morning, end: evening };
}
