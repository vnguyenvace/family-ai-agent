// POST /functions/v1/chat  { "message": "..." }  ->  { "reply": MessageRow }
// Called from the app with the signed-in user's token. Reads go through the
// user's RLS-scoped client; chat history is written with the admin client.
import "@supabase/functions-js/edge-runtime.d.ts";
import Anthropic from "@anthropic-ai/sdk";
import { withSupabase } from "@supabase/server";

import {
  buildContextNote,
  type ContextEvent,
  extractReply,
  MAX_MESSAGE_CHARS,
  type StoredMessage,
  SYSTEM_PROMPT,
  toApiHistory,
} from "../_shared/agent.ts";

const MODEL = Deno.env.get("CHAT_MODEL") ?? "claude-opus-5-5";
const RATE_LIMIT = { messages: 20, windowMinutes: 10 };
const HOUR = 60 * 60 * 1000;

const anthropic = new Anthropic(); // ANTHROPIC_API_KEY from function secrets

const error = (status: number, message: string) => Response.json({ error: message }, { status });

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return error(405, "Use POST");

    const body = await req.json().catch(() => null);
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    if (!message) return error(400, "message is required");
    if (message.length > MAX_MESSAGE_CHARS) return error(400, `message is longer than ${MAX_MESSAGE_CHARS} characters`);

    const db = ctx.supabase; // RLS as the caller
    const admin = ctx.supabaseAdmin;

    const { data: me } = await db
      .from("family_members")
      .select("id, household_id, nickname, role, households(timezone)")
      .eq("auth_user_id", ctx.userClaims!.id)
      .maybeSingle();
    if (!me) return error(403, "Join a household first");

    // Rate limit per person.
    const since = new Date(Date.now() - RATE_LIMIT.windowMinutes * 60 * 1000).toISOString();
    const { count } = await admin
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("member_id", me.id)
      .eq("role", "user")
      .gte("created_at", since);
    if ((count ?? 0) >= RATE_LIMIT.messages) {
      return error(429, "You're sending messages quickly. Try again in a few minutes.");
    }

    const now = new Date();
    const in48h = new Date(now.getTime() + 48 * HOUR).toISOString();
    const in3days = new Date(now.getTime() + 72 * HOUR).toISOString().slice(0, 10);

    // History and context, all filtered by RLS for this person.
    const [history, events, homework, tasks] = await Promise.all([
      db.from("messages").select("role, content").eq("member_id", me.id)
        .order("created_at", { ascending: false }).limit(40),
      db.from("events")
        .select("title, starts_at, ends_at, all_day, location_label, status, event_members(family_members(nickname))")
        .neq("status", "rejected")
        .gte("starts_at", now.toISOString()).lt("starts_at", in48h)
        .order("starts_at").limit(30),
      db.from("homework")
        .select("subject, description, due_date, status, family_members!homework_member_id_fkey(nickname)")
        .neq("status", "done").lte("due_date", in3days)
        .order("due_date").limit(30),
      db.from("tasks").select("title, due_at, category, owner_id")
        .eq("status", "open").order("due_at", { nullsFirst: false }).limit(30),
    ]);
    for (const r of [history, events, homework, tasks]) {
      if (r.error) {
        console.error("context query failed", r.error);
        return error(500, "Could not load your family data");
      }
    }

    // A parent's own tasks and unassigned family tasks; a child only sees their own anyway.
    const myTasks = (tasks.data ?? []).filter((t) => t.owner_id === me.id || t.owner_id === null);

    // deno-lint-ignore no-explicit-any
    const household = me.households as any;
    const contextNote = buildContextNote({
      nickname: me.nickname,
      role: me.role,
      timezone: household?.timezone ?? "UTC",
      now,
      // deno-lint-ignore no-explicit-any
      events: (events.data ?? []).map((e: any): ContextEvent => ({
        ...e,
        who: (e.event_members ?? []).map((m: any) => m.family_members?.nickname).filter(Boolean),
      })),
      // deno-lint-ignore no-explicit-any
      homework: (homework.data ?? []).map((h: any) => ({ ...h, who: h.family_members?.nickname ?? "?" })),
      tasks: myTasks,
    });

    const userContent = [{ type: "text" as const, text: message }];
    const { error: saveError } = await admin.from("messages").insert({
      household_id: me.household_id,
      member_id: me.id,
      role: "user",
      content: userContent,
    });
    if (saveError) {
      console.error("save user message failed", saveError);
      return error(500, "Could not save your message");
    }

    const rows = ((history.data ?? []) as StoredMessage[]).reverse();

    let reply: string;
    try {
      const response = await anthropic.beta.messages
        .stream({
          model: MODEL,
          max_tokens: 16000,
          output_config: { effort: "low" }, // chat: short answers, low latency
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default", // a policy decline is retried on Anthropic's recommended model
          system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
          messages: [
            ...toApiHistory(rows),
            { role: "user", content: [{ type: "text", text: message, cache_control: { type: "ephemeral" } }] },
            { role: "system", content: contextNote },
          ],
        })
        .finalMessage();

      reply = extractReply(response);
      console.log(JSON.stringify({
        event: "chat",
        member: me.id,
        model: response.model,
        stop_reason: response.stop_reason,
        usage: response.usage,
      }));
    } catch (err) {
      if (err instanceof Anthropic.RateLimitError || err instanceof Anthropic.InternalServerError) {
        console.error("claude busy", err.status, err.message);
        return error(503, "The assistant is busy right now. Please try again in a minute.");
      }
      if (err instanceof Anthropic.APIError) {
        console.error("claude error", err.status, err.message);
        return error(502, "The assistant had a problem answering. Please try again.");
      }
      throw err;
    }

    const { data: saved, error: replyError } = await admin
      .from("messages")
      .insert({
        household_id: me.household_id,
        member_id: me.id,
        role: "assistant",
        content: [{ type: "text", text: reply }],
      })
      .select("id, role, content, created_at")
      .single();
    if (replyError) console.error("save reply failed", replyError);

    return Response.json({
      reply: saved ?? { id: crypto.randomUUID(), role: "assistant", content: [{ type: "text", text: reply }], created_at: new Date().toISOString() },
    });
  }),
};
