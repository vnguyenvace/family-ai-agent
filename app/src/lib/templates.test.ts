// deno test --no-config app/src/lib/templates.test.ts
import { assertEquals } from 'jsr:@std/assert@1';

import { EVENT_TEMPLATES, firstDayOffset, repeatLabel } from './templates.ts';

const now = new Date(2026, 11, 22, 20, 0); // Tue 22 Dec 2026

Deno.test('repeat labels', () => {
  assertEquals(repeatLabel([1, 3], null), 'Every Mon, Wed');
  assertEquals(repeatLabel([5, 1, 2, 3, 4], null), 'Every weekday');
  assertEquals(repeatLabel(null, 10), 'Every month on the 10th');
  assertEquals(repeatLabel(null, 31), 'Every month on the 31st');
  assertEquals(repeatLabel(null, null), null);
});

Deno.test('first time it happens', () => {
  assertEquals(firstDayOffset(now, 'once', 6, [], 1), 6);
  assertEquals(firstDayOffset(now, 'weekly', 0, [2], 1), 0); // today is Tuesday
  assertEquals(firstDayOffset(now, 'weekly', 0, [1], 1), 6); // next Monday
  assertEquals(firstDayOffset(now, 'monthly', 0, [], 10), 19); // Sun 10 Jan
  assertEquals(firstDayOffset(now, 'monthly', 0, [], 22), 0); // today is the 22nd
  assertEquals(firstDayOffset(new Date(2027, 1, 3), 'monthly', 0, [], 31), 25); // 28 Feb 2027
});

Deno.test('every template is complete', () => {
  for (const t of EVENT_TEMPLATES) {
    if (t.repeat === 'weekly') assertEquals(!!t.weekdays?.length, true, t.id);
    if (t.repeat === 'monthly') assertEquals(!!t.monthDay, true, t.id);
  }
});
