import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, SectionList, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { type Conversation, deleteConversation, listConversations } from '@/lib/chat';

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** Past conversations, grouped Today / Yesterday / Earlier, with the daily summaries pinned on top. */
export function ConversationHistory({
  visible,
  currentId,
  onClose,
  onOpen,
  onNew,
  onDeleted,
}: {
  visible: boolean;
  currentId: string | null;
  onClose: () => void;
  onOpen: (c: Conversation) => void;
  onNew: () => void;
  onDeleted: (id: string) => void;
}) {
  const theme = useTheme();
  const [items, setItems] = useState<Conversation[] | null>(null);

  useEffect(() => {
    if (!visible) return;
    let live = true;
    listConversations()
      .then((c) => live && setItems(c))
      .catch((e: Error) => {
        if (live) setItems([]);
        Alert.alert("Couldn't load your chats", e.message);
      });
    return () => {
      live = false;
    };
  }, [visible]);

  const now = new Date();
  const yesterday = new Date(now.getTime() - 864e5);
  const groups: { title: string; data: Conversation[] }[] = [
    { title: 'Pinned', data: [] },
    { title: 'Today', data: [] },
    { title: 'Yesterday', data: [] },
    { title: 'Earlier', data: [] },
  ];
  for (const c of items ?? []) {
    const d = new Date(c.updated_at);
    const g = c.kind === 'summaries' ? 0 : dayKey(d) === dayKey(now) ? 1 : dayKey(d) === dayKey(yesterday) ? 2 : 3;
    groups[g].data.push(c);
  }
  const sections = groups.filter((g) => g.data.length);

  function confirmDelete(c: Conversation) {
    Alert.alert(`Delete “${c.title}”?`, 'The messages in this chat are deleted. Events and to-dos it added stay.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteConversation(c.id);
            setItems((list) => (list ?? []).filter((x) => x.id !== c.id));
            onDeleted(c.id);
          } catch (e) {
            Alert.alert("Couldn't delete it", (e as Error).message);
          }
        },
      },
    ]);
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <ThemedView style={styles.flex}>
        <View style={styles.head}>
          <ThemedText type="subtitle">Chats</ThemedText>
          <View style={styles.headButtons}>
            <Pressable accessibilityRole="button" onPress={onNew} hitSlop={8} style={[styles.newButton, { backgroundColor: theme.accent }]}>
              <SymbolView name="square.and.pencil" size={16} tintColor={theme.onAccent} />
              <ThemedText type="smallBold" style={{ color: theme.onAccent }}>
                New chat
              </ThemedText>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={10}>
              <SymbolView name="xmark.circle.fill" size={28} tintColor={theme.textSecondary} />
            </Pressable>
          </View>
        </View>
        {items === null ? (
          <ActivityIndicator style={styles.flex} />
        ) : (
          <SectionList
            sections={sections}
            keyExtractor={(c) => c.id}
            contentContainerStyle={styles.list}
            stickySectionHeadersEnabled={false}
            renderSectionHeader={({ section }) => (
              <ThemedText type="smallBold" themeColor="textSecondary" style={styles.section}>
                {section.title.toUpperCase()}
              </ThemedText>
            )}
            ListEmptyComponent={
              <ThemedText themeColor="textSecondary" style={styles.empty}>
                No chats yet. Ask nBOT anything to start one.
              </ThemedText>
            }
            renderItem={({ item }) => {
              const d = new Date(item.updated_at);
              const current = item.id === currentId;
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityHint="Long-press to delete"
                  onPress={() => onOpen(item)}
                  onLongPress={() => confirmDelete(item)}
                  style={({ pressed }) => [
                    styles.row,
                    { backgroundColor: theme.surface, borderColor: current ? theme.accent : 'transparent', opacity: pressed ? 0.7 : 1 },
                  ]}>
                  <View style={[styles.icon, { backgroundColor: theme.accentSoft }]}>
                    <ThemedText>{item.kind === 'summaries' ? '📰' : item.kind === 'tutor' ? '📚' : '💬'}</ThemedText>
                  </View>
                  <View style={styles.flex}>
                    <ThemedText type="smallBold" numberOfLines={1}>
                      {item.title}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {dayKey(d) === dayKey(now) ? timeFmt.format(d) : dateFmt.format(d)}
                    </ThemedText>
                  </View>
                  <SymbolView name="chevron.right" size={14} tintColor={theme.textSecondary} />
                </Pressable>
              );
            }}
            ListFooterComponent={
              (items?.length ?? 0) > 0 ? (
                <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
                  Long-press a chat to delete it.
                </ThemedText>
              ) : undefined
            }
          />
        )}
      </ThemedView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: Spacing.four, paddingBottom: Spacing.two },
  headButtons: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  newButton: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: Spacing.three, paddingVertical: 8 },
  list: { paddingHorizontal: Spacing.four, paddingBottom: Spacing.five, gap: Spacing.two },
  section: { marginTop: Spacing.three, marginBottom: Spacing.one },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, padding: Spacing.three, borderRadius: 16, borderWidth: 1.5 },
  icon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  empty: { textAlign: 'center', marginTop: Spacing.five },
  hint: { textAlign: 'center', marginTop: Spacing.three },
});
