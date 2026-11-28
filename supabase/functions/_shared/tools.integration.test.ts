// Runs every tool and action against a local Supabase, as a real parent and child.
// No Claude calls. Needs `supabase start`, then:
//   SUPABASE_URL=http://127.0.0.1:54421 SUPABASE_PUBLISHABLE_KEY=sb_publishable_... \
//   deno test --config supabase/functions/_shared/deno.json --allow-net --allow-env supabase/functions/_shared/tools.integration.test.ts
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { assert, assertEquals, assertMatch, assertStringIncludes } from "jsr:@std/assert@1";

import { executeAction } from "./actions.ts";
import { addDays, localDate } from "./time.ts";
import { buildTools, type Me, type MemberRef, type ToolContext } from "./tools.ts";

const URL = Deno.env.get("SUPABASE_URL") ?? "http://127.0.0.1:54421";
const KEY = Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
const TZ = "Australia/Sydney";
const run = Date.now();

async function signUp(name: string): Promise<SupabaseClient> {
  const c = createClient(URL, KEY, { auth: { persistSession: false } });
  const { error } = await c.auth.signUp({ email: `${name}-${run}@example.test`, password: "correct-horse-battery" });
  if (error) throw error;
  return c;
}

async function contextFor(db: SupabaseClient): Promise<ToolContext> {
  const { data: { user } } = await db.auth.getUser();
  const { data: me } = await db.from("family_members").select("id, household_id, nickname, role").eq("auth_user_id", user!.id).single();
  const { data: members } = await db.from("family_members").select("id, nickname, role").not("auth_user_id", "is", null);
  return { db, me: me as Me, timezone: TZ, members: members as MemberRef[], proposals: [], log: [] };
}

function tools(ctx: ToolContext) {
  const byName = Object.fromEntries(buildTools(ctx).map((t) => [t.name, t]));
  // deno-lint-ignore no-explicit-any
  return (name: string, input: any) => byName[name].run(input) as Promise<string>;
}

/** Confirm the most recent proposal, as that person. */
async function confirmLast(ctx: ToolContext) {
  const p = ctx.proposals.at(-1)!;
  await executeAction(ctx.db, ctx.me, p.kind, p.payload);
  return p;
}

// Upcoming Thursday (local), at least 2 days away so it is safely in the future.
const today = localDate(new Date(), TZ);
let thu = addDays(today, 2);
while (new Date(`${thu}T12:00:00Z`).getUTCDay() !== 4) thu = addDays(thu, 1);
const nextThu = addDays(thu, 7);
const thirdThu = addDays(thu, 14);

const parent = await signUp("tools-parent");
await parent.rpc("create_household", { p_name: "Tools family", p_nickname: "Dad", p_timezone: TZ });
const code = (await parent.rpc("invite_member", { p_nickname: "Mia", p_role: "child" })).data;
const kid = await signUp("tools-kid");
await kid.rpc("claim_invite", { p_code: code });
const P = await contextFor(parent);
const K = await contextFor(kid);
const p = tools(P);
const k = tools(K);

Deno.test("parent adds a weekly event; occurrences expand", async () => {
  const out = await p("create_event", {
    title: "Swimming", type: "sport", start: `${thu}T17:00`, end: `${thu}T18:00`, location: "pool",
    members: ["mia"], repeat: { days: ["TH"], until: addDays(thu, 35) },
  });
  assertMatch(out, /^Proposal #1: Add “Swimming”/);
  assertStringIncludes(out, "for Mia, every Thu until");
  assertEquals((await p("list_schedule", { start_date: thu, end_date: thirdThu })).includes("Swimming"), false,
    "nothing is written before confirmation");
  const prop = await confirmLast(P);
  assertEquals(prop.payload.visibility, "child", "an event for a child defaults to the child's calendar");
  const sched = await p("list_schedule", { start_date: thu, end_date: thirdThu });
  assertEquals(sched.match(/Swimming/g)?.length, 3);
  assertStringIncludes(sched, "17:00–18:00: Swimming @ pool (Mia)");
});

Deno.test("move one occurrence, cancel another", async () => {
  const sched = await p("list_schedule", { start_date: nextThu, end_date: nextThu });
  const eventId = sched.match(/event_id=([0-9a-f-]{36})/)![1];
  const out = await p("update_event", { event_id: eventId, occurrence_date: nextThu, start: `${nextThu}T16:00` });
  assertMatch(out, /Change “Swimming” on .* only: .*17:00–18:00 → .*16:00–17:00/);
  await confirmLast(P);
  await p("delete_event", { event_id: eventId, occurrence_date: thirdThu });
  await confirmLast(P);
  const after = await p("list_schedule", { start_date: thu, end_date: thirdThu });
  assertStringIncludes(after, "16:00–17:00: Swimming");
  assertStringIncludes(after, "changed this time");
  assertEquals(after.match(/Swimming/g)?.length, 2, "third Thursday cancelled");
});

Deno.test("parent-only pickup clashes with swimming and is hidden from the child", async () => {
  await p("create_event", {
    title: "Dentist", type: "appointment", start: `${thu}T17:30`, members: ["Mia"], visibility: "parent_only",
  });
  await confirmLast(P);
  const clashes = await p("find_conflicts", { start_date: thu, end_date: thu });
  assertStringIncludes(clashes, "Swimming");
  assertStringIncludes(clashes, "overlaps");
  assertStringIncludes(clashes, "Dentist");

  const kidView = await k("list_schedule", { start_date: thu, end_date: thirdThu });
  assertStringIncludes(kidView, "Swimming");
  assertEquals(kidView.includes("Dentist"), false);
  assertEquals(kidView.includes("parent-only"), false, "kids don't see visibility flags");
});

Deno.test("child proposes an event, parent approves it", async () => {
  const out = await k("create_event", { title: "Mia's party", type: "social", start: `${thu}T13:00`, members: [] });
  assertStringIncludes(out, "a parent will need to approve it");
  await confirmLast(K);
  const parentView = await p("list_schedule", { start_date: thu, end_date: thu });
  assertStringIncludes(parentView, "Mia's party");
  assertStringIncludes(parentView, "PENDING parent approval");
  const eventId = parentView.split("\n").find((l) => l.includes("Mia's party"))!.match(/event_id=([0-9a-f-]{36})/)![1];
  await p("review_event", { event_id: eventId, approve: true });
  await confirmLast(P);
  assertEquals((await p("list_schedule", { start_date: thu, end_date: thu })).includes("PENDING"), false);
});

Deno.test("children cannot change or delete events, or add repeating ones", async () => {
  const sched = await k("list_schedule", { start_date: thu, end_date: thu });
  const eventId = sched.match(/event_id=([0-9a-f-]{36})/)![1];
  assertStringIncludes(await k("update_event", { event_id: eventId, title: "Skip" }), "Only a parent can");
  assertStringIncludes(await k("delete_event", { event_id: eventId }), "Only a parent can");
  assertStringIncludes(
    await k("create_event", { title: "Piano", type: "other", start: `${thu}T15:00`, members: [], repeat: { days: ["MO"] } }),
    "one-off events",
  );
  // Even a hand-crafted payload is stopped by RLS at execution time.
  let blocked = false;
  try {
    await executeAction(kid, K.me, "delete_event", { event_id: eventId, occurrence_date: null });
  } catch {
    blocked = true;
  }
  assert(blocked, "RLS blocks a child deleting an event");
});

Deno.test("homework: child logs and finishes her own, not someone else's", async () => {
  await k("add_homework", { subject: "Maths", description: "p.12", due_date: thu });
  await confirmLast(K);
  const before = K.proposals.length;
  assertMatch(await k("add_homework", { member: "Dad", subject: "x", due_date: thu }), /^Error: /, "refused");
  assertEquals(K.proposals.length, before, "nothing proposed for someone else");
  const list = await k("list_homework", {});
  assertStringIncludes(list, "Mia: Maths – p.12");
  const hwId = list.match(/homework_id=([0-9a-f-]{36})/)![1];
  await k("update_homework", { homework_id: hwId, status: "done" });
  await confirmLast(K);
  assertEquals(await k("list_homework", {}), "No homework found.");
  assertStringIncludes(await p("list_homework", { include_done: true }), "done");
});

Deno.test("tasks and meals", async () => {
  await p("add_task", { title: "Sign excursion form", category: "forms", owner: "Mia", due: thu });
  await confirmLast(P);
  assertStringIncludes(await k("add_task", { title: "x" }), "Only a parent can");
  const kidTasks = await k("list_tasks", {});
  const taskId = kidTasks.match(/task_id=([0-9a-f-]{36})/)![1];
  await k("complete_task", { task_id: taskId });
  await confirmLast(K);
  assertEquals(await k("list_tasks", {}), "No tasks found.");

  await p("set_meal", { date: thu, meal_type: "dinner", dish: "Pasta bake", notes: "late training night" });
  await confirmLast(P);
  await p("set_meal", { date: thu, meal_type: "dinner", dish: "Tacos" });
  await confirmLast(P);
  const meals = await k("get_meal_plan", { start_date: thu, end_date: thu });
  assertStringIncludes(meals, "dinner: Tacos");
  assertEquals(meals.includes("Pasta"), false, "set_meal replaces the plan for that slot");
});

Deno.test("bad input comes back as a helpful error, not a crash", async () => {
  assertStringIncludes(await p("list_schedule", { start_date: thu, end_date: thu, member: "Zed" }), 'No family member called "Zed". Known:');
  assertStringIncludes(await p("create_event", { title: "x", type: "other", start: "2026-02-30T10:00", members: [] }), "not a real date");
  assertStringIncludes(await p("list_schedule", { start_date: thu, end_date: addDays(thu, 100) }), "at most 62 days");
  assertStringIncludes(
    await p("create_event", { title: "x", type: "other", start: `${thu}T10:00`, end: `${thu}T09:00`, members: [] }),
    "end must be after start",
  );
  assert(P.log.some((l) => !l.ok), "failed calls are logged");
});

Deno.test("a start in the past (e.g. the wrong year) is rejected with a hint", async () => {
  const lastYear = `${Number(thu.slice(0, 4)) - 1}${thu.slice(4)}`;
  const out = await p("create_event", { title: "Swimming", type: "sport", start: `${lastYear}T17:00`, members: ["Mia"] });
  assertStringIncludes(out, "is in the past");
  assertStringIncludes(out, lastYear.slice(0, 4), "the error shows the year so the mistake is visible");
});

Deno.test("the agent can withdraw its own proposal within a reply", async () => {
  const ctx = await contextFor(parent);
  const t = tools(ctx);
  const first = await t("add_task", { title: "Buy goggles" });
  assertStringIncludes(first, "Proposal #1");
  assertStringIncludes(await t("withdraw_proposal", { number: 1 }), "Withdrawn proposal #1");
  assertStringIncludes(await t("withdraw_proposal", { number: 1 }), "no active proposal #1");
  await t("add_task", { title: "Buy swim goggles" });
  assertEquals(ctx.proposals.filter((x) => !x.withdrawn).map((x) => x.summary), ["Add task “Buy swim goggles”"]);
});
