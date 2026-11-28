import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, Spacing } from '@/constants/theme';
import { useSession } from '@/lib/session';
import { supabase, type Tables } from '@/lib/supabase';

type Event = Tables<'events'>;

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
  const [events, setEvents] = useState<Event[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    const now = new Date();
    const weekAhead = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const { data, error } = await supabase
      .from('events')
      .select('*')
      .neq('status', 'rejected')
      .gte('starts_at', now.toISOString())
      .lt('starts_at', weekAhead.toISOString())
      .order('starts_at');
    if (error) console.warn(error.message);
    setEvents(data ?? []);
    setRefreshing(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return (
    <ThemedView style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top']}>
        <FlatList
          contentContainerStyle={styles.list}
          data={events}
          keyExtractor={(e) => e.id}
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
            <ThemedView type="backgroundElement" style={styles.card}>
              <ThemedText type="smallBold">{item.title}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {timeFmt.format(new Date(item.starts_at))}
                {item.location_label ? ` · ${item.location_label}` : ''}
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
    paddingBottom: BottomTabInset + Spacing.four,
  },
  header: { gap: Spacing.one, marginBottom: Spacing.three },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.half },
});
