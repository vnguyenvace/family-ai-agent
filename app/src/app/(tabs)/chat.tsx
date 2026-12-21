import { useEffect, useRef, useState } from 'react';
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
import { useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import * as Speech from 'expo-speech';
import { SymbolView } from 'expo-symbols';

import { ActionCard } from '@/components/action-card';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Readable, Spacing } from '@/constants/theme';
import { useDictation } from '@/hooks/use-dictation';
import { useTheme } from '@/hooks/use-theme';
import { syncCalendars } from '@/lib/calendar-sync';
import { type ChatMessage, decideAction, loadChat, streamChat } from '@/lib/chat';
import { type PickedPhoto, pickPhoto } from '@/lib/photo';
import { useSession } from '@/lib/session';
import { suggestionsFor } from '@/lib/suggestions';
import { getReadAloud, getVoiceLanguage } from '@/lib/voice-settings';
import { supabase } from '@/lib/supabase';

export default function ChatScreen() {
  const theme = useTheme();
  const { member } = useSession();
  const [messages, setMessages] = useState<ChatMessage[]>([]); // newest first
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [live, setLive] = useState<{ text: string; status: string }>({ text: '', status: '' }); // reply being written
  const [error, setError] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<string | null>(null); // action id
  const [names, setNames] = useState<string[]>([]);
  const [photo, setPhoto] = useState<PickedPhoto | null>(null); // attached, not yet sent
  const [confirmingAll, setConfirmingAll] = useState<string | null>(null); // message id

  // Speech to text: fills the box as you talk; you still tap send.
  const usedVoice = useRef(false); // was the message being written dictated?
  const dictation = useDictation({
    setText: setDraft,
    hints: names,
    onAutoSend: (text) => send(text), // hands-free: sends after the pause set in Settings
  });

  function startDictation() {
    Speech.stop(); // don't talk over the person
    usedVoice.current = true;
    dictation.start(draft);
  }

  function readAloud(text: string, viaVoice: boolean) {
    const mode = getReadAloud();
    if (mode === 'off' || (mode === 'voice' && !viaVoice) || !text) return;
    Speech.speak(text, { language: getVoiceLanguage() ?? undefined });
  }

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

  async function send(spoken?: string) {
    if (dictation.listening) dictation.stop();
    Speech.stop();
    const viaVoice = usedVoice.current;
    usedVoice.current = false;
    const text = (spoken ?? draft).trim();
    if ((!text && !photo) || sending) return;
    const attached = photo;
    const optimistic: ChatMessage = {
      id: `local-${Date.now()}`,
      role: 'user',
      text: attached ? `📷 Photo${text ? `\n${text}` : ''}` : text,
      created_at: new Date().toISOString(),
      pending: true,
      actions: [],
    };
    setMessages((m) => [optimistic, ...m]);
    setDraft('');
    setPhoto(null);
    setSending(true);
    setError(null);
    try {
      setLive({ text: '', status: '' });
      const reply = await streamChat(text, attached?.image, {
        onText: (soFar) => setLive((l) => ({ ...l, text: soFar })),
        onStatus: (status) => setLive((l) => ({ ...l, status })),
      });
      setMessages((m) => [reply, ...m.map((x) => (x.id === optimistic.id ? { ...x, pending: false } : x))]);
      readAloud(reply.text, viaVoice);
    } catch (e) {
      setError((e as Error).message);
      setMessages((m) => m.filter((x) => x.id !== optimistic.id));
      setDraft(text); // let them retry without retyping
      setPhoto(attached);
    } finally {
      setSending(false);
    }
  }

  async function attach() {
    setError(null);
    try {
      const picked = await pickPhoto();
      if (picked) setPhoto(picked);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function confirmAll(message: ChatMessage) {
    setConfirmingAll(message.id);
    for (const a of message.actions.filter((x) => x.status === 'pending')) await decide(a.id, 'confirm');
    setConfirmingAll(null);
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

  const suggestions = suggestionsFor(member?.role);

  // A question from Today's ask bar: send it once the chat has loaded.
  const { ask, t, voice } = useLocalSearchParams<{ ask?: string; t?: string; voice?: string }>();
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!ask || !t || loading || asked.current === t) return;
    asked.current = t;
    usedVoice.current = voice === '1'; // spoken questions get spoken answers (if on in Settings)
    setTimeout(() => send(ask), 0); // after this render; not cancelled, so the question can't get lost
    // eslint-disable-next-line react-hooks/exhaustive-deps -- send is a plain function; run once per question
  }, [ask, t, loading]);

  return (
    <ThemedView style={styles.flex}>
      {/* Bottom edge: inside native tabs this includes the floating tab bar. */}
      <SafeAreaView style={styles.flex} edges={['top', 'bottom']}>
        <KeyboardAvoidingView style={[styles.flex, Readable]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {loading ? (
            <ActivityIndicator style={styles.flex} />
          ) : (
            <FlatList
              inverted
              data={messages}
              keyExtractor={(m) => m.id}
              contentContainerStyle={styles.list}
              keyboardDismissMode="interactive"
              keyboardShouldPersistTaps="handled" // Confirm/Cancel work on the first tap while the keyboard is up
              ListHeaderComponent={
                sending ? (
                  <View style={[styles.bubble, styles.assistant, styles.live, { backgroundColor: theme.surface }]}>
                    {live.text ? (
                      <ThemedText>{live.text}</ThemedText>
                    ) : (
                      <ThemedText themeColor="textSecondary">{live.status || 'Thinking…'}</ThemedText>
                    )}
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
                      { backgroundColor: item.role === 'user' ? theme.accent : theme.surface },
                      item.pending && { opacity: 0.6 },
                    ]}>
                    <ThemedText style={item.role === 'user' ? { color: theme.onAccent } : undefined} selectable>
                      {item.text}
                    </ThemedText>
                  </View>
                  {item.actions.map((a) => (
                    <ActionCard key={a.id} action={a} busy={deciding === a.id} onDecide={(d) => decide(a.id, d)} />
                  ))}
                  {item.actions.filter((a) => a.status === 'pending').length >= 2 && (
                    <Pressable
                      accessibilityRole="button"
                      disabled={!!confirmingAll || !!deciding}
                      onPress={() => confirmAll(item)}
                      style={({ pressed }) => [
                        styles.confirmAll,
                        { backgroundColor: theme.accent, opacity: pressed || confirmingAll ? 0.6 : 1 },
                      ]}>
                      <ThemedText type="smallBold" style={{ color: theme.onAccent }}>
                        {confirmingAll === item.id
                          ? 'Confirming…'
                          : `Confirm all ${item.actions.filter((a) => a.status === 'pending').length}`}
                      </ThemedText>
                    </Pressable>
                  )}
                </View>
              )}
            />
          )}

          {(error ?? dictation.error) && <ThemedText style={[styles.error, { color: theme.danger }]}>{error ?? dictation.error}</ThemedText>}

          {photo && (
            <View style={styles.attachment}>
              <Image source={{ uri: photo.uri }} style={styles.thumb} contentFit="cover" />
              <ThemedText type="small" themeColor="textSecondary" style={styles.flex}>
                Photo attached. Add a note if you like, then send.
              </ThemedText>
              <Pressable accessibilityRole="button" accessibilityLabel="Remove photo" onPress={() => setPhoto(null)} hitSlop={10}>
                <SymbolView name="xmark.circle.fill" size={24} tintColor={theme.textSecondary} />
              </Pressable>
            </View>
          )}

          <View style={styles.composer}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add a photo"
              onPress={attach}
              disabled={sending}
              style={({ pressed }) => [styles.send, { opacity: sending || pressed ? 0.4 : 1 }]}>
              <SymbolView name="camera.circle.fill" size={34} tintColor={theme.textSecondary} />
            </Pressable>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder={dictation.listening ? 'Listening…' : photo ? 'Add a note (optional)' : 'Message'}
              placeholderTextColor={theme.textSecondary}
              multiline
              maxLength={4000}
              style={[styles.input, { backgroundColor: theme.backgroundElement, color: theme.text }]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={dictation.listening ? 'Stop dictation' : 'Dictate a message'}
              onPress={() => (dictation.listening ? dictation.stop() : startDictation())}
              disabled={sending}
              style={({ pressed }) => [styles.send, { opacity: sending || pressed ? 0.4 : 1 }]}>
              <SymbolView
                name={dictation.listening ? 'stop.circle.fill' : 'mic.circle.fill'}
                size={34}
                tintColor={dictation.listening ? theme.today : theme.textSecondary}
              />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send"
              onPress={() => send()}
              disabled={(!draft.trim() && !photo) || sending}
              style={({ pressed }) => [styles.send, { opacity: (!draft.trim() && !photo) || sending || pressed ? 0.4 : 1 }]}>
              <SymbolView name="arrow.up.circle.fill" size={34} tintColor={theme.accent} />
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
  error: { paddingHorizontal: Spacing.three },
  confirmAll: { alignItems: 'center', paddingVertical: Spacing.two, borderRadius: 12 },
  live: { maxWidth: '85%' },
  attachment: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingHorizontal: Spacing.three, paddingTop: Spacing.two },
  thumb: { width: 48, height: 48, borderRadius: 8 },
});
