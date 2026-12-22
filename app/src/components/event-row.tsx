import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { colorOf, FAMILY_COLOR } from '@/lib/member-colors';
import { eventEmoji } from '@/lib/next-up';
import type { Row } from '@/lib/occurrences';

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

/** One event like the iOS Calendar list: time, a colour bar per person, title and details. */
/** `emoji` puts a picture before the title (children's view): ⚽ Football, 🏊 Swimming. */
export function EventRow({
  item,
  pendingLabel,
  emoji,
  onPress,
}: {
  item: Row;
  pendingLabel: string;
  emoji?: boolean;
  /** Tap for details, edit and delete. */
  onPress?: (item: Row) => void;
}) {
  const start = new Date(item.starts_at);
  const end = item.ends_at ? new Date(item.ends_at) : null;
  const who = item.people.length ? item.people.map((p) => p.nickname).join(', ') : 'Family';
  const details = [
    who,
    item.location_label,
    item.changed ? 'changed this time' : null,
    item.status === 'pending' ? pendingLabel : null,
  ].filter(Boolean);
  return (
    <Pressable
      accessibilityRole="button"
      disabled={!onPress}
      onPress={() => onPress?.(item)}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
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
          {emoji ? `${eventEmoji(item)}  ${item.title}` : item.title}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {details.join(' · ')}
        </ThemedText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'stretch', gap: Spacing.two, paddingVertical: Spacing.two },
  time: { width: 64, alignItems: 'flex-end' },
  bars: { flexDirection: 'row', gap: 2 },
  bar: { width: 4, borderRadius: 2 },
  pending: { opacity: 0.6 },
});
