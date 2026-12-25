import { useEffect, useRef, useState } from "react";
import {
  ActionSheetIOS,
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Image } from "expo-image";
import * as Speech from "expo-speech";
import { SymbolView } from "expo-symbols";

import { ActionCard } from "@/components/action-card";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { FormattedText } from "@/components/formatted-text";
import { ConversationHistory } from "@/components/conversation-history";
import { HelperTiles } from "@/components/helper-tiles";
import { TutorWelcome } from "@/components/tutor-welcome";
import { VoiceOverlay } from "@/components/voice-overlay";
import { Readable, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { syncCalendars } from "@/lib/calendar-sync";
import {
  type ChatMessage,
  type Conversation,
  decideAction,
  latestConversation,
  loadChat,
  streamChat,
  ChatInterrupted,
  ChatNetworkError,
  findSentQuestion,
  waitForReply,
} from "@/lib/chat";
import { takeQuestion } from "@/lib/ask-in-chat";
import { type PickedPhoto, pickFrom, pickPhoto, takeHandedOverAttachment } from "@/lib/photo";
import { useSession } from "@/lib/session";
import { maybeAskForRating } from "@/lib/social-sign-in";
import { useTabBarLayout } from "@/lib/tab-bar";
import { hideNextLine } from "@/lib/format";
import { tutorSuggestions, type TutorHomework } from "@/lib/tutor";
import { helpersFor, type Helper } from "@/lib/helpers";
import { getReadAloud, getVoiceLanguage } from "@/lib/voice-settings";
import { supabase } from "@/lib/supabase";

export default function ChatScreen() {
  const theme = useTheme();
  const { space: tabBarSpace } = useTabBarLayout(); // the message box sits above the floating tab bar
  const { member } = useSession();
  const [messages, setMessages] = useState<ChatMessage[]>([]); // newest first
  // The open conversation; null = a new chat that starts with the next message.
  const [conversation, setConversation] = useState<Pick<
    Conversation,
    "id" | "title" | "kind"
  > | null>(null);
  // What a new chat (no conversation yet) will be: an ordinary chat or a tutor chat.
  const [newMode, setNewMode] = useState<"chat" | "tutor">("chat");
  const tutor = conversation
    ? conversation.kind === "tutor"
    : newMode === "tutor";
  const [tutorIdeas, setTutorIdeas] = useState<string[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [live, setLive] = useState<{ text: string; status: string }>({
    text: "",
    status: "",
  }); // reply being written
  const [error, setError] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<string | null>(null); // action id
  const [names, setNames] = useState<string[]>([]);
  const [photo, setPhoto] = useState<PickedPhoto | null>(null); // attached, not yet sent
  const [composerFocused, setComposerFocused] = useState(false);
  const [confirmingAll, setConfirmingAll] = useState<string | null>(null); // message id

  // Voice: the full-screen voice view listens and hands back the words to send.
  const usedVoice = useRef(false); // was this message spoken? (spoken questions can get spoken answers)
  const [voiceOpen, setVoiceOpen] = useState(false);

  function openVoice() {
    Speech.stop(); // don't talk over the person
    setVoiceOpen(true);
  }

  function readAloud(text: string, viaVoice: boolean) {
    const mode = getReadAloud();
    if (mode === "off" || (mode === "voice" && !viaVoice) || !text) return;
    // Speak the words, not the formatting marks.
    const spoken = text
      .replace(/\*\*/g, "")
      .replace(/^\s*(?:[-•*]|\d+[.)])\s+/gm, "");
    Speech.speak(spoken, { language: getVoiceLanguage() ?? undefined });
  }

  useEffect(() => {
    // Family nicknames help the recognizer spell unusual names.
    supabase
      .from("family_members")
      .select("nickname")
      .then(({ data }) => setNames((data ?? []).map((m) => m.nickname)));
  }, []);

  // Open the most recently used conversation.
  useEffect(() => {
    latestConversation()
      .then(async (c) => {
        setConversation(c);
        setMessages(c ? await loadChat(c.id) : []);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  /** Start a fresh chat (or tutor chat): the next message begins a new conversation. */
  function newChat(mode: "chat" | "tutor" = "chat") {
    Speech.stop();
    setNewMode(mode);
    setConversation(null);
    setMessages([]);
    setDraft("");
    setPhoto(null);
    setError(null);
  }

  async function openConversation(c: Conversation) {
    setHistoryOpen(false);
    Speech.stop();
    setConversation(c);
    setMessages([]);
    setLoading(true);
    try {
      setMessages(await loadChat(c.id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  /** `fresh`: send as the first message of a new conversation (e.g. a question from Today). */
  async function send(spoken?: string, fresh = false) {
    Speech.stop();
    const viaVoice = usedVoice.current;
    usedVoice.current = false;
    const text = (spoken ?? draft).trim();
    if ((!text && !photo) || sending) return;
    const attached = photo;
    const optimistic: ChatMessage = {
      id: `local-${Date.now()}`,
      role: "user",
      text: attached
        ? `${attached.kind === "photo" ? "📷 Photo" : `📎 ${attached.name}`}${text ? `\n${text}` : ""}`
        : text,
      created_at: new Date().toISOString(),
      pending: true,
      actions: [],
    };
    setMessages((m) => (fresh ? [optimistic] : [optimistic, ...m]));
    if (fresh) setConversation(null);
    setDraft("");
    setPhoto(null);
    setSending(true);
    setError(null);
    const startedAt = Date.now();
    const attempt = () =>
      streamChat(
        text,
        attached
          ? attached.kind === "photo"
            ? { image: attached.image }
            : { document: attached.document }
          : undefined,
        {
          onText: (soFar) => setLive((l) => ({ ...l, text: soFar })),
          onStatus: (status) => setLive((l) => ({ ...l, status })),
        },
        fresh ? null : (conversation?.id ?? null),
        fresh ? "chat" : newMode,
      );
    try {
      setLive({ text: "", status: "" });
      let result;
      try {
        result = await attempt();
      } catch (first) {
        if (!(first instanceof ChatNetworkError) || !member) throw first;
        // The request didn't get an answer (a Wi-Fi blip, or the app just waking up).
        // If the question reached the server anyway, wait for its reply; otherwise try once more.
        await new Promise((r) => setTimeout(r, 1500));
        const sent = await findSentQuestion(member.id, startedAt).catch(() => null);
        if (sent) throw new ChatInterrupted(sent.conversation, sent.askedAt);
        try {
          result = await attempt();
        } catch (second) {
          if (second instanceof ChatNetworkError) {
            throw new Error(`Could not reach the assistant. Check your connection and try again. (${second.reason})`);
          }
          throw second;
        }
      }
      const { reply, conversation: conv } = result;
      if (conv) setConversation(conv);
      setMessages((m) => [
        reply,
        ...m.map((x) =>
          x.id === optimistic.id ? { ...x, pending: false } : x,
        ),
      ]);
      readAloud(reply.text, viaVoice);
    } catch (e) {
      if (e instanceof ChatInterrupted) {
        // Left the app mid-reply: the question was received and the reply is being saved.
        setConversation(e.conversation);
        setMessages((m) => m.map((x) => (x.id === optimistic.id ? { ...x, pending: false } : x)));
        setLive({ text: "", status: "Still working on it…" });
        const loaded = await waitForReply(e.conversation.id, e.askedAt);
        if (loaded) setMessages(loaded);
        else setError("The answer is taking a long time. Open History in a minute to see it.");
        return;
      }
      setError((e as Error).message);
      setMessages((m) => m.filter((x) => x.id !== optimistic.id));
      setDraft(text); // let them retry without retyping
      setPhoto(attached);
    } finally {
      setSending(false);
    }
  }

  /** ＋ in the message box: Family helpers, or a photo or file to attach. */
  function openPlus() {
    const sources = ["camera", "library", "file"] as const;
    ActionSheetIOS.showActionSheetWithOptions(
      {
        options: ["✨ Family helpers", "Take Photo", "Choose from Library", "Choose File (PDF)", "Cancel"],
        cancelButtonIndex: 4,
      },
      async (index) => {
        if (index === 0) return setHelpersOpen(true);
        if (index === 4) return;
        setError(null);
        try {
          const picked = await pickFrom(sources[index - 1]);
          if (picked) setPhoto(picked);
        } catch (e) {
          setError((e as Error).message);
        }
      },
    );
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
    for (const a of message.actions.filter((x) => x.status === "pending"))
      await decide(a.id, "confirm");
    setConfirmingAll(null);
  }

  async function decide(actionId: string, decision: "confirm" | "cancel") {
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
      if (action.status === "confirmed" && member?.role === "parent") {
        syncCalendars().catch((e: Error) =>
          console.warn("Calendar sync failed:", e.message),
        );
        // A good moment to ask for an App Store rating (now and then; iOS decides if it shows).
        maybeAskForRating().catch(() => {});
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDeciding(null);
    }
  }

  const helpers = helpersFor(member?.role);

  // The message box opens up while typing (or holding a draft); Send shows only when there's something to send.
  const composerOpen = composerFocused || draft.length > 0;
  const canSend = (!!draft.trim() || !!photo) && !sending;
  const sendButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Send"
      onPress={() => send()}
      style={({ pressed }) => [styles.sendButton, { backgroundColor: theme.accent }, pressed && { opacity: 0.7 }]}
    >
      <SymbolView name="arrow.up" size={18} weight="bold" tintColor={theme.onAccent} />
    </Pressable>
  );
  const [helpersOpen, setHelpersOpen] = useState(false);

  /** A family helper tile: send its request, or open the photo picker with its note ready. */
  function pickHelper(h: Helper) {
    setHelpersOpen(false);
    // Each helper is its own topic, so it starts a new conversation.
    if (h.tutor) newChat("tutor");
    else if (h.photo) {
      newChat();
      setDraft(h.photo);
      attach();
    } else if (h.ask) send(h.ask, true);
  }

  // Links into Chat: ?ask= (a question, put in the box), ?snap= (a "Snap a notice" tile: the
  // photo picker with its note ready), ?tutor=1 (a new tutor chat).
  const {
    ask,
    snap,
    tutor: tutorParam,
    t,
  } = useLocalSearchParams<{
    ask?: string;
    snap?: string;
    tutor?: string;
    t?: string;
  }>();
  // A photo or file picked with ＋ on Today: a new chat with it attached, ready for a note.
  const { attached: attachedParam, note } = useLocalSearchParams<{ attached?: string; note?: string }>();
  const tookAttachment = useRef<string | null>(null);
  useEffect(() => {
    if (!attachedParam || loading || tookAttachment.current === attachedParam) return;
    tookAttachment.current = attachedParam;
    const picked = takeHandedOverAttachment();
    if (!picked && !note) return;
    // After this render, like questions from Today below.
    setTimeout(() => {
      newChat();
      setPhoto(picked);
      setDraft(note ?? "");
      if (!picked) setComposerFocused(true); // shared text: open the box, ready to send
    }, 0);
  }, [attachedParam, note, loading]);

  // A question from inside the app (Today's ask bar, a helper tile, the planner): send it.
  const { asked: askedParam } = useLocalSearchParams<{ asked?: string }>();
  useEffect(() => {
    if (!askedParam || loading) return;
    const question = takeQuestion(askedParam);
    if (!question) return;
    usedVoice.current = question.spoken; // spoken questions get spoken answers (if on in Settings)
    // After this render; not cancelled, so the request can't get lost.
    setTimeout(() => send(question.question, true), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- send is a plain function; run once per question
  }, [askedParam, loading]);

  // A question in a link from outside the app (a web page, a message, Siri): put it in the
  // message box for the person to send, never send it for them.
  const asked = useRef<string | null>(null);
  useEffect(() => {
    const key = t ?? ask ?? null;
    if ((!ask && !snap && !tutorParam) || !key || loading || asked.current === key)
      return;
    asked.current = key;
    setTimeout(() => {
      if (tutorParam) return newChat("tutor");
      if (snap) return pickHelper({ id: "snap", emoji: "", title: "", subtitle: "", photo: snap });
      newChat();
      setDraft(ask!.slice(0, 1000));
      setComposerFocused(true);
    }, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- newChat is a plain function; run once per link
  }, [ask, snap, tutorParam, t, loading]);

  // "Try these" on the Tutor screen, from homework due soon (RLS: a child sees their own).
  useEffect(() => {
    if (!tutor || conversation) return;
    let live = true;
    supabase
      .from("homework")
      .select(
        "subject, description, due_date, family_members!homework_member_id_fkey(nickname)",
      )
      .neq("status", "done")
      .gte("due_date", new Date().toISOString().slice(0, 10))
      .order("due_date")
      .limit(6)
      .then(({ data }) => {
        if (!live) return;
        const rows: TutorHomework[] = (data ?? []).map((h) => ({
          subject: h.subject,
          description: h.description,
          due_date: h.due_date,
          who:
            (h.family_members as { nickname: string } | null)?.nickname ?? null,
        }));
        setTutorIdeas(tutorSuggestions(rows, member?.role === "parent"));
      });
    return () => {
      live = false;
    };
  }, [tutor, conversation, member?.role]);

  return (
    <ThemedView style={styles.flex}>
      {/* Bottom edge: inside native tabs this includes the floating tab bar. */}
      <SafeAreaView style={[styles.flex, { paddingBottom: tabBarSpace }]} edges={["top"]}>
        <KeyboardAvoidingView
          style={[styles.flex, Readable]}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.header}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Your chats"
              onPress={() => setHistoryOpen(true)}
              hitSlop={8}
              style={({ pressed }) => [styles.roundButton, { backgroundColor: theme.surface, borderColor: theme.backgroundSelected }, pressed && { opacity: 0.6 }]}
            >
              <SymbolView name="line.3.horizontal" size={20} tintColor={theme.text} />
            </Pressable>
            <ThemedText
              type="smallBold"
              numberOfLines={1}
              style={styles.headerTitle}
            >
              {conversation?.title ??
                (tutor
                  ? member?.role === "parent"
                    ? "🎓 Help me explain"
                    : "📚 Tutor"
                  : "")}
            </ThemedText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="New chat"
              onPress={() => newChat()}
              disabled={sending}
              hitSlop={8}
              style={({ pressed }) => [styles.roundButton, { backgroundColor: theme.surface, borderColor: theme.backgroundSelected }, (pressed || sending) && { opacity: 0.6 }]}
            >
              <SymbolView name="square.and.pencil" size={20} tintColor={theme.text} />
            </Pressable>
          </View>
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
                  <View
                    style={[
                      styles.bubble,
                      styles.assistant,
                      styles.live,
                      { backgroundColor: theme.surface },
                    ]}
                  >
                    {live.text ? (
                      <FormattedText text={hideNextLine(live.text)} />
                    ) : (
                      <ThemedText themeColor="textSecondary">
                        {live.status || "Thinking…"}
                      </ThemedText>
                    )}
                  </View>
                ) : undefined
              }
              ListEmptyComponent={
                <View style={styles.empty}>
                  {tutor ? (
                    <TutorWelcome
                      name={member?.nickname}
                      isParent={member?.role === "parent"}
                      suggestions={tutorIdeas}
                      onAsk={(q) => send(q)}
                      onSnap={() => {
                        setDraft(
                          member?.role === "parent"
                            ? "Help me explain this homework to my child."
                            : "Help me with this worksheet, one question at a time.",
                        );
                        attach();
                      }}
                      onSpeak={openVoice}
                    />
                  ) : (
                    <>
                      <ThemedText type="subtitle" style={styles.center}>
                        Hey{member?.nickname ? ` ${member.nickname}` : " there"} 👋
                      </ThemedText>
                      <ThemedText
                        themeColor="textSecondary"
                        style={[styles.center, styles.greetingLine]}
                      >
                        Where should we start?
                      </ThemedText>
                      {member?.role === "helper" && (
                        <ThemedText type="small" themeColor="textSecondary" style={[styles.center, styles.allowance]}>
                          You can send nBOT 10 messages a day. Anything you add waits for a parent’s OK.
                        </ThemedText>
                      )}
                      {/* A plain View, so the row of cards keeps its own height. */}
                      <View>
                        <HelperTiles helpers={helpers} onPick={pickHelper} />
                      </View>
                    </>
                  )}
                </View>
              }
              renderItem={({ item, index }) => (
                <View
                  style={[
                    styles.item,
                    item.role === "user" ? styles.user : styles.assistant,
                  ]}
                >
                  <View
                    style={[
                      styles.bubble,
                      {
                        backgroundColor:
                          item.role === "user" ? theme.accent : theme.surface,
                      },
                      item.pending && { opacity: 0.6 },
                    ]}
                  >
                    {item.role === "assistant" ? (
                      <FormattedText text={item.text} />
                    ) : (
                      <ThemedText style={{ color: theme.onAccent }} selectable>
                        {item.text}
                      </ThemedText>
                    )}
                  </View>
                  {item.actions.map((a) => (
                    <ActionCard
                      key={a.id}
                      action={a}
                      busy={deciding === a.id}
                      onDecide={(d) => decide(a.id, d)}
                    />
                  ))}
                  {item.actions.filter((a) => a.status === "pending").length >=
                    2 && (
                    <Pressable
                      accessibilityRole="button"
                      disabled={!!confirmingAll || !!deciding}
                      onPress={() => confirmAll(item)}
                      style={({ pressed }) => [
                        styles.confirmAll,
                        {
                          backgroundColor: theme.accent,
                          opacity: pressed || confirmingAll ? 0.6 : 1,
                        },
                      ]}
                    >
                      <ThemedText
                        type="smallBold"
                        style={{ color: theme.onAccent }}
                      >
                        {confirmingAll === item.id
                          ? "Confirming…"
                          : `Confirm all ${item.actions.filter((a) => a.status === "pending").length}`}
                      </ThemedText>
                    </Pressable>
                  )}
                  {/* Follow-up chips, only under the newest reply (the list is newest first). */}
                  {index === 0 &&
                    !sending &&
                    item.role === "assistant" &&
                    !!item.suggestions?.length && (
                      <View style={styles.chips}>
                        {item.suggestions.map((s) => (
                          <Pressable
                            key={s}
                            accessibilityRole="button"
                            onPress={() => send(s)}
                            style={({ pressed }) => [
                              styles.chip,
                              {
                                borderColor: theme.accent,
                                opacity: pressed ? 0.6 : 1,
                              },
                            ]}
                          >
                            <ThemedText
                              type="small"
                              style={{ color: theme.accent }}
                            >
                              {s}
                            </ThemedText>
                          </Pressable>
                        ))}
                      </View>
                    )}
                </View>
              )}
            />
          )}

          {error && (
            <ThemedText style={[styles.error, { color: theme.danger }]}>
              {error}
            </ThemedText>
          )}

          {photo && (
            <View style={styles.attachment}>
              {photo.kind === "photo" ? (
                <Image
                  source={{ uri: photo.uri }}
                  style={styles.thumb}
                  contentFit="cover"
                />
              ) : (
                <View
                  style={[
                    styles.thumb,
                    styles.fileThumb,
                    { backgroundColor: theme.backgroundElement },
                  ]}
                >
                  <SymbolView
                    name="doc.text.fill"
                    size={26}
                    tintColor={theme.accent}
                  />
                </View>
              )}
              <ThemedText
                type="small"
                themeColor="textSecondary"
                style={styles.flex}
                numberOfLines={2}
              >
                {photo.kind === "photo"
                  ? "Photo attached. Add a note if you like, then send."
                  : `${photo.name} attached. Add a note if you like, then send.`}
              </ThemedText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  photo.kind === "photo" ? "Remove photo" : "Remove file"
                }
                onPress={() => setPhoto(null)}
                hitSlop={10}
              >
                <SymbolView
                  name="xmark.circle.fill"
                  size={24}
                  tintColor={theme.textSecondary}
                />
              </Pressable>
            </View>
          )}

          {/* At rest: ＋ · Ask anything · mic. Typing: the text on top, tools underneath, and Send once there's something to send. */}
          <View style={styles.composerWrap}>
            <View
              style={[
                styles.composer,
                composerOpen && styles.composerOpen,
                { backgroundColor: theme.surface, borderColor: theme.backgroundSelected },
              ]}
            >
              <View style={styles.composerRow}>
                {!composerOpen && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Add a photo or file, or Family helpers"
                    onPress={openPlus}
                    disabled={sending}
                    hitSlop={6}
                    style={({ pressed }) => [styles.tool, (pressed || sending) && { opacity: 0.4 }]}
                  >
                    <SymbolView name="plus" size={22} weight="medium" tintColor={theme.text} />
                  </Pressable>
                )}
                <TextInput
                  value={draft}
                  onChangeText={setDraft}
                  onFocus={() => setComposerFocused(true)}
                  onBlur={() => setComposerFocused(false)}
                  placeholder={photo ? "Add a note (optional)" : "Ask anything"}
                  placeholderTextColor={theme.textSecondary}
                  multiline
                  maxLength={4000}
                  style={[styles.input, composerOpen && styles.inputOpen, { color: theme.text }]}
                />
                {!composerOpen && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Speak a message"
                    onPress={openVoice}
                    disabled={sending}
                    hitSlop={6}
                    style={({ pressed }) => [styles.tool, (pressed || sending) && { opacity: 0.4 }]}
                  >
                    <SymbolView name="mic" size={22} weight="medium" tintColor={theme.text} />
                  </Pressable>
                )}
                {!composerOpen && canSend && sendButton}
              </View>
              {composerOpen && (
                <View style={styles.toolsRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Add a photo or file, or Family helpers"
                    onPress={openPlus}
                    disabled={sending}
                    hitSlop={6}
                    style={({ pressed }) => [styles.tool, (pressed || sending) && { opacity: 0.4 }]}
                  >
                    <SymbolView name="plus" size={22} weight="medium" tintColor={theme.text} />
                  </Pressable>
                  <View style={styles.flex} />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Speak a message"
                    onPress={openVoice}
                    disabled={sending}
                    hitSlop={6}
                    style={({ pressed }) => [styles.tool, (pressed || sending) && { opacity: 0.4 }]}
                  >
                    <SymbolView name="mic" size={22} weight="medium" tintColor={theme.text} />
                  </Pressable>
                  {canSend && sendButton}
                </View>
              )}
            </View>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
      <ConversationHistory
        visible={historyOpen}
        currentId={conversation?.id ?? null}
        onClose={() => setHistoryOpen(false)}
        onOpen={openConversation}
        onNew={() => {
          setHistoryOpen(false);
          newChat();
        }}
        onDeleted={(id) => {
          if (id === conversation?.id) newChat();
        }}
      />
      <Modal
        visible={helpersOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setHelpersOpen(false)}
      >
        <ThemedView style={[styles.flex, styles.sheet]}>
          <View style={styles.sheetHead}>
            <ThemedText type="subtitle">Family helpers</ThemedText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={() => setHelpersOpen(false)}
              hitSlop={10}
            >
              <SymbolView
                name="xmark.circle.fill"
                size={28}
                tintColor={theme.textSecondary}
              />
            </Pressable>
          </View>
          <HelperTiles helpers={helpers} onPick={pickHelper} layout="grid" />
        </ThemedView>
      </Modal>
      <VoiceOverlay
        visible={voiceOpen}
        hints={names}
        onClose={() => setVoiceOpen(false)}
        onSend={(spoken) => {
          setVoiceOpen(false);
          usedVoice.current = true;
          send(spoken);
        }}
      />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { padding: Spacing.three, gap: Spacing.two, flexGrow: 1 },
  item: { maxWidth: "85%", gap: Spacing.two },
  bubble: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 18,
  },
  user: { alignSelf: "flex-end" },
  assistant: { alignSelf: "flex-start" },
  // Inverted list: flip the empty state back the right way up.
  empty: {
    flex: 1,
    justifyContent: "center",
    gap: Spacing.two,
    transform: [{ scaleY: -1 }],
  },
  center: { textAlign: "center" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  roundButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: { flex: 1, textAlign: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  chip: {
    borderWidth: 1.5,
    borderRadius: 999,
    paddingHorizontal: Spacing.three,
    paddingVertical: 6,
  },
  sheet: { padding: Spacing.four, gap: Spacing.three },
  sheetHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  composerWrap: { paddingHorizontal: Spacing.three, paddingTop: Spacing.one, paddingBottom: Spacing.one },
  composer: {
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.two,
    paddingVertical: 4,
    boxShadow: "0 4px 14px rgba(31, 42, 55, 0.08)",
  },
  composerOpen: { borderRadius: 22, paddingTop: Spacing.two, paddingBottom: Spacing.one + 2 },
  composerRow: { flexDirection: "row", alignItems: "center", gap: Spacing.one },
  toolsRow: { flexDirection: "row", alignItems: "center", gap: Spacing.one, marginTop: 2 },
  tool: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  input: {
    flex: 1,
    fontSize: 17,
    paddingHorizontal: Spacing.one,
    paddingTop: 10,
    paddingBottom: 10,
    maxHeight: 160,
  },
  inputOpen: { paddingHorizontal: Spacing.two, paddingTop: 4, minHeight: 44 },
  sendButton: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", marginLeft: 2 },
  greetingLine: { fontSize: 20, lineHeight: 28, marginBottom: Spacing.three },
  allowance: { marginTop: -Spacing.two, marginBottom: Spacing.three },
  error: { paddingHorizontal: Spacing.three },
  confirmAll: {
    alignItems: "center",
    paddingVertical: Spacing.two,
    borderRadius: 12,
  },
  live: { maxWidth: "85%" },
  fileThumb: { alignItems: "center", justifyContent: "center" },
  attachment: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
  },
  thumb: { width: 48, height: 48, borderRadius: 8 },
});
