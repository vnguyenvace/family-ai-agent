// POST /functions/v1/notify  (called every 5 minutes by pg_cron)
// Header x-cron-secret must match the CRON_SECRET function secret.
// Optional body for testing: { "now": ISO time, "dry_run": true, "household_id": "..." }
//   -> { households, sent: [...], summaries: [...], errors: [...] }
import "@supabase/functions-js/edge-runtime.d.ts";
import Anthropic from "@anthropic-ai/sdk";
import { withSupabase } from "@supabase/server";

import { type NHomework, type NMember, type NOccurrence, type Notice, planNotifications, pushBody, sentKey, type SummaryJob } from "../_shared/notify-plan.ts";
import { deliver } from "../_shared/push.ts";
import { writeSummary } from "../_shared/summary.ts";
import { addStep, newTally, recordUsage } from "../_shared/usage.ts";
import { addDays, localDate, localToUtc } from "../_shared/time.ts";

const MODEL = Deno.env.get("CHAT_MODEL") ?? "claude-sonnet-5-5"; // chosen for speed (~2.4s vs 3.5s on Opus)
const anthropic = new Anthropic();

function sameSecret(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export default {
  fetch: withSupabase({ auth: "none" }, async (req, ctx) => {
    const secret = Deno.env.get("CRON_SECRET");
    if (!secret) return Response.json({ error: "CRON_SECRET is not set" }, { status: 500 });
    if (!sameSecret(req.headers.get("x-cron-secret") ?? "", secret)) return Response.json({ error: "forbidden" }, { status: 403 });

    const body = await req.json().catch(() => ({}));
    const now = body?.now ? new Date(body.now) : new Date();
    const dryRun = body?.dry_run === true;
    const admin = ctx.supabaseAdmin;

    let q = admin.from("households").select("id, timezone, briefing_time, evening_time, checkin_time");
    if (body?.household_id) q = q.eq("id", body.household_id);
    const { data: households, error } = await q;
    if (error) return Response.json({ error: error.message }, { status: 500 });

    const report = { households: households?.length ?? 0, sent: [] as unknown[], summaries: [] as unknown[], errors: [] as string[] };

    for (const hh of households ?? []) {
      try {
        await runHousehold(admin, hh, now, dryRun, report);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error("notify household failed", hh.id, msg);
        report.errors.push(`${hh.id}: ${msg}`);
      }
    }
    console.log(JSON.stringify({ event: "notify", now: now.toISOString(), sent: report.sent.length, summaries: report.summaries.length, errors: report.errors.length }));
    return Response.json(report);
  }),
};

async function runHousehold(
  // deno-lint-ignore no-explicit-any
  admin: any,
  hh: { id: string; timezone: string; briefing_time: string; evening_time: string; checkin_time?: string },
  now: Date,
  dryRun: boolean,
  report: { sent: unknown[]; summaries: unknown[]; errors: string[] },
) {
  // The window is wide enough for anyone in the family, wherever they are (time zones differ by up to a day).
  const homeToday = localDate(now, hh.timezone);
  const windowEnd = addDays(homeToday, 9);

  const [{ data: members }, { data: occ }, { data: homework }, { data: sentRows }] = await Promise.all([
    admin.from("family_members").select("id, nickname, role, timezone").eq("household_id", hh.id).not("auth_user_id", "is", null),
    admin.rpc("household_occurrences", {
      p_household: hh.id,
      // From two days back: an all-day event is on its date at home, which can start well before now here.
      p_from: new Date(now.getTime() - 48 * 3600_000).toISOString(),
      p_to: localToUtc(windowEnd, hh.timezone).toISOString(),
    }),
    admin.from("homework").select("member_id, subject, description, due_date, status")
      .eq("household_id", hh.id).neq("status", "done").lte("due_date", windowEnd),
    admin.from("notification_log").select("member_id, kind, ref")
      .eq("household_id", hh.id).gte("created_at", new Date(now.getTime() - 8 * 86400_000).toISOString()),
  ]);
  if (!members?.length) return;

  const eventIds = [...new Set((occ ?? []).map((o: NOccurrence) => o.event_id))];
  const { data: links } = eventIds.length
    ? await admin.from("event_members").select("event_id, member_id").in("event_id", eventIds)
    : { data: [] };
  const allOccurrences = (occ ?? []).map((o: NOccurrence & { ends_at: string | null }) => ({
    ...o,
    member_ids: (links ?? []).filter((l: { event_id: string }) => l.event_id === o.event_id).map((l: { member_id: string }) => l.member_id),
  }));
  // Reminders and alerts look at what starts from an hour ago, as before.
  const occurrences = allOccurrences.filter((o: NOccurrence) => Date.parse(o.starts_at) >= now.getTime() - 3600_000);

  // Plan once per time zone the family is in, and keep what belongs to the people in it:
  // each person hears at their own local times (briefing at 7am where they are).
  const alreadySent = new Set<string>((sentRows ?? []).map((r: { member_id: string; kind: string; ref: string }) => sentKey(r.member_id, r.kind, r.ref)));
  const zoneOf = (m: { timezone: string | null }) => m.timezone ?? hh.timezone;
  const notices: Notice[] = [];
  const summaries: (SummaryJob & { tz: string })[] = [];
  for (const tz of new Set((members as { timezone: string | null }[]).map(zoneOf))) {
    const here = new Set((members as (NMember & { timezone: string | null })[]).filter((m) => zoneOf(m) === tz).map((m) => m.id));
    const plan = planNotifications({
      now,
      timezone: tz,
      briefingTime: hh.briefing_time,
      eveningTime: hh.evening_time,
      checkinTime: hh.checkin_time,
      members: members as NMember[],
      occurrences,
      homework: (homework ?? []) as NHomework[],
      alreadySent,
    });
    notices.push(...plan.notices.filter((n) => here.has(n.member_id)));
    for (const job of plan.summaries) {
      const ids = job.parent_ids.filter((id) => here.has(id));
      if (ids.length) summaries.push({ ...job, parent_ids: ids, tz });
    }
  }

  report.sent.push(...(await deliver(admin, hh.id, notices, { dryRun })));

  for (const job of summaries) {
    const tz = job.tz;
    const today = localDate(now, tz);
    const tomorrow = addDays(today, 1);
    const weekEnd = addDays(today, 7);
    // The period each summary covers: today, tomorrow (evening check-in) or the week ahead.
    const [from, to] = job.kind === "briefing"
      ? [now.getTime() - 3600_000, localToUtc(tomorrow, tz).getTime()]
      : job.kind === "evening"
      ? [localToUtc(tomorrow, tz).getTime(), localToUtc(addDays(tomorrow, 1), tz).getTime()]
      : [now.getTime() - 3600_000, localToUtc(addDays(weekEnd, 1), tz).getTime()];
    const lastDay = job.kind === "briefing" ? today : job.kind === "evening" ? tomorrow : weekEnd;
    const inPeriod = (iso: string) => Date.parse(iso) >= from && Date.parse(iso) < to;
    // An all-day event belongs to its date, not to midnight converted to this zone.
    const firstDay = job.kind === "evening" ? tomorrow : today;
    const covers = (o: NOccurrence) =>
      o.all_day ? o.occurrence_date >= firstDay && o.occurrence_date <= lastDay : inPeriod(o.starts_at);
    const [{ data: tasks }, { data: meals }] = await Promise.all([
      admin.from("tasks").select("title, due_at, owner_id").eq("household_id", hh.id).eq("status", "open").eq("approved", true)
        .lte("due_at", new Date(job.kind === "briefing" ? localToUtc(tomorrow, tz).getTime() : to).toISOString()),
      admin.from("meals").select("date, meal_type, dish").eq("household_id", hh.id)
        .gte("date", job.kind === "evening" ? tomorrow : today).lte("date", lastDay).order("date"),
    ]);
    const facts = {
      kind: job.kind,
      timezone: tz,
      now,
      members: members as NMember[],
      occurrences: allOccurrences.filter(covers),
      homework: ((homework ?? []) as NHomework[]).filter((h) => h.due_date <= (job.kind === "weekly" ? weekEnd : tomorrow)),
      tasks: tasks ?? [],
      meals: meals ?? [],
    };

    // Nothing on tomorrow: no check-in tonight (logged, so it isn't looked at again every 5 minutes).
    if (job.kind === "evening" && !facts.occurrences.length && !facts.homework.length && !facts.tasks.length) {
      if (!dryRun) {
        await admin.from("notification_log").insert(job.parent_ids.map((id) => ({
          household_id: hh.id, member_id: id, kind: "evening", ref: job.ref,
          title: "Tomorrow", body: "Nothing planned", delivered: false, error: "skipped: nothing tomorrow",
        })));
      }
      report.summaries.push({ kind: job.kind, parents: [], text: "(skipped: nothing tomorrow)" });
      continue;
    }

    const { text, response } = await writeSummary(anthropic, MODEL, facts);

    // Billed even on a dry run, so always counted.
    const tally = newTally(MODEL);
    addStep(tally, response);
    await recordUsage(admin, { ...tally, household_id: hh.id, member_id: null, kind: "summary" });

    const title = job.kind === "briefing" ? "Today" : job.kind === "evening" ? "Tomorrow" : "The week ahead";
    const sent = await deliver(
      admin,
      hh.id,
      job.parent_ids.map((id) => ({ member_id: id, kind: job.kind, ref: job.ref, title, body: pushBody(text), url: "/chat" })),
      { dryRun },
    );
    // The full text goes into each parent's "Daily summaries" conversation, where they can ask follow-up questions.
    for (const s of sent) {
      let { data: conv } = await admin.from("conversations").select("id")
        .eq("member_id", s.member_id).eq("kind", "summaries").maybeSingle();
      if (!conv) {
        ({ data: conv } = await admin.from("conversations")
          .insert({ household_id: hh.id, member_id: s.member_id, kind: "summaries", title: "Daily summaries" })
          .select("id").single());
      }
      await admin.from("messages").insert({
        household_id: hh.id,
        member_id: s.member_id,
        conversation_id: conv?.id ?? null,
        role: "assistant",
        content: [{ type: "text", text: `${title}\n\n${text}` }],
      });
      if (conv) await admin.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", conv.id);
    }
    report.sent.push(...sent);
    report.summaries.push({ kind: job.kind, parents: sent.map((s) => s.member_id), text });
  }
}
