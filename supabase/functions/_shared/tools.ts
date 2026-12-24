// The agent's tools. Read tools query with the caller's RLS-scoped client and
// return compact text. Write tools never write: they validate the request,
// resolve names and times, and record a proposal the person confirms in the app.
import { betaZodTool } from "npm:@anthropic-ai/sdk@^1.14.0/helpers/beta/zod";
import { z } from "zod";

import {
  addDays,
  InputError,
  daysBetween,
  describeMonthly,
  describeRepeat,
  fmtDate,
  fmtSpan,
  isoDays,
  localDate,
  fmtOccurrence,
  localToUtc,
  sameClock,
  validTimeZone,
  WEEKDAYS,
  zoneLabel,
} from "./time.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

export type Me = { id: string; household_id: string; nickname: string; role: "parent" | "child" | "helper" };
export type MemberRef = { id: string; nickname: string; role: "parent" | "child" | "helper"; timezone?: string | null };

export type Proposal = { kind: ActionKind; payload: Record<string, unknown>; summary: string; withdrawn?: boolean };
export type ToolLog = { tool: string; input: unknown; ok: boolean; error?: string };

export type ToolContext = {
  db: Db;
  me: Me;
  /** Where this person is now: their phone's time zone. */
  timezone: string;
  /** The family's home time zone. Repeating events follow it ("every Monday 9am" at home). */
  homeTimezone?: string;
  members: MemberRef[]; // everyone this person can see (a child sees only themself)
  proposals: Proposal[];
  log: ToolLog[];
  /** Called when a tool starts, with a short status line for the person (streaming only). */
  onStatus?: (status: string) => void;
};

const STATUS: Record<string, string> = {
  list_family: "Checking the family…",
  list_schedule: "Checking the schedule…",
  find_conflicts: "Checking for clashes…",
  list_homework: "Looking at homework…",
  list_tasks: "Looking at tasks…",
  get_meal_plan: "Checking meals…",
  withdraw_proposal: "Fixing a mistake…",
};

export type ActionKind =
  | "create_event"
  | "update_event"
  | "delete_event"
  | "review_event"
  | "add_homework"
  | "update_homework"
  | "add_task"
  | "complete_task"
  | "set_meal";

const MAX_RANGE_DAYS = 62;
const MAX_PROPOSALS_PER_TURN = 20; // a fixture list or newsletter can hold many dates

// Errors whose message goes back to the model so it can correct itself.
const ToolError = InputError;

// ---------------------------------------------------------------------------
// Shared schema pieces
// ---------------------------------------------------------------------------
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Local date, YYYY-MM-DD");
const dateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/)
  .describe("Local date and time in the family's time zone, YYYY-MM-DDTHH:MM (or YYYY-MM-DD for all-day)");
const uuid = z.string().regex(/^[0-9a-f-]{36}$/);
const eventType = z.enum(["school", "sport", "appointment", "social", "other"]);
const timeZone = z.string().optional().describe(
  "IANA time zone the times are given in (e.g. Asia/Bangkok), when the person gives them in someone else's time or another place's. " +
    "Omit for the person's own time.",
);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
/** The time zone a tool call named, checked. */
function givenZone(name: string | undefined): string | null {
  if (!name) return null;
  const zone = validTimeZone(name);
  if (!zone) throw new ToolError(`"${name}" is not a time zone name like Asia/Bangkok`);
  return zone;
}

/** A time for a confirmation card: in the zone it was given in, plus the person's own time when that differs. */
function whenIn(ctx: ToolContext, start: Date, end: Date | null, zone: string, allDay = false, label = zoneLabel(zone)): string {
  const there = fmtSpan(start, end, zone, allDay);
  if (sameClock(zone, ctx.timezone, start)) return there;
  return allDay ? `${there} ${label}` : `${there} ${label} (${fmtSpan(start, end, ctx.timezone)} your time)`;
}
function resolveMember(ctx: ToolContext, nickname: string): MemberRef {
  const m = ctx.members.find((x) => x.nickname.toLowerCase() === nickname.trim().toLowerCase());
  if (!m) {
    throw new ToolError(
      `No family member called "${nickname}". Known: ${ctx.members.map((x) => x.nickname).join(", ") || "none"}.`,
    );
  }
  return m;
}

const nameOf = (ctx: ToolContext, id: string | null) =>
  ctx.members.find((m) => m.id === id)?.nickname ?? (id ? "someone" : "unassigned");

function requireParent(ctx: ToolContext, what: string) {
  if (ctx.me.role !== "parent") throw new ToolError(`Only a parent can ${what}. Suggest asking a parent.`);
}

function checkRange(start: string, end: string) {
  if (daysBetween(start, end) < 0) throw new ToolError("end_date is before start_date");
  if (daysBetween(start, end) > MAX_RANGE_DAYS) throw new ToolError(`Ask for at most ${MAX_RANGE_DAYS} days at a time`);
}

function propose(ctx: ToolContext, p: Proposal): string {
  if (ctx.proposals.filter((x) => !x.withdrawn).length >= MAX_PROPOSALS_PER_TURN) {
    throw new ToolError("Too many changes in one go. Propose the rest after these are confirmed.");
  }
  ctx.proposals.push(p);
  return `Proposal #${ctx.proposals.length}: ${p.summary}\nThe person sees a confirmation card in the app. It is NOT done until they tap Confirm, so do not say it has been done. If this is wrong, call withdraw_proposal with number ${ctx.proposals.length}.`;
}

/** Changes are for now or later; a start in the past is almost always a wrong date or year. */
function requireNotPast(at: Date, ctx: ToolContext, what = "That") {
  if (at.getTime() < Date.now() - 24 * 3600_000) {
    throw new ToolError(`${what} is in the past (${fmtSpan(at, null, ctx.timezone)}). Check the date and year against today's date.`);
  }
}

type Occurrence = {
  event_id: string;
  occurrence_date: string;
  starts_at: string;
  ends_at: string | null;
  title: string;
  type: string;
  location_label: string | null;
  all_day: boolean;
  status: string;
  visibility: string;
  important: boolean;
  recurring: boolean;
  changed: boolean;
  who: string[];
  memberIds: string[];
};

async function loadOccurrences(ctx: ToolContext, start: string, end: string): Promise<Occurrence[]> {
  const { data, error } = await ctx.db.rpc("event_occurrences", {
    p_from: localToUtc(start, ctx.timezone).toISOString(),
    p_to: localToUtc(addDays(end, 1), ctx.timezone).toISOString(),
  });
  if (error) throw new Error(error.message);
  const ids = [...new Set((data ?? []).map((o: Occurrence) => o.event_id))];
  const links: { event_id: string; member_id: string }[] = ids.length
    ? (await ctx.db.from("event_members").select("event_id, member_id").in("event_id", ids)).data ?? []
    : [];
  return (data ?? []).map((o: Occurrence) => {
    const memberIds = links.filter((l) => l.event_id === o.event_id).map((l) => l.member_id);
    return { ...o, memberIds, who: memberIds.map((id) => nameOf(ctx, id)) };
  });
}

function describeOccurrence(ctx: ToolContext, o: Occurrence): string {
  const parts = [
    `- ${fmtOccurrence(o, ctx.timezone)}: ${o.title}`,
  ];
  if (o.location_label) parts.push(`@ ${o.location_label}`);
  parts.push(`(${o.who.length ? o.who.join(", ") : "whole family"})`);
  const flags = [
    o.type,
    o.recurring ? "repeats" : null,
    o.changed ? "changed this time" : null,
    o.status === "pending" ? "PENDING parent approval" : null,
    ctx.me.role === "parent" ? (o.visibility === "child" ? "on kids' calendars" : "parent-only") : null,
    o.important ? "important" : null,
  ].filter(Boolean);
  parts.push(`[${flags.join(", ")}]`);
  parts.push(`event_id=${o.event_id} occurrence_date=${o.occurrence_date}`);
  return parts.join(" ");
}

async function loadEvent(ctx: ToolContext, eventId: string) {
  const { data } = await ctx.db
    .from("events")
    .select("id, title, starts_at, ends_at, all_day, location_label, status, visibility, repeat_days, repeat_month_day, repeat_every_weeks, repeat_until, timezone, event_members(member_id)")
    .eq("id", eventId)
    .maybeSingle();
  if (!data) throw new ToolError(`No event with id ${eventId} that you can see. Look it up with list_schedule first.`);
  return data;
}

// ---------------------------------------------------------------------------
// Tool definitions
// ---------------------------------------------------------------------------
export function buildTools(ctx: ToolContext) {
  // Wrap each run: validated input in, text out; errors go back to the model as text; everything is logged.
  function tool<S extends z.ZodType>(def: {
    name: string;
    description: string;
    inputSchema: S;
    run: (input: z.infer<S>) => Promise<string> | string;
  }) {
    return betaZodTool({
      name: def.name,
      description: def.description,
      inputSchema: def.inputSchema,
      // Not `strict`: the API caps strict tools at 24 optional parameters in total. Every
      // input is still validated against the Zod schema before run() is called.
      run: async (input: z.infer<S>) => {
        ctx.onStatus?.(STATUS[def.name] ?? "Preparing a change for you to confirm…");
        try {
          const out = await def.run(input);
          ctx.log.push({ tool: def.name, input, ok: true });
          return out;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          ctx.log.push({ tool: def.name, input, ok: false, error: message });
          if (!(err instanceof ToolError)) console.error(`tool ${def.name} failed`, err);
          return `Error: ${err instanceof ToolError ? message : "something went wrong looking that up"}`;
        }
      },
    });
  }

  const readTools = [
    tool({
      name: "list_family",
      description: "List the family members you can see, with their nicknames and roles. Use nicknames from this list in other tools.",
      inputSchema: z.strictObject({}),
      run: () =>
        ctx.members.map((m) => {
          const zone = validTimeZone(m.timezone);
          return `- ${m.nickname} (${m.role}${zone && !sameClock(zone, ctx.timezone) ? `, in ${zone}` : ""})`;
        }).join("\n") || "No members visible.",
    }),

    tool({
      name: "list_schedule",
      description:
        "List event occurrences between two local dates (inclusive), with repeats expanded and one-off changes applied. " +
        "Optionally only one person's events (plus whole-family events). Each line ends with event_id and occurrence_date, which update_event and delete_event need.",
      inputSchema: z.strictObject({
        start_date: date,
        end_date: date,
        member: z.string().optional().describe("Nickname to filter by"),
      }),
      run: async ({ start_date, end_date, member }) => {
        checkRange(start_date, end_date);
        let occ = await loadOccurrences(ctx, start_date, end_date);
        if (member) {
          const m = resolveMember(ctx, member);
          occ = occ.filter((o) => o.memberIds.length === 0 || o.memberIds.includes(m.id));
        }
        if (!occ.length) return `No events between ${fmtDate(start_date, ctx.timezone)} and ${fmtDate(end_date, ctx.timezone)}.`;
        return occ.map((o) => describeOccurrence(ctx, o)).join("\n");
      },
    }),

    tool({
      name: "find_conflicts",
      description:
        "Find clashes between two local dates: events that overlap in time and involve the same person, or a whole-family event. " +
        "Events without an end time are treated as one hour long. All-day events are ignored.",
      inputSchema: z.strictObject({ start_date: date, end_date: date }),
      run: async ({ start_date, end_date }) => {
        checkRange(start_date, end_date);
        const occ = (await loadOccurrences(ctx, start_date, end_date)).filter((o) => !o.all_day);
        const span = (o: Occurrence) => {
          const s = Date.parse(o.starts_at);
          return [s, o.ends_at ? Date.parse(o.ends_at) : s + 3600_000] as const;
        };
        const clashes: string[] = [];
        for (let i = 0; i < occ.length; i++) {
          for (let j = i + 1; j < occ.length; j++) {
            const [a, b] = [occ[i], occ[j]];
            const [as, ae] = span(a);
            const [bs, be] = span(b);
            if (bs >= ae || as >= be) continue;
            const shared = a.memberIds.filter((id) => b.memberIds.includes(id));
            const family = !a.memberIds.length || !b.memberIds.length;
            if (!shared.length && !family) continue;
            const who = family ? "whole family" : shared.map((id) => nameOf(ctx, id)).join(", ");
            clashes.push(`- ${describeOccurrence(ctx, a)}\n  overlaps ${describeOccurrence(ctx, b)}\n  (${who})`);
          }
        }
        return clashes.length ? clashes.join("\n") : "No clashes found.";
      },
    }),

    tool({
      name: "list_homework",
      description: "List homework, by default only what is not done yet, ordered by due date.",
      inputSchema: z.strictObject({
        member: z.string().optional().describe("Nickname to filter by"),
        include_done: z.boolean().optional(),
        due_before: date.optional().describe("Only homework due on or before this date"),
      }),
      run: async ({ member, include_done, due_before }) => {
        let q = ctx.db.from("homework").select("id, member_id, subject, description, due_date, status").order("due_date").limit(50);
        if (member) q = q.eq("member_id", resolveMember(ctx, member).id);
        if (!include_done) q = q.neq("status", "done");
        if (due_before) q = q.lte("due_date", due_before);
        const { data, error } = await q;
        if (error) throw new Error(error.message);
        if (!data?.length) return "No homework found.";
        // deno-lint-ignore no-explicit-any
        return data.map((h: any) =>
          `- ${nameOf(ctx, h.member_id)}: ${h.subject}${h.description ? ` – ${h.description}` : ""} (due ${fmtDate(h.due_date, ctx.timezone)}, ${h.status}) homework_id=${h.id}`
        ).join("\n");
      },
    }),

    tool({
      name: "list_tasks",
      description: "List family tasks (shopping, forms, payments, chores). By default only open ones.",
      inputSchema: z.strictObject({ include_done: z.boolean().optional() }),
      run: async ({ include_done }) => {
        let q = ctx.db.from("tasks").select("id, owner_id, title, category, due_at, status, approved").order("due_at", { nullsFirst: false }).limit(50);
        if (!include_done) q = q.eq("status", "open");
        const { data, error } = await q;
        if (error) throw new Error(error.message);
        if (!data?.length) return "No tasks found.";
        // deno-lint-ignore no-explicit-any
        return data.map((t: any) => {
          const due = t.due_at ? `, due ${fmtSpan(new Date(t.due_at), null, ctx.timezone)}` : "";
          const state = t.approved === false ? "waiting for a parent's OK" : t.status;
          return `- ${t.title}${t.category ? ` [${t.category}]` : ""} (${nameOf(ctx, t.owner_id)}${due}, ${state}) task_id=${t.id}`;
        }).join("\n");
      },
    }),

    tool({
      name: "get_meal_plan",
      description: "Get planned meals between two local dates (inclusive).",
      inputSchema: z.strictObject({ start_date: date, end_date: date }),
      run: async ({ start_date, end_date }) => {
        checkRange(start_date, end_date);
        const { data, error } = await ctx.db.from("meals").select("date, meal_type, dish, notes")
          .gte("date", start_date).lte("date", end_date).order("date");
        if (error) throw new Error(error.message);
        if (!data?.length) return "No meals planned for those dates.";
        // deno-lint-ignore no-explicit-any
        return data.map((m: any) => `- ${fmtDate(m.date, ctx.timezone)} ${m.meal_type}: ${m.dish}${m.notes ? ` (${m.notes})` : ""}`).join("\n");
      },
    }),
  ];

  const writeTools = [
    tool({
      name: "create_event",
      description:
        "Propose adding an event (the person must confirm in the app). Use nicknames for members; leave members empty for a whole-family event. " +
        "visibility 'child' puts it on the members' own calendars (school, sport, parties); 'parent_only' is for logistics kids should not see " +
        "(pickups, driving, appointments to arrange, bills). For a repeating event give repeat.days and optionally repeat.until. " +
        "A child can only add a one-off event for themself, and it then waits for a parent's approval.",
      inputSchema: z.strictObject({
        title: z.string(),
        type: eventType,
        start: dateTime,
        end: dateTime.optional(),
        all_day: z.boolean().optional(),
        location: z.string().optional().describe('Short label like "school" or "pool" – never a full address'),
        members: z.array(z.string()).describe("Nicknames this event belongs to"),
        visibility: z.enum(["child", "parent_only"]).optional(),
        important: z.boolean().optional().describe("Alert the kids about it (exams, matches)"),
        time_zone: timeZone,
        repeat: z.strictObject({
          days: z.array(z.enum(WEEKDAYS)).optional().describe("Weekly repeat on these days"),
          every_weeks: z.number().optional().describe("Whole number of weeks between repeats, default 1"),
          month_day: z.number().optional().describe("Monthly repeat on this day of the month (1–31; 31 = last day). Use instead of days."),
          until: date.optional(),
        }).optional(),
      }),
      run: (i) => {
        const repeatDays = i.repeat?.days?.length ? isoDays(i.repeat.days) : null;
        const monthDay = i.repeat?.month_day ?? null;
        // Times are in the zone the person named, else their own; a repeating event keeps its
        // clock time at home, wherever the person asking is.
        const given = givenZone(i.time_zone);
        const home = ctx.homeTimezone ?? ctx.timezone;
        // All-day events are days at home (or in the zone named), wherever the person asking is.
        const zone = given ?? (repeatDays || monthDay || i.all_day ? home : ctx.timezone);
        // A repeating or all-day event in a named zone keeps it, even if the family's home moves later.
        const ownZone = (repeatDays || monthDay || i.all_day) && given ? given : null;
        const label = zone === home && !given ? "home time" : zoneLabel(zone);
        const start = localToUtc(i.start, zone);
        const end = i.end ? localToUtc(i.end, zone) : null;
        if (end && end <= start) throw new ToolError("end must be after start");
        requireNotPast(start, ctx, "The start");
        if (monthDay !== null && (!Number.isInteger(monthDay) || monthDay < 1 || monthDay > 31)) throw new ToolError("month_day must be a whole number from 1 to 31");
        if (monthDay !== null && repeatDays) throw new ToolError("Repeat weekly (days) or monthly (month_day), not both");
        const everyWeeks = i.repeat?.every_weeks ?? 1;
        if (!Number.isInteger(everyWeeks) || everyWeeks < 1 || everyWeeks > 52) throw new ToolError("every_weeks must be a whole number from 1 to 52");
        if (i.repeat?.until && i.repeat.until < i.start.slice(0, 10)) throw new ToolError("repeat.until is before the start");

        if (ctx.me.role === "child" || ctx.me.role === "helper") {
          const who = ctx.me.role === "child" ? "Children" : "Helpers";
          if (repeatDays || monthDay) throw new ToolError(`${who} can only ask for one-off events. Suggest asking a parent for a repeating one.`);
          // A helper's request can be for themself and/or the children; a child's is always their own.
          let forMembers: MemberRef[] = [];
          if (ctx.me.role === "helper") {
            forMembers = i.members.map((n) => resolveMember(ctx, n));
            const bad = forMembers.find((m) => m.id !== ctx.me.id && m.role !== "child");
            if (bad) throw new ToolError(`A helper's request can be for themself or the children, not ${bad.nickname}.`);
          }
          const forNames = forMembers.filter((m) => m.id !== ctx.me.id).map((m) => m.nickname);
          return propose(ctx, {
            kind: "create_event",
            payload: {
              child: true, // proposed through propose_event: waits for a parent
              title: i.title, type: i.type, starts_at: start.toISOString(), ends_at: end?.toISOString() ?? null, location_label: i.location ?? null,
              ...(forMembers.length ? { member_ids: forMembers.map((m) => m.id) } : {}),
            },
            summary: `Add “${i.title}” – ${whenIn(ctx, start, end, zone, i.all_day, label)}${i.location ? ` at ${i.location}` : ""}${forNames.length ? ` for ${forNames.join(", ")}` : ""} (a parent will need to approve it)`,
          });
        }

        const members = i.members.map((n) => resolveMember(ctx, n));
        const visibility = i.visibility ?? (members.some((m) => m.role === "child") ? "child" : "parent_only");
        const repeat = monthDay ? describeMonthly(monthDay, i.repeat?.until ?? null) : describeRepeat(repeatDays, everyWeeks, i.repeat?.until ?? null);
        return propose(ctx, {
          kind: "create_event",
          payload: {
            title: i.title,
            type: i.type,
            starts_at: start.toISOString(),
            ends_at: end?.toISOString() ?? null,
            all_day: i.all_day ?? false,
            location_label: i.location ?? null,
            visibility,
            important: i.important ?? false,
            repeat_days: repeatDays,
            repeat_month_day: monthDay,
            repeat_every_weeks: everyWeeks,
            repeat_until: i.repeat?.until ?? null,
            ...(ownZone ? { timezone: ownZone } : {}),
            member_ids: members.map((m) => m.id),
          },
          summary: [
            `Add “${i.title}” – ${whenIn(ctx, start, end, zone, i.all_day, label)}`,
            i.location ? `at ${i.location}` : null,
            members.length ? `for ${members.map((m) => m.nickname).join(", ")}` : "for the whole family",
            repeat ? `, ${repeat}` : null,
            visibility === "parent_only" ? "(parent-only)" : null,
          ].filter(Boolean).join(" ").replace(" ,", ","),
        });
      },
    }),

    tool({
      name: "update_event",
      description:
        "Propose changing an event. Give occurrence_date (from list_schedule) to change only that one occurrence of a repeating event, " +
        "e.g. 'swimming is at 4pm this Thursday'; omit it to change the event itself (every occurrence). If it is unclear which the person means, ask first. " +
        "Only fields you pass are changed. Parents only.",
      inputSchema: z.strictObject({
        event_id: uuid,
        occurrence_date: date.optional(),
        title: z.string().optional(),
        start: dateTime.optional(),
        end: dateTime.optional(),
        location: z.string().optional(),
        members: z.array(z.string()).optional().describe("Replaces who the event belongs to (whole event only)"),
        visibility: z.enum(["child", "parent_only"]).optional(),
        important: z.boolean().optional(),
        time_zone: z.string().optional().describe(
          "IANA time zone the new times are given in, when the person gives them in someone else's time or another place's. " +
            "For a repeating event changed as a whole, it also keeps the event on that zone's clock from now on, even with no new time.",
        ),
      }),
      run: async (i) => {
        requireParent(ctx, "change events");
        const ev = await loadEvent(ctx, i.event_id);
        const oldStart = new Date(ev.starts_at);
        const duration = ev.ends_at ? Date.parse(ev.ends_at) - oldStart.getTime() : null;
        // Changing every occurrence of a repeating event: its times are in its own zone (home by default).
        const repeats = !!(ev.repeat_days || ev.repeat_month_day);
        const given = givenZone(i.time_zone);
        const home = ctx.homeTimezone ?? ctx.timezone;
        const eventZone: string = validTimeZone(ev.timezone) ?? home;
        const zone = given ?? (repeats && !i.occurrence_date ? eventZone : ctx.timezone);
        const label = zone === home && !given ? "home time" : zoneLabel(zone);
        const newStart = i.start ? localToUtc(i.start, zone) : null;
        const newEnd = i.end ? localToUtc(i.end, zone) : null;
        if (newStart) requireNotPast(newStart, ctx, "The new start");

        if (i.occurrence_date) {
          if (!ev.repeat_days && !ev.repeat_month_day) throw new ToolError("That event does not repeat; omit occurrence_date to change it.");
          if (i.members || i.visibility || i.important !== undefined) {
            throw new ToolError("members, visibility and important can only be changed for the whole event");
          }
          const [occ] = (await loadOccurrences(ctx, i.occurrence_date, i.occurrence_date)).filter((o) => o.event_id === i.event_id);
          if (!occ) throw new ToolError(`“${ev.title}” has no occurrence on ${i.occurrence_date}`);
          const start = newStart ?? new Date(occ.starts_at);
          const end = newEnd ?? (newStart && duration !== null ? new Date(start.getTime() + duration) : occ.ends_at ? new Date(occ.ends_at) : null);
          if (end && end <= start) throw new ToolError("end must be after start");
          const changes = [
            i.title ? `rename to “${i.title}”` : null,
            newStart || newEnd ? `${fmtSpan(new Date(occ.starts_at), occ.ends_at ? new Date(occ.ends_at) : null, zone)} → ${whenIn(ctx, start, end, zone, false, label)}` : null,
            i.location ? `at ${i.location}` : null,
          ].filter(Boolean);
          if (!changes.length) throw new ToolError("Nothing to change");
          return propose(ctx, {
            kind: "update_event",
            payload: {
              event_id: i.event_id,
              occurrence_date: i.occurrence_date,
              starts_at: newStart || newEnd ? start.toISOString() : null,
              ends_at: newStart || newEnd ? end?.toISOString() ?? null : null,
              title: i.title ?? null,
              location_label: i.location ?? null,
            },
            summary: `Change “${ev.title}” on ${fmtDate(i.occurrence_date, ctx.timezone)} only: ${changes.join(", ")}`,
          });
        }

        const fields: Record<string, unknown> = {};
        const changes: string[] = [];
        if (i.title) {
          fields.title = i.title;
          changes.push(`rename to “${i.title}”`);
        }
        if (newStart || newEnd) {
          const start = newStart ?? oldStart;
          const end = newEnd ?? (duration !== null ? new Date(start.getTime() + duration) : null);
          if (end && end <= start) throw new ToolError("end must be after start");
          fields.starts_at = start.toISOString();
          fields.ends_at = end?.toISOString() ?? null;
          changes.push(repeats ? `time → ${fmtSpan(start, end, zone).split(", ")[1] ?? fmtSpan(start, end, zone)} (every occurrence${zone !== ctx.timezone ? `, ${label}` : ""})` : `→ ${whenIn(ctx, start, end, zone, ev.all_day, label)}`);
        }
        if (repeats && given && given !== ev.timezone) {
          fields.timezone = given;
          if (given !== eventZone) changes.push(`keep it on ${zoneLabel(given)}`);
        }
        if (i.location) {
          fields.location_label = i.location;
          changes.push(`at ${i.location}`);
        }
        if (i.visibility) {
          fields.visibility = i.visibility;
          changes.push(i.visibility === "child" ? "show on kids' calendars" : "make parent-only");
        }
        if (i.important !== undefined) {
          fields.important = i.important;
          changes.push(i.important ? "mark important" : "not important");
        }
        let memberIds: string[] | undefined;
        if (i.members) {
          const ms = i.members.map((n) => resolveMember(ctx, n));
          memberIds = ms.map((m) => m.id);
          changes.push(`for ${ms.length ? ms.map((m) => m.nickname).join(", ") : "the whole family"}`);
        }
        if (!changes.length) throw new ToolError("Nothing to change");
        return propose(ctx, {
          kind: "update_event",
          payload: { event_id: i.event_id, fields, member_ids: memberIds ?? null },
          summary: `Change “${ev.title}”: ${changes.join(", ")}`,
        });
      },
    }),

    tool({
      name: "delete_event",
      description:
        "Propose deleting an event. With occurrence_date, cancel only that occurrence of a repeating event; without it, delete the event and all its occurrences. Parents only.",
      inputSchema: z.strictObject({ event_id: uuid, occurrence_date: date.optional() }),
      run: async (i) => {
        requireParent(ctx, "delete events");
        const ev = await loadEvent(ctx, i.event_id);
        if (i.occurrence_date) {
          if (!ev.repeat_days && !ev.repeat_month_day) throw new ToolError("That event does not repeat; omit occurrence_date to delete it.");
          return propose(ctx, {
            kind: "delete_event",
            payload: { event_id: i.event_id, occurrence_date: i.occurrence_date },
            summary: `Cancel “${ev.title}” on ${fmtDate(i.occurrence_date, ctx.timezone)} only`,
          });
        }
        return propose(ctx, {
          kind: "delete_event",
          payload: { event_id: i.event_id, occurrence_date: null },
          summary: `Delete “${ev.title}”${ev.repeat_days || ev.repeat_month_day ? " and every future occurrence" : ` (${fmtSpan(new Date(ev.starts_at), null, ctx.timezone)})`}`,
        });
      },
    }),

    tool({
      name: "review_event",
      description: "Propose approving or rejecting an event a child added (status PENDING in list_schedule). Parents only.",
      inputSchema: z.strictObject({ event_id: uuid, approve: z.boolean() }),
      run: async (i) => {
        requireParent(ctx, "approve events");
        const ev = await loadEvent(ctx, i.event_id);
        if (ev.status !== "pending") throw new ToolError(`“${ev.title}” is not waiting for approval`);
        return propose(ctx, {
          kind: "review_event",
          payload: { event_id: i.event_id, approve: i.approve },
          summary: `${i.approve ? "Approve" : "Reject"} “${ev.title}” (${fmtSpan(new Date(ev.starts_at), null, ctx.timezone)})`,
        });
      },
    }),

    tool({
      name: "add_homework",
      description: "Propose adding homework. A child can only add their own; a parent names the child.",
      inputSchema: z.strictObject({
        member: z.string().optional().describe("Nickname; defaults to the person you are talking to"),
        subject: z.string(),
        description: z.string().optional(),
        due_date: date,
      }),
      run: (i) => {
        const m = i.member ? resolveMember(ctx, i.member) : resolveMember(ctx, ctx.me.nickname);
        if (ctx.me.role === "child" && m.id !== ctx.me.id) throw new ToolError("You can only add your own homework");
        localToUtc(i.due_date, ctx.timezone); // validates the date
        return propose(ctx, {
          kind: "add_homework",
          payload: { member_id: m.id, subject: i.subject, description: i.description ?? null, due_date: i.due_date },
          summary: `Add homework for ${m.nickname}: ${i.subject}${i.description ? ` – ${i.description}` : ""}, due ${fmtDate(i.due_date, ctx.timezone)}`,
        });
      },
    }),

    tool({
      name: "update_homework",
      description: "Propose updating homework (mark done or in progress, change due date or details). Needs homework_id from list_homework.",
      inputSchema: z.strictObject({
        homework_id: uuid,
        status: z.enum(["todo", "in_progress", "done"]).optional(),
        due_date: date.optional(),
        description: z.string().optional(),
      }),
      run: async (i) => {
        const { data: h } = await ctx.db.from("homework").select("id, subject, member_id").eq("id", i.homework_id).maybeSingle();
        if (!h) throw new ToolError("No homework with that id that you can see");
        const fields: Record<string, unknown> = {};
        const changes: string[] = [];
        if (i.status) (fields.status = i.status, changes.push(i.status === "done" ? "mark done" : `mark ${i.status.replace("_", " ")}`));
        if (i.due_date) (fields.due_date = i.due_date, changes.push(`due ${fmtDate(i.due_date, ctx.timezone)}`));
        if (i.description) (fields.description = i.description, changes.push(`details: ${i.description}`));
        if (!changes.length) throw new ToolError("Nothing to change");
        return propose(ctx, {
          kind: "update_homework",
          payload: { homework_id: i.homework_id, fields },
          summary: `${nameOf(ctx, h.member_id)}'s ${h.subject} homework: ${changes.join(", ")}`,
        });
      },
    }),

    tool({
      name: "add_task",
      description: "Propose adding a family task (shopping, forms, payments, chores). Parents, or a helper for their own to-do (a parent OKs it).",
      inputSchema: z.strictObject({
        title: z.string(),
        category: z.string().optional(),
        due: dateTime.optional(),
        owner: z.string().optional().describe("Nickname of who should do it; omit for unassigned"),
      }),
      run: (i) => {
        const helper = ctx.me.role === "helper";
        if (!helper) requireParent(ctx, "add tasks");
        if (helper && i.owner && resolveMember(ctx, i.owner).id !== ctx.me.id) {
          throw new ToolError("A helper can only add to-dos for themself. Suggest asking a parent for someone else's.");
        }
        const owner = helper ? (ctx.members.find((m) => m.id === ctx.me.id) ?? null) : i.owner ? resolveMember(ctx, i.owner) : null;
        const due = i.due ? localToUtc(i.due, ctx.timezone) : null;
        return propose(ctx, {
          kind: "add_task",
          payload: { title: i.title, category: i.category ?? null, due_at: due?.toISOString() ?? null, owner_id: helper ? ctx.me.id : owner?.id ?? null },
          summary: `Add task “${i.title}”${owner && !helper ? ` for ${owner.nickname}` : ""}${due ? `, due ${fmtSpan(due, null, ctx.timezone, i.due!.length === 10)}` : ""}${helper ? " (a parent will need to OK it)" : ""}`,
        });
      },
    }),

    tool({
      name: "complete_task",
      description: "Propose marking a task done. Needs task_id from list_tasks.",
      inputSchema: z.strictObject({ task_id: uuid }),
      run: async (i) => {
        const { data: t } = await ctx.db.from("tasks").select("id, title, status").eq("id", i.task_id).maybeSingle();
        if (!t) throw new ToolError("No task with that id that you can see");
        if (t.status === "done") throw new ToolError("That task is already done");
        return propose(ctx, { kind: "complete_task", payload: { task_id: i.task_id }, summary: `Mark “${t.title}” done` });
      },
    }),

    tool({
      name: "set_meal",
      description: "Propose setting the planned meal for a date (replaces what is planned). Parents only.",
      inputSchema: z.strictObject({
        date,
        meal_type: z.enum(["breakfast", "lunch", "dinner", "snack"]),
        dish: z.string(),
        notes: z.string().optional(),
      }),
      run: (i) => {
        requireParent(ctx, "plan meals");
        localToUtc(i.date, ctx.timezone);
        return propose(ctx, {
          kind: "set_meal",
          payload: { date: i.date, meal_type: i.meal_type, dish: i.dish, notes: i.notes ?? null },
          summary: `${i.meal_type[0].toUpperCase()}${i.meal_type.slice(1)} on ${fmtDate(i.date, ctx.timezone)}: ${i.dish}`,
        });
      },
    }),
  ];

  const withdrawTool = tool({
    name: "withdraw_proposal",
    description: "Withdraw a proposal you made earlier in this reply (by its number), e.g. because it had a wrong date. The person never sees it.",
    inputSchema: z.strictObject({ number: z.number().describe("The proposal number from the proposal result") }),
    run: ({ number }) => {
      const p = ctx.proposals[number - 1];
      if (!p || p.withdrawn) throw new ToolError(`There is no active proposal #${number} in this reply`);
      p.withdrawn = true;
      return `Withdrawn proposal #${number}: ${p.summary}`;
    },
  });

  // Helpers: their own schedule and to-dos, meals, and requests a parent approves. Nothing else.
  if (ctx.me.role === "helper") {
    const allowed = new Set(["list_family", "list_schedule", "list_tasks", "get_meal_plan", "create_event", "add_task", "complete_task"]);
    return [...readTools, ...writeTools, withdrawTool].filter((t) => allowed.has(t.name) || t === withdrawTool);
  }
  return [...readTools, ...writeTools, withdrawTool];
}

/** Today's local date, for tests and the context note. */
export const today = (timezone: string) => localDate(new Date(), timezone);
