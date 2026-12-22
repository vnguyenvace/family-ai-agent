import { useMemo, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SymbolView } from 'expo-symbols';

import { Button, Field } from '@/components/form';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { requestTimes, requestWhen } from '@/lib/event-request';

const DURATIONS = [
  { label: '30 min', minutes: 30 },
  { label: '1 hour', minutes: 60 },
  { label: '2 hours', minutes: 120 },
  { label: '3 hours', minutes: 180 },
];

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

/**
 * A helper asks to add an event: what, where, which day, what time and how long.
 * Plain buttons instead of a date picker, so it works on every app version.
 */
export function EventRequest({
  visible,
  onClose,
  onSend,
}: {
  visible: boolean;
  onClose: () => void;
  onSend: (e: { title: string; location: string; starts_at: string; ends_at: string }) => Promise<boolean>;
}) {
  const [title, setTitle] = useState('');
  const [location, setLocation] = useState('');
  const [day, setDay] = useState(1); // tomorrow
  const [time, setTime] = useState(9 * 60); // 9:00
  const [minutes, setMinutes] = useState(60);
  const [busy, setBusy] = useState(false);
  const { days, times } = useMemo(() => requestTimes(new Date()), []);

  async function send() {
    if (!title.trim()) return Alert.alert('What is it?', 'Add a short title, like “Plumber visit”.');
    setBusy(true);
    const ok = await onSend({ title: title.trim(), location: location.trim(), ...requestWhen(new Date(), day, time, minutes) });
    setBusy(false);
    if (ok) {
      setTitle('');
      setLocation('');
    }
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <ThemedView style={styles.flex}>
        <View style={styles.head}>
          <ThemedText type="subtitle">Ask to add an event</ThemedText>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={10}>
            <SymbolView name="xmark.circle.fill" size={28} tintColor="#9CA3AF" />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <ThemedText type="small" themeColor="textSecondary">
            A parent approves it before it goes on the calendar.
          </ThemedText>
          <Field placeholder="What (e.g. Plumber visit)" autoCapitalize="sentences" value={title} onChangeText={setTitle} />
          <Field placeholder="Where (optional)" autoCapitalize="sentences" value={location} onChangeText={setLocation} />

          <ThemedText type="smallBold">Day</ThemedText>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {days.map((d) => (
              <Chip key={d.offset} label={d.label} picked={day === d.offset} onPress={() => setDay(d.offset)} />
            ))}
          </ScrollView>

          <ThemedText type="smallBold">Time</ThemedText>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {times.map((t) => (
              <Chip key={t.minutes} label={t.label} picked={time === t.minutes} onPress={() => setTime(t.minutes)} />
            ))}
          </ScrollView>

          <ThemedText type="smallBold">How long</ThemedText>
          <View style={[styles.row, styles.wrap]}>
            {DURATIONS.map((d) => (
              <Chip key={d.minutes} label={d.label} picked={minutes === d.minutes} onPress={() => setMinutes(d.minutes)} />
            ))}
          </View>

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
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: { borderRadius: 999, paddingHorizontal: Spacing.three, paddingVertical: 8 },
});
