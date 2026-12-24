// A family whose home is Bangkok, with this phone in New York (run with TZ=America/New_York too):
// all-day events stay on their date at home, not on the day home's midnight falls on here.
// deno test --no-config app/src/lib/travel.test.ts
import { assertEquals } from 'jsr:@std/assert@1';

import { desiredEntries, type Occurrence } from './calendar-plan.ts';
import { groupByDay } from './day-groups.ts';
import { byLocalDate, dayOf } from './month-grid.ts';
import { whenLabel } from './next-up.ts';

const HERE = 'America/New_York';
// "School holiday", all day on Monday 28 Dec at home: midnight Bangkok is Sunday 12:00 in New York.
const holiday = {
  event_id: 'h', occurrence_date: '2026-12-28', starts_at: '2026-12-27T17:00:00Z', ends_at: null,
  title: 'School holiday', type: 'other', all_day: true,
};
// Cleaning, 9am Monday in Bangkok: Sunday 9pm in New York, and shown then.
const cleaning = { ...holiday, event_id: 'c', title: 'Cleaning', all_day: false, starts_at: '2026-12-28T02:00:00Z' };

Deno.test('travel: an all-day event is on its home date; a timed one at its local time', () => {
  assertEquals(dayOf(holiday, HERE), '2026-12-28');
  assertEquals(dayOf(cleaning, HERE), '2026-12-27');
  const sunday = new Date('2026-12-27T15:00:00Z'); // 10am Sunday in New York
  const [sun, mon] = groupByDay([holiday, cleaning], sunday, HERE, 2);
  assertEquals(sun.data.map((e) => e.title), ['Cleaning']);
  assertEquals(mon.data.map((e) => e.title), ['School holiday']);
  assertEquals([...byLocalDate([holiday], HERE).keys()], ['2026-12-28']);
  assertEquals(whenLabel(holiday, sunday, HERE), 'Tomorrow');
});

Deno.test('travel: without occurrence_date (older rows) it falls back to the local day', () => {
  const { occurrence_date: _, ...old } = holiday;
  assertEquals(dayOf(old, HERE), '2026-12-27');
});

Deno.test('travel: phone calendar gets the all-day event on its home date', () => {
  const o = { ...holiday, location_label: null, status: 'approved', visibility: 'child', important: false, remind_minutes_before: null, member_ids: [] } as unknown as Occurrence;
  const [entry] = desiredEntries([o], [{ key: 'parent', calendarId: 'cal' }], 'Asia/Bangkok', new Map());
  const start = new Date(entry.details.startDate);
  const end = new Date(entry.details.endDate);
  // Local midnight on the 28th, one day long, wherever the test runs.
  assertEquals([start.getFullYear(), start.getMonth() + 1, start.getDate(), start.getHours()], [2026, 12, 28, 0]);
  assertEquals([end.getDate(), end.getHours()], [29, 0]);
});
