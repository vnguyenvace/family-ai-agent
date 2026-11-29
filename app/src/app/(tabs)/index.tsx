import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Alert, RefreshControl, SectionList, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/form';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Database } from '@/lib/database.types';
import { syncCalendars } from '@/lib/calendar-sync';
import { groupByDay } from '@/lib/day-groups';
import { colorOf, FAMILY_COLOR } from '@/lib/member-colors';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type Occurrence = Database['public']['Functions']['event_occurrences']['Returns'][number];
type Person = { id: string; nickname: string; color: string | null };
type Row = Occurrence & { people: Person[] };
type PendingEvent = { id: string; title: string; starts_at: string; all_day: boolean; people: Person[] };

const DAYS = 7;
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const deviceTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The next 7 days, one section per day like the iOS Calendar list. RLS decides what each person sees. */
export default function TodayScreen() {
  const theme = useTheme();
  const { member } = useSession();
  const isParent = member?.role === 'parent';
  const [events, setEvents] = useState<Row[]>([]);
  const [waiting, setWaiting] = useState<PendingEvent[]>([]); // events children added, for a parent to OK
  const [refreshing, setRefreshing] = useState(false);
  const [loadedAt, setLoadedAt] = useState(() => new Date());

  const load = useCallback(async () => {
    setRefreshing(true);
    const now = new Date();
    // From the start of today, so earlier events today still show.
    const from = new Date(now);
    from.setHours(0, 0, 0, 0);
    const to = new Date(from.getTime() + DAYS * 24 * 60 * 60 * 1000);
    // Repeats expanded and one-off changes applied, filtered by RLS.
    const { data, error } = await supabase.rpc('event_occurrences', {
      p_from: from.toISOString(),
      p_to: to.toISOString(),
    });
    if (error) console.warn(error.message);
    // Who each event is for, with their colour (RLS: a child only sees themself).
    const ids = [...new Set((data ?? []).map((o) => o.event_id))];
    const [{ data: links }, { data: people }, { data: pending }] = await Promise.all([
      ids.length
        ? supabase.from('event_members').select('event_id, member_id').in('event_id', ids)
        : Promise.resolve({ data: [] as { event_id: string; member_id: string }[] }),
      supabase.from('family_members').select('id, nickname, color'),
      isParent
        ? supabase
            .from('events')
            .select('id, title, starts_at, all_day, event_members(member_id)')
            .eq('status', 'pending')
            .order('starts_at')
        : Promise.resolve({ data: [] }),
    ]);
    const person = (id: string) => (people ?? []).find((p) => p.id === id);
    setWaiting(
      (pending ?? []).map(({ event_members, ...e }) => ({
        ...e,
        people: event_members.map((l) => person(l.member_id)).filter((p): p is Person => !!p),
      })),
    );
    setEvents(
      (data ?? []).map((o) => ({
        ...o,
        people: (links ?? [])
          .filter((l) => l.event_id === o.event_id)
          .map((l) => person(l.member_id))
          .filter((p): p is Person => !!p),
      })),
    );
    setLoadedAt(now);
    setRefreshing(false);
  }, [isParent]);

  async function review(e: PendingEvent, approve: boolean) {
    setWaiting((w) => w.filter((x) => x.id !== e.id));
    const { data, error } = await supabase
      .from('events')
      .update({ status: approve ? 'approved' : 'rejected' })
      .eq('id', e.id)
      .eq('status', 'pending')
      .select('id');
    if (error || !data?.length) Alert.alert("Couldn't update it", error?.message ?? 'It was already answered.');
    if (approve) syncCalendars().catch((err: Error) => console.warn('Calendar sync failed:', err.message));
    load();
  }

  function confirmDecline(e: PendingEvent) {
    Alert.alert(`Decline “${e.title}”?`, 'It is removed from their schedule.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Decline', style: 'destructive', onPress: () => review(e, false) },
    ]);
  }

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const sections = useMemo(() => groupByDay(events, loadedAt, deviceTimeZone, DAYS), [events, loadedAt]);

  return (
    <ThemedView style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top', 'bottom']}>
        <SectionList
          sections={sections}
          keyExtractor={(e) => `${e.event_id}:${e.occurrence_date}`}
          contentContainerStyle={styles.list}
          stickySectionHeadersEnabled
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} />}
          ListHeaderComponent={
            <View style={styles.header}>
              <ThemedText type="subtitle">Hi {member?.nickname}</ThemedText>
              <ThemedText themeColor="textSecondary">Your next 7 days</ThemedText>
              {waiting.length > 0 && (
                <View style={styles.waiting}>
                  <ThemedText type="smallBold">Waiting for your OK</ThemedText>
                  {waiting.map((e) => (
                    <ThemedView key={e.id} type="backgroundElement" style={styles.card}>
                      <ThemedText type="smallBold">{e.title}</ThemedText>
                      <ThemedText type="small" themeColor="textSecondary">
                        {[
                          e.people.map((p) => p.nickname).join(', ') || 'Family',
                          dayFmt.format(new Date(e.starts_at)) +
                            (e.all_day ? '' : `, ${timeFmt.format(new Date(e.starts_at))}`),
                        ].join(' · ')}
                      </ThemedText>
                      <View style={styles.buttons}>
                        <View style={styles.flex}>
                          <Button title="Approve" onPress={() => review(e, true)} />
                        </View>
                        <View style={styles.flex}>
                          <Button variant="secondary" title="Decline" onPress={() => confirmDecline(e)} />
                        </View>
                      </View>
                    </ThemedView>
                  ))}
                </View>
              )}
            </View>
          }
          renderSectionHeader={({ section }) => (
            <ThemedView style={[styles.dayHeader, { borderBottomColor: theme.backgroundSelected }]}>
              <ThemedText type="smallBold" style={section.title === 'Today' ? { color: '#D93025' } : undefined}>
                {section.title}
              </ThemedText>
            </ThemedView>
          )}
          renderSectionFooter={({ section }) =>
            section.data.length ? null : (
              <ThemedText type="small" themeColor="textSecondary" style={styles.empty}>
                No events
              </ThemedText>
            )
          }
          renderItem={({ item }) => {
            const start = new Date(item.starts_at);
            const end = item.ends_at ? new Date(item.ends_at) : null;
            const who = item.people.length ? item.people.map((p) => p.nickname).join(', ') : 'Family';
            const details = [
              who,
              item.location_label,
              item.changed ? 'changed this time' : null,
              item.status === 'pending' ? (isParent ? 'needs your OK (top of this page)' : 'waiting for a parent') : null,
            ].filter(Boolean);
            return (
              <View style={styles.row}>
                <View style={styles.time}>
                  {item.all_day ? (
                    <ThemedText type="small">all-day</ThemedText>
                  ) : (
                    <>
                      <ThemedText type="small">{timeFmt.format(start)}</ThemedText>
                      {end && (
                        <ThemedText type="small" themeColor="textSecondary">
                          {timeFmt.format(end)}
                        </ThemedText>
                      )}
                    </>
                  )}
                </View>
                <View style={styles.bars}>
                  {(item.people.length ? item.people : [null]).map((p, i) => (
                    <View key={p?.id ?? i} style={[styles.bar, { backgroundColor: p ? colorOf(p) : FAMILY_COLOR }]} />
                  ))}
                </View>
                <View style={styles.flex}>
                  <ThemedText type="smallBold" style={item.status === 'pending' ? styles.pending : undefined}>
                    {item.title}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {details.join(' · ')}
                  </ThemedText>
                </View>
              </View>
            );
          }}
        />
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { paddingHorizontal: Spacing.four, paddingBottom: Spacing.four },
  header: { gap: Spacing.one, marginBottom: Spacing.three },
  dayHeader: { paddingTop: Spacing.three, paddingBottom: Spacing.one, borderBottomWidth: StyleSheet.hairlineWidth },
  empty: { paddingVertical: Spacing.two, paddingLeft: 72 },
  row: { flexDirection: 'row', alignItems: 'stretch', gap: Spacing.two, paddingVertical: Spacing.two },
  time: { width: 64, alignItems: 'flex-end' },
  bars: { flexDirection: 'row', gap: 2 },
  bar: { width: 4, borderRadius: 2 },
  pending: { opacity: 0.6 },
  waiting: { gap: Spacing.two, marginTop: Spacing.three },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one, borderWidth: 2, borderColor: '#1A73E8' },
  buttons: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.one },
});
