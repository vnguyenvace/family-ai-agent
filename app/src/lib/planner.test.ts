// deno test --no-config app/src/lib/planner.test.ts
import { assertEquals } from 'jsr:@std/assert@1';

import { ceilStep, fitIn, planWindow, snap } from './planner.ts';

const H = 3_600_000;
const day = Date.UTC(2026, 11, 24); // midnight
const at = (h: number, m = 0) => day + h * H + m * 60_000;
const hhmm = (t: number) => new Date(t).toISOString().slice(11, 16);

Deno.test('rounding to quarter hours', () => {
  assertEquals(hhmm(ceilStep(at(9, 1))), '09:15');
  assertEquals(hhmm(ceilStep(at(9, 15))), '09:15');
  assertEquals(hhmm(snap(at(9, 7))), '09:00');
  assertEquals(hhmm(snap(at(9, 8))), '09:15');
});

Deno.test('fits to-dos into gaps between events, soonest due first, with a breather after events', () => {
  const busy = [{ start: at(9), end: at(10) }, { start: at(10, 45), end: at(12) }];
  const placed = fitIn(
    busy,
    [
      { id: 'later', minutes: 30, start: null, due: at(20) },
      { id: 'soon', minutes: 30, start: null, due: at(11) },
      { id: 'long', minutes: 60, start: null, due: null },
    ],
    at(9),
    at(21),
  );
  assertEquals(hhmm(placed.get('soon')!), '10:15', 'after the 10-minute breather, rounded to the quarter');
  assertEquals(hhmm(placed.get('later')!), '12:15', 'the 10:15–10:45 gap is taken; next gap after the second event');
  assertEquals(hhmm(placed.get('long')!), '12:45');
});

Deno.test('keeps clear of items already planned, and leaves out what does not fit', () => {
  const placed = fitIn(
    [],
    [
      { id: 'fixed', minutes: 60, start: at(19), due: null },
      { id: 'a', minutes: 90, start: null, due: null },
      { id: 'b', minutes: 120, start: null, due: null },
    ],
    at(18, 50),
    at(21),
  );
  assertEquals(placed.has('fixed'), false, 'already planned: unchanged');
  assertEquals(placed.has('a'), false, 'no 90-minute gap: 19:00–20:00 is taken, 20:00–21:00 is only an hour');
  assertEquals(placed.has('b'), false);
});

Deno.test('the window starts now today, in the morning on other days', () => {
  assertEquals(hhmm(planWindow(day, at(15, 5), true).start), '15:15');
  assertEquals(hhmm(planWindow(day, at(5), true).start), '07:00');
  assertEquals(hhmm(planWindow(day, at(15), false).start), '07:00');
  assertEquals(hhmm(planWindow(day, at(15), false).end), '21:00');
});
