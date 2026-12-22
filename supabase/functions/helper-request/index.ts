// POST /functions/v1/helper-request – a helper asks to add an event or a to-do.
//   { "kind": "event", "title", "starts_at", "ends_at"?, "location"? }
//   { "kind": "task",  "title", "due_at"? }
//   -> { "id" }
// Saved as the helper (RLS and the database's approval rule apply): events are created
// pending by propose_event(), to-dos start unapproved. The parents get a push to approve.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

import { deliver } from "../_shared/push.ts";

const fail = (status: number, message: string) => Response.json({ error: message }, { status });
const text = (s: unknown, max: number) => (typeof s === "string" && s.trim() && s.length <= max ? s.trim() : null);
const when = (s: unknown) => (typeof s === "string" && !Number.isNaN(Date.parse(s)) ? new Date(s) : null);

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return fail(405, "Use POST");
    const body = await req.json().catch(() => null);
    const db = ctx.supabase;
    const admin = ctx.supabaseAdmin;

    const { data: me } = await db.from("family_members").select("id, household_id, nickname, role")
      .eq("auth_user_id", ctx.userClaims!.id).maybeSingle();
    if (!me) return fail(403, "Join a household first");
    if (me.role !== "helper") return fail(403, "Only helpers send requests this way");

    const title = text(body?.title, 200);
    if (!title) return fail(400, "Say what it is (up to 200 characters).");

    let id: string;
    let what: string;
    if (body?.kind === "event") {
      const start = when(body.starts_at);
      const end = body.ends_at ? when(body.ends_at) : null;
      if (!start) return fail(400, "Pick a day and time.");
      if (end && end < start) return fail(400, "It can't end before it starts.");
      const { data, error } = await db.rpc("propose_event", {
        p_title: title,
        p_type: "other",
        p_starts_at: start.toISOString(),
        p_ends_at: end?.toISOString() ?? null,
        p_location_label: text(body.location, 80),
      });
      if (error || !data) return fail(500, "Couldn't send the request.");
      id = data as string;
      what = "an event";
    } else if (body?.kind === "task") {
      const due = body.due_at ? when(body.due_at) : null;
      const { data, error } = await db.from("tasks")
        .insert({ household_id: me.household_id, owner_id: me.id, title, due_at: due?.toISOString() ?? null })
        .select("id").single();
      if (error || !data) return fail(500, "Couldn't send the request.");
      id = data.id;
      what = "a to-do";
    } else {
      return fail(400, "kind must be 'event' or 'task'");
    }

    try {
      const { data: parents } = await admin.from("family_members").select("id")
        .eq("household_id", me.household_id).eq("role", "parent").not("auth_user_id", "is", null);
      await deliver(admin, me.household_id, (parents ?? []).map((p: { id: string }) => ({
        member_id: p.id,
        kind: "approval" as const,
        ref: `helper-request:${id}`,
        title: `${me.nickname} asks to add ${what}`,
        body: `“${title}”. Tap to approve.`,
        url: "/",
      })));
    } catch (e) {
      console.error("helper-request push failed", e); // the request still shows on Today
    }
    console.log(JSON.stringify({ event: "helper-request", kind: body.kind }));
    return Response.json({ id });
  }),
};
