// POST /functions/v1/kid-login – children sign in without an email address, with a parent's approval.
//   { action: "request", kid_code, pin }        -> { request_id, secret, nickname }   (parents get a push)
//   { action: "status",  request_id, secret }   -> { status: "pending" | "denied" | "expired" }
//                                                  or { status: "approved", token_hash }
// kid_code is the child's own sign-in code (Family tab); pin is the family PIN.
// The app swaps token_hash for a session with supabase.auth.verifyOtp({ type: "email", token_hash }).
// A child's first approved sign-in creates their login (kid-<uuid>@kids.nbot.invalid, never shown).
// The family PIN check, lockout and request rules live in the database.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

import { deliver } from "../_shared/push.ts";

const fail = (status: number, message: string, code?: string) => Response.json({ error: message, code }, { status });
const isPin = (p: unknown): p is string => typeof p === "string" && /^[0-9]{4,6}$/.test(p);
const isText = (s: unknown, max = 40): s is string => typeof s === "string" && s.trim().length > 0 && s.length <= max;

async function sha256(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
const newSecret = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
};

export default {
  fetch: withSupabase({ auth: "none" }, async (req, ctx) => {
    if (req.method !== "POST") return fail(405, "Use POST");
    const body = await req.json().catch(() => null);
    const admin = ctx.supabaseAdmin;

    if (body?.action === "request") {
      if (!isText(body.kid_code, 20)) return fail(400, "Enter your sign-in code.");
      if (!isPin(body.pin)) return fail(400, "The family PIN is 4 to 6 numbers.");
      const secret = newSecret();
      const { data, error } = await admin.rpc("kid_request", {
        p_kid_code: body.kid_code, p_pin: body.pin, p_secret_hash: await sha256(secret),
      });
      if (error) return fail(500, "Couldn't send the request.");
      const r = data as { request_id?: string; household_id?: string; nickname?: string; error?: string };
      if (r.error === "wrong_pin") return fail(401, "That family PIN isn't right. Try again.", "wrong_pin");
      if (r.error === "no_pin") return fail(400, "Ask a parent to set the family PIN in the Family tab first.", "no_pin");
      if (r.error === "locked") return fail(429, "Too many wrong tries. Wait 15 minutes and try again.", "locked");
      if (r.error === "locked_reset") return fail(429, "Too many wrong tries. Ask a parent to set the family PIN again.", "locked");
      if (r.error === "too_many") return fail(429, "You've asked a lot this hour. Ask a parent to open nBOT and approve you.", "too_many");
      if (r.error === "not_found" || !r.request_id) {
        return fail(404, "That sign-in code isn't right. Check it with a parent.", "not_found");
      }

      try {
        const { data: parents } = await admin.from("family_members").select("id")
          .eq("household_id", r.household_id).eq("role", "parent").not("auth_user_id", "is", null);
        await deliver(admin, r.household_id!, (parents ?? []).map((p: { id: string }) => ({
          member_id: p.id,
          kind: "approval" as const,
          ref: `kid-login:${r.request_id}`,
          title: `${r.nickname} wants to sign in`,
          body: `${r.nickname} is signing in to nBOT on a phone. Tap to approve.`,
          url: "/family",
        })));
      } catch (e) {
        console.error("kid-login push failed", e); // the request still shows in the Family tab
      }
      console.log(JSON.stringify({ event: "kid-login", step: "request" }));
      return Response.json({ request_id: r.request_id, secret, nickname: r.nickname });
    }

    if (body?.action === "status") {
      if (!isText(body.request_id) || !isText(body.secret, 128)) return fail(400, "Missing request.");
      const { data, error } = await admin.rpc("kid_request_status", {
        p_request: body.request_id, p_secret_hash: await sha256(body.secret),
      });
      if (error) return fail(500, "Couldn't check the request.");
      const s = data as { status: string; member_id?: string; auth_user_id?: string | null };
      if (s.status !== "approved") return Response.json({ status: s.status });

      // Approved: find or create the child's login, then hand back a one-time sign-in token.
      let userId = s.auth_user_id ?? null;
      if (!userId) {
        const { data: created, error: createError } = await admin.auth.admin.createUser({
          email: `kid-${crypto.randomUUID()}@kids.nbot.invalid`,
          email_confirm: true,
          password: newSecret(), // never used; children sign in with approval
          user_metadata: { kid_login: true },
        });
        if (createError || !created.user) {
          console.error(JSON.stringify({ event: "kid-login", step: "create", error: createError?.message }));
          return fail(500, "Couldn't create the login. Ask a parent to approve you again.");
        }
        const { data: linked } = await admin.rpc("kid_link_user", { p_member: s.member_id, p_user: created.user.id });
        if (linked) userId = created.user.id;
        else {
          // Someone else linked this child at the same moment: use theirs.
          await admin.auth.admin.deleteUser(created.user.id);
          const { data: m } = await admin.from("family_members").select("auth_user_id").eq("id", s.member_id).single();
          userId = m?.auth_user_id ?? null;
        }
      }
      if (!userId) return fail(500, "Couldn't sign you in.");
      const { data: user } = await admin.auth.admin.getUserById(userId);
      if (!user?.user?.email) return fail(500, "Couldn't sign you in.");
      const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email: user.user.email });
      if (linkError || !link?.properties?.hashed_token) return fail(500, "Couldn't sign you in.");
      console.log(JSON.stringify({ event: "kid-login", step: "signed-in" }));
      return Response.json({ status: "approved", token_hash: link.properties.hashed_token });
    }

    return fail(400, "Unknown action");
  }),
};
