// Time zones in the tools: a parent at home in the US, a helper in Thailand.
// No Claude calls. Needs `supabase start`, then:
//   SUPABASE_URL=http://127.0.0.1:54421 SUPABASE_PUBLISHABLE_KEY=sb_publishable_... \
//   deno test --config supabase/functions/_shared/deno.json --allow-net --allow-env supabase/functions/_shared/tools.timezone.integration.test.ts
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";

import { executeAction } from "./actions.ts";
import { buildTools, type Me, type MemberRef, type ToolContext } from "./tools.ts";

const URL = Deno.env.get("SUPABASE_URL") ?? "http://127.0.0.1:54421";
const KEY = Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
const HOME = "America/Los_Angeles";
const THAI = "Asia/Bangkok";
const run = Date.now();

async function signUp(name: string): Promise<SupabaseClient> {
  const c = createClient(URL, KEY, { auth: { persistSession: false } });
  const { error } = await c.auth.signUp({ email: `${name}-${run}@example.test`, password: "correct-horse-battery" });
  if (error) throw error;
  return c;
}

const parent = await signUp("tz-parent");
await parent.rpc("create_household", { p_name: "TZ family", p_nickname: "Dad", p_timezone: HOME });
const code = (await parent.rpc("invite_member", { p_nickname: "Mai", p_role: "helper" })).data;
const helper = await signUp("tz-helper");
await helper.rpc("claim_invite", { p_code: code });
await helper.rpc("set_my_timezone", { p_timezone: THAI });

const { data: { user } } = await parent.auth.getUser();
const { data: me } = await parent.from("family_members").select("id, household_id, nickname, role").eq("auth_user_id", user!.id).single();
const { data: members } = await parent.from("family_members").select("id, nickname, role, timezone").not("auth_user_id", "is", null);
const P: ToolContext = { db: parent, me: me as Me, timezone: HOME, homeTimezone: HOME, members: members as MemberRef[], proposals: [], log: [] };
// The same parent's view, read on a phone in Thailand (to see the times as Mai does).
const asSeenInThailand: ToolContext = { ...P, timezone: THAI, proposals: [] };

function tools(ctx: ToolContext) {
  const byName = Object.fromEntries(buildTools(ctx).map((t) => [t.name, t]));
  // deno-lint-ignore no-explicit-any
  return (name: string, input: any) => byName[name].run(input) as Promise<string>;
}
const p = tools(P);
const thai = tools(asSeenInThailand);

async function confirmLast(ctx: ToolContext) {
  const prop = ctx.proposals.at(-1)!;
  await executeAction(ctx.db, ctx.me, prop.kind, prop.payload);
  return prop;
}

// US clocks go forward on Sunday 14 March 2027; Thailand's never change.
const MON1 = "2027-03-08";
const MON2 = "2027-03-15";

Deno.test("list_family says who is in another time zone", async () => {
  const out = await p("list_family", {});
  assertStringIncludes(out, `Mai (helper, in ${THAI})`);
  assertStringIncludes(out, "Dad (parent)");
});

Deno.test("a one-off at 9am Thailand time is 9am for Mai", async () => {
  const out = await p("create_event", { title: "Market", type: "other", start: "2027-01-05T09:00", members: ["Mai"], time_zone: THAI });
  assertStringIncludes(out, "Bangkok time");
  assertStringIncludes(out, "your time");
  const prop = await confirmLast(P);
  assertEquals(prop.payload.starts_at, "2027-01-05T02:00:00.000Z");
  assertEquals("timezone" in prop.payload, false, "a one-off is just a moment; it needs no zone");
  const there = await thai("list_schedule", { start_date: "2027-01-05", end_date: "2027-01-05" });
  assertStringIncludes(there, "09:00: Market");
});

Deno.test("a weekly event on Thailand time stays 9am there when US clocks change", async () => {
  await p("create_event", {
    title: "Laundry", type: "other", start: `${MON1}T09:00`, end: `${MON1}T10:00`, members: ["Mai"],
    time_zone: THAI, repeat: { days: ["MO"], until: "2027-03-22" },
  });
  const prop = await confirmLast(P);
  assertEquals(prop.payload.timezone, THAI);
  const there = await thai("list_schedule", { start_date: MON1, end_date: MON2 });
  assertEquals(there.match(/09:00–10:00: Laundry/g)?.length, 2, there);
  // At home it moves an hour later instead (18:00 PST, then 19:00 PDT, the evening before).
  const home = await p("list_schedule", { start_date: "2027-03-07", end_date: "2027-03-14" });
  assertStringIncludes(home, "18:00–19:00: Laundry");
  assertStringIncludes(home, "19:00–20:00: Laundry");
});

Deno.test("without a zone, a weekly event follows home time (as before)", async () => {
  await p("create_event", {
    title: "Call home", type: "other", start: "2027-03-07T18:00", members: ["Mai"], repeat: { days: ["SU"], until: "2027-03-21" },
  });
  const prop = await confirmLast(P);
  assertEquals("timezone" in prop.payload, false);
  const home = await p("list_schedule", { start_date: "2027-03-07", end_date: "2027-03-14" });
  assertEquals(home.match(/18:00: Call home/g)?.length, 2, home);
});

Deno.test("an existing weekly event can be moved onto Thailand time", async () => {
  const sched = await p("list_schedule", { start_date: "2027-03-07", end_date: "2027-03-07" });
  const id = sched.split("\n").find((l) => l.includes("Call home"))!.match(/event_id=([0-9a-f-]{36})/)![1];
  const out = await p("update_event", { event_id: id, start: "2027-03-07T09:00", time_zone: THAI });
  assertStringIncludes(out, "keep it on Bangkok time");
  const prop = await confirmLast(P);
  // deno-lint-ignore no-explicit-any
  assertEquals((prop.payload as any).fields.timezone, THAI);
  // Sundays 9am in Thailand, before and after the US change.
  const there = await thai("list_schedule", { start_date: "2027-03-07", end_date: "2027-03-14" });
  assertEquals(there.match(/09:00: Call home/g)?.length, 2, there);
});

Deno.test("a made-up time zone is refused, and the database refuses one too", async () => {
  const out = await p("create_event", { title: "X", type: "other", start: "2027-01-05T09:00", members: [], time_zone: "Mars/Olympus" });
  assertStringIncludes(out, "not a time zone name");
  const { error } = await parent.from("events").insert({
    household_id: (me as Me).household_id, title: "Bad", type: "other", starts_at: "2027-01-05T02:00:00Z", timezone: "Mars/Olympus",
  });
  assert(error, "check constraint");
});

Deno.test("an all-day event added while away is on that date at home", async () => {
  // Dad is in Tokyo for a week: "Friday 8 Jan is a school holiday" means Friday at home.
  const away: ToolContext = { ...P, timezone: "Asia/Tokyo", proposals: [] };
  await tools(away)("create_event", { title: "Holiday", type: "school", start: "2027-01-08", all_day: true, members: [] });
  const prop = await confirmLast(away);
  assertEquals(prop.payload.starts_at, "2027-01-08T08:00:00.000Z", "midnight in Los Angeles, not Tokyo");
  // Listed on the 8th, whoever reads it and wherever they are.
  for (const ctx of [P, away, asSeenInThailand]) {
    const out = await tools(ctx)("list_schedule", { start_date: "2027-01-07", end_date: "2027-01-09" });
    assertStringIncludes(out, "Fri, 8 Jan 2027 (all day): Holiday");
  }
});

Deno.test("making somewhere else home keeps all-day events and away-only repeats where they were", async () => {
  await p("create_event", { title: "Water plants", type: "other", start: "2027-01-04T18:00", members: ["Mai"], repeat: { days: ["MO"] } });
  await confirmLast(P);
  await p("create_event", { title: "Piano", type: "other", start: "2027-01-04T16:00", members: ["Dad"], repeat: { days: ["MO"] } });
  await confirmLast(P);
  const zoneOf = async (title: string) =>
    (await parent.from("events").select("timezone").eq("title", title).single()).data!.timezone;
  assertEquals(await zoneOf("Water plants"), null);

  const { error } = await parent.rpc("set_household_timezone", { p_timezone: "America/New_York" });
  assertEquals(error, null);
  assertEquals(await zoneOf("Water plants"), HOME, "Mai stays in Thailand: her repeat keeps its old clock");
  assertEquals(await zoneOf("Holiday"), HOME, "an all-day event keeps its date");
  assertEquals(await zoneOf("Piano"), null, "Dad's own repeat moves with the family");
  assertEquals(await zoneOf("Laundry"), THAI, "an event with its own zone is untouched");
  const ny: ToolContext = { ...P, timezone: "America/New_York", homeTimezone: "America/New_York", proposals: [] };
  assertStringIncludes(await tools(ny)("list_schedule", { start_date: "2027-01-08", end_date: "2027-01-08" }), "Fri, 8 Jan 2027 (all day): Holiday");
  await parent.rpc("set_household_timezone", { p_timezone: HOME });
});
