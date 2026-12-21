// deno test --no-config app/src/lib/month-grid.test.ts
import { assertEquals } from 'jsr:@std/assert@1';

import { addDays, byLocalDate, monthGrid, monthStart } from './month-grid.ts';

Deno.test('December 2026, weeks starting Monday', () => {
  const g = monthGrid(2026, 12, 1);
  assertEquals(g.length, 5);
  assertEquals(g[0], ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  assertEquals(g[4][3], '2026-12-31');
  assertEquals(g[4][6], '2027-01-03');
});

Deno.test('weeks starting Sunday, and a month that needs 6 rows', () => {
  const g = monthGrid(2026, 8, 0); // 1 Aug 2026 is a Saturday
  assertEquals(g[0][0], '2026-07-26');
  assertEquals(g[0][6], '2026-08-01');
  assertEquals(g.length, 6);
});

Deno.test('month arithmetic crosses years', () => {
  assertEquals(monthStart(2026, 13), '2027-01-01');
  assertEquals(monthStart(2026, 0), '2025-12-01');
  assertEquals(addDays('2026-12-31', 1), '2027-01-01');
});

Deno.test('events grouped by local day, in time order', () => {
  const m = byLocalDate(
    [
      { id: 'b', starts_at: '2026-12-21T03:00:00Z' },
      { id: 'late', starts_at: '2026-12-21T17:30:00Z' }, // 00:30 on the 22nd at UTC+7
      { id: 'a', starts_at: '2026-12-21T01:00:00Z' },
    ],
    'Asia/Ho_Chi_Minh',
  );
  assertEquals(m.get('2026-12-21')?.map((e) => e.id), ['a', 'b']);
  assertEquals(m.get('2026-12-22')?.map((e) => e.id), ['late']);
});
