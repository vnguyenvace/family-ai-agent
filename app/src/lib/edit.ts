// Changing and removing events, to-dos and homework from the app (the same changes the
// assistant makes). The database decides who may change what; errors come back as messages.
import { syncCalendars } from '@/lib/calendar-sync';
import { supabase } from '@/lib/supabase';

const fail = (error: { message: string } | null, rows?: unknown[] | null) => {
  if (error) throw new Error(error.message);
  if (rows && !rows.length) throw new Error("It's gone, or you can't change it.");
};
/** Put changes on the family calendars straight away (does nothing unless this is the syncing phone). */
const resync = () => syncCalendars().catch((e: Error) => console.warn('Calendar sync failed:', e.message));

export type EventChange = {
  title: string;
  location: string | null;
  starts_at?: string;
  ends_at?: string | null;
  memberIds?: string[];
};

/**
 * Change an event. With `occurrenceDate` only that one time of a repeating event
 * changes; otherwise the whole event (every time it repeats).
 */
export async function updateEvent(eventId: string, change: EventChange, occurrenceDate?: string) {
  if (occurrenceDate) {
    const { data: existing } = await supabase
      .from('event_overrides')
      .select('*')
      .eq('event_id', eventId)
      .eq('occurrence_date', occurrenceDate)
      .maybeSingle();
    const { error } = await supabase.from('event_overrides').upsert({
      event_id: eventId,
      occurrence_date: occurrenceDate,
      cancelled: false,
      title: change.title,
      location_label: change.location,
      starts_at: change.starts_at ?? existing?.starts_at ?? null,
      ends_at: change.starts_at ? (change.ends_at ?? null) : (existing?.ends_at ?? null),
    });
    fail(error);
  } else {
    const fields = {
      title: change.title,
      location_label: change.location,
      ...(change.starts_at ? { starts_at: change.starts_at, ends_at: change.ends_at ?? null } : {}),
    };
    const { data, error } = await supabase.from('events').update(fields).eq('id', eventId).select('id');
    fail(error, data);
  }
  if (change.memberIds) {
    const { error: delError } = await supabase.from('event_members').delete().eq('event_id', eventId);
    fail(delError);
    if (change.memberIds.length) {
      const { error } = await supabase
        .from('event_members')
        .insert(change.memberIds.map((member_id) => ({ event_id: eventId, member_id })));
      fail(error);
    }
  }
  resync();
}

/** Delete an event, or with `occurrenceDate` only that one time of a repeating event. */
export async function deleteEvent(eventId: string, occurrenceDate?: string) {
  if (occurrenceDate) {
    const { error } = await supabase
      .from('event_overrides')
      .upsert({ event_id: eventId, occurrence_date: occurrenceDate, cancelled: true });
    fail(error);
  } else {
    const { data, error } = await supabase.from('events').delete().eq('id', eventId).select('id');
    fail(error, data);
  }
  resync();
}

export async function updateTask(id: string, change: { title: string; due_at: string | null; owner_id?: string }) {
  const { data, error } = await supabase.from('tasks').update(change).eq('id', id).select('id');
  fail(error, data);
}

export async function deleteTask(id: string) {
  const { data, error } = await supabase.from('tasks').delete().eq('id', id).select('id');
  fail(error, data);
}

export async function updateHomework(id: string, change: { subject: string; description: string | null; due_date: string }) {
  const { data, error } = await supabase.from('homework').update(change).eq('id', id).select('id');
  fail(error, data);
}

export async function deleteHomework(id: string) {
  const { data, error } = await supabase.from('homework').delete().eq('id', id).select('id');
  fail(error, data);
}
