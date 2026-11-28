import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { ProposedAction } from '@/lib/chat';

const STATUS: Record<Exclude<ProposedAction['status'], 'pending'>, { label: string; symbol: 'checkmark.circle.fill' | 'xmark.circle' | 'exclamationmark.triangle.fill'; color: string }> = {
  confirmed: { label: 'Done', symbol: 'checkmark.circle.fill', color: '#1E8E3E' },
  cancelled: { label: 'Cancelled', symbol: 'xmark.circle', color: '#80868B' },
  failed: { label: "Couldn't do this", symbol: 'exclamationmark.triangle.fill', color: '#D93025' },
};

/** A change the agent proposed. Nothing happens until Confirm is tapped. */
export function ActionCard({
  action,
  busy,
  onDecide,
}: {
  action: ProposedAction;
  busy: boolean;
  onDecide: (decision: 'confirm' | 'cancel') => void;
}) {
  const theme = useTheme();
  const done = action.status !== 'pending' ? STATUS[action.status] : null;

  return (
    <View style={[styles.card, { borderColor: theme.backgroundSelected, backgroundColor: theme.background }]}>
      <ThemedText type="small" style={done?.label === 'Cancelled' ? styles.struck : undefined}>
        {action.summary}
      </ThemedText>
      {done ? (
        <View style={styles.status}>
          <SymbolView name={done.symbol} size={16} tintColor={done.color} />
          <ThemedText type="small" style={{ color: done.color }}>
            {done.label}
            {action.error ? ` – ${action.error}` : ''}
          </ThemedText>
        </View>
      ) : busy ? (
        <ActivityIndicator style={styles.status} />
      ) : (
        <View style={styles.buttons}>
          <Pressable
            accessibilityRole="button"
            onPress={() => onDecide('confirm')}
            style={({ pressed }) => [styles.button, { backgroundColor: theme.text, opacity: pressed ? 0.6 : 1 }]}>
            <ThemedText type="smallBold" style={{ color: theme.background }}>
              Confirm
            </ThemedText>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => onDecide('cancel')}
            style={({ pressed }) => [styles.button, { backgroundColor: theme.backgroundElement, opacity: pressed ? 0.6 : 1 }]}>
            <ThemedText type="smallBold">Cancel</ThemedText>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, padding: Spacing.three, gap: Spacing.two },
  buttons: { flexDirection: 'row', gap: Spacing.two },
  button: { flex: 1, alignItems: 'center', paddingVertical: Spacing.two, borderRadius: 10 },
  status: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  struck: { textDecorationLine: 'line-through', opacity: 0.6 },
});
