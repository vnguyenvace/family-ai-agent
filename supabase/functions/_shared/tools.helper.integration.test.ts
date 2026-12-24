// A helper chatting with nBOT: only their own things, and requests a parent approves.
// No Claude calls. Needs `supabase start`, then:
//   SUPABASE_URL=http://127.0.0.1:54421 SUPABASE_PUBLISHABLE_KEY=sb_publishable_... \
//   deno test --config supabase/functions/_shared/deno.json --allow-net --allow-env supabase/functions/_shared/tools.helper.integration.test.ts
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";

import { executeAction } from "./actions.ts";
import { buildTools, type Me, type MemberRef, type ToolContext } from "./tools.ts";

const URL = Deno.env.get("SUPABASE_URL") ?? "http://127.0.0.1:54421";
const KEY = Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
const TZ = "Asia/Bangkok";
const run = Date.now();

async function signUp(name: string): Promise<SupabaseClient> {
  const c = createClient(URL, KEY, { auth: { persistSession: false } });
  const { error } = await c.auth.signUp({ email: `${name}-${run}@example.test`, password: "correct-horse-battery" });
  if (error) throw error;
  return c;
}
async function memberOf(c: SupabaseClient) {
  const { data: { user } } = await c.auth.getUser();
  return (await c.from("family_members").select("id, household_id, nickname, role").eq("auth_user_id", user!.id).single()).data as Me;
}

const parent = await signUp("hc-parent");
await parent.rpc("create_household", { p_name: "Helper family", p_nickname: "Dad", p_timezone: TZ });
const kid = await signUp("hc-kid");
await kid.rpc("claim_invite", { p_code: (await parent.rpc("invite_member", { p_nickname: "Max", p_role: "child" })).data });
const helper = await signUp("hc-helper");
await helper.rpc("claim_invite", { p_code: (await parent.rpc("invite_member", { p_nickname: "Mai", p_role: "helper" })).data });

const me = await memberOf(helper);
const max = await memberOf(kid);
// As chat builds it for a helper: themself (RLS) plus the children's names.
const members: MemberRef[] = [me, { id: max.id, nickname: "Max", role: "child" }];
const H: ToolContext = { db: helper, me, timezone: TZ, homeTimezone: TZ, members, proposals: [], log: [] };
const byName = Object.fromEntries(buildTools(H).map((t) => [t.name, t]));
// deno-lint-ignore no-explicit-any
const h = (name: string, input: any) => byName[name].run(input) as Promise<string>;
async function confirmLast() {
  const p = H.proposals.at(-1)!;
  await executeAction(H.db, H.me, p.kind, p.payload);
  return p;
}
const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);

Deno.test("a helper gets only their own read tools and requests", () => {
  assertEquals(Object.keys(byName).sort(), [
    "add_task", "complete_task", "create_event", "get_meal_plan", "list_family", "list_schedule", "list_tasks", "withdraw_proposal",
  ]);
});

Deno.test("a helper asks for an event for a child; it waits for a parent", async () => {
  const out = await h("create_event", { title: "Swim class moved", type: "sport", start: `${day(3)}T16:00`, members: ["Max"] });
  assertStringIncludes(out, "for Max (a parent will need to approve it)");
  await confirmLast();
  const { data } = await parent.from("events").select("status, created_by, event_members(member_id)").eq("title", "Swim class moved").single();
  assertEquals(data!.status, "pending");
  assertEquals(data!.created_by, me.id);
  assertEquals(data!.event_members.map((m: { member_id: string }) => m.member_id), [max.id]);
});

Deno.test("a helper can't ask for things for a parent, repeating events, or someone else's to-do", async () => {
  const dadRef: ToolContext = { ...H, members: [...members, { id: "00000000-0000-0000-0000-000000000000", nickname: "Dad", role: "parent" }], proposals: [] };
  // deno-lint-ignore no-explicit-any
  const t: Record<string, any> = Object.fromEntries(buildTools(dadRef).map((x) => [x.name, x]));
  assertStringIncludes(await t.create_event.run({ title: "X", type: "other", start: `${day(3)}T10:00`, members: ["Dad"] }) as string, "themself or the children");
  assertStringIncludes(await h("create_event", { title: "X", type: "other", start: `${day(3)}T10:00`, members: [], repeat: { days: ["MO"] } }), "one-off");
  assertStringIncludes(await h("add_task", { title: "X", owner: "Max" }), "only add to-dos for themself");
  // And the database refuses an event for a parent, whatever the app sends.
  const dad = await memberOf(parent);
  const { error } = await helper.rpc("propose_event", { p_title: "Sneaky", p_type: "other", p_starts_at: `${day(3)}T03:00:00Z`, p_member_ids: [dad.id] });
  assertStringIncludes(error!.message, "themself or the children");
});

Deno.test("a helper's to-do starts unapproved", async () => {
  const out = await h("add_task", { title: "Buy dog food" });
  assertStringIncludes(out, "a parent will need to OK it");
  await confirmLast();
  const { data } = await helper.from("tasks").select("approved, owner_id").eq("title", "Buy dog food").single();
  assertEquals(data, { approved: false, owner_id: me.id });
});

Deno.test("no more than 10 requests waiting at a time, from chat or quick-add", async () => {
  // 2 already waiting (the swim class and the dog food); 8 more fill it up.
  for (let i = 0; i < 8; i++) {
    const { error } = await helper.from("tasks").insert({ household_id: me.household_id, owner_id: me.id, title: `Job ${i}` });
    assertEquals(error, null);
  }
  const { error: taskError } = await helper.from("tasks").insert({ household_id: me.household_id, owner_id: me.id, title: "One too many" });
  assertStringIncludes(taskError!.message, "10 requests waiting");
  const { error: eventError } = await helper.rpc("propose_event", { p_title: "One too many", p_type: "other", p_starts_at: `${day(4)}T03:00:00Z` });
  assertStringIncludes(eventError!.message, "10 requests waiting");
  // A parent OKs one: there's room again.
  await parent.from("tasks").update({ approved: true }).eq("title", "Job 0");
  const { error: again } = await helper.from("tasks").insert({ household_id: me.household_id, owner_id: me.id, title: "Now fine" });
  assertEquals(again, null);
});

Deno.test("parents and children are not limited", async () => {
  for (let i = 0; i < 11; i++) {
    const { error } = await kid.rpc("propose_event", { p_title: `Kid ${i}`, p_type: "other", p_starts_at: `${day(5)}T03:00:00Z` });
    assertEquals(error, null);
  }
  const { data } = await parent.from("events").select("id").like("title", "Kid %");
  assert((data?.length ?? 0) >= 11);
});
