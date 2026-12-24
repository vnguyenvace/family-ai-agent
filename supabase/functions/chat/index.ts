// POST /functions/v1/chat  { "message": "...", "image"?: { "media_type": "image/jpeg", "data": base64 } }
//   ->  { "reply": MessageRow, "actions": ActionRow[] }
// With "stream": true the response is text/event-stream: `status` events ({ status }) while
// tools run, `delta` events ({ text }) as the reply is written, then `done` ({ reply, actions })
// or `error` ({ error }).
// A photo (school notice, fixture list, homework sheet) is read by Claude for this
// message only; it is never stored. The chat history records "📷 Photo" plus the note.
// Called from the app with the signed-in user's token. Reads and tools use the
// user's RLS-scoped client; chat history, proposals and the audit log are written
// with the admin client.
import "@supabase/functions-js/edge-runtime.d.ts";
import Anthropic from "@anthropic-ai/sdk";
import { withSupabase } from "@supabase/server";

import {
  buildContextNote,
  type ContextEvent,
  conversationTitle,
  TUTOR_CHILD,
  TUTOR_PARENT,
  extractReply,
  plainText,
  splitSuggestions,
  MAX_MESSAGE_CHARS,
  type StoredMessage,
  SYSTEM_PROMPT,
  toApiHistory,
} from "../_shared/agent.ts";
import { buildTools, type Me, type MemberRef, type ToolContext } from "../_shared/tools.ts";
import { checkPdf, cleanFileName } from "../_shared/document.ts";
import { addStep, newTally, recordUsage } from "../_shared/usage.ts";
import { localDate, localToUtc, sameClock, validTimeZone } from "../_shared/time.ts";

const MODEL = Deno.env.get("CHAT_MODEL") ?? "claude-sonnet-5-5"; // chosen for speed (~2.4s vs 3.5s on Opus)
const RATE_LIMIT = { messages: 20, windowMinutes: 10 };
// Helpers (housekeeper, nanny…) ask simple things: a faster, cheaper model, and a daily allowance.
const HELPER_MODEL = Deno.env.get("HELPER_MODEL") ?? "claude-haiku-5-5";
const HELPER_DAILY = { messages: 10, attachments: 1 };
const MAX_TOOL_ITERATIONS = 8;
const HOUR = 60 * 60 * 1000;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_IMAGE_BASE64 = 6_500_000; // ~4.9 MB decoded, under Claude's 5 MB per-image limit

const anthropic = new Anthropic(); // ANTHROPIC_API_KEY from function secrets

const error = (status: number, message: string) => Response.json({ error: message }, { status });

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return error(405, "Use POST");

    const body = await req.json().catch(() => null);
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    const image = body?.image;
    if (image !== undefined && image !== null) {
      if (!IMAGE_TYPES.has(image?.media_type) || typeof image?.data !== "string" || !image.data) {
        return error(400, "image must be a JPEG, PNG or WebP as base64");
      }
      if (image.data.length > MAX_IMAGE_BASE64) return error(413, "That photo is too large. Try a smaller one.");
    }
    const hasImage = !!image;
    // A PDF (newsletter, timetable…): read like a photo, never stored.
    const doc = body?.document;
    let docName = "";
    if (doc !== undefined && doc !== null) {
      if (hasImage) return error(400, "Attach a photo or a file, not both");
      if (doc?.media_type !== "application/pdf" || typeof doc?.data !== "string" || !doc.data) {
        return error(400, "document must be a PDF as base64");
      }
      const checked = checkPdf(doc.data);
      if ("error" in checked) return error(413, checked.error);
      docName = cleanFileName(doc.name);
    }
    const hasDoc = !!docName;
    const wantsStream = body?.stream === true;
    if (!message && !hasImage && !hasDoc) return error(400, "message is required");
    if (message.length > MAX_MESSAGE_CHARS) return error(400, `message is longer than ${MAX_MESSAGE_CHARS} characters`);

    const db = ctx.supabase; // RLS as the caller
    const admin = ctx.supabaseAdmin;

    // households!family_members_household_id_fkey: name the relationship, because
    // households.calendar_sync_member_id is a second link between these tables.
    const { data: meRow, error: meError } = await db
      .from("family_members")
      .select("id, household_id, nickname, role, timezone, households!family_members_household_id_fkey(timezone)")
      .eq("auth_user_id", ctx.userClaims!.id)
      .maybeSingle();
    if (meError) {
      console.error("member lookup failed", meError);
      return error(500, "Could not load your profile");
    }
    if (!meRow) return error(403, "Join a household first");
    const me: Me = { id: meRow.id, household_id: meRow.household_id, nickname: meRow.nickname, role: meRow.role };
    // deno-lint-ignore no-explicit-any
    const homeTimezone: string = (meRow.households as any)?.timezone ?? "UTC";
    // Where this person is: the zone their phone sends now, else the last one it reported, else home.
    const timezone = validTimeZone(body?.timezone) ?? validTimeZone(meRow.timezone) ?? homeTimezone;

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

    // Helpers: 10 messages a day (from midnight where they are), at most one of them a photo or file.
    const isHelper = me.role === "helper";
    if (isHelper) {
      const midnight = localToUtc(localDate(new Date(), timezone), timezone).toISOString();
      const { data: today } = await admin.from("messages").select("content")
        .eq("member_id", me.id).eq("role", "user").gte("created_at", midnight).limit(50);
      const sent = today ?? [];
      if (sent.length >= HELPER_DAILY.messages) {
        return error(429, `You've used today's ${HELPER_DAILY.messages} messages with nBOT. The quick-add buttons on Today still work, and you can ask again tomorrow.`);
      }
      // deno-lint-ignore no-explicit-any
      const attached = sent.filter((m: any) => /^(📷|📎)/u.test(m.content?.[0]?.text ?? "")).length;
      if ((hasImage || hasDoc) && attached >= HELPER_DAILY.attachments) {
        return error(429, "You can send one photo or file a day. Type your question instead, or try again tomorrow.");
      }
    }
    const model = isHelper ? HELPER_MODEL : MODEL;

    // Which conversation: the one the app names, a new one, or (older app versions) the latest.
    let conversation: { id: string; title: string; kind: string } | null = null;
    if (typeof body?.conversation_id === "string") {
      const { data } = await admin.from("conversations").select("id, title, kind")
        .eq("id", body.conversation_id).eq("member_id", me.id).maybeSingle(); // incl. Daily summaries, to ask about them
      if (!data) return error(404, "That conversation was not found. Start a new chat.");
      conversation = data;
    } else if (body?.new_conversation !== true) {
      const { data } = await admin.from("conversations").select("id, title, kind")
        .eq("member_id", me.id).eq("kind", "chat").order("updated_at", { ascending: false }).limit(1).maybeSingle();
      conversation = data;
    }
    if (!conversation) {
      const { data, error: convError } = await admin.from("conversations")
        .insert({
          household_id: me.household_id,
          member_id: me.id,
          // A new tutor chat (from the Tutor screen) gets tutoring instructions on every turn.
          kind: body?.mode === "tutor" && !isHelper ? "tutor" : "chat",
          title: `${body?.mode === "tutor" && !isHelper ? "📚 " : ""}${hasDoc ? `📎 ${message ? conversationTitle(message, false) : docName}` : conversationTitle(message, hasImage)}`,
        })
        .select("id, title, kind").single();
      if (convError || !data) {
        console.error("create conversation failed", convError);
        return error(500, "Could not start a new chat");
      }
      conversation = data;
    }
    const conversationId = conversation.id;

    const now = new Date();
    const in48h = new Date(now.getTime() + 48 * HOUR);
    const in3days = new Date(now.getTime() + 72 * HOUR).toISOString().slice(0, 10);

    // History, members and the 48-hour snapshot, all filtered by RLS for this person.
    const [history, members, occurrences, homework, tasks] = await Promise.all([
      db.from("messages").select("role, content").eq("member_id", me.id).eq("conversation_id", conversationId)
        .order("created_at", { ascending: false }).limit(40),
      db.from("family_members").select("id, nickname, role, timezone").not("auth_user_id", "is", null).order("nickname"),
      db.rpc("event_occurrences", { p_from: now.toISOString(), p_to: in48h.toISOString() }),
      db.from("homework")
        .select("subject, description, due_date, status, family_members!homework_member_id_fkey(nickname)")
        .neq("status", "done").lte("due_date", in3days)
        .order("due_date").limit(30),
      db.from("tasks").select("title, due_at, category, owner_id")
        .eq("status", "open").eq("approved", true).order("due_at", { nullsFirst: false }).limit(30),
    ]);
    for (const r of [history, members, occurrences, homework, tasks]) {
      if (r.error) {
        console.error("context query failed", r.error);
        return error(500, "Could not load your family data");
      }
    }
    const memberList: MemberRef[] = members.data ?? [];
    // A helper can only read themself (RLS); their requests can be for the children, so add their names.
    if (isHelper) {
      const { data: kids } = await admin.from("family_members").select("id, nickname, role, timezone")
        .eq("household_id", me.household_id).eq("role", "child").not("auth_user_id", "is", null).order("nickname");
      memberList.push(...(kids ?? []));
    }
    // Children can't read other members (RLS), so look up just the parents' nicknames.
    const parents = me.role === "parent"
      ? memberList.filter((m) => m.role === "parent").map((m) => m.nickname)
      : ((await admin.from("family_members").select("nickname").eq("household_id", me.household_id)
        .eq("role", "parent").not("auth_user_id", "is", null).order("nickname")).data ?? [])
        .map((m: { nickname: string }) => m.nickname);

    // Who each upcoming occurrence belongs to.
    // deno-lint-ignore no-explicit-any
    const eventIds = [...new Set((occurrences.data ?? []).map((o: any) => o.event_id))];
    const { data: links } = eventIds.length
      ? await db.from("event_members").select("event_id, member_id").in("event_id", eventIds)
      : { data: [] };
    const nick = (id: string) => memberList.find((m) => m.id === id)?.nickname;

    // App 1.0 doesn't send the conversation fields and shows replies as plain text.
    const plainTextApp = typeof body?.conversation_id !== "string" && body?.new_conversation !== true;

    const builtNote = buildContextNote({
      nickname: me.nickname,
      role: me.role,
      parents,
      timezone,
      homeTimezone,
      // Where the others are, when it isn't where this person is (a helper abroad, a parent travelling).
      elsewhere: memberList
        .filter((m) => m.id !== me.id && validTimeZone(m.timezone) && !sameClock(m.timezone!, timezone))
        .map((m) => ({ nickname: m.nickname, timezone: m.timezone! })),
      now,
      // deno-lint-ignore no-explicit-any
      events: (occurrences.data ?? []).map((o: any): ContextEvent => ({
        ...o,
        // deno-lint-ignore no-explicit-any
        who: (links ?? []).filter((l: any) => l.event_id === o.event_id).map((l: any) => nick(l.member_id)).filter(Boolean),
      })),
      // deno-lint-ignore no-explicit-any
      homework: (homework.data ?? []).map((h: any) => ({ ...h, who: h.family_members?.nickname ?? "?" })),
      // A parent's own tasks and unassigned family tasks; a child only sees their own anyway.
      // deno-lint-ignore no-explicit-any
      tasks: (tasks.data ?? []).filter((t: any) => t.owner_id === me.id || t.owner_id === null),
    });
    const contextNote = plainTextApp
      ? `${builtNote}\nThis person's app version shows plain text only: don't use ** or the [[next: …]] line.`
      : builtNote;

    const { data: savedQuestion, error: saveError } = await admin.from("messages").insert({
      household_id: me.household_id,
      member_id: me.id,
      conversation_id: conversationId,
      role: "user",
      content: [{
        type: "text",
        text: hasImage ? `📷 Photo${message ? `\n${message}` : ""}` : hasDoc ? `📎 ${docName}${message ? `\n${message}` : ""}` : message,
      }],
    }).select("id, created_at").single();
    if (saveError) {
      console.error("save user message failed", saveError);
      return error(500, "Could not save your message");
    }

    const toolCtx: ToolContext = { db, me, timezone, homeTimezone, members: memberList, proposals: [], log: [] };
    const rows = ((history.data ?? []) as StoredMessage[]).reverse();

    /** Run the agent, streaming text to `onText`, then save the reply and its proposals. */
    const answer = async (onText?: (delta: string) => void, onStatus?: (status: string) => void) => {
      toolCtx.onStatus = onStatus;
      let reply: string;
      const tally = newTally(model); // every Claude call in this reply, for cost per family
      let failed = true;
      try {
        const runner = anthropic.beta.messages.toolRunner({
          model,
          max_tokens: 16000,
          max_iterations: MAX_TOOL_ITERATIONS,
          stream: true,
          output_config: { effort: "low" }, // chat: short answers, low latency
          // A policy decline is retried on Anthropic's recommended model (not offered for Haiku).
          ...(isHelper ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
          tools: buildTools(toolCtx),
          system: [
            { type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } },
            ...(conversation.kind === "tutor"
              ? [{ type: "text" as const, text: me.role === "parent" ? TUTOR_PARENT : TUTOR_CHILD }]
              : []),
          ],
          messages: [
            ...toApiHistory(rows),
            {
              role: "user",
              content: [
                ...(hasImage
                  ? [{ type: "image" as const, source: { type: "base64" as const, media_type: image.media_type, data: image.data } }]
                  : []),
                ...(hasDoc
                  ? [{
                    type: "document" as const,
                    source: { type: "base64" as const, media_type: "application/pdf" as const, data: doc.data },
                    title: docName,
                  }]
                  : []),
                {
                  type: "text",
                  text: message || (hasDoc ? `Here's a file: ${docName}.` : "Here's a photo."),
                  cache_control: { type: "ephemeral" },
                },
              ],
            },
            { role: "system", content: contextNote },
          ],
        });

        // Each turn streams; tools run between turns. Forward text as it arrives.
        let streamed = "";
        for await (const turn of runner) {
          turn.on("text", (delta) => {
            streamed += delta;
            onText?.(delta);
          });
          addStep(tally, await turn.finalMessage());
        }
        const final = await runner.done();

        reply = final.stop_reason === "tool_use"
          ? "That took more steps than I can do at once. Could you break it into smaller requests?"
          : final.stop_reason === "refusal"
          ? extractReply(final)
          : streamed.trim() || extractReply(final); // save exactly what the person saw
        console.log(JSON.stringify({
          event: "chat",
          member: me.id,
          model: final.model,
          stop_reason: final.stop_reason,
          tools: toolCtx.log.map((l) => `${l.tool}:${l.ok ? "ok" : "error"}`),
          proposals: toolCtx.proposals.length,
          usage: tally, // all steps of this reply
        }));
        failed = false;
      } catch (err) {
        await logTools(admin, me, toolCtx);
        if (err instanceof Anthropic.RateLimitError || err instanceof Anthropic.InternalServerError) {
          console.error("claude busy", err.status, err.message);
          throw new ChatError(503, "The assistant is busy right now. Please try again in a minute.");
        }
        if (err instanceof Anthropic.APIError) {
          console.error("claude error", err.status, err.message);
          throw new ChatError(502, "The assistant had a problem answering. Please try again.");
        }
        throw err;
      } finally {
        // Steps that ran before an error were still billed.
        await recordUsage(admin, { ...tally, household_id: me.household_id, member_id: me.id, kind: "chat", had_image: hasImage || hasDoc, failed });
      }

      // Follow-up chips are stored beside the text (history replays only the text).
      const split = splitSuggestions(reply);
      const replyText = plainTextApp ? plainText(split.text) : split.text;
      const suggestions = split.suggestions;
      const content = [
        { type: "text", text: replyText },
        ...(suggestions.length ? [{ type: "suggestions", items: suggestions }] : []),
      ];
      const { data: saved, error: replyError } = await admin
        .from("messages")
        .insert({
          household_id: me.household_id,
          member_id: me.id,
          conversation_id: conversationId,
          role: "assistant",
          content,
        })
        .select("id, role, content, created_at")
        .single();
      if (replyError) console.error("save reply failed", replyError);

      let actions: unknown[] = [];
      const activeProposals = toolCtx.proposals.filter((p) => !p.withdrawn);
      if (activeProposals.length) {
        const { data, error: actionsError } = await admin
          .from("pending_actions")
          .insert(activeProposals.map((p) => ({
            household_id: me.household_id,
            member_id: me.id,
            message_id: saved?.id ?? null,
            kind: p.kind,
            payload: p.payload,
            summary: p.summary,
          })))
          .select("id, message_id, kind, summary, status, error, created_at");
        if (actionsError) console.error("save proposals failed", actionsError);
        actions = data ?? [];
      }
      await logTools(admin, me, toolCtx);
      // Most recently used conversations come first in History.
      await admin.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId);

      return {
        conversation,
        reply: saved ??
          { id: crypto.randomUUID(), role: "assistant", content, created_at: new Date().toISOString() },
        actions,
      };
    };

    // Older app builds expect one JSON response.
    if (!wantsStream) {
      try {
        return Response.json(await answer());
      } catch (err) {
        if (err instanceof ChatError) return error(err.status, err.message);
        throw err;
      }
    }

    // Streaming: text appears as it is written (event: delta), then the saved reply and cards (event: done).
    // If the person leaves the app mid-reply, the phone disconnects: the reply is still
    // written and saved (waitUntil keeps this running), and the app picks it up on return.
    const encoder = new TextEncoder();
    let open = true;
    const events = new ReadableStream({
      start(controller) {
        const send = (event: string, data: unknown) => {
          if (!open) return;
          try {
            controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
          } catch {
            open = false; // the phone went away
          }
        };
        // First, which conversation and question this is, so a cut-off app knows where to look.
        send("started", { conversation, question: savedQuestion });
        const work = (async () => {
          try {
            send("done", await answer((text) => send("delta", { text }), (status) => send("status", { status })));
          } catch (err) {
            console.error("chat stream failed", err);
            send("error", { error: err instanceof ChatError ? err.message : "Something went wrong. Please try again." });
          } finally {
            if (open) {
              open = false;
              try {
                controller.close();
              } catch { /* already closed */ }
            }
          }
        })();
        // deno-lint-ignore no-explicit-any
        (globalThis as any).EdgeRuntime?.waitUntil(work);
      },
      cancel() {
        open = false;
        console.log(JSON.stringify({ event: "chat_disconnected", member: me.id }));
      },
    });
    return new Response(events, {
      headers: { "content-type": "text/event-stream", "cache-control": "no-cache", "x-accel-buffering": "no" },
    });
  }),
};

class ChatError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

// deno-lint-ignore no-explicit-any
async function logTools(admin: any, me: Me, toolCtx: ToolContext) {
  if (!toolCtx.log.length) return;
  const { error } = await admin.from("tool_calls").insert(toolCtx.log.map((l) => ({
    household_id: me.household_id,
    member_id: me.id,
    tool: l.tool,
    input: l.input,
    ok: l.ok,
    error: l.error ?? null,
  })));
  if (error) console.error("tool log failed", error);
}
