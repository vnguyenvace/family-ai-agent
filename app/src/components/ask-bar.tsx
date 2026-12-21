import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useRef, useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useDictation } from '@/hooks/use-dictation';
import { useTheme } from '@/hooks/use-theme';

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
  const usedVoice = useRef(false);
  const dictation = useDictation({ setText, hints: names, onAutoSend: (spoken) => ask(spoken) });

  function ask(question = text) {
    if (dictation.listening) dictation.stop();
    const q = question.trim();
    if (!q) return;
    const voice = usedVoice.current;
    usedVoice.current = false;
    setText('');
    Keyboard.dismiss();
    router.navigate({ pathname: '/chat', params: { ask: q, t: questionId(), voice: voice ? '1' : '0' } });
  }

  function toggleMic() {
    if (dictation.listening) return dictation.stop();
    usedVoice.current = true;
    dictation.start(text);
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
      {dictation.error && (
        <ThemedText type="small" style={{ color: theme.danger }}>
          {dictation.error}
        </ThemedText>
      )}
      <View style={[styles.bar, { backgroundColor: theme.surface, borderColor: focused ? theme.accent : theme.backgroundSelected }]}>
        <SymbolView name="sparkles" size={18} tintColor={theme.accent} />
        <TextInput
          value={text}
          onChangeText={setText}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onSubmitEditing={() => ask()}
          returnKeyType="send"
          placeholder={dictation.listening ? 'Listening…' : 'Ask nBOT or add an event…'}
          placeholderTextColor={theme.textSecondary}
          accessibilityLabel="Ask nBOT"
          style={[styles.input, { color: theme.text }]}
        />
        {text.trim() && !dictation.listening ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Ask" onPress={() => ask()} hitSlop={8}>
            <SymbolView name="arrow.up.circle.fill" size={32} tintColor={theme.accent} />
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={dictation.listening ? 'Stop listening' : 'Speak'}
            onPress={toggleMic}
            hitSlop={8}
            style={[styles.mic, { backgroundColor: dictation.listening ? theme.today : theme.accentSoft }]}>
            <SymbolView
              name={dictation.listening ? 'stop.fill' : 'mic.fill'}
              size={16}
              tintColor={dictation.listening ? theme.onAccent : theme.accent}
            />
          </Pressable>
        )}
      </View>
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
    paddingLeft: Spacing.three,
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
