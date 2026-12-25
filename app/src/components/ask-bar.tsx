import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Alert, Keyboard, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import { ThemedText } from '@/components/themed-text';
import { VoiceOverlay } from '@/components/voice-overlay';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { askInChat } from '@/lib/ask-in-chat';
import { handOverAttachment, pickPhoto } from '@/lib/photo';

/** Makes each question new, so asking the same thing twice still sends. */
const questionId = () => String(Date.now());

/**
 * Quick access to the assistant from Today: type or tap the mic, and the question
 * opens in Chat and is sent straight away.
 */
export function AskBar({ suggestions, names }: { suggestions: string[]; names: string[] }) {
  const theme = useTheme();
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const [voice, setVoice] = useState(false); // the full-screen voice view is open

  function ask(question = text, spoken = false) {
    const q = question.trim();
    if (!q) return;
    setText('');
    Keyboard.dismiss();
    askInChat(q, spoken);
  }

  /** ＋: a photo or PDF, then Chat opens with it attached and anything typed here as the note. */
  async function attach() {
    Keyboard.dismiss();
    try {
      const picked = await pickPhoto();
      if (!picked) return;
      handOverAttachment(picked);
      const note = text.trim();
      setText('');
      router.navigate({ pathname: '/chat', params: { attached: questionId(), note } });
    } catch (e) {
      Alert.alert("Couldn't attach that", (e as Error).message);
    }
  }


  return (
    <View style={styles.wrap}>
      {focused && !text && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={styles.chips}>
          {suggestions.map((s) => (
            <Pressable
              key={s}
              accessibilityRole="button"
              onPress={() => ask(s)}
              style={({ pressed }) => [styles.chip, { backgroundColor: theme.accentSoft, opacity: pressed ? 0.6 : 1 }]}>
              <ThemedText type="small" style={{ color: theme.accent }}>
                {s}
              </ThemedText>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <View style={[styles.bar, { backgroundColor: theme.surface, borderColor: focused ? theme.accent : theme.backgroundSelected }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add a photo or file"
          onPress={attach}
          hitSlop={8}
          style={({ pressed }) => [styles.mic, { backgroundColor: theme.accentSoft, opacity: pressed ? 0.6 : 1 }]}>
          <SymbolView name="plus" size={16} weight="semibold" tintColor={theme.accent} />
        </Pressable>
        <TextInput
          value={text}
          onChangeText={setText}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onSubmitEditing={() => ask()}
          returnKeyType="send"
          placeholder="Ask nBOT…"
          // Keep the hint from outgrowing the box on large text sizes (iOS then spreads it oddly).
          maxFontSizeMultiplier={1.4}
          placeholderTextColor={theme.textSecondary}
          accessibilityLabel="Ask nBOT"
          style={[styles.input, { color: theme.text }]}
        />
        {text.trim() ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Ask" onPress={() => ask()} hitSlop={8}>
            <SymbolView name="arrow.up.circle.fill" size={32} tintColor={theme.accent} />
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Speak"
            onPress={() => {
              Keyboard.dismiss();
              setVoice(true);
            }}
            hitSlop={8}
            style={[styles.mic, { backgroundColor: theme.accentSoft }]}>
            <SymbolView name="mic.fill" size={16} tintColor={theme.accent} />
          </Pressable>
        )}
      </View>
      <VoiceOverlay
        visible={voice}
        hints={names}
        onClose={() => setVoice(false)}
        onSend={(spoken) => {
          setVoice(false);
          ask(spoken, true);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.two, paddingHorizontal: Spacing.four, paddingTop: Spacing.two, paddingBottom: Spacing.two },
  chips: { gap: Spacing.two },
  chip: { borderRadius: 999, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: 999,
    borderWidth: 1.5,
    paddingLeft: Spacing.one + 2,
    paddingRight: Spacing.one + 2,
    minHeight: 48,
    shadowColor: '#1F2A37',
    shadowOpacity: 0.08,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
  },
  input: { flex: 1, fontSize: 16, paddingVertical: Spacing.two },
  mic: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
});
