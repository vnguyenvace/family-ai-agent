// POST /functions/v1/review-event
//   { "event_id": "...", "decision": "approve" | "decline" }  -> { "status": "approved" | "rejected" }
//   { "task_id":  "...", "decision": "approve" | "decline" }  -> { "status": "approved" | "rejected" }
// A parent answers something a child or helper asked to add (Today tab). The change runs
// as the parent (RLS: only parents can change events and others' to-dos), then the
// child or helper it is for gets a push with the answer.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

import { deliver } from "../_shared/push.ts";

const fail = (status: number, message: string) => Response.json({ error: message }, { status });

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return fail(405, "Use POST");
    const body = await req.json().catch(() => null);
    const eventId = typeof body?.event_id === "string" ? body.event_id : "";
    const taskId = typeof body?.task_id === "string" ? body.task_id : "";
    const decision = body?.decision;
    if ((!eventId && !taskId) || (decision !== "approve" && decision !== "decline")) {
      return fail(400, "event_id or task_id, and decision ('approve' or 'decline'), are required");
    }

    const db = ctx.supabase;
    const admin = ctx.supabaseAdmin;
    const { data: me } = await db
      .from("family_members")
      .select("id, nickname, role")
      .eq("auth_user_id", ctx.userClaims!.id)
      .maybeSingle();
    if (!me) return fail(403, "Join a household first");
    if (me.role !== "parent") return fail(403, "Only parents can approve requests");
    const approve = decision === "approve";
    const status = approve ? "approved" : "rejected";

    // Only while it is still waiting, so two parents answering at once can't both win.
    let householdId: string, title: string, ref: string, notifyIds: string[], where: string;
    if (eventId) {
      const { data: event, error } = await db
        .from("events")
        .update({ status })
        .eq("id", eventId)
        .eq("status", "pending")
        .select("id, household_id, title, created_by, event_members(member_id)")
        .maybeSingle();
      if (error) return fail(500, "Couldn't update it");
      if (!event) return fail(409, "It was already answered.");
      householdId = event.household_id;
      title = event.title;
      ref = `event:${event.id}`;
      where = "calendar";
      notifyIds = [
        ...(event.event_members ?? []).map((m: { member_id: string }) => m.member_id),
        ...(event.created_by ? [event.created_by] : []),
      ];
    } else {
      // Approving a to-do marks it approved; declining removes it.
      const query = approve
        ? db.from("tasks").update({ approved: true }).eq("id", taskId).eq("approved", false)
        : db.from("tasks").delete().eq("id", taskId).eq("approved", false);
      const { data: task, error } = await query.select("id, household_id, title, owner_id").maybeSingle();
      if (error) return fail(500, "Couldn't update it");
      if (!task) return fail(409, "It was already answered.");
      householdId = task.household_id;
      title = task.title;
      ref = `task:${task.id}`;
      where = "to-do list";
      notifyIds = task.owner_id ? [task.owner_id] : [];
    }

    // Tell the children and helpers it is for (or who asked), if they use nBOT.
    try {
      const ids = [...new Set(notifyIds)];
      const { data: people } = ids.length
        ? await admin.from("family_members").select("id").in("id", ids).in("role", ["child", "helper"])
          .not("auth_user_id", "is", null)
        : { data: [] };
      await deliver(admin, householdId, (people ?? []).map((p: { id: string }) => ({
        member_id: p.id,
        kind: "reviewed" as const,
        ref,
        title: approve ? `${me.nickname} said yes 🎉` : `${me.nickname} said no this time`,
        body: approve
          ? `“${title}” is on your ${where}.`
          : `“${title}” won't go on your ${where}. Ask ${me.nickname} if you'd like to know why.`,
        url: "/",
      })));
    } catch (e) {
      console.error("review-event push failed", e); // the decision still stands
    }
    console.log(JSON.stringify({ event: "review-event", kind: eventId ? "event" : "task", status }));
    return Response.json({ status });
  }),
};
