// deno test app/src/lib/calendar-plan.test.ts
import { assertEquals } from 'jsr:@std/assert@1';

import { desiredEntries, type Link, type Occurrence, planSync, type Target } from './calendar-plan.ts';

const MIA = 'mia-id';
const LEO = 'leo-id';
const DAD = 'dad-id';
const names = new Map([[MIA, 'Mia'], [LEO, 'Leo'], [DAD, 'Dad']]);
const targets: Target[] = [
  { key: 'parent', calendarId: 'cal-parent' },
  { key: MIA, calendarId: 'cal-mia', childId: MIA },
  { key: LEO, calendarId: 'cal-leo', childId: LEO },
];
const TZ = 'Australia/Sydney';
const now = new Date('2026-12-01T00:00:00Z');

const occ = (o: Partial<Occurrence>): Occurrence => ({
  event_id: 'e1',
  occurrence_date: '2026-12-03',
  starts_at: '2026-12-03T06:00:00Z',
  ends_at: '2026-12-03T07:00:00Z',
  title: 'Swimming',
  location_label: 'pool',
  all_day: false,
  status: 'approved',
  visibility: 'child',
  important: false,
  remind_minutes_before: null,
  member_ids: [MIA],
  ...o,
});

const linkFrom = (d: ReturnType<typeof desiredEntries>[number], id = `ce-${d.target}`): Link => ({
  target: d.target,
  event_id: d.event_id,
  occurrence_date: d.occurrence_date,
  calendar_event_id: id,
  signature: d.signature,
  starts_at: d.starts_at,
});

Deno.test("a child's event goes on the parent calendar (with names) and only that child's calendar", () => {
  const d = desiredEntries([occ({})], targets, TZ, names);
  assertEquals(d.map((x) => x.target), ['parent', MIA]);
  assertEquals(d[0].details.title, 'Swimming (Mia)');
  assertEquals(d[1].details.title, 'Swimming');
  assertEquals(d[1].details.alarms, [], "kids' calendars are quiet by default");
});

Deno.test('parent-only logistics never reach a child calendar', () => {
  const d = desiredEntries([occ({ title: 'Pickup', visibility: 'parent_only' })], targets, TZ, names);
  assertEquals(d.map((x) => x.target), ['parent']);
});

Deno.test('shared events go on each child it belongs to; pending and family-wide events', () => {
  const d = desiredEntries(
    [
      occ({ event_id: 'concert', member_ids: [MIA, LEO] }),
      occ({ event_id: 'party', status: 'pending' }),
      occ({ event_id: 'bbq', member_ids: [], visibility: 'child' }),
    ],
    targets,
    TZ,
    names,
  );
  assertEquals(
    d.map((x) => `${x.event_id}:${x.target}`),
    ['concert:parent', `concert:${MIA}`, `concert:${LEO}`, 'bbq:parent'],
    'pending events are not synced; whole-family events stay on the parent calendar',
  );
});

Deno.test('alerts: important events alert kids; parent calendar follows the reminder setting', () => {
  const [p1, c1] = desiredEntries([occ({ important: true })], targets, TZ, names);
  assertEquals(p1.details.alarms, [{ relativeOffset: -60 }]);
  assertEquals(c1.details.alarms, [{ relativeOffset: -60 }]);
  const [p2, c2] = desiredEntries([occ({ remind_minutes_before: 30 })], targets, TZ, names);
  assertEquals(p2.details.alarms, [{ relativeOffset: -30 }]);
  assertEquals(c2.details.alarms, [], 'a reminder alone does not alert a child');
});

Deno.test('events without an end get one hour; all-day events get a day', () => {
  const [d] = desiredEntries([occ({ ends_at: null })], targets, TZ, names);
  assertEquals(d.details.endDate, '2026-12-03T07:00:00.000Z');
  const [a] = desiredEntries([occ({ ends_at: null, all_day: true, starts_at: '2026-12-02T13:00:00Z' })], targets, TZ, names);
  assertEquals(a.details.allDay, true);
  // All day on its own date (3 Dec), from local midnight to the next, wherever the phone is.
  const [start, end] = [new Date(a.details.startDate), new Date(a.details.endDate)];
  assertEquals([start.getDate(), start.getHours(), end.getDate(), end.getHours()], [3, 0, 4, 0]);
});

Deno.test('first sync creates everything', () => {
  const d = desiredEntries([occ({})], targets, TZ, names);
  const plan = planSync(d, [], now);
  assertEquals(plan.create.length, 2);
  assertEquals([plan.update.length, plan.remove.length, plan.forget.length, plan.unchanged], [0, 0, 0, 0]);
});

Deno.test('nothing changed -> nothing to do', () => {
  const d = desiredEntries([occ({})], targets, TZ, names);
  const plan = planSync(d, d.map((x) => linkFrom(x)), now);
  assertEquals([plan.create.length, plan.update.length, plan.remove.length, plan.unchanged], [0, 0, 0, 2]);
});

Deno.test('a moved occurrence is updated in place on both calendars', () => {
  const before = desiredEntries([occ({})], targets, TZ, names);
  const after = desiredEntries([occ({ starts_at: '2026-12-03T05:00:00Z', ends_at: '2026-12-03T06:00:00Z' })], targets, TZ, names);
  const plan = planSync(after, before.map((x) => linkFrom(x)), now);
  assertEquals(plan.update.map((u) => [u.link.calendar_event_id, u.desired.details.startDate]), [
    ['ce-parent', '2026-12-03T05:00:00.000Z'],
    [`ce-${MIA}`, '2026-12-03T05:00:00.000Z'],
  ]);
});

Deno.test("cancelled, deleted, or made parent-only: removed from the calendars it no longer belongs on", () => {
  const before = desiredEntries([occ({})], targets, TZ, names);
  const links = before.map((x) => linkFrom(x));
  // Made parent-only: off Mia's calendar, still on the parent's.
  let plan = planSync(desiredEntries([occ({ visibility: 'parent_only' })], targets, TZ, names), links, now);
  assertEquals(plan.remove.map((l) => l.target), [MIA]);
  // Cancelled or deleted: gone from both.
  plan = planSync([], links, now);
  assertEquals(plan.remove.map((l) => l.target), ['parent', MIA]);
});

Deno.test('past entries are kept as history, only forgotten', () => {
  const past = desiredEntries([occ({ starts_at: '2026-11-20T06:00:00Z', occurrence_date: '2026-11-20' })], targets, TZ, names);
  const plan = planSync([], past.map((x) => linkFrom(x)), now);
  assertEquals(plan.remove.length, 0);
  assertEquals(plan.forget.length, 2);
});

import { calendarChoiceProblem } from './calendar-plan.ts';

Deno.test('calendar choices: a child calendar must be separate from the parents and siblings', () => {
  assertEquals(calendarChoiceProblem('home', [{ name: 'Mia', calendarId: 'mia' }, { name: 'Leo', calendarId: null }]), null);
  assertEquals(calendarChoiceProblem(null, [{ name: 'Mia', calendarId: null }, { name: 'Leo', calendarId: null }]), null,
    'new calendars are always separate');
  assertEquals(
    calendarChoiceProblem('home', [{ name: 'Mia', calendarId: 'home' }]),
    "Mia's calendar can't be the parents' calendar, or Mia would see parent-only events.",
  );
  assertEquals(
    calendarChoiceProblem('home', [{ name: 'Mia', calendarId: 'kids' }, { name: 'Leo', calendarId: 'kids' }]),
    "Mia and Leo can't share a calendar, or each would see the other's events.",
  );
});
