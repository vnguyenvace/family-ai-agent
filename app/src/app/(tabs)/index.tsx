import { FunctionsHttpError } from '@supabase/supabase-js';
import { Link, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Alert, Pressable, RefreshControl, SectionList, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EventRow } from '@/components/event-row';
import { NextUpCard } from '@/components/next-up-card';
import { Button } from '@/components/form';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Readable, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { syncCalendars } from '@/lib/calendar-sync';
import { groupByDay } from '@/lib/day-groups';
import { loadOccurrences, type Person, type Row } from '@/lib/occurrences';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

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
    const [{ rows, people }, { data: pending }] = await Promise.all([
      loadOccurrences(from, to),
      isParent
        ? supabase
            .from('events')
            .select('id, title, starts_at, all_day, event_members(member_id)')
            .eq('status', 'pending')
            .order('starts_at')
        : Promise.resolve({ data: [] }),
    ]);
    const person = (id: string) => people.find((p) => p.id === id);
    setWaiting(
      (pending ?? []).map(({ event_members, ...e }) => ({
        ...e,
        people: event_members.map((l) => person(l.member_id)).filter((p): p is Person => !!p),
      })),
    );
    setEvents(rows);
    setLoadedAt(now);
    setRefreshing(false);
  }, [isParent]);

  async function review(e: PendingEvent, approve: boolean) {
    setWaiting((w) => w.filter((x) => x.id !== e.id));
    // On the server, so the child gets a push with the answer.
    const { error } = await supabase.functions.invoke('review-event', {
      body: { event_id: e.id, decision: approve ? 'approve' : 'decline' },
    });
    if (error) {
      const body = error instanceof FunctionsHttpError ? await error.context.json().catch(() => null) : null;
      Alert.alert("Couldn't update it", body?.error ?? 'Check your connection and try again.');
    }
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
          contentContainerStyle={[styles.list, Readable]}
          stickySectionHeadersEnabled
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} />}
          ListHeaderComponent={
            <View style={styles.header}>
              <ThemedText type="subtitle">Hi {member?.nickname}</ThemedText>
              <View style={styles.subhead}>
                <ThemedText themeColor="textSecondary">Your next 7 days</ThemedText>
                <Link href="/calendar" asChild>
                  <Pressable accessibilityRole="button" hitSlop={8}>
                    <ThemedText style={styles.link}>Full calendar</ThemedText>
                  </Pressable>
                </Link>
              </View>
              {!isParent && <NextUpCard events={events} />}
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
          renderItem={({ item }) => (
            <EventRow
              item={item}
              pendingLabel={isParent ? 'needs your OK (top of this page)' : 'waiting for a parent'}
              emoji={!isParent}
            />
          )}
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
  subhead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  link: { color: '#1A73E8', fontWeight: '600' },
  waiting: { gap: Spacing.two, marginTop: Spacing.three },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one, borderWidth: 2, borderColor: '#1A73E8' },
  buttons: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.one },
});
