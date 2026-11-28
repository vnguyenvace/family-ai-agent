// deno test --no-config app/src/lib/day-groups.test.ts
import { assertEquals } from 'jsr:@std/assert@1';

import { groupByDay } from './day-groups.ts';

const TZ = 'Asia/Ho_Chi_Minh'; // UTC+7
const now = new Date('2026-11-28T15:00:00Z'); // Sat 28 Nov, 22:00 local

Deno.test('seven day sections from today, with Today and Tomorrow labels, empty days kept', () => {
  const s = groupByDay([], now, TZ, 7, 'en-GB');
  assertEquals(s.length, 7);
  assertEquals(s.map((x) => x.date), ['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
  assertEquals(s[0].title, 'Today');
  assertEquals(s[1].title, 'Tomorrow');
  assertEquals(s[2].title, 'Monday 30 November');
});

Deno.test('events land on their local day, in time order', () => {
  const s = groupByDay(
    [
      { id: 'rent', starts_at: '2026-11-30T02:00:00Z' }, // Mon 09:00 local
      { id: 'house', starts_at: '2026-11-30T01:30:00Z' }, // Mon 08:30 local
      { id: 'late', starts_at: '2026-11-29T17:30:00Z' }, // Mon 00:30 local, not Sunday
      { id: 'pack', starts_at: '2026-11-29T09:00:00Z' }, // Sun 16:00 local
    ],
    now,
    TZ,
  );
  assertEquals(s[1].data.map((e) => e.id), ['pack']);
  assertEquals(s[2].data.map((e) => e.id), ['late', 'house', 'rent']);
});

Deno.test('events outside the window are left out', () => {
  const s = groupByDay([{ id: 'far', starts_at: '2026-12-20T02:00:00Z' }], now, TZ);
  assertEquals(s.flatMap((x) => x.data), []);
});
