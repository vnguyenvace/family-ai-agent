import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** The start of a tutor chat: a welcome, snap or speak, and questions from real homework. */
export function TutorWelcome({
  name,
  isParent,
  suggestions,
  onAsk,
  onSnap,
  onSpeak,
}: {
  name: string | undefined;
  isParent: boolean;
  suggestions: string[];
  onAsk: (q: string) => void;
  onSnap: () => void;
  onSpeak: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.wrap}>
      <View style={[styles.hero, { backgroundColor: theme.accentSoft }]}>
        <Text style={styles.emoji}>{isParent ? '🎓' : '📚'}</Text>
        <ThemedText type="subtitle" style={styles.center}>
          {isParent ? 'What are they learning?' : `Hi${name ? ` ${name}` : ''}! 👋`}
        </ThemedText>
        <ThemedText themeColor="textSecondary" style={styles.center}>
          {isParent
            ? "Ask about a topic and I'll explain it, with a simple way to say it and something to try together."
            : "What are we learning today? Ask a question or snap your worksheet, and we'll work it out step by step."}
        </ThemedText>
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            onPress={onSnap}
            style={({ pressed }) => [styles.action, { backgroundColor: theme.surface, opacity: pressed ? 0.7 : 1 }]}>
            <SymbolView name="camera.fill" size={18} tintColor={theme.accent} />
            <ThemedText type="smallBold" numberOfLines={1} adjustsFontSizeToFit style={{ color: theme.accent }}>
              {isParent ? 'Snap homework' : 'Snap a worksheet'}
            </ThemedText>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={onSpeak}
            style={({ pressed }) => [styles.action, { backgroundColor: theme.surface, opacity: pressed ? 0.7 : 1 }]}>
            <SymbolView name="mic.fill" size={18} tintColor={theme.accent} />
            <ThemedText type="smallBold" numberOfLines={1} adjustsFontSizeToFit style={{ color: theme.accent }}>
              Ask out loud
            </ThemedText>
          </Pressable>
        </View>
      </View>

      {suggestions.length > 0 && (
        <View style={styles.list}>
          <ThemedText type="smallBold" themeColor="textSecondary">
            TRY THESE
          </ThemedText>
          <View style={[styles.card, { backgroundColor: theme.surface }]}>
            {suggestions.map((q, i) => (
              <Pressable
                key={q}
                accessibilityRole="button"
                onPress={() => onAsk(q)}
                style={({ pressed }) => [
                  styles.row,
                  i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.backgroundSelected },
                  pressed && { opacity: 0.6 },
                ]}>
                <ThemedText style={styles.flex}>{q}</ThemedText>
                <SymbolView name="chevron.right" size={14} tintColor={theme.textSecondary} />
              </Pressable>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { gap: Spacing.three },
  hero: { borderRadius: 24, padding: Spacing.three, gap: Spacing.one, alignItems: 'center' },
  emoji: { fontSize: 34, lineHeight: 40 },
  center: { textAlign: 'center' },
  actions: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.two, alignSelf: 'stretch' },
  action: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: Spacing.two,
    paddingVertical: 10,
  },
  list: { gap: Spacing.two },
  card: { borderRadius: 18, paddingHorizontal: Spacing.three },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.three },
});
