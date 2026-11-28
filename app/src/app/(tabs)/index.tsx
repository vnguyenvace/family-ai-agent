import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { colorOf, FAMILY_COLOR } from '@/lib/member-colors';
import { useSession } from '@/lib/session';
import type { Database } from '@/lib/database.types';
import { supabase } from '@/lib/supabase';

type Occurrence = Database['public']['Functions']['event_occurrences']['Returns'][number];
type Person = { id: string; nickname: string; color: string | null };
type Row = Occurrence & { people: Person[] };

const timeFmt = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
});

/** Upcoming week. RLS decides what each person sees, so this query is the same for parents and kids. */
export default function TodayScreen() {
  const { member } = useSession();
  const [events, setEvents] = useState<Row[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    const now = new Date();
    const weekAhead = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    // Repeats expanded and one-off changes applied, filtered by RLS.
    const { data, error } = await supabase.rpc('event_occurrences', {
      p_from: now.toISOString(),
      p_to: weekAhead.toISOString(),
    });
    if (error) console.warn(error.message);
    // Who each event is for, with their colour (RLS: a child only sees themself).
    const ids = [...new Set((data ?? []).map((o) => o.event_id))];
    const [{ data: links }, { data: people }] = await Promise.all([
      ids.length
        ? supabase.from('event_members').select('event_id, member_id').in('event_id', ids)
        : Promise.resolve({ data: [] as { event_id: string; member_id: string }[] }),
      supabase.from('family_members').select('id, nickname, color'),
    ]);
    setEvents(
      (data ?? []).map((o) => ({
        ...o,
        people: (links ?? [])
          .filter((l) => l.event_id === o.event_id)
          .map((l) => (people ?? []).find((p) => p.id === l.member_id))
          .filter((p): p is Person => !!p),
      })),
    );
    setRefreshing(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return (
    <ThemedView style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top', 'bottom']}>
        <FlatList
          contentContainerStyle={styles.list}
          data={events}
          keyExtractor={(e) => `${e.event_id}:${e.occurrence_date}`}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} />}
          ListHeaderComponent={
            <View style={styles.header}>
              <ThemedText type="subtitle">Hi {member?.nickname}</ThemedText>
              <ThemedText themeColor="textSecondary">Your next 7 days</ThemedText>
            </View>
          }
          ListEmptyComponent={
            <ThemedText themeColor="textSecondary">Nothing scheduled this week.</ThemedText>
          }
          renderItem={({ item }) => (
            <ThemedView
              type="backgroundElement"
              style={[styles.card, { borderLeftColor: item.people.length ? colorOf(item.people[0]) : FAMILY_COLOR }]}>
              <View style={styles.titleRow}>
                <ThemedText type="smallBold" style={styles.flex}>
                  {item.title}
                </ThemedText>
                {item.people.length > 1 && (
                  <View style={styles.dots}>
                    {item.people.map((p) => (
                      <View key={p.id} style={[styles.dot, { backgroundColor: colorOf(p) }]} />
                    ))}
                  </View>
                )}
              </View>
              <ThemedText type="small" themeColor="textSecondary">
                {item.people.length ? `${item.people.map((p) => p.nickname).join(', ')} · ` : 'Family · '}
                {timeFmt.format(new Date(item.starts_at))}
                {item.location_label ? ` · ${item.location_label}` : ''}
                {item.changed ? ' · changed this time' : ''}
                {item.status === 'pending' ? ' · awaiting approval' : ''}
              </ThemedText>
            </ThemedView>
          )}
        />
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: {
    padding: Spacing.four,
    gap: Spacing.two,
    paddingBottom: Spacing.four,
  },
  header: { gap: Spacing.one, marginBottom: Spacing.three },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.half, borderLeftWidth: 5 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  dots: { flexDirection: 'row', gap: 4 },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
