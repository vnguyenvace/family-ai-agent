import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Button, Field } from '@/components/form';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { deleteHomework, deleteTask, updateHomework, updateTask } from '@/lib/edit';
import { requestTimes } from '@/lib/event-request';

export type EditableTodo =
  | { kind: 'task'; id: string; title: string; due_at: string | null; owner_id: string | null }
  | { kind: 'homework'; id: string; subject: string; description: string | null; due_date: string };

const startOfToday = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
};
const offsetOf = (date: Date) => Math.round((new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() - startOfToday().getTime()) / 86_400_000);
const dayAt = (offset: number) => {
  const t = startOfToday();
  return new Date(t.getFullYear(), t.getMonth(), t.getDate() + offset);
};
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function Chip({ label, picked, onPress }: { label: string; picked: boolean; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: picked }}
      onPress={onPress}
      style={[styles.chip, { backgroundColor: picked ? theme.accent : theme.backgroundElement }]}>
      <ThemedText type="small" style={{ color: picked ? theme.onAccent : theme.text }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

/** Change or delete a to-do (name, due day, who) or a homework entry (subject, details, due day). */
export function TodoEdit({
  item,
  assignees = [],
  onClose,
  onSaved,
}: {
  item: EditableTodo;
  /** Parents can hand a to-do to someone else (themself first). */
  assignees?: { id: string; nickname: string; role?: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const isTask = item.kind === 'task';
  const initialOffset = isTask
    ? item.due_at
      ? offsetOf(new Date(item.due_at))
      : null
    : offsetOf(new Date(`${item.due_date}T12:00:00`));
  const [title, setTitle] = useState(isTask ? item.title : item.subject);
  const [details, setDetails] = useState(isTask ? '' : (item.description ?? ''));
  const [due, setDue] = useState<number | null>(initialOffset);
  const [owner, setOwner] = useState(isTask ? item.owner_id : null);
  const [busy, setBusy] = useState(false);
  const { days } = useMemo(() => requestTimes(new Date(), undefined, { dayOffset: initialOffset ?? 0 }), [initialOffset]);

  async function save() {
    if (!title.trim()) return Alert.alert(isTask ? 'What needs doing?' : 'Which subject?');
    setBusy(true);
    try {
      if (isTask) {
        const end = due === null ? null : new Date(dayAt(due).getTime() + (23 * 60 + 59) * 60_000).toISOString();
        await updateTask(item.id, { title: title.trim(), due_at: end, ...(owner ? { owner_id: owner } : {}) });
      } else {
        await updateHomework(item.id, { subject: title.trim(), description: details.trim() || null, due_date: ymd(dayAt(due ?? 0)) });
      }
      onSaved();
    } catch (e) {
      Alert.alert("Couldn't save it", (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function remove() {
    const name = isTask ? item.title : item.subject;
    Alert.alert(`Delete “${name}”?`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await (isTask ? deleteTask(item.id) : deleteHomework(item.id));
            onSaved();
          } catch (e) {
            Alert.alert("Couldn't delete it", (e as Error).message);
          }
        },
      },
    ]);
  }

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <ThemedView style={styles.flex}>
        <View style={styles.head}>
          <ThemedText type="subtitle">{isTask ? 'Change to-do' : 'Change homework'}</ThemedText>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={10}>
            <SymbolView name="xmark.circle.fill" size={28} tintColor="#9CA3AF" />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Field placeholder={isTask ? 'What needs doing' : 'Subject'} autoCapitalize="sentences" value={title} onChangeText={setTitle} />
          {!isTask && (
            <Field placeholder="Details (optional)" autoCapitalize="sentences" value={details} onChangeText={setDetails} />
          )}

          <ThemedText type="smallBold">Due</ThemedText>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {isTask && <Chip label="No date" picked={due === null} onPress={() => setDue(null)} />}
            {days.map((d) => (
              <Chip key={d.offset} label={d.label} picked={due === d.offset} onPress={() => setDue(d.offset)} />
            ))}
          </ScrollView>

          {isTask && assignees.length > 1 && (
            <>
              <ThemedText type="smallBold">For</ThemedText>
              <View style={[styles.row, styles.wrap]}>
                {assignees.map((p, i) => (
                  <Chip
                    key={p.id}
                    label={i === 0 ? 'Me' : p.role === 'helper' ? `${p.nickname} (helper)` : p.nickname}
                    picked={owner === p.id}
                    onPress={() => setOwner(p.id)}
                  />
                ))}
              </View>
            </>
          )}

          <Button title="Save" onPress={save} busy={busy} />
          <Pressable accessibilityRole="button" onPress={remove} style={styles.delete}>
            <ThemedText style={styles.deleteText}>Delete</ThemedText>
          </Pressable>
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
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: { borderRadius: 999, paddingHorizontal: Spacing.three, paddingVertical: 8 },
  delete: { alignItems: 'center', paddingVertical: Spacing.two },
  deleteText: { color: '#B4442E', fontWeight: '600' },
});
