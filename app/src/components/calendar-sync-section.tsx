import { SymbolView } from 'expo-symbols';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, ErrorText } from '@/components/form';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  applyCalendarChoices,
  type CalendarChoice,
  type CalendarOption,
  childCalendarTitle,
  isSyncDevice,
  listWritableCalendars,
  loadSyncSettings,
  makeThisPhoneTheSyncPhone,
  PARENT_CALENDAR_TITLE,
  type SyncResult,
  type SyncSettings,
  syncCalendars,
} from '@/lib/calendar-sync';
import type { Member } from '@/lib/supabase';

function ago(iso: string | null) {
  if (!iso) return 'never';
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  return hours < 24 ? `${hours} h ago` : new Date(iso).toLocaleDateString();
}

const describe = (r: SyncResult) =>
  r.needsCalendar?.length
    ? `Choose a calendar for: ${r.needsCalendar.join(', ')}.`
    : (r.skipped ??
      (r.created + r.updated + r.removed === 0
        ? 'Everything was already up to date.'
        : `Added ${r.created}, updated ${r.updated}, removed ${r.removed}.`));

/** Parents only: choose the phone and the calendars the family schedule is written to. */
export function CalendarSyncSection({ me, members }: { me: Member; members: Member[] }) {
  const theme = useTheme();
  const [settings, setSettings] = useState<SyncSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  const load = useCallback(async () => setSettings(await loadSyncSettings()), []);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function run(action: () => Promise<SyncResult | void>) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const r = await action();
      if (r) setResult(describe(r));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      load();
    }
  }

  const here = isSyncDevice(settings);
  const syncer = members.find((m) => m.id === settings?.calendar_sync_member_id);
  const children = members.filter((m) => m.role === 'child' && m.auth_user_id);
  const otherParents = members.filter((m) => m.role === 'parent' && m.auth_user_id && m.id !== me.id);
  const configured = here && !!settings?.parent_calendar_id;

  return (
    <View style={styles.section}>
      <ThemedText type="smallBold">Calendar sync</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {here
          ? configured
            ? `This phone writes the family schedule into your calendars. Last synced ${ago(settings?.calendar_synced_at ?? null)}.`
            : 'Choose which calendars to use.'
          : syncer
            ? `${syncer.nickname}'s phone writes the family schedule into the calendars. Only one phone does this, so nothing is added twice.`
            : 'Not set up. One parent’s phone writes the schedule into Apple Calendar: one calendar for the parents, and one per child with only their own events.'}
      </ThemedText>

      {here && (
        <ThemedView type="backgroundElement" style={styles.card}>
          <Row label="Parents" value={settings?.parent_calendar_title} />
          {children.map((c) => (
            <Row key={c.id} label={c.nickname} value={c.calendar_name} />
          ))}
        </ThemedView>
      )}

      <ErrorText message={error} />
      {result && (
        <ThemedText type="small" themeColor="textSecondary">
          {result}
        </ThemedText>
      )}

      {here ? (
        <>
          <Button title={configured ? 'Change calendars' : 'Choose calendars'} onPress={() => setPicking(true)} busy={busy} />
          {configured && (
            <Button variant="secondary" title="Sync now" onPress={() => run(() => syncCalendars({ force: true }))} busy={busy} />
          )}
        </>
      ) : (
        <Button
          title={syncer ? 'Sync from this phone instead' : 'Sync calendars from this phone'}
          onPress={() =>
            run(async () => {
              await makeThisPhoneTheSyncPhone(me);
              setPicking(true);
            })
          }
          busy={busy}
        />
      )}

      {configured && (
        <ThemedView type="backgroundElement" style={styles.card}>
          <ThemedText type="smallBold">Share the calendars (once)</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            In the Calendar app, tap Calendars, then the ⓘ next to a calendar, then Add Person:
          </ThemedText>
          {children.map((c) => (
            <ThemedText key={c.id} type="small">
              • “{c.calendar_name ?? '…'}” → {c.nickname} (view only)
            </ThemedText>
          ))}
          <ThemedText type="small">
            • “{settings?.parent_calendar_title}” →{' '}
            {otherParents.length ? otherParents.map((p) => p.nickname).join(', ') : 'only you'}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Calendars are filled 8 weeks ahead and refresh whenever this app is opened. Change events in this app: edits
            made in Calendar to these entries are overwritten. Nothing else in your calendars is touched.
          </ThemedText>
        </ThemedView>
      )}

      <CalendarPicker
        visible={picking}
        settings={settings}
        kids={children}
        onClose={() => setPicking(false)}
        onSave={(parent, kids) => {
          setPicking(false);
          run(() => applyCalendarChoices(parent, kids));
        }}
      />
    </View>
  );

  function Row({ label, value }: { label: string; value: string | null | undefined }) {
    return (
      <View style={styles.row}>
        <ThemedText type="small">{label}</ThemedText>
        <ThemedText type="small" style={{ color: value ? theme.textSecondary : theme.danger }} numberOfLines={1}>
          {value ?? 'Not chosen'}
        </ThemedText>
      </View>
    );
  }
}

/** Full-screen chooser: one calendar for the parents and one per child. */
function CalendarPicker({
  visible,
  settings,
  kids,
  onClose,
  onSave,
}: {
  visible: boolean;
  settings: SyncSettings | null;
  kids: Member[];
  onClose: () => void;
  onSave: (parent: CalendarChoice, children: Record<string, CalendarChoice>) => void;
}) {
  const theme = useTheme();
  const [options, setOptions] = useState<CalendarOption[]>([]);
  const [choices, setChoices] = useState<Record<string, CalendarChoice>>({});
  const [error, setError] = useState<string | null>(null);

  // Load the phone's calendars and the current choices each time the picker opens.
  const onShow = async () => {
    setError(null);
    try {
      setOptions(await listWritableCalendars());
    } catch (e) {
      setError((e as Error).message);
    }
    const initial: Record<string, CalendarChoice> = {
      parent: settings?.parent_calendar_id ? { kind: 'existing', id: settings.parent_calendar_id } : { kind: 'new' },
    };
    for (const k of kids) initial[k.id] = k.calendar_id ? { kind: 'existing', id: k.calendar_id } : { kind: 'new' };
    setChoices(initial);
  };

  const targets = [
    { key: 'parent', label: 'Parents’ calendar', hint: 'Every event, including parent-only ones.', newTitle: PARENT_CALENDAR_TITLE },
    ...kids.map((k) => ({
      key: k.id,
      label: `${k.nickname}’s calendar`,
      hint: `Only ${k.nickname}’s own events. Share it with ${k.nickname}.`,
      newTitle: childCalendarTitle(k),
    })),
  ];

  const same = (a: CalendarChoice | undefined, b: CalendarChoice) =>
    !!a && a.kind === b.kind && (a.kind === 'new' || (b.kind === 'existing' && a.id === b.id));

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onShow={onShow} onRequestClose={onClose}>
      <ThemedView style={styles.flex}>
        <SafeAreaView style={styles.flex} edges={['top', 'bottom']}>
          <View style={styles.header}>
            <Pressable onPress={onClose} hitSlop={12}>
              <ThemedText>Cancel</ThemedText>
            </Pressable>
            <ThemedText type="smallBold">Choose calendars</ThemedText>
            <Pressable
              hitSlop={12}
              onPress={() => {
                const { parent, ...kidChoices } = choices;
                onSave(parent, kidChoices);
              }}>
              <ThemedText type="smallBold">Save</ThemedText>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.pickerContent}>
            <ErrorText message={error} />
            {targets.map((t) => (
              <View key={t.key} style={styles.group}>
                <ThemedText type="smallBold">{t.label}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {t.hint}
                </ThemedText>
                <ThemedView type="backgroundElement" style={styles.options}>
                  {[{ kind: 'new' } as CalendarChoice, ...options.map((o) => ({ kind: 'existing', id: o.id }) as CalendarChoice)].map(
                    (choice) => {
                      const option = choice.kind === 'existing' ? options.find((o) => o.id === choice.id) : null;
                      const selected = same(choices[t.key], choice);
                      return (
                        <Pressable
                          key={choice.kind === 'new' ? 'new' : choice.id}
                          accessibilityRole="radio"
                          accessibilityState={{ selected }}
                          onPress={() => setChoices((c) => ({ ...c, [t.key]: choice }))}
                          style={({ pressed }) => [styles.option, pressed && { opacity: 0.6 }]}>
                          <View style={[styles.dot, { backgroundColor: option?.color ?? theme.backgroundSelected }]} />
                          <View style={styles.flex}>
                            <ThemedText type="small">{option ? option.title : `New calendar “${t.newTitle}”`}</ThemedText>
                            {option && (
                              <ThemedText type="small" themeColor="textSecondary">
                                {option.account}
                              </ThemedText>
                            )}
                          </View>
                          {selected && <SymbolView name="checkmark" size={16} tintColor={theme.text} />}
                        </Pressable>
                      );
                    },
                  )}
                </ThemedView>
              </View>
            ))}
            <ThemedText type="small" themeColor="textSecondary">
              Switching a calendar removes this app’s entries from the old one. Nothing else in your calendars is changed.
            </ThemedText>
          </ScrollView>
        </SafeAreaView>
      </ThemedView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  section: { gap: Spacing.two, marginTop: Spacing.four },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.three },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
  },
  pickerContent: { padding: Spacing.four, gap: Spacing.four },
  group: { gap: Spacing.one },
  options: { borderRadius: Spacing.three, marginTop: Spacing.two },
  option: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, padding: Spacing.three },
  dot: { width: 12, height: 12, borderRadius: 6 },
});
