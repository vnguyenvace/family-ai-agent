import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { colorOf } from '@/lib/member-colors';
import type { TodoItem } from '@/lib/todos';

const SHOW = 6;

/** Today's to-dos and homework: tick them off, add one, see how far through the day you are. */
export function TodoChecklist({
  items,
  meId,
  isParent,
  onToggle,
  onAdd,
}: {
  items: TodoItem[];
  meId: string | undefined;
  isParent: boolean;
  onToggle: (item: TodoItem) => void;
  onAdd: (title: string) => Promise<boolean>;
}) {
  const theme = useTheme();
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [all, setAll] = useState(false);
  const done = items.filter((i) => i.done).length;
  const shown = all ? items : items.slice(0, SHOW);

  async function add() {
    const title = draft.trim();
    if (!title) return setAdding(false);
    if (await onAdd(title)) {
      setDraft('');
      setAdding(false);
    }
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <ThemedText type="smallBold" themeColor="textSecondary">
          TO-DO
        </ThemedText>
        {items.length > 0 && (
          <ThemedText type="small" themeColor="textSecondary">
            {done} of {items.length} done
          </ThemedText>
        )}
      </View>
      {items.length > 0 && (
        <View style={[styles.track, { backgroundColor: theme.backgroundSelected }]}>
          <View style={[styles.fill, { backgroundColor: theme.accent, width: `${(done / items.length) * 100}%` }]} />
        </View>
      )}

      <View style={[styles.card, { backgroundColor: theme.surface }]}>
        {shown.map((item, i) => {
          const who = item.who && (isParent ? item.who.id !== meId : false) ? item.who.nickname : null;
          const meta = [who, item.due].filter(Boolean).join(' · ');
          return (
            <Pressable
              key={item.key}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: item.done }}
              accessibilityLabel={`${item.title}${meta ? `, ${meta}` : ''}`}
              onPress={() => onToggle(item)}
              style={({ pressed }) => [
                styles.row,
                i > 0 && { borderTopColor: theme.backgroundSelected, borderTopWidth: StyleSheet.hairlineWidth },
                pressed && { opacity: 0.6 },
              ]}>
              <SymbolView
                name={item.done ? 'checkmark.circle.fill' : 'circle'}
                size={24}
                tintColor={item.done ? theme.accent : theme.textSecondary}
              />
              <View style={styles.flex}>
                <ThemedText numberOfLines={2} style={item.done ? { color: theme.textSecondary } : undefined}>
                  {item.kind === 'homework' ? '📚 ' : ''}
                  {/* only the words are crossed out, not the emoji */}
                  <Text style={item.done ? styles.doneText : undefined}>{item.title}</Text>
                </ThemedText>
                {!!meta && (
                  <View style={styles.metaRow}>
                    {who && item.who && <View style={[styles.dot, { backgroundColor: colorOf(item.who) }]} />}
                    <ThemedText type="small" style={{ color: item.overdue ? theme.today : theme.textSecondary }}>
                      {meta}
                    </ThemedText>
                  </View>
                )}
              </View>
            </Pressable>
          );
        })}

        {items.length > SHOW && (
          <Pressable accessibilityRole="button" onPress={() => setAll((a) => !a)} style={styles.more}>
            <ThemedText type="smallBold" style={{ color: theme.accent }}>
              {all ? 'Show less' : `Show all ${items.length}`}
            </ThemedText>
          </Pressable>
        )}

        {adding ? (
          <View style={[styles.row, items.length > 0 && { borderTopColor: theme.backgroundSelected, borderTopWidth: StyleSheet.hairlineWidth }]}>
            <SymbolView name="circle" size={24} tintColor={theme.textSecondary} />
            <TextInput
              autoFocus
              value={draft}
              onChangeText={setDraft}
              onSubmitEditing={add}
              onBlur={add}
              returnKeyType="done"
              placeholder="What needs doing today?"
              placeholderTextColor={theme.textSecondary}
              style={[styles.input, { color: theme.text }]}
            />
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={() => setAdding(true)}
            style={[styles.row, items.length > 0 && { borderTopColor: theme.backgroundSelected, borderTopWidth: StyleSheet.hairlineWidth }]}>
            <SymbolView name="plus.circle.fill" size={24} tintColor={theme.accent} />
            <ThemedText style={{ color: theme.accent }}>Add a to-do</ThemedText>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { gap: Spacing.two },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2 },
  card: { borderRadius: 20, paddingHorizontal: Spacing.three },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, paddingVertical: Spacing.three },
  doneText: { textDecorationLine: 'line-through' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  more: { paddingVertical: Spacing.two, alignItems: 'center' },
  input: { flex: 1, fontSize: 16, paddingVertical: 0 },
});
