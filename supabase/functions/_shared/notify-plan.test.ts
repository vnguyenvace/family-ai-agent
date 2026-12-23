import { assertEquals } from "jsr:@std/assert@1";

import { type NHomework, type NMember, type NOccurrence, planNotifications, pushBody, reminderRecipients, sentKey } from "./notify-plan.ts";

const TZ = "Australia/Sydney"; // AEDT (+11) in December
const DAD = "dad", MUM = "mum", MIA = "mia", LEO = "leo";
const members: NMember[] = [
  { id: DAD, nickname: "Dad", role: "parent" },
  { id: MUM, nickname: "Mum", role: "parent" },
  { id: MIA, nickname: "Mia", role: "child" },
  { id: LEO, nickname: "Leo", role: "child" },
];
// Thu 3 Dec 2026, local time -> Date
const at = (hhmm: string, day = "2026-12-03") => new Date(`${day}T${hhmm}:00+11:00`);

const occ = (o: Partial<NOccurrence>): NOccurrence => ({
  event_id: "swim",
  occurrence_date: "2026-12-03",
  starts_at: at("17:00").toISOString(),
  title: "Swimming",
  location_label: "pool",
  all_day: false,
  status: "approved",
  visibility: "child",
  remind_minutes_before: null,
  member_ids: [MIA],
  ...o,
});

const plan = (now: Date, extra: Partial<Parameters<typeof planNotifications>[0]> = {}) =>
  planNotifications({
    now,
    timezone: TZ,
    briefingTime: "06:00",
    eveningTime: "18:00:00",
    members,
    occurrences: [],
    homework: [],
    alreadySent: new Set(),
    ...extra,
  });

Deno.test("a child is reminded 30 minutes before her own event; parents are not", () => {
  const { notices } = plan(at("16:31"), { occurrences: [occ({})] });
  assertEquals(notices.map((n) => [n.member_id, n.title, n.body]), [[MIA, "Swimming", "17:00 at pool – in 29 min"]]);
});

Deno.test("reminders respect the event's own lead time, and are not sent too early, late, or after the start", () => {
  const o = occ({ remind_minutes_before: 60 });
  assertEquals(plan(at("15:59"), { occurrences: [o] }).notices.length, 0, "too early");
  assertEquals(plan(at("16:00"), { occurrences: [o] }).notices.length, 1, "on time");
  assertEquals(plan(at("16:20"), { occurrences: [o] }).notices.length, 0, "more than 15 min late: skipped, not stale");
  assertEquals(plan(at("17:00"), { occurrences: [occ({})] }).notices.length, 0, "already started");
});

Deno.test("parent-only logistics remind every parent, with the child's name; never the child", () => {
  const pickup = occ({ event_id: "pickup", title: "Pickup", visibility: "parent_only", member_ids: [MIA] });
  const { notices } = plan(at("16:35"), { occurrences: [pickup] });
  assertEquals(notices.map((n) => [n.member_id, n.title]), [[DAD, "Pickup (Mia)"], [MUM, "Pickup (Mia)"]]);
});

Deno.test("shared and whole-family events", () => {
  const concert = occ({ event_id: "concert", member_ids: [MIA, LEO] });
  assertEquals(plan(at("16:35"), { occurrences: [concert] }).notices.map((n) => n.member_id), [MIA, LEO]);
  const bbq = occ({ event_id: "bbq", member_ids: [] });
  assertEquals(plan(at("16:35"), { occurrences: [bbq] }).notices.map((n) => n.member_id), [DAD, MUM]);
});

Deno.test("pending and all-day events get no reminder; already-sent ones are not repeated", () => {
  assertEquals(plan(at("16:35"), { occurrences: [occ({ status: "pending" })] }).notices.length, 0);
  assertEquals(plan(at("16:35"), { occurrences: [occ({ all_day: true })] }).notices.length, 0);
  const sent = new Set([sentKey(MIA, "reminder", "swim:2026-12-03")]);
  assertEquals(plan(at("16:40"), { occurrences: [occ({})], alreadySent: sent }).notices.length, 0);
});

Deno.test("morning briefing: parents only, from 06:00 for four hours, once per day", () => {
  assertEquals(plan(at("05:55")).summaries, []);
  assertEquals(plan(at("06:00")).summaries, [{ kind: "briefing", ref: "2026-12-03", parent_ids: [DAD, MUM] }]);
  assertEquals(plan(at("09:59")).summaries.length, 1, "a late scheduler still sends it");
  assertEquals(plan(at("10:00")).summaries, [], "too late in the day for a morning briefing");
  const sent = new Set([sentKey(DAD, "briefing", "2026-12-03")]);
  assertEquals(plan(at("06:05"), { alreadySent: sent }).summaries[0].parent_ids, [MUM]);
});

const hw = (h: Partial<NHomework>): NHomework => ({
  member_id: MIA,
  subject: "Maths",
  description: "p.12",
  due_date: "2026-12-04",
  status: "todo",
  ...h,
});

Deno.test("evening: kids get tomorrow's homework; parents hear only about overdue work", () => {
  const homework = [
    hw({}),
    hw({ subject: "English", description: null }),
    hw({ member_id: LEO, subject: "Science", due_date: "2026-12-01" }), // overdue
    hw({ member_id: LEO, subject: "Art", status: "done", due_date: "2026-12-04" }),
  ];
  const { notices } = plan(at("18:00"), { homework });
  assertEquals(notices.map((n) => [n.member_id, n.kind, n.body]), [
    [MIA, "homework", "Maths (p.12), English"],
    [DAD, "overdue", "Leo: Science (due Tue 1 Dec)"],
    [MUM, "overdue", "Leo: Science (due Tue 1 Dec)"],
  ]);
  assertEquals(plan(at("17:59"), { homework }).notices, [], "not before the evening time");
});

Deno.test("Sunday evening review for parents", () => {
  const sunday = new Date("2026-12-06T18:30:00+11:00");
  assertEquals(plan(sunday).summaries, [{ kind: "weekly", ref: "2026-12-06", parent_ids: [DAD, MUM] }]);
  assertEquals(plan(at("18:30")).summaries, [], "not on other days");
});

Deno.test("push body: the first sentence, kept short", () => {
  assertEquals(pushBody("Busy Thursday: swimming at 5 and the dentist at 9. Also pack kit."), "Busy Thursday: swimming at 5 and the dentist at 9.");
  assertEquals(pushBody("x".repeat(300)).length, 168);
});

Deno.test("reminders: helpers get events assigned to them, and nothing else", () => {
  const MAI = "mai";
  const fam: NMember[] = [...members, { id: MAI, nickname: "Mai", role: "helper" }];
  const sorted = (a: string[]) => [...a].sort();
  // A parent-only pickup assigned to the helper: parents and the helper.
  assertEquals(sorted(reminderRecipients(occ({ visibility: "parent_only", member_ids: [MAI] }), fam)), sorted([DAD, MUM, MAI]));
  // A child's event the helper takes them to: the child and the helper.
  assertEquals(sorted(reminderRecipients(occ({ visibility: "child", member_ids: [MIA, MAI] }), fam)), sorted([MIA, MAI]));
  // Parent-only events not assigned to the helper, and whole-family events, don't reach them.
  assertEquals(sorted(reminderRecipients(occ({ visibility: "parent_only", member_ids: [MIA] }), fam)), sorted([DAD, MUM]));
  assertEquals(sorted(reminderRecipients(occ({ visibility: "child", member_ids: [] }), fam)), sorted([DAD, MUM]));
});

Deno.test("evening check-in for parents: from 19:30 for three hours, once a day, not on Sundays", () => {
  assertEquals(plan(at("19:29")).summaries, [], "not before the check-in time");
  assertEquals(plan(at("19:30")).summaries, [{ kind: "evening", ref: "2026-12-03", parent_ids: [DAD, MUM] }]);
  assertEquals(plan(at("22:31")).summaries, [], "too late");
  const sent = new Set([sentKey(DAD, "evening", "2026-12-03")]);
  assertEquals(plan(at("20:00"), { alreadySent: sent }).summaries, [{ kind: "evening", ref: "2026-12-03", parent_ids: [MUM] }]);
  const sunday = new Date("2026-12-06T19:45:00+11:00");
  assertEquals(plan(sunday).summaries.map((s) => s.kind), ["weekly"], "Sunday has the week-ahead review instead");
  assertEquals(plan(at("21:00"), { checkinTime: "21:00:00" }).summaries.map((s) => s.kind), ["evening"], "the family's own time");
});
