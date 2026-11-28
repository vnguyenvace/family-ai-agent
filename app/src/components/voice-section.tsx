import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActionSheetIOS, FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ErrorText } from '@/components/form';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { pickSpeechLocale } from '@/lib/speech-locale';
import {
  AUTO_SEND_OPTIONS,
  autoSendLabel,
  getAutoSendMs,
  getReadAloud,
  getVoiceLanguage,
  languageName,
  phoneLocale,
  READ_ALOUD_OPTIONS,
  setAutoSendMs,
  setReadAloud,
  setVoiceLanguage,
} from '@/lib/voice-settings';

type Option = { locale: string | null; name: string; offline: boolean };

/** Settings → Voice: which language the 🎙 button listens for, on this phone. */
export function VoiceSection() {
  const theme = useTheme();
  const [choice, setChoice] = useState<string | null>(() => getVoiceLanguage());
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<Option[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [autoSend, setAutoSend] = useState(() => getAutoSendMs());
  const [readAloud, setRead] = useState(() => getReadAloud());

  function chooseFrom<T>(title: string, options: { value: T; label: string }[], current: T, apply: (v: T) => void) {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title,
        options: [...options.map((o) => (o.value === current ? `✓ ${o.label}` : o.label)), 'Cancel'],
        cancelButtonIndex: options.length,
      },
      (i) => i < options.length && apply(options[i].value),
    );
  }

  async function openPicker() {
    setError(null);
    try {
      const { locales, installedLocales } = await ExpoSpeechRecognitionModule.getSupportedLocales({});
      const lang = phoneLocale().split('-')[0];
      const auto = pickSpeechLocale(phoneLocale(), locales);
      const list = locales
        .map((l) => ({ locale: l, name: languageName(l), offline: installedLocales.includes(l) }))
        .sort((a, b) => {
          // The phone's own language first, then alphabetical.
          const aa = a.locale.startsWith(lang) ? 0 : 1;
          const bb = b.locale.startsWith(lang) ? 0 : 1;
          return aa - bb || a.name.localeCompare(b.name);
        });
      setOptions([
        { locale: null, name: `Automatic – ${languageName(auto)}`, offline: installedLocales.includes(auto) },
        ...list,
      ]);
      setOpen(true);
    } catch {
      setError("Couldn't load the languages. Speech recognition may be turned off on this phone.");
    }
  }

  function choose(locale: string | null) {
    setVoiceLanguage(locale);
    setChoice(locale);
    setOpen(false);
  }

  return (
    <View style={styles.section}>
      <ThemedText type="smallBold">Voice</ThemedText>
      <Pressable accessibilityRole="button" onPress={openPicker}>
        <ThemedView type="backgroundElement" style={styles.row}>
          <ThemedText type="small">Microphone language</ThemedText>
          <View style={styles.value}>
            <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
              {choice ? languageName(choice) : 'Automatic'}
            </ThemedText>
            <SymbolView name="chevron.right" size={12} tintColor={theme.textSecondary} />
          </View>
        </ThemedView>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        onPress={() =>
          chooseFrom(
            'Send after a pause',
            AUTO_SEND_OPTIONS.map((ms) => ({ value: ms as number, label: autoSendLabel(ms) })),
            autoSend,
            (ms) => {
              setAutoSendMs(ms);
              setAutoSend(ms);
            },
          )
        }>
        <ThemedView type="backgroundElement" style={styles.row}>
          <ThemedText type="small">Send automatically</ThemedText>
          <View style={styles.value}>
            <ThemedText type="small" themeColor="textSecondary">
              {autoSendLabel(autoSend)}
            </ThemedText>
            <SymbolView name="chevron.right" size={12} tintColor={theme.textSecondary} />
          </View>
        </ThemedView>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        onPress={() =>
          chooseFrom('Read replies aloud', READ_ALOUD_OPTIONS, readAloud, (v) => {
            setReadAloud(v);
            setRead(v);
          })
        }>
        <ThemedView type="backgroundElement" style={styles.row}>
          <ThemedText type="small">Read replies aloud</ThemedText>
          <View style={styles.value}>
            <ThemedText type="small" themeColor="textSecondary">
              {READ_ALOUD_OPTIONS.find((o) => o.value === readAloud)?.label}
            </ThemedText>
            <SymbolView name="chevron.right" size={12} tintColor={theme.textSecondary} />
          </View>
        </ThemedView>
      </Pressable>
      <ThemedText type="small" themeColor="textSecondary">
        For hands-free use: tap the mic once, speak, and pause. Tap the mic again to stop without sending.
      </ThemedText>
      <ErrorText message={error} />

      <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpen(false)}>
        <ThemedView style={styles.flex}>
          <SafeAreaView style={styles.flex} edges={['top', 'bottom']}>
            <View style={styles.header}>
              <Pressable onPress={() => setOpen(false)} hitSlop={12}>
                <ThemedText>Cancel</ThemedText>
              </Pressable>
              <ThemedText type="smallBold">Microphone language</ThemedText>
              <View style={styles.headerSpacer} />
            </View>
            <FlatList
              data={options}
              keyExtractor={(o) => o.locale ?? 'auto'}
              contentContainerStyle={styles.list}
              ItemSeparatorComponent={() => <View style={[styles.separator, { backgroundColor: theme.backgroundSelected }]} />}
              renderItem={({ item }) => (
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ selected: item.locale === choice }}
                  onPress={() => choose(item.locale)}
                  style={({ pressed }) => [styles.option, pressed && { opacity: 0.6 }]}>
                  <View style={styles.flex}>
                    <ThemedText type="small">{item.name}</ThemedText>
                    {item.offline && (
                      <ThemedText type="small" themeColor="textSecondary">
                        Works offline – audio stays on the phone
                      </ThemedText>
                    )}
                  </View>
                  {item.locale === choice && <SymbolView name="checkmark" size={16} tintColor={theme.text} />}
                </Pressable>
              )}
            />
          </SafeAreaView>
        </ThemedView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  section: { gap: Spacing.two, marginTop: Spacing.four },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.three },
  value: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one, flexShrink: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: Spacing.four, paddingVertical: Spacing.three },
  headerSpacer: { width: 50 },
  list: { paddingHorizontal: Spacing.four, paddingBottom: Spacing.four },
  option: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, paddingVertical: Spacing.three },
  separator: { height: StyleSheet.hairlineWidth },
});
