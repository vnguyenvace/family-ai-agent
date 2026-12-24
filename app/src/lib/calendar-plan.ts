// Pure planning for Apple Calendar sync: no React Native imports, so it can be
// unit tested directly (see calendar-plan.test.ts).
//
// Every event occurrence in the sync window becomes its own calendar entry.
// Repeats and one-off changes are already resolved by the database, so the
// calendar never needs recurrence rules.

/** How far ahead the calendars are filled. */
export const SYNC_WINDOW_DAYS = 56;
/** Entries that started more than this long ago are left alone (history). */
export const KEEP_PAST_MS = 24 * 3600_000;
const DEFAULT_ALERT_MINUTES = 60;

export type Occurrence = {
  event_id: string;
  occurrence_date: string;
  starts_at: string;
  ends_at: string | null;
  title: string;
  location_label: string | null;
  all_day: boolean;
  status: 'pending' | 'approved' | 'rejected';
  visibility: 'parent_only' | 'child';
  important: boolean;
  remind_minutes_before: number | null;
  member_ids: string[];
};

export type Target =
  | { key: 'parent'; calendarId: string }
  | { key: string; calendarId: string; childId: string };

export type EntryDetails = {
  title: string;
  startDate: string; // ISO
  endDate: string; // ISO
  allDay: boolean;
  location: string | null;
  notes: string;
  timeZone: string;
  alarms: { relativeOffset: number }[];
};

export type Desired = {
  target: string;
  calendarId: string;
  event_id: string;
  occurrence_date: string;
  starts_at: string;
  details: EntryDetails;
  signature: string;
};

export type Link = {
  target: string;
  event_id: string;
  occurrence_date: string;
  calendar_event_id: string;
  signature: string;
  starts_at: string;
};

export type Plan = {
  create: Desired[];
  update: { link: Link; desired: Desired }[];
  /** Calendar entries to delete (event gone, moved out, or no longer visible to that calendar). */
  remove: Link[];
  /** Past links to drop from tracking; their calendar entries stay as history. */
  forget: Link[];
  unchanged: number;
};

const NOTES = 'Managed by the nBOT app. Changes made here will be overwritten.';
const linkKey = (l: { target: string; event_id: string; occurrence_date: string }) =>
  `${l.target}|${l.event_id}|${l.occurrence_date}`;

function alarms(o: Occurrence, forChild: boolean): { relativeOffset: number }[] {
  // Kids' calendars stay quiet unless a parent marked the event important.
  if (o.important) return [{ relativeOffset: -(o.remind_minutes_before ?? DEFAULT_ALERT_MINUTES) }];
  if (!forChild && o.remind_minutes_before != null) return [{ relativeOffset: -o.remind_minutes_before }];
  return [];
}

function details(o: Occurrence, timeZone: string, forChild: boolean, names: Map<string, string>): EntryDetails {
  const who = o.member_ids.map((id) => names.get(id)).filter(Boolean);
  const title = !forChild && who.length ? `${o.title} (${who.join(', ')})` : o.title;
  let start = new Date(o.starts_at);
  let end = o.ends_at ? new Date(o.ends_at) : new Date(start.getTime() + (o.all_day ? 24 * 3600_000 : 3600_000));
  if (o.all_day && o.occurrence_date) {
    // On its own date in this phone's calendar, not home's midnight converted to where the phone is.
    const days = Math.max(1, Math.round((end.getTime() - start.getTime()) / (24 * 3600_000)));
    const [y, m, d] = o.occurrence_date.split('-').map(Number);
    start = new Date(y, m - 1, d);
    end = new Date(y, m - 1, d + days);
  }
  return {
    title,
    startDate: start.toISOString(),
    endDate: end.toISOString(),
    allDay: o.all_day,
    location: o.location_label,
    notes: NOTES,
    timeZone,
    alarms: alarms(o, forChild),
  };
}

/** What each calendar should contain. Only approved events are synced. */
export function desiredEntries(
  occurrences: Occurrence[],
  targets: Target[],
  timeZone: string,
  names: Map<string, string>,
): Desired[] {
  const out: Desired[] = [];
  for (const o of occurrences) {
    if (o.status !== 'approved') continue;
    for (const t of targets) {
      const forChild = 'childId' in t;
      // Children's calendars: only their own events, never parent-only logistics.
      if (forChild && (o.visibility !== 'child' || !o.member_ids.includes(t.childId))) continue;
      const d = details(o, timeZone, forChild, names);
      out.push({
        target: t.key,
        calendarId: t.calendarId,
        event_id: o.event_id,
        occurrence_date: o.occurrence_date,
        starts_at: o.starts_at,
        details: d,
        signature: JSON.stringify(d),
      });
    }
  }
  return out;
}

/** Diff what the calendars should contain against what was written last time. */
export function planSync(desired: Desired[], links: Link[], now: Date): Plan {
  const byKey = new Map(links.map((l) => [linkKey(l), l]));
  const wanted = new Set<string>();
  const plan: Plan = { create: [], update: [], remove: [], forget: [], unchanged: 0 };

  for (const d of desired) {
    const k = linkKey(d);
    wanted.add(k);
    const link = byKey.get(k);
    if (!link) plan.create.push(d);
    else if (link.signature !== d.signature) plan.update.push({ link, desired: d });
    else plan.unchanged++;
  }

  const historyBefore = now.getTime() - KEEP_PAST_MS;
  for (const l of links) {
    if (wanted.has(linkKey(l))) continue;
    if (Date.parse(l.starts_at) < historyBefore) plan.forget.push(l);
    else plan.remove.push(l);
  }
  return plan;
}

/** The time range to load occurrences for. */
export function syncWindow(now: Date): { from: Date; to: Date } {
  return {
    from: new Date(now.getTime() - KEEP_PAST_MS),
    to: new Date(now.getTime() + SYNC_WINDOW_DAYS * 24 * 3600_000),
  };
}

/**
 * Why a set of calendar choices would leak events, or null if it is safe.
 * A child's calendar is shared with that child, so it must not be the parents'
 * calendar (parent-only events) or another child's (their events).
 * `null` ids are "create a new calendar" and are always distinct.
 */
export function calendarChoiceProblem(
  parentCalendarId: string | null,
  children: { name: string; calendarId: string | null }[],
): string | null {
  for (const c of children) {
    if (c.calendarId && c.calendarId === parentCalendarId) {
      return `${c.name}'s calendar can't be the parents' calendar, or ${c.name} would see parent-only events.`;
    }
  }
  for (let i = 0; i < children.length; i++) {
    for (let j = i + 1; j < children.length; j++) {
      const [a, b] = [children[i], children[j]];
      if (a.calendarId && a.calendarId === b.calendarId) {
        return `${a.name} and ${b.name} can't share a calendar, or each would see the other's events.`;
      }
    }
  }
  return null;
}
