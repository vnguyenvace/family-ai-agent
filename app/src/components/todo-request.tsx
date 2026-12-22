import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Button, Field } from '@/components/form';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { requestTimes } from '@/lib/event-request';
import type { TodoTemplate } from '@/lib/templates';

/** A helper asks to add a to-do from a template: edit the name, pick when, send to a parent. */
export function TodoRequest({
  template,
  onClose,
  onSend,
}: {
  template: TodoTemplate;
  onClose: () => void;
  onSend: (title: string, dueAt: string | null) => Promise<boolean>;
}) {
  const theme = useTheme();
  const [title, setTitle] = useState(template.title);
  const [due, setDue] = useState<number | null>(0); // today
  const [busy, setBusy] = useState(false);
  const { days } = useMemo(() => requestTimes(new Date()), []);

  async function send() {
    if (!title.trim()) return Alert.alert('What needs doing?');
    setBusy(true);
    let dueAt: string | null = null;
    if (due !== null) {
      const d = new Date();
      dueAt = new Date(d.getFullYear(), d.getMonth(), d.getDate() + due, 23, 59).toISOString();
    }
    await onSend(title.trim(), dueAt);
    setBusy(false);
  }

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <ThemedView style={styles.flex}>
        <View style={styles.head}>
          <ThemedText type="subtitle">
            {template.emoji} Ask to add a to-do
          </ThemedText>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={10}>
            <SymbolView name="xmark.circle.fill" size={28} tintColor="#9CA3AF" />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <ThemedText type="small" themeColor="textSecondary">
            Change it if you like. A parent approves it before it goes on your list.
          </ThemedText>
          <Field placeholder="What needs doing" autoCapitalize="sentences" value={title} onChangeText={setTitle} />
          <ThemedText type="smallBold">When</ThemedText>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {[{ offset: null as number | null, label: 'No date' }, ...days].map((d) => {
              const picked = due === d.offset;
              return (
                <Pressable
                  key={d.label}
                  accessibilityRole="button"
                  accessibilityState={{ selected: picked }}
                  onPress={() => setDue(d.offset)}
                  style={[styles.chip, { backgroundColor: picked ? theme.accent : theme.backgroundElement }]}>
                  <ThemedText type="small" style={{ color: picked ? theme.onAccent : theme.text }}>
                    {d.label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </ScrollView>
          <Button title="Send to parents" onPress={send} busy={busy} />
        </ScrollView>
      </ThemedView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: Spacing.four, paddingBottom: Spacing.two },
  body: { paddingHorizontal: Spacing.four, paddingBottom: Spacing.five, gap: Spacing.three },
  row: { gap: Spacing.two },
  chip: { borderRadius: 999, paddingHorizontal: Spacing.three, paddingVertical: 8 },
});
