// Pure planning for notifications: what is due for one household right now.
// The notify function runs every 5 minutes; notification_log makes sure each
// thing is sent once, so a late or repeated run never double-sends.
import { addDays, fmtDate, fmtTime, localDate } from "./time.ts";

export const DEFAULT_REMINDER_MINUTES = 30;
/** A reminder that is this late (e.g. the scheduler was down) is skipped rather than sent stale. */
export const LATE_LIMIT_MS = 15 * 60_000;
const BRIEFING_WINDOW_HOURS = 4;
const EVENING_WINDOW_HOURS = 3;
const CHECKIN_WINDOW_HOURS = 3;

export type NMember = { id: string; nickname: string; role: "parent" | "child" | "helper" };
export type NOccurrence = {
  event_id: string;
  occurrence_date: string;
  starts_at: string;
  title: string;
  location_label: string | null;
  all_day: boolean;
  status: string;
  visibility: "parent_only" | "child";
  remind_minutes_before: number | null;
  member_ids: string[];
};
export type NHomework = { member_id: string; subject: string; description: string | null; due_date: string; status: string };

export type Kind = "reminder" | "homework" | "overdue" | "briefing" | "weekly" | "evening" | "approval" | "reviewed";
export type Notice = { member_id: string; kind: Kind; ref: string; title: string; body: string; url: string };
/** A summary Claude writes (briefing, Sunday review), then sent to these parents. */
export type SummaryJob = { kind: "briefing" | "weekly" | "evening"; ref: string; parent_ids: string[] };

export type PlanInput = {
  now: Date;
  timezone: string;
  briefingTime: string; // "HH:MM" or "HH:MM:SS", local
  eveningTime: string;
  /** Parents' evening check-in about tomorrow ("HH:MM"); not on Sundays, when the week-ahead review goes out. */
  checkinTime?: string;
  members: NMember[];
  occurrences: NOccurrence[];
  homework: NHomework[];
  /** Keys `${member_id}|${kind}|${ref}` already in notification_log. */
  alreadySent: Set<string>;
};

export const sentKey = (memberId: string, kind: string, ref: string) => `${memberId}|${kind}|${ref}`;

function localMinutes(now: Date, timezone: string): number {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(now).split(":").map(Number);
  return h * 60 + m;
}
const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const inWindow = (nowMin: number, start: string, hours: number) =>
  nowMin >= toMinutes(start) && nowMin < toMinutes(start) + hours * 60;
const isSunday = (now: Date, timezone: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "short" }).format(now) === "Sun";

/**
 * Who gets a reminder: kids for their own events; parents for logistics and their own events;
 * helpers for events assigned to them (whatever the visibility).
 */
export function reminderRecipients(o: NOccurrence, members: NMember[]): string[] {
  const parents = members.filter((m) => m.role === "parent").map((m) => m.id);
  const helpers = members.filter((m) => m.role === "helper").map((m) => m.id);
  if (o.visibility === "parent_only") return [...new Set([...parents, ...o.member_ids.filter((id) => helpers.includes(id))])];
  if (!o.member_ids.length) return parents; // whole-family event
  return o.member_ids.filter((id) => members.some((m) => m.id === id));
}

export function planNotifications(input: PlanInput): { notices: Notice[]; summaries: SummaryJob[] } {
  const { now, timezone, members, alreadySent } = input;
  const notices: Notice[] = [];
  const summaries: SummaryJob[] = [];
  const add = (n: Notice) => {
    if (!alreadySent.has(sentKey(n.member_id, n.kind, n.ref))) notices.push(n);
  };
  const name = (id: string) => members.find((m) => m.id === id)?.nickname;
  const parents = members.filter((m) => m.role === "parent");
  const children = members.filter((m) => m.role === "child");
  const today = localDate(now, timezone);
  const nowMin = localMinutes(now, timezone);

  // Event reminders.
  for (const o of input.occurrences) {
    if (o.status !== "approved" || o.all_day) continue;
    const start = Date.parse(o.starts_at);
    const lead = (o.remind_minutes_before ?? DEFAULT_REMINDER_MINUTES) * 60_000;
    const notifyAt = start - lead;
    if (now.getTime() < notifyAt || now.getTime() >= start || now.getTime() - notifyAt > LATE_LIMIT_MS) continue;
    const minutes = Math.max(1, Math.round((start - now.getTime()) / 60_000));
    const when = `${fmtTime(new Date(start), timezone)}${o.location_label ? ` at ${o.location_label}` : ""} – in ${minutes} min`;
    for (const id of reminderRecipients(o, members)) {
      const isParent = parents.some((p) => p.id === id);
      const who = o.member_ids.filter((m) => m !== id).map(name).filter(Boolean);
      add({
        member_id: id,
        kind: "reminder",
        ref: `${o.event_id}:${o.occurrence_date}`,
        title: isParent && who.length ? `${o.title} (${who.join(", ")})` : o.title,
        body: when,
        url: "/",
      });
    }
  }

  // Morning briefing for parents.
  if (inWindow(nowMin, input.briefingTime, BRIEFING_WINDOW_HOURS)) {
    const due = parents.filter((p) => !alreadySent.has(sentKey(p.id, "briefing", today))).map((p) => p.id);
    if (due.length) summaries.push({ kind: "briefing", ref: today, parent_ids: due });
  }

  if (inWindow(nowMin, input.eveningTime, EVENING_WINDOW_HOURS)) {
    const tomorrow = addDays(today, 1);
    const open = input.homework.filter((h) => h.status !== "done");

    // Kids are nudged first, about tomorrow's homework.
    for (const child of children) {
      const due = open.filter((h) => h.member_id === child.id && h.due_date === tomorrow);
      if (!due.length) continue;
      add({
        member_id: child.id,
        kind: "homework",
        ref: today,
        title: "Homework due tomorrow",
        body: due.map((h) => (h.description ? `${h.subject} (${h.description})` : h.subject)).join(", "),
        url: "/chat",
      });
    }

    // Parents only hear about homework once it is overdue.
    const overdue = open.filter((h) => h.due_date < today && children.some((c) => c.id === h.member_id));
    if (overdue.length) {
      const body = children
        .map((c) => {
          const mine = overdue.filter((h) => h.member_id === c.id);
          return mine.length
            ? `${c.nickname}: ${mine.map((h) => `${h.subject} (due ${fmtDate(h.due_date, timezone)})`).join(", ")}`
            : null;
        })
        .filter(Boolean)
        .join("; ");
      for (const p of parents) {
        add({ member_id: p.id, kind: "overdue", ref: today, title: "Overdue homework", body, url: "/chat" });
      }
    }

    // Sunday evening: the week ahead.
    if (isSunday(now, timezone)) {
      const due = parents.filter((p) => !alreadySent.has(sentKey(p.id, "weekly", today))).map((p) => p.id);
      if (due.length) summaries.push({ kind: "weekly", ref: today, parent_ids: due });
    }
  }

  // Evening check-in: tomorrow at a glance, for parents (Sunday has the week-ahead review instead).
  if (inWindow(nowMin, input.checkinTime ?? "19:30", CHECKIN_WINDOW_HOURS) && !isSunday(now, timezone)) {
    const due = parents.filter((p) => !alreadySent.has(sentKey(p.id, "evening", today))).map((p) => p.id);
    if (due.length) summaries.push({ kind: "evening", ref: today, parent_ids: due });
  }

  return { notices, summaries };
}

/** First sentence (or the first ~170 characters) of a summary, for the push banner. */
export function pushBody(text: string): string {
  const firstLine = text.trim().split("\n").find((l) => l.trim()) ?? "";
  const sentence = firstLine.match(/^.+?[.!?](\s|$)/)?.[0]?.trim() ?? firstLine;
  return sentence.length <= 170 ? sentence : `${sentence.slice(0, 167).trimEnd()}…`;
}
