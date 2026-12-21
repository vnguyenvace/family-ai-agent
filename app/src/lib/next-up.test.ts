// deno test --no-config app/src/lib/next-up.test.ts
import { assertEquals } from 'jsr:@std/assert@1';

import { eventEmoji, nextUp, whenLabel } from './next-up.ts';

const TZ = 'Asia/Ho_Chi_Minh'; // UTC+7
const now = new Date('2026-12-22T05:00:00Z'); // Tue 12:00 local
const ev = (title: string, starts: string, ends: string | null = null, all_day = false, type = 'other') =>
  ({ title, type, starts_at: starts, ends_at: ends, all_day });

Deno.test('emoji from the title first, then the type', () => {
  assertEquals(eventEmoji({ title: 'Swimming', type: 'sport' }), '🏊');
  assertEquals(eventEmoji({ title: 'Piano lesson', type: 'other' }), '🎹');
  assertEquals(eventEmoji({ title: "Mia's birthday party", type: 'social' }), '🎂');
  assertEquals(eventEmoji({ title: 'Parent–teacher meeting', type: 'school' }), '🏫');
  assertEquals(eventEmoji({ title: 'Something', type: 'sport' }), '🏅');
  assertEquals(eventEmoji({ title: 'Something', type: 'weird' }), '📅');
});

Deno.test('next up: an event happening now beats a later one; finished ones are skipped', () => {
  const done = ev('Drop-off', '2026-12-22T00:45:00Z', '2026-12-22T01:15:00Z');
  const now1 = ev('Lunch club', '2026-12-22T04:30:00Z', '2026-12-22T05:30:00Z');
  const later = ev('Piano', '2026-12-22T09:00:00Z', '2026-12-22T09:45:00Z');
  assertEquals(nextUp([later, done, now1], now)?.title, 'Lunch club');
  assertEquals(nextUp([later, done], now)?.title, 'Piano');
});

Deno.test('next up: all-day only when nothing timed is left', () => {
  const allDay = ev('Sports day', '2026-12-21T17:00:00Z', null, true);
  const later = ev('Piano', '2026-12-22T09:00:00Z');
  assertEquals(nextUp([allDay, later], now)?.title, 'Piano');
  assertEquals(nextUp([allDay], now)?.title, 'Sports day');
  assertEquals(nextUp([], now), null);
});

Deno.test('when labels', () => {
  assertEquals(whenLabel(ev('a', '2026-12-22T04:30:00Z'), now, TZ, 'en-US'), 'Now');
  assertEquals(whenLabel(ev('a', '2026-12-22T05:25:00Z'), now, TZ, 'en-US'), 'in 25 min');
  assertEquals(whenLabel(ev('a', '2026-12-22T07:00:00Z'), now, TZ, 'en-US'), 'in 2 hours');
  assertEquals(whenLabel(ev('a', '2026-12-22T11:00:00Z'), now, TZ, 'en-US'), 'today at 6:00 PM');
  assertEquals(whenLabel(ev('a', '2026-12-23T00:45:00Z'), now, TZ, 'en-US'), 'tomorrow at 7:45 AM');
  assertEquals(whenLabel(ev('a', '2026-12-24T09:00:00Z'), now, TZ, 'en-US'), 'Thursday at 4:00 PM');
  assertEquals(whenLabel(ev('a', '2026-12-21T17:00:00Z', null, true), now, TZ, 'en-US'), 'Today');
});

Deno.test('words match at their start only', () => {
  assertEquals(eventEmoji({ title: 'Family brunch', type: 'social' }), '🎉'); // not 🏃 for "run"
  assertEquals(eventEmoji({ title: 'Business dinner', type: 'other' }), '📅'); // not 🚌
  assertEquals(eventEmoji({ title: 'Art class', type: 'school' }), '🎨');
  assertEquals(eventEmoji({ title: 'School concert', type: 'school' }), '🎵');
});
