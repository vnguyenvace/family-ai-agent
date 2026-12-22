// TZ=Asia/Ho_Chi_Minh deno test --no-config app/src/lib/event-request.test.ts
import { assertEquals } from 'jsr:@std/assert@1';

import { requestTimes, requestWhen } from './event-request.ts';

const now = new Date(2026, 11, 22, 20, 0); // Tue 22 Dec, 8pm on this machine's clock

Deno.test('14 days from today and half-hour times from 6am to 9:30pm', () => {
  const { days, times } = requestTimes(now, 'en-US');
  assertEquals(days.length, 14);
  assertEquals(days.slice(0, 3).map((d) => d.label), ['Today', 'Tomorrow', 'Thu, Dec 24']);
  assertEquals([times[0].label, times[1].label, times.at(-1)!.label], ['6:00 AM', '6:30 AM', '9:30 PM']);
});

Deno.test('a choice becomes local start and end times, across month ends', () => {
  const { starts_at, ends_at } = requestWhen(now, 10, 9 * 60 + 30, 90); // 1 Jan, 9:30 for 90 min
  const s = new Date(starts_at), e = new Date(ends_at);
  assertEquals([s.getFullYear(), s.getMonth(), s.getDate(), s.getHours(), s.getMinutes()], [2027, 0, 1, 9, 30]);
  assertEquals((e.getTime() - s.getTime()) / 60000, 90);
});
