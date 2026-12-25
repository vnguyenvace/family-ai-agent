import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Helper } from '@/lib/helpers';

/** Family helper tiles: a sideways row (Today) or a two-column grid (Chat). */
export function HelperTiles({
  helpers,
  onPick,
  layout = 'row',
}: {
  helpers: Helper[];
  onPick: (h: Helper) => void;
  layout?: 'row' | 'grid';
}) {
  const theme = useTheme();
  const tiles = helpers.map((h) => (
    <Pressable
      key={h.id}
      accessibilityRole="button"
      accessibilityLabel={`${h.title}: ${h.subtitle}`}
      onPress={() => onPick(h)}
      style={({ pressed }) => [
        styles.tile,
        layout === 'grid' ? styles.gridTile : styles.rowTile,
        { backgroundColor: theme.surface, opacity: pressed ? 0.7 : 1 },
      ]}>
      <View style={[styles.icon, { backgroundColor: theme.accentSoft }]}>
        <Text style={styles.emoji}>{h.emoji}</Text>
      </View>
      <ThemedText type="smallBold" numberOfLines={1}>
        {h.title}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
        {h.subtitle}
      </ThemedText>
    </Pressable>
  ));
  if (layout === 'grid') return <View style={styles.grid}>{tiles}</View>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.row}>
      {tiles}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  bleed: { marginHorizontal: -Spacing.four },
  row: { gap: Spacing.two, paddingHorizontal: Spacing.four, paddingVertical: Spacing.one },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  tile: { borderRadius: 18, padding: Spacing.three, gap: 4 },
  rowTile: { width: 148 },
  gridTile: { width: '48.5%' },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  emoji: { fontSize: 22 },
});
