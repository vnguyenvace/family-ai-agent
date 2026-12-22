import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const dateFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

/** The top of Today: a greeting, what the day holds, and a button to plan it with the assistant. */
export function MorningCard({
  name,
  now,
  summary,
  onPlan,
}: {
  name: string | undefined;
  now: Date;
  summary: string;
  /** Omitted for helpers, who don't use the assistant. */
  onPlan?: (evening: boolean) => void;
}) {
  const theme = useTheme();
  const hour = now.getHours();
  const evening = hour >= 18;
  const [emoji, greeting] = hour < 12 ? ['☀️', 'Good morning'] : evening ? ['🌙', 'Good evening'] : ['🌤️', 'Good afternoon'];
  return (
    <View style={[styles.card, { backgroundColor: theme.accentSoft }]}>
      <View style={styles.row}>
        <View style={styles.flex}>
          <ThemedText type="subtitle" numberOfLines={1} adjustsFontSizeToFit>
            {greeting}
            {name ? `, ${name}` : ''}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {dateFmt.format(now)}
          </ThemedText>
        </View>
        <Text style={styles.emoji}>{emoji}</Text>
      </View>
      <ThemedText style={styles.summary}>{summary}</ThemedText>
      {onPlan && (
      <Pressable
        accessibilityRole="button"
        onPress={() => onPlan(evening)}
        style={({ pressed }) => [styles.button, { backgroundColor: theme.surface, opacity: pressed ? 0.7 : 1 }]}>
        <ThemedText type="smallBold" style={{ color: theme.accent }}>
          ✨ {evening ? 'Plan tomorrow' : 'Plan my day'}
        </ThemedText>
      </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { borderRadius: 24, padding: Spacing.four, gap: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  emoji: { fontSize: 40, lineHeight: 48 },
  summary: { fontSize: 16, lineHeight: 22 },
  button: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, marginTop: Spacing.one },
});
