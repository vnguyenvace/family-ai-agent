// POST /functions/v1/review-event  { "event_id": "...", "decision": "approve" | "decline" }
//   -> { "status": "approved" | "rejected" }
// A parent answers an event a child asked for (Today tab). The change runs as the parent
// (RLS: only parents can change events), then the children it is for get a push.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

import { deliver } from "../_shared/push.ts";

const fail = (status: number, message: string) => Response.json({ error: message }, { status });

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return fail(405, "Use POST");
    const body = await req.json().catch(() => null);
    const eventId = typeof body?.event_id === "string" ? body.event_id : "";
    const decision = body?.decision;
    if (!eventId || (decision !== "approve" && decision !== "decline")) {
      return fail(400, "event_id and decision ('approve' or 'decline') are required");
    }

    const db = ctx.supabase;
    const admin = ctx.supabaseAdmin;
    const { data: me } = await db
      .from("family_members")
      .select("id, nickname, role")
      .eq("auth_user_id", ctx.userClaims!.id)
      .maybeSingle();
    if (!me) return fail(403, "Join a household first");
    if (me.role !== "parent") return fail(403, "Only parents can approve events");

    // Only while it is still pending, so two parents answering at once can't both win.
    const status = decision === "approve" ? "approved" : "rejected";
    const { data: event, error } = await db
      .from("events")
      .update({ status })
      .eq("id", eventId)
      .eq("status", "pending")
      .select("id, household_id, title, created_by, event_members(member_id)")
      .maybeSingle();
    if (error) return fail(500, "Couldn't update it");
    if (!event) return fail(409, "It was already answered.");

    // Tell the children it is for (and the child who asked), if they use nBOT.
    try {
      const ids = [...new Set([
        ...(event.event_members ?? []).map((m: { member_id: string }) => m.member_id),
        ...(event.created_by ? [event.created_by] : []),
      ])];
      const { data: kids } = ids.length
        ? await admin.from("family_members").select("id").in("id", ids).eq("role", "child").not("auth_user_id", "is", null)
        : { data: [] };
      const title = status === "approved" ? `${me.nickname} said yes 🎉` : `${me.nickname} said no this time`;
      const text = status === "approved"
        ? `“${event.title}” is on your calendar.`
        : `“${event.title}” won't go on your calendar. Ask ${me.nickname} if you'd like to know why.`;
      await deliver(admin, event.household_id, (kids ?? []).map((k: { id: string }) => ({
        member_id: k.id,
        kind: "reviewed" as const,
        ref: `event:${event.id}`,
        title,
        body: text,
        url: "/",
      })));
    } catch (e) {
      console.error("review-event push failed", e); // the decision still stands
    }
    console.log(JSON.stringify({ event: "review-event", status }));
    return Response.json({ status });
  }),
};
