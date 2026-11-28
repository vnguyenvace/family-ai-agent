import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SymbolView } from 'expo-symbols';

import { ActionCard } from '@/components/action-card';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useDictation } from '@/hooks/use-dictation';
import { useTheme } from '@/hooks/use-theme';
import { syncCalendars } from '@/lib/calendar-sync';
import { type ChatMessage, decideAction, loadChat, sendChat } from '@/lib/chat';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export default function ChatScreen() {
  const theme = useTheme();
  const { member } = useSession();
  const [messages, setMessages] = useState<ChatMessage[]>([]); // newest first
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<string | null>(null); // action id
  const [names, setNames] = useState<string[]>([]);

  // Speech to text: fills the box as you talk; you still tap send.
  const dictation = useDictation({ setText: setDraft, hints: names });

  useEffect(() => {
    // Family nicknames help the recognizer spell unusual names.
    supabase.from('family_members').select('nickname').then(({ data }) => setNames((data ?? []).map((m) => m.nickname)));
  }, []);

  useEffect(() => {
    loadChat()
      .then(setMessages)
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  async function send() {
    if (dictation.listening) dictation.stop();
    const text = draft.trim();
    if (!text || sending) return;
    const optimistic: ChatMessage = {
      id: `local-${Date.now()}`,
      role: 'user',
      text,
      created_at: new Date().toISOString(),
      pending: true,
      actions: [],
    };
    setMessages((m) => [optimistic, ...m]);
    setDraft('');
    setSending(true);
    setError(null);
    try {
      const reply = await sendChat(text);
      setMessages((m) => [reply, ...m.map((x) => (x.id === optimistic.id ? { ...x, pending: false } : x))]);
    } catch (e) {
      setError((e as Error).message);
      setMessages((m) => m.filter((x) => x.id !== optimistic.id));
      setDraft(text); // let them retry without retyping
    } finally {
      setSending(false);
    }
  }

  async function decide(actionId: string, decision: 'confirm' | 'cancel') {
    setDeciding(actionId);
    setError(null);
    try {
      const { action, note } = await decideAction(actionId, decision);
      setMessages((m) => {
        const updated = m.map((msg) => ({
          ...msg,
          actions: msg.actions.map((a) => (a.id === action.id ? action : a)),
        }));
        return note ? [note, ...updated] : updated;
      });
      // Put a confirmed change on the calendars straight away (no-op unless this is the sync phone).
      if (action.status === 'confirmed' && member?.role === 'parent') {
        syncCalendars().catch((e: Error) => console.warn('Calendar sync failed:', e.message));
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDeciding(null);
    }
  }

  const suggestions =
    member?.role === 'child'
      ? ['What have I got tomorrow?', 'Help me with my homework']
      : ["What's on today?", 'Any clashes this week?'];

  return (
    <ThemedView style={styles.flex}>
      {/* Bottom edge: inside native tabs this includes the floating tab bar. */}
      <SafeAreaView style={styles.flex} edges={['top', 'bottom']}>
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {loading ? (
            <ActivityIndicator style={styles.flex} />
          ) : (
            <FlatList
              inverted
              data={messages}
              keyExtractor={(m) => m.id}
              contentContainerStyle={styles.list}
              keyboardDismissMode="interactive"
              ListHeaderComponent={
                sending ? (
                  <View style={[styles.bubble, styles.assistant, { backgroundColor: theme.backgroundElement }]}>
                    <ThemedText themeColor="textSecondary">Thinking…</ThemedText>
                  </View>
                ) : undefined
              }
              ListEmptyComponent={
                <View style={styles.empty}>
                  <ThemedText type="smallBold">Ask me about your week</ThemedText>
                  {suggestions.map((s) => (
                    <Pressable key={s} onPress={() => setDraft(s)}>
                      <ThemedText type="small" themeColor="textSecondary">
                        “{s}”
                      </ThemedText>
                    </Pressable>
                  ))}
                </View>
              }
              renderItem={({ item }) => (
                <View style={[styles.item, item.role === 'user' ? styles.user : styles.assistant]}>
                  <View
                    style={[
                      styles.bubble,
                      { backgroundColor: item.role === 'user' ? theme.text : theme.backgroundElement },
                      item.pending && { opacity: 0.6 },
                    ]}>
                    <ThemedText style={item.role === 'user' ? { color: theme.background } : undefined} selectable>
                      {item.text}
                    </ThemedText>
                  </View>
                  {item.actions.map((a) => (
                    <ActionCard key={a.id} action={a} busy={deciding === a.id} onDecide={(d) => decide(a.id, d)} />
                  ))}
                </View>
              )}
            />
          )}

          {(error ?? dictation.error) && <ThemedText style={styles.error}>{error ?? dictation.error}</ThemedText>}

          <View style={styles.composer}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder={dictation.listening ? 'Listening…' : 'Message'}
              placeholderTextColor={theme.textSecondary}
              multiline
              maxLength={4000}
              style={[styles.input, { backgroundColor: theme.backgroundElement, color: theme.text }]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={dictation.listening ? 'Stop dictation' : 'Dictate a message'}
              onPress={() => (dictation.listening ? dictation.stop() : dictation.start(draft))}
              disabled={sending}
              style={({ pressed }) => [styles.send, { opacity: sending || pressed ? 0.4 : 1 }]}>
              <SymbolView
                name={dictation.listening ? 'stop.circle.fill' : 'mic.circle.fill'}
                size={34}
                tintColor={dictation.listening ? '#D93025' : theme.textSecondary}
              />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send"
              onPress={send}
              disabled={!draft.trim() || sending}
              style={({ pressed }) => [styles.send, { opacity: !draft.trim() || sending || pressed ? 0.4 : 1 }]}>
              <SymbolView name="arrow.up.circle.fill" size={34} tintColor={theme.text} />
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { padding: Spacing.three, gap: Spacing.two, flexGrow: 1 },
  item: { maxWidth: '85%', gap: Spacing.two },
  bubble: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, borderRadius: 18 },
  user: { alignSelf: 'flex-end' },
  assistant: { alignSelf: 'flex-start' },
  // Inverted list: flip the empty state back the right way up.
  empty: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.two, transform: [{ scaleY: -1 }] },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  input: { flex: 1, borderRadius: 20, paddingHorizontal: Spacing.three, paddingTop: 10, paddingBottom: 10, fontSize: 16, maxHeight: 140 },
  send: { paddingBottom: 2 },
  error: { color: '#D93025', paddingHorizontal: Spacing.three },
});
