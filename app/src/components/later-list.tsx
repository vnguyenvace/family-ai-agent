import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { colorOf, FAMILY_COLOR } from '@/lib/member-colors';
import type { Row } from '@/lib/occurrences';

const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

/** The next few events after this week, so nothing further ahead is a surprise. */
export function LaterList({ events, onPress }: { events: Row[]; onPress?: (e: Row) => void }) {
  const theme = useTheme();
  if (!events.length) return null;
  return (
    <View style={styles.wrap}>
      <ThemedText type="smallBold" themeColor="textSecondary">
        LATER
      </ThemedText>
      <View style={[styles.card, { backgroundColor: theme.surface }]}>
        {events.map((e, i) => {
          const start = new Date(e.starts_at);
          const who = e.people.length ? e.people.map((p) => p.nickname).join(', ') : 'Family';
          const color = e.people.length ? colorOf(e.people[0]) : FAMILY_COLOR;
          return (
            <Pressable
              key={`${e.event_id}:${e.occurrence_date}`}
              accessibilityRole="button"
              disabled={!onPress}
              onPress={() => onPress?.(e)}
              style={({ pressed }) => [
                styles.row,
                i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.backgroundSelected },
                pressed && { opacity: 0.6 },
              ]}>
              <View style={styles.date}>
                <ThemedText type="smallBold">{dayFmt.format(start)}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {e.all_day ? 'all day' : timeFmt.format(start)}
                </ThemedText>
              </View>
              <View style={[styles.bar, { backgroundColor: color }]} />
              <View style={styles.flex}>
                <ThemedText type="smallBold" numberOfLines={1}>
                  {e.title}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                  {[who, e.location_label].filter(Boolean).join(' · ')}
                </ThemedText>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { gap: Spacing.two, marginTop: Spacing.four },
  card: { borderRadius: 18, paddingHorizontal: Spacing.three },
  row: { flexDirection: 'row', alignItems: 'stretch', gap: Spacing.two, paddingVertical: Spacing.three },
  date: { width: 92 },
  bar: { width: 4, borderRadius: 2 },
});
