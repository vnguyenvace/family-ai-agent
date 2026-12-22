import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Button, Field } from '@/components/form';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { requestTimes, requestWhen } from '@/lib/event-request';

const DURATIONS = [30, 60, 120, 180];
const lengthLabel = (m: number) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : m === 60 ? '1 hour' : `${m / 60} hours`);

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

export type EventChoices = {
  title: string;
  location: string;
  dayOffset: number;
  minutes: number;
  length: number;
  memberIds: string[];
};

/**
 * An event's details as plain buttons (no date picker, so it works on every app version):
 * what, where, which day, what time, how long and, for parents, who it is for.
 * Mount it with a `key` per event so it starts from that event's values.
 */
export function EventForm({
  visible,
  heading,
  note,
  submitLabel,
  initial,
  showDay = true,
  showTime = true,
  members,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  heading: string;
  note?: string;
  submitLabel: string;
  initial?: Partial<EventChoices>;
  /** Off when changing every time a repeating event happens (its weekday stays). */
  showDay?: boolean;
  /** Off for all-day events. */
  showTime?: boolean;
  /** Who it can be for (parents editing); omitted for requests. */
  members?: { id: string; nickname: string }[];
  onClose: () => void;
  onSubmit: (c: EventChoices) => Promise<boolean>;
}) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [location, setLocation] = useState(initial?.location ?? '');
  const [day, setDay] = useState(initial?.dayOffset ?? 1); // tomorrow
  const [time, setTime] = useState(initial?.minutes ?? 9 * 60);
  const [length, setLength] = useState(initial?.length ?? 60);
  const [who, setWho] = useState<string[]>(initial?.memberIds ?? []);
  const [busy, setBusy] = useState(false);
  const { days, times } = useMemo(
    () => requestTimes(new Date(), undefined, { dayOffset: initial?.dayOffset, minutes: initial?.minutes }),
    [initial?.dayOffset, initial?.minutes],
  );
  const lengths = DURATIONS.includes(initial?.length ?? 60) ? DURATIONS : [...DURATIONS, initial!.length!].sort((a, b) => a - b);

  async function submit() {
    if (!title.trim()) return Alert.alert('What is it?', 'Add a short title, like “Plumber visit”.');
    setBusy(true);
    await onSubmit({ title: title.trim(), location: location.trim(), dayOffset: day, minutes: time, length, memberIds: who });
    setBusy(false);
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <ThemedView style={styles.flex}>
        <View style={styles.head}>
          <ThemedText type="subtitle">{heading}</ThemedText>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={10}>
            <SymbolView name="xmark.circle.fill" size={28} tintColor="#9CA3AF" />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {!!note && (
            <ThemedText type="small" themeColor="textSecondary">
              {note}
            </ThemedText>
          )}
          <Field placeholder="What (e.g. Plumber visit)" autoCapitalize="sentences" value={title} onChangeText={setTitle} />
          <Field placeholder="Where (optional)" autoCapitalize="sentences" value={location} onChangeText={setLocation} />

          {members && members.length > 0 && (
            <>
              <ThemedText type="smallBold">Who</ThemedText>
              <View style={[styles.row, styles.wrap]}>
                <Chip label="Whole family" picked={who.length === 0} onPress={() => setWho([])} />
                {members.map((m) => (
                  <Chip
                    key={m.id}
                    label={m.nickname}
                    picked={who.includes(m.id)}
                    onPress={() => setWho((w) => (w.includes(m.id) ? w.filter((x) => x !== m.id) : [...w, m.id]))}
                  />
                ))}
              </View>
            </>
          )}

          {showDay && (
            <>
              <ThemedText type="smallBold">Day</ThemedText>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
                {days.map((d) => (
                  <Chip key={d.offset} label={d.label} picked={day === d.offset} onPress={() => setDay(d.offset)} />
                ))}
              </ScrollView>
            </>
          )}

          {showTime && (
            <>
              <ThemedText type="smallBold">Time</ThemedText>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
                {times.map((t) => (
                  <Chip key={t.minutes} label={t.label} picked={time === t.minutes} onPress={() => setTime(t.minutes)} />
                ))}
              </ScrollView>

              <ThemedText type="smallBold">How long</ThemedText>
              <View style={[styles.row, styles.wrap]}>
                {lengths.map((m) => (
                  <Chip key={m} label={lengthLabel(m)} picked={length === m} onPress={() => setLength(m)} />
                ))}
              </View>
            </>
          )}

          <Button title={submitLabel} onPress={submit} busy={busy} />
        </ScrollView>
      </ThemedView>
    </Modal>
  );
}

/** A helper asks to add an event; a parent approves it before it goes on the calendar. */
export function EventRequest({
  visible,
  onClose,
  onSend,
}: {
  visible: boolean;
  onClose: () => void;
  onSend: (e: { title: string; location: string; starts_at: string; ends_at: string }) => Promise<boolean>;
}) {
  return (
    <EventForm
      visible={visible}
      heading="Ask to add an event"
      note="A parent approves it before it goes on the calendar."
      submitLabel="Send to parents"
      onClose={onClose}
      onSubmit={(c) =>
        onSend({ title: c.title, location: c.location, ...requestWhen(new Date(), c.dayOffset, c.minutes, c.length) })
      }
    />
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
