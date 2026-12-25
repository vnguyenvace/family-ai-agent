// POST /functions/v1/delete-account  { "confirm": "DELETE", "apple_code"?: string }  ->  { "deleted": "account" | "family" }
// Apple requires in-app account deletion. Rules:
// - A child, or a parent while another parent remains: delete their own login and data.
// - The last parent: delete the whole family (all data, and the other members' logins),
//   because a family can't exist without a parent.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

import { revokeAppleSignIn } from "../_shared/apple.ts";

const error = (status: number, message: string) => Response.json({ error: message }, { status });

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return error(405, "Use POST");
    const body = await req.json().catch(() => null);
    if (body?.confirm !== "DELETE") return error(400, 'Send { "confirm": "DELETE" } to delete the account');

    const admin = ctx.supabaseAdmin;
    const userId = ctx.userClaims!.id;

    // Signed in with Apple: give up nBOT's access to their Apple ID too (Apple requires it).
    if (typeof body.apple_code === "string" && body.apple_code) {
      console.log(JSON.stringify({ event: "delete-account", apple: await revokeAppleSignIn(body.apple_code) }));
    }

    const { data: me, error: meError } = await admin
      .from("family_members")
      .select("id, household_id, role")
      .eq("auth_user_id", userId)
      .maybeSingle();
    if (meError) return error(500, "Could not load your account");

    // Not in a family yet: just the login.
    if (!me) {
      const { error: delError } = await admin.auth.admin.deleteUser(userId);
      if (delError) return error(500, "Could not delete the account");
      return Response.json({ deleted: "account" });
    }

    const { data: members } = await admin
      .from("family_members")
      .select("id, role, auth_user_id")
      .eq("household_id", me.household_id);
    const otherParents = (members ?? []).filter((m: { id: string; role: string; auth_user_id: string | null }) =>
      m.role === "parent" && m.id !== me.id && m.auth_user_id
    );

    if (me.role === "parent" && otherParents.length === 0) {
      // Last parent: the whole family goes. Deleting the household cascades to all its data.
      const logins = (members ?? []).map((m: { auth_user_id: string | null }) => m.auth_user_id).filter(Boolean);
      const { error: hhError } = await admin.from("households").delete().eq("id", me.household_id);
      if (hhError) return error(500, "Could not delete the family");
      for (const id of logins) await admin.auth.admin.deleteUser(id as string);
      console.log(JSON.stringify({ event: "delete-account", scope: "family", members: logins.length }));
      return Response.json({ deleted: "family" });
    }

    // Their member row cascades to their chats, homework, event links, proposals and notifications.
    const { error: memberError } = await admin.from("family_members").delete().eq("id", me.id);
    if (memberError) return error(500, "Could not delete your data");
    const { error: delError } = await admin.auth.admin.deleteUser(userId);
    if (delError) return error(500, "Could not delete the account");
    console.log(JSON.stringify({ event: "delete-account", scope: "account" }));
    return Response.json({ deleted: "account" });
  }),
};
