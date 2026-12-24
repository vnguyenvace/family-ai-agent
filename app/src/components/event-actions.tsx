import { useState } from 'react';
import { Alert } from 'react-native';

import { EventForm, type EventChoices } from '@/components/event-request';
import { deleteEvent, updateEvent } from '@/lib/edit';
import { choicesFor, requestWhen } from '@/lib/event-request';
import type { Row } from '@/lib/occurrences';
import { supabase } from '@/lib/supabase';

const whenFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const dateFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
/** "Mon 28 Dec": an all-day event's own date (worked out at home), else the day it starts here. */
const dayLabel = (e: Row) =>
  e.all_day && e.occurrence_date ? dateFmt.format(new Date(`${e.occurrence_date}T12:00:00Z`)) : dayFmt.format(new Date(e.starts_at));

type Editing = { event: Row; scope: 'one' | 'all' };

/**
 * Tapping an event: its details with Edit / Delete for parents (repeating events ask
 * "this one or every time?"), or Withdraw for someone's own request that is still waiting.
 * Returns `open(event)` and the edit form to render.
 */
export function useEventActions({
  isParent,
  members,
  onChanged,
}: {
  isParent: boolean;
  members: { id: string; nickname: string; role?: string }[];
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<Editing | null>(null);

  const run = async (work: () => Promise<void>) => {
    try {
      await work();
      onChanged();
    } catch (e) {
      Alert.alert("Couldn't change it", (e as Error).message);
    }
  };

  function confirmDelete(e: Row) {
    if (e.recurring) {
      Alert.alert(`Delete “${e.title}”?`, 'This repeats. Delete just this one, or every time?', [
        { text: `Only ${dayLabel(e)}`, onPress: () => run(() => deleteEvent(e.event_id, e.occurrence_date)) },
        { text: 'Every time', style: 'destructive', onPress: () => run(() => deleteEvent(e.event_id)) },
        { text: 'Cancel', style: 'cancel' },
      ]);
    } else {
      Alert.alert(`Delete “${e.title}”?`, 'It is removed for everyone.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => run(() => deleteEvent(e.event_id)) },
      ]);
    }
  }

  function startEdit(e: Row) {
    if (!e.recurring) return setEditing({ event: e, scope: 'all' });
    Alert.alert(`Change “${e.title}”`, 'This repeats. Change just this one, or every time?', [
      { text: `Only ${dayLabel(e)}`, onPress: () => setEditing({ event: e, scope: 'one' }) },
      { text: 'Every time', onPress: () => setEditing({ event: e, scope: 'all' }) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  async function open(e: Row) {
    const who = e.people.length ? e.people.map((p) => p.nickname).join(', ') : 'Whole family';
    const details = [
      e.all_day ? `${dayLabel(e)}, all day` : whenFmt.format(new Date(e.starts_at)),
      who,
      e.location_label,
      e.recurring ? 'Repeats' : null,
      e.status === 'pending' ? 'Waiting for a parent' : null,
    ]
      .filter(Boolean)
      .join('\n');

    if (isParent) {
      Alert.alert(e.title, details, [
        { text: 'Edit', onPress: () => startEdit(e) },
        { text: 'Delete', style: 'destructive', onPress: () => confirmDelete(e) },
        { text: 'Close', style: 'cancel' },
      ]);
      return;
    }
    // Children and helpers: their own request can be withdrawn while it is still waiting.
    if (e.status === 'pending') {
      const { data: me } = await supabase.auth.getUser();
      const { data: ev } = await supabase
        .from('events')
        .select('created_by, family_members!events_created_by_fkey(auth_user_id)')
        .eq('id', e.event_id)
        .maybeSingle();
      const mine = (ev?.family_members as { auth_user_id: string | null } | null)?.auth_user_id === me.user?.id;
      if (mine) {
        Alert.alert(e.title, details, [
          {
            text: 'Withdraw request',
            style: 'destructive',
            onPress: () => run(() => deleteEvent(e.event_id)),
          },
          { text: 'Close', style: 'cancel' },
        ]);
        return;
      }
    }
    Alert.alert(e.title, details);
  }

  async function save(c: EventChoices) {
    if (!editing) return false;
    const { event: e, scope } = editing;
    try {
      let times: { starts_at?: string; ends_at?: string } = {};
      if (!e.all_day) {
        if (scope === 'all' && e.recurring) {
          // Every time: keep the series' first date (its weekday), change the time and length.
          const { data: series } = await supabase.from('events').select('starts_at').eq('id', e.event_id).single();
          const first = new Date(series!.starts_at);
          const start = new Date(first.getFullYear(), first.getMonth(), first.getDate(), 0, c.minutes);
          times = { starts_at: start.toISOString(), ends_at: new Date(start.getTime() + c.length * 60_000).toISOString() };
        } else {
          times = requestWhen(new Date(), c.dayOffset, c.minutes, c.length);
        }
      }
      await updateEvent(
        e.event_id,
        {
          title: c.title,
          location: c.location || null,
          ...times,
          // Who it's for belongs to the whole event, not one date.
          memberIds: scope === 'all' ? c.memberIds : undefined,
        },
        scope === 'one' ? e.occurrence_date : undefined,
      );
      setEditing(null);
      onChanged();
      return true;
    } catch (err) {
      Alert.alert("Couldn't save it", (err as Error).message);
      return false;
    }
  }

  const form = editing ? (
    <EventForm
      key={`${editing.event.event_id}:${editing.event.occurrence_date}:${editing.scope}`}
      visible
      heading={editing.scope === 'one' ? 'Change this one' : 'Change event'}
      note={
        editing.event.all_day
          ? 'An all-day event: change its name, place or who it is for here.'
          : editing.scope === 'all' && editing.event.recurring
            ? 'Changes every time it repeats. Its day of the week stays the same.'
            : undefined
      }
      submitLabel="Save"
      initial={{
        title: editing.event.title,
        location: editing.event.location_label ?? '',
        ...choicesFor(new Date(), editing.event.starts_at, editing.event.ends_at),
        memberIds: editing.event.people.map((p) => p.id),
      }}
      showDay={!(editing.scope === 'all' && editing.event.recurring) && !editing.event.all_day}
      showTime={!editing.event.all_day}
      members={editing.scope === 'all' ? members : undefined}
      onClose={() => setEditing(null)}
      onSubmit={save}
    />
  ) : null;

  return { open, form };
}
