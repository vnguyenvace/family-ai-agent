// POST /functions/v1/confirm-action  { "action_id": "...", "decision": "confirm" | "cancel" }
//   -> { "action": ActionRow, "message": MessageRow }
// Runs a change the agent proposed, as the person who confirms it (RLS applies),
// and adds a short note to their chat so the agent knows what happened.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

import { executeAction } from "../_shared/actions.ts";
import { deliver } from "../_shared/push.ts";
import { fmtSpan } from "../_shared/time.ts";
import type { Me } from "../_shared/tools.ts";

const EXPIRES_AFTER_MS = 24 * 60 * 60 * 1000;
const error = (status: number, message: string) => Response.json({ error: message }, { status });

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return error(405, "Use POST");
    const body = await req.json().catch(() => null);
    const actionId = typeof body?.action_id === "string" ? body.action_id : "";
    const decision = body?.decision;
    if (!actionId || (decision !== "confirm" && decision !== "cancel")) {
      return error(400, "action_id and decision ('confirm' or 'cancel') are required");
    }

    const db = ctx.supabase;
    const admin = ctx.supabaseAdmin;

    const { data: me } = await db
      .from("family_members")
      .select("id, household_id, nickname, role")
      .eq("auth_user_id", ctx.userClaims!.id)
      .maybeSingle();
    if (!me) return error(403, "Join a household first");

    // RLS: only the person the action was proposed to can see it.
    const { data: action } = await db
      .from("pending_actions")
      .select("id, kind, payload, summary, status, created_at, message_id")
      .eq("id", actionId)
      .maybeSingle();
    if (!action) return error(404, "That change was not found");
    if (action.status !== "pending") return error(409, `That change was already ${action.status}`);

    // Claim it first so a double tap can't run it twice.
    const { data: claimed } = await admin
      .from("pending_actions")
      .update({ status: decision === "cancel" ? "cancelled" : "confirmed", resolved_at: new Date().toISOString() })
      .eq("id", actionId)
      .eq("status", "pending")
      .select("id");
    if (!claimed?.length) return error(409, "That change was already handled");

    let status: "confirmed" | "cancelled" | "failed" = decision === "cancel" ? "cancelled" : "confirmed";
    let failure: string | null = null;

    if (decision === "confirm") {
      if (Date.now() - Date.parse(action.created_at) > EXPIRES_AFTER_MS) {
        status = "failed";
        failure = "This suggestion is more than a day old. Ask again so it uses up-to-date details.";
      } else {
        try {
          await executeAction(db, me as Me, action.kind, action.payload);
        } catch (err) {
          status = "failed";
          failure = err instanceof Error ? err.message : "Something went wrong";
          console.error("action failed", action.kind, failure);
        }
      }
      if (status === "failed") {
        await admin.from("pending_actions").update({ status, error: failure }).eq("id", actionId);
      }
    }

    // A child's or helper's new event, or a helper's to-do, waits for a parent: tell the parents.
    const helperTask = action.kind === "add_task" && me.role === "helper";
    if (status === "confirmed" && ((action.kind === "create_event" && action.payload?.child) || helperTask)) {
      try {
        const [{ data: parents }, { data: hh }] = await Promise.all([
          admin.from("family_members").select("id, timezone").eq("household_id", me.household_id).eq("role", "parent")
            .not("auth_user_id", "is", null),
          admin.from("households").select("timezone").eq("id", me.household_id).single(),
        ]);
        // Each parent sees the time where they are.
        const when = (tz: string | null) => fmtSpan(new Date(action.payload.starts_at), null, tz ?? hh?.timezone ?? "UTC");
        await deliver(admin, me.household_id, (parents ?? []).map((p: { id: string; timezone: string | null }) => ({
          member_id: p.id,
          kind: "approval" as const,
          ref: action.id,
          title: helperTask ? `${me.nickname} asked for a to-do` : `${me.nickname} added an event`,
          body: helperTask
            ? `“${action.payload.title}”. Tap to OK it.`
            : `“${action.payload.title}” – ${when(p.timezone)}. Tap to approve it.`,
          url: "/",
        })));
      } catch (e) {
        console.error("approval push failed", e); // never block the child's confirmation on a push
      }
    }

    const note = status === "confirmed"
      ? `Done: ${action.summary}`
      : status === "cancelled"
      ? `Cancelled: ${action.summary}`
      : `Couldn't do that: ${action.summary}. ${failure}`;

    // Shown in the chat, and part of the history the agent reads next turn: in the
    // conversation where the change was suggested.
    const { data: origin } = action.message_id
      ? await admin.from("messages").select("conversation_id").eq("id", action.message_id).maybeSingle()
      : { data: null };
    const { data: message } = await admin
      .from("messages")
      .insert({
        household_id: me.household_id,
        member_id: me.id,
        conversation_id: origin?.conversation_id ?? null,
        role: "assistant",
        content: [{ type: "text", text: note, source: "app" }],
      })
      .select("id, role, content, created_at")
      .single();

    const { data: updated } = await admin
      .from("pending_actions")
      .select("id, message_id, kind, summary, status, error, created_at")
      .eq("id", actionId)
      .single();

    return Response.json({ action: updated, message }, { status: status === "failed" ? 422 : 200 });
  }),
};
