import 'expo-sqlite/localStorage/install';

import {
  createCalendar,
  getCalendars,
  EntityTypes,
  ExpoCalendar,
  ExpoCalendarEvent,
  getCalendarPermissions,
  getDefaultCalendarSync,
  getSourcesSync,
  requestCalendarPermissions,
  SourceType,
  type Source,
} from 'expo-calendar';

import {
  calendarChoiceProblem,
  desiredEntries,
  type Desired,
  type Link,
  type Occurrence,
  planSync,
  syncWindow,
  type Target,
} from './calendar-plan';
import { colorOf } from './member-colors';
import { supabase, type Member } from './supabase';

const PARENT_COLOR = '#1A73E8';

/** A random id for this app install, so only one phone writes the calendars. */
export function deviceId(): string {
  let id = localStorage.getItem('device-id');
  if (!id) {
    id = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
    localStorage.setItem('device-id', id);
  }
  return id;
}

export type SyncSettings = {
  household_id: string;
  timezone: string;
  calendar_sync_member_id: string | null;
  calendar_sync_device: string | null;
  parent_calendar_id: string | null;
  parent_calendar_title: string | null;
  calendar_synced_at: string | null;
};

export async function loadSyncSettings(): Promise<SyncSettings | null> {
  const { data } = await supabase
    .from('households')
    .select('id, timezone, calendar_sync_member_id, calendar_sync_device, parent_calendar_id, parent_calendar_title, calendar_synced_at')
    .maybeSingle();
  return data ? { ...data, household_id: data.id } : null;
}

export const isSyncDevice = (s: SyncSettings | null) => !!s && s.calendar_sync_device === deviceId();

async function ensurePermission(): Promise<void> {
  let perm = await getCalendarPermissions();
  if (!perm.granted && perm.canAskAgain) perm = await requestCalendarPermissions();
  if (!perm.granted) {
    throw new Error('Calendar access is off. Turn it on in Settings → Family Agent → Calendars (Full Access).');
  }
}

/** iCloud if the phone has it (so calendars can be shared), otherwise the default calendar's account. */
function pickSource(): Source {
  const icloud = getSourcesSync().find((s) => s.type === SourceType.CALDAV && /icloud/i.test(s.name));
  return icloud ?? getDefaultCalendarSync().source;
}

async function existingCalendar(id: string | null): Promise<ExpoCalendar | null> {
  if (!id) return null;
  try {
    return await ExpoCalendar.get(id);
  } catch {
    return null; // deleted in the Calendar app, or another phone's id
  }
}

// Calendars this app created on this phone, so it can tidy up only its own.
const CREATED_KEY = 'created-calendar-ids';
const createdIds = (): string[] => JSON.parse(localStorage.getItem(CREATED_KEY) ?? '[]');

async function makeCalendar(title: string, color: string): Promise<ExpoCalendar> {
  const source = pickSource();
  const cal = await createCalendar({ title, color, entityType: EntityTypes.EVENT, sourceId: source.id, source });
  localStorage.setItem(CREATED_KEY, JSON.stringify([...createdIds(), cal.id]));
  return cal;
}

/** Delete a calendar we're switching away from, but only if this app created it and it is now empty. */
async function deleteIfOurEmptyCalendar(id: string | null) {
  if (!id || !createdIds().includes(id)) return;
  const cal = await existingCalendar(id);
  if (cal) {
    const now = Date.now();
    const events = await cal.listEvents(new Date(now - 365 * 864e5), new Date(now + 2 * 365 * 864e5));
    if (events.length) return; // someone added their own events: keep it
    await cal.delete();
  }
  localStorage.setItem(CREATED_KEY, JSON.stringify(createdIds().filter((x) => x !== id)));
}

export const childCalendarTitle = (m: Pick<Member, 'nickname'>) => `${m.nickname} (Family)`;
export const PARENT_CALENDAR_TITLE = 'Family – Parents';

export type SyncResult = {
  created: number;
  updated: number;
  removed: number;
  unchanged: number;
  skipped?: string;
  /** Who still needs a calendar chosen (e.g. a child who joined later, or a calendar deleted in the Calendar app). */
  needsCalendar?: string[];
};

/** The calendars this phone can write to, for the picker. */
export type CalendarOption = { id: string; title: string; account: string; color?: string };

export async function listWritableCalendars(): Promise<CalendarOption[]> {
  await ensurePermission();
  const calendars = await getCalendars(EntityTypes.EVENT);
  return calendars
    .filter((c) => c.allowsModifications)
    .map((c) => ({ id: c.id, title: c.title, account: c.source?.name ?? '', color: c.color }))
    .sort((a, b) => a.account.localeCompare(b.account) || a.title.localeCompare(b.title));
}

/** A target is the parents' calendar ('parent') or a child's member id. */
export type CalendarChoice = { kind: 'existing'; id: string } | { kind: 'new' };

/** The calendars this phone writes to; anyone without a usable calendar is reported, not auto-created. */
async function resolveTargets(settings: SyncSettings, children: Member[]) {
  const targets: Target[] = [];
  const needsCalendar: string[] = [];

  const parentCal = await existingCalendar(settings.parent_calendar_id);
  if (parentCal) targets.push({ key: 'parent', calendarId: parentCal.id });
  else needsCalendar.push('Parents');

  for (const child of children) {
    const cal = await existingCalendar(child.calendar_id);
    if (!cal) {
      needsCalendar.push(child.nickname);
      continue;
    }
    // Calendars this app created follow the child's colour; calendars the parent chose keep theirs.
    const color = colorOf(child);
    if (createdIds().includes(cal.id) && cal.color?.toLowerCase() !== color.toLowerCase()) {
      await cal.update({ color }).catch(() => {});
    }
    targets.push({ key: child.id, calendarId: cal.id, childId: child.id });
  }
  return { targets, needsCalendar };
}

/** Delete the entries this app wrote for one target, and forget them. Nothing else in the calendar is touched. */
async function removeOurEntries(householdId: string, target: string) {
  const { data: links } = await supabase
    .from('calendar_links')
    .select('calendar_event_id')
    .eq('household_id', householdId)
    .eq('target', target);
  for (const l of links ?? []) {
    try {
      await (await ExpoCalendarEvent.get(l.calendar_event_id)).delete();
    } catch {
      // already gone
    }
  }
  await supabase.from('calendar_links').delete().eq('household_id', householdId).eq('target', target);
}

/** Make this phone the one that writes the family calendars. Calendars are chosen next, with applyCalendarChoices. */
export async function makeThisPhoneTheSyncPhone(me: Member): Promise<void> {
  if (me.role !== 'parent') throw new Error('Only a parent can set up calendar sync.');
  await ensurePermission();
  const settings = await loadSyncSettings();
  if (!settings) throw new Error('No household found.');
  if (settings.calendar_sync_device === deviceId()) return;
  // Calendar ids belong to one phone: start fresh on this one.
  await supabase.from('calendar_links').delete().eq('household_id', settings.household_id);
  await supabase.from('family_members').update({ calendar_id: null, calendar_name: null })
    .eq('household_id', settings.household_id).eq('role', 'child');
  await supabase.from('households').update({
    calendar_sync_member_id: me.id,
    calendar_sync_device: deviceId(),
    parent_calendar_id: null,
    parent_calendar_title: null,
  }).eq('id', settings.household_id);
}

/**
 * Use the chosen calendars, then sync. When a target moves to a different calendar,
 * the entries this app wrote in the old one are removed first.
 */
export async function applyCalendarChoices(
  parent: CalendarChoice,
  children: Record<string, CalendarChoice>,
): Promise<SyncResult> {
  const settings = await loadSyncSettings();
  if (!isSyncDevice(settings)) throw new Error('Set this phone as the sync phone first.');
  await ensurePermission();
  const { data: members } = await supabase.from('family_members').select('*').eq('role', 'child').not('auth_user_id', 'is', null);
  const kids = members ?? [];

  const idOf = (c: CalendarChoice | undefined) => (c?.kind === 'existing' ? c.id : null);
  const problem = calendarChoiceProblem(
    idOf(parent),
    kids.map((k) => ({ name: k.nickname, calendarId: idOf(children[k.id]) })),
  );
  if (problem) throw new Error(problem);

  const hh = settings!.household_id;
  const unchanged = (current: string | null, choice: CalendarChoice) => choice.kind === 'existing' && choice.id === current;

  if (!unchanged(settings!.parent_calendar_id, parent)) {
    await removeOurEntries(hh, 'parent');
    await deleteIfOurEmptyCalendar(settings!.parent_calendar_id);
    const cal = parent.kind === 'new' ? await makeCalendar(PARENT_CALENDAR_TITLE, PARENT_COLOR) : await ExpoCalendar.get(parent.id);
    await supabase.from('households').update({ parent_calendar_id: cal.id, parent_calendar_title: cal.title }).eq('id', hh);
  }

  for (const kid of kids) {
    const choice = children[kid.id];
    if (!choice || unchanged(kid.calendar_id, choice)) continue;
    await removeOurEntries(hh, kid.id);
    await deleteIfOurEmptyCalendar(kid.calendar_id);
    const cal = choice.kind === 'new'
      ? await makeCalendar(childCalendarTitle(kid), colorOf(kid))
      : await ExpoCalendar.get(choice.id);
    await supabase.from('family_members').update({ calendar_id: cal.id, calendar_name: cal.title }).eq('id', kid.id);
  }

  return syncCalendars({ force: true });
}

let running: Promise<SyncResult> | null = null;

/** Bring the calendars on this phone up to date. Does nothing unless this is the household's sync phone. */
export function syncCalendars(opts: { force?: boolean } = {}): Promise<SyncResult> {
  // One sync at a time; later callers share the running one.
  running ??= runSync(opts).finally(() => {
    running = null;
  });
  return running;
}

async function runSync({ force }: { force?: boolean }): Promise<SyncResult> {
  const settings = await loadSyncSettings();
  if (!isSyncDevice(settings)) return { created: 0, updated: 0, removed: 0, unchanged: 0, skipped: 'not the sync phone' };
  if (!force && (await getCalendarPermissions()).granted === false) {
    return { created: 0, updated: 0, removed: 0, unchanged: 0, skipped: 'no calendar permission' };
  }
  await ensurePermission();

  const { data: members, error: membersError } = await supabase.from('family_members').select('*').order('nickname');
  if (membersError) throw new Error(membersError.message);
  const children = (members ?? []).filter((m) => m.role === 'child' && m.auth_user_id);
  const names = new Map((members ?? []).map((m) => [m.id, m.nickname]));
  const { targets, needsCalendar } = await resolveTargets(settings!, children);
  if (!targets.length) {
    return { created: 0, updated: 0, removed: 0, unchanged: 0, skipped: 'choose calendars first', needsCalendar };
  }

  const now = new Date();
  const window = syncWindow(now);
  const { data: occ, error: occError } = await supabase.rpc('event_occurrences', {
    p_from: window.from.toISOString(),
    p_to: window.to.toISOString(),
  });
  if (occError) throw new Error(occError.message);
  const eventIds = [...new Set((occ ?? []).map((o) => o.event_id))];
  const { data: em } = eventIds.length
    ? await supabase.from('event_members').select('event_id, member_id').in('event_id', eventIds)
    : { data: [] };
  const occurrences: Occurrence[] = (occ ?? []).map((o) => ({
    ...o,
    member_ids: (em ?? []).filter((x) => x.event_id === o.event_id).map((x) => x.member_id),
  }));

  const { data: links, error: linksError } = await supabase
    .from('calendar_links')
    .select('target, event_id, occurrence_date, calendar_event_id, signature, starts_at')
    .eq('household_id', settings!.household_id);
  if (linksError) throw new Error(linksError.message);

  const desired = desiredEntries(occurrences, targets, settings!.timezone, names);
  // Only diff calendars that are in use; links for an unset calendar are left for later.
  const active = new Set(targets.map((t) => t.key));
  const plan = planSync(desired, (links as Link[]).filter((l) => active.has(l.target)), now);
  const calendars = new Map<string, ExpoCalendar>();
  const calendarFor = async (id: string) => {
    if (!calendars.has(id)) calendars.set(id, await ExpoCalendar.get(id));
    return calendars.get(id)!;
  };

  const saveLink = (d: Desired, calendarEventId: string) =>
    supabase.from('calendar_links').upsert({
      household_id: settings!.household_id,
      target: d.target,
      event_id: d.event_id,
      occurrence_date: d.occurrence_date,
      calendar_event_id: calendarEventId,
      signature: d.signature,
      starts_at: d.starts_at,
      updated_at: new Date().toISOString(),
    });
  const dropLink = (l: Link) =>
    supabase.from('calendar_links').delete().eq('household_id', settings!.household_id)
      .eq('target', l.target).eq('event_id', l.event_id).eq('occurrence_date', l.occurrence_date);

  const create = async (d: Desired) => {
    const event = await (await calendarFor(d.calendarId)).createEvent({
      ...d.details,
      startDate: new Date(d.details.startDate),
      endDate: new Date(d.details.endDate),
    });
    await saveLink(d, event.id);
  };

  for (const d of plan.create) await create(d);

  for (const { link, desired: d } of plan.update) {
    try {
      const event = await ExpoCalendarEvent.get(link.calendar_event_id);
      // location: null clears a location that was removed.
      await event.update({ ...d.details, startDate: new Date(d.details.startDate), endDate: new Date(d.details.endDate) });
      await saveLink(d, link.calendar_event_id);
    } catch {
      await create(d); // deleted by hand in the Calendar app: put it back
    }
  }

  for (const l of plan.remove) {
    try {
      await (await ExpoCalendarEvent.get(l.calendar_event_id)).delete();
    } catch {
      // already gone
    }
    await dropLink(l);
  }
  for (const l of plan.forget) await dropLink(l);

  await supabase.from('households').update({ calendar_synced_at: new Date().toISOString() }).eq('id', settings!.household_id);
  return {
    created: plan.create.length,
    updated: plan.update.length,
    removed: plan.remove.length,
    unchanged: plan.unchanged,
    needsCalendar: needsCalendar.length ? needsCalendar : undefined,
  };
}
