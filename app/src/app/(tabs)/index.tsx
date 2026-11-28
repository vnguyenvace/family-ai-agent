import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { RefreshControl, SectionList, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Database } from '@/lib/database.types';
import { groupByDay } from '@/lib/day-groups';
import { colorOf, FAMILY_COLOR } from '@/lib/member-colors';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type Occurrence = Database['public']['Functions']['event_occurrences']['Returns'][number];
type Person = { id: string; nickname: string; color: string | null };
type Row = Occurrence & { people: Person[] };

const DAYS = 7;
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const deviceTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The next 7 days, one section per day like the iOS Calendar list. RLS decides what each person sees. */
export default function TodayScreen() {
  const theme = useTheme();
  const { member } = useSession();
  const [events, setEvents] = useState<Row[]>([]);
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
    setLoadedAt(now);
    setRefreshing(false);
  }, []);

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
              item.status === 'pending' ? 'awaiting approval' : null,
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
});
