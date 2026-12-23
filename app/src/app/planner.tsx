import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActionSheetIOS, ActivityIndicator, Alert, Pressable, type ScrollViewInstance, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView, ScrollView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Readable, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { colorOf, FAMILY_COLOR } from '@/lib/member-colors';
import { loadOccurrences, type Row } from '@/lib/occurrences';
import { DEFAULT_MINUTES, fitIn, planWindow, snap, type Span } from '@/lib/planner';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

const H = 3_600_000;
const FIRST_HOUR = 6;
const LAST_HOUR = 23;
const HOUR_PX = 64;
const GUTTER = 52;
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const hourFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric' });
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

/** Something to fit into the day: one of my to-dos, or (for children) homework. */
type Item = {
  kind: 'task' | 'homework';
  id: string;
  title: string;
  due: number | null;
  start: number | null; // planned start
  minutes: number;
};

const midnight = (offset: number) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset).getTime();
};

/** A planned to-do on the timeline: long-press and drag to move it, tap for options. */
function PlannedBlock({
  item,
  top,
  height,
  onDrop,
  onTap,
  onDragging,
}: {
  item: Item;
  top: number;
  height: number;
  onDrop: (item: Item, dy: number) => void;
  onTap: (item: Item) => void;
  onDragging: (dragging: boolean) => void;
}) {
  const theme = useTheme();
  const offset = useSharedValue(0);
  const lifted = useSharedValue(0);

  // A new position came back from the parent: the block is drawn there, so drop the drag offset.
  useEffect(() => {
    offset.set(0);
  }, [top, offset]);

  const pan = Gesture.Pan()
    .activateAfterLongPress(250)
    .onStart(() => {
      lifted.set(1);
      scheduleOnRN(onDragging, true);
    })
    .onUpdate((e) => {
      offset.set(e.translationY);
    })
    .onEnd((e) => {
      lifted.set(0);
      scheduleOnRN(onDragging, false);
      scheduleOnRN(onDrop, item, e.translationY);
    });
  const tap = Gesture.Tap().onEnd(() => {
    scheduleOnRN(onTap, item);
  });

  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: offset.get() }, { scale: 1 + lifted.get() * 0.03 }],
    zIndex: lifted.get() ? 10 : 2,
    boxShadow: lifted.get() ? '0 8px 18px rgba(31, 42, 55, 0.22)' : '0 1px 2px rgba(31, 42, 55, 0.08)',
  }));

  const start = item.start!;
  return (
    <GestureDetector gesture={Gesture.Exclusive(pan, tap)}>
      <Animated.View
        accessible
        accessibilityRole="button"
        accessibilityLabel={`${item.title}, ${timeFmt.format(start)}, ${item.minutes} minutes. Tap for options.`}
        style={[styles.block, styles.planned, { top, height, backgroundColor: theme.accent }, style]}>
        {height > 44 ? (
          <>
            <Text style={[styles.blockTitle, { color: theme.onAccent }]} numberOfLines={2}>
              {item.kind === 'homework' ? '📚 ' : ''}
              {item.title}
            </Text>
            <Text style={[styles.blockTime, { color: theme.onAccent }]} numberOfLines={1}>
              {timeFmt.format(start)} – {timeFmt.format(start + item.minutes * 60_000)}
            </Text>
          </>
        ) : (
          // Short blocks: the name and the time on one line.
          <Text style={[styles.blockTitle, { color: theme.onAccent }]} numberOfLines={1}>
            {item.kind === 'homework' ? '📚 ' : ''}
            {item.title}
            <Text style={styles.inlineTime}>  {timeFmt.format(start)}</Text>
          </Text>
        )}
      </Animated.View>
    </GestureDetector>
  );
}

/**
 * Plan my day: the day's events on a timeline, and my to-dos (or a child's homework) fitted into
 * the free time. "Fit them in" places them automatically; drag a block to move it.
 */
export default function PlannerScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { member } = useSession();
  const isChild = member?.role === 'child';
  const { day: dayParam } = useLocalSearchParams<{ day?: string }>();
  const [offset, setOffset] = useState(dayParam === 'tomorrow' ? 1 : 0);
  const dayStart = midnight(offset);
  const isToday = offset === 0;

  const [events, setEvents] = useState<Row[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const scroller = useRef<ScrollViewInstance>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const load = useCallback(async () => {
    if (!member) return;
    setLoading(true);
    const from = new Date(dayStart);
    const to = new Date(dayStart + 24 * H);
    const ymd = (t: number) => {
      const d = new Date(t);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    const [{ rows }, { data: tasks }, { data: homework }] = await Promise.all([
      loadOccurrences(from, to),
      supabase
        .from('tasks')
        .select('id, title, due_at, planned_start, planned_minutes, owner_id, approved')
        .eq('status', 'open')
        .or(`owner_id.eq.${member.id}${isChild ? '' : ',owner_id.is.null'}`),
      isChild
        ? supabase
            .from('homework')
            .select('id, subject, description, due_date, planned_start, planned_minutes')
            .eq('member_id', member.id)
            .neq('status', 'done')
            .lte('due_date', ymd(dayStart + 2 * H * 24))
        : Promise.resolve({ data: [] as never[] }),
    ]);
    const inDay = (t: string | null) => (t ? Date.parse(t) >= dayStart && Date.parse(t) < dayStart + 24 * H : false);
    setEvents(rows.filter((r) => r.status !== 'rejected' && !r.all_day));
    setItems([
      // Planned for this day, or not planned at all (planned on another day: left there).
      ...(tasks ?? [])
        .filter((t) => t.approved !== false && (!t.planned_start || inDay(t.planned_start)))
        .map((t) => ({
          kind: 'task' as const,
          id: t.id,
          title: t.title,
          due: t.due_at ? Date.parse(t.due_at) : null,
          start: t.planned_start ? Date.parse(t.planned_start) : null,
          minutes: t.planned_minutes ?? DEFAULT_MINUTES,
        })),
      ...(homework ?? [])
        .filter((h) => !h.planned_start || inDay(h.planned_start))
        .map((h) => ({
          kind: 'homework' as const,
          id: h.id,
          title: h.description ? `${h.subject}: ${h.description}` : h.subject,
          due: Date.parse(`${h.due_date}T08:00:00`),
          start: h.planned_start ? Date.parse(h.planned_start) : null,
          minutes: h.planned_minutes ?? DEFAULT_MINUTES,
        })),
    ]);
    setLoading(false);
  }, [member, dayStart, isChild]);

  // Load on opening and on switching between today and tomorrow (load changes with the day).
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // Open at the window that matters: now (today) or the morning.
  const window = planWindow(dayStart, now, isToday);
  const yOf = (t: number) => ((t - dayStart) / H - FIRST_HOUR) * HOUR_PX;
  const didScroll = useRef<number | null>(null);
  useEffect(() => {
    if (loading || didScroll.current === offset) return;
    didScroll.current = offset;
    setTimeout(() => scroller.current?.scrollTo({ y: Math.max(0, yOf(window.start) - 80), animated: false }), 50);
  });

  // My busy time: events I'm in, whole-family events, and (for parents) errands for the children like drop-offs.
  const busy: Span[] = useMemo(
    () =>
      events
        .filter(
          (e) =>
            !e.people.length ||
            e.people.some((p) => p.id === member?.id) ||
            // A parent errand for the children (drop-off, pickup) is any parent's job; another parent's own event isn't.
            (member?.role === 'parent' && e.visibility === 'parent_only' && e.people.every((p) => p.role === 'child')),
        )
        .map((e) => ({ start: Date.parse(e.starts_at), end: e.ends_at ? Date.parse(e.ends_at) : Date.parse(e.starts_at) + H })),
    [events, member?.id, member?.role],
  );

  async function save(item: Item, change: { start?: number | null; minutes?: number; done?: boolean }) {
    const next = { ...item, start: change.start === undefined ? item.start : change.start, minutes: change.minutes ?? item.minutes };
    setItems((list) => (change.done ? list.filter((i) => i.id !== item.id) : list.map((i) => (i.id === item.id ? next : i))));
    const fields = change.done
      ? { status: 'done' as const }
      : { planned_start: next.start === null ? null : new Date(next.start).toISOString(), planned_minutes: next.minutes };
    const { error } = item.kind === 'task'
      ? await supabase.from('tasks').update(fields).eq('id', item.id)
      : await supabase.from('homework').update(fields).eq('id', item.id);
    if (error) {
      Alert.alert("Couldn't save that", error.message);
      load();
    }
  }

  function fitAll() {
    const placed = fitIn(busy, items, window.start, window.end);
    const unplaced = items.filter((i) => i.start === null && !placed.has(i.id));
    for (const item of items) {
      const start = placed.get(item.id);
      if (start !== undefined) save(item, { start });
    }
    if (unplaced.length) {
      Alert.alert('Not everything fits', `No free gap left for: ${unplaced.map((i) => i.title).join(', ')}. Try shorter times, or tomorrow.`);
    }
  }

  function placeOne(item: Item) {
    const placed = fitIn(busy, [...items.filter((i) => i.id !== item.id && i.start !== null), { ...item, start: null }], window.start, window.end);
    const start = placed.get(item.id);
    if (start === undefined) return Alert.alert('No free gap', `There's no ${item.minutes}-minute gap left. Make it shorter, or plan it tomorrow.`);
    save(item, { start });
  }

  function onDrop(item: Item, dy: number) {
    const moved = snap(item.start! + (dy / HOUR_PX) * H);
    const min = dayStart + FIRST_HOUR * H;
    const max = dayStart + LAST_HOUR * H - item.minutes * 60_000;
    const start = Math.min(Math.max(moved, min), max);
    if (start === item.start) {
      setItems((list) => [...list]); // redraw at the same place
      return;
    }
    save(item, { start });
  }

  function options(item: Item) {
    const lengths = [15, 30, 45, 60, 90];
    const labels = ['15 min', '30 min', '45 min', '1 hour', '1½ hours'];
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: item.title,
        message: item.start ? `${timeFmt.format(item.start)} · ${item.minutes} min. Long-press and drag to move it.` : undefined,
        options: ['Done ✓', ...labels.map((l) => `Take ${l}`), 'Take out of the plan', 'Cancel'],
        cancelButtonIndex: labels.length + 2,
        destructiveButtonIndex: labels.length + 1,
      },
      (i) => {
        if (i === 0) save(item, { done: true });
        else if (i >= 1 && i <= labels.length) save(item, { minutes: lengths[i - 1] });
        else if (i === labels.length + 1) save(item, { start: null });
      },
    );
  }

  function askNbot() {
    const day = isToday ? 'today' : 'tomorrow';
    const ask = isChild
      ? `Help me plan ${day}: look at my events and homework and suggest times for my homework before bedtime.`
      : `Plan my day for ${day}: look at the family calendar, my to-dos and the children's homework, find the free gaps, and suggest a time for each one.`;
    router.navigate({ pathname: '/chat', params: { ask, t: String(Date.now()), voice: '0' } });
  }

  const planned = items.filter((i) => i.start !== null);
  const waiting = items.filter((i) => i.start === null);
  const hours = Array.from({ length: LAST_HOUR - FIRST_HOUR + 1 }, (_, i) => FIRST_HOUR + i);

  return (
    <GestureHandlerRootView style={styles.flex}>
      <ThemedView style={styles.flex}>
        <View style={[styles.head, Readable, { paddingTop: insets.top + Spacing.two }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => router.back()}
            hitSlop={8}
            style={[styles.round, { backgroundColor: theme.surface, borderColor: theme.backgroundSelected }]}>
            <SymbolView name="chevron.left" size={18} weight="semibold" tintColor={theme.text} />
          </Pressable>
          <View style={styles.flex}>
            <ThemedText type="subtitle">{isToday ? 'Plan today' : 'Plan tomorrow'}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {dayFmt.format(dayStart)}
            </ThemedText>
          </View>
        </View>
        <View style={[styles.segmentRow, Readable]}>
          <View style={[styles.segment, { backgroundColor: theme.backgroundElement }]}>
              {['Today', 'Tomorrow'].map((label, i) => (
                <Pressable
                  key={label}
                  accessibilityRole="button"
                  accessibilityState={{ selected: offset === i }}
                  onPress={() => setOffset(i)}
                  style={[styles.segmentItem, offset === i && { backgroundColor: theme.surface }]}>
                  <ThemedText type="small" style={offset === i ? { color: theme.accent, fontWeight: '600' } : undefined}>
                    {label}
                  </ThemedText>
                </Pressable>
              ))}
            </View>
        </View>

        {loading ? (
          <ActivityIndicator style={styles.flex} />
        ) : (
          <ScrollView
            ref={scroller}
            scrollEnabled={!dragging}
            style={Readable}
            contentContainerStyle={{ paddingBottom: 260 + insets.bottom }}>
            <View style={{ height: (LAST_HOUR - FIRST_HOUR) * HOUR_PX + 20, marginTop: 10 }}>
              {hours.map((h) => (
                <View key={h} style={[styles.hourRow, { top: (h - FIRST_HOUR) * HOUR_PX }]}>
                  <Text style={[styles.hourLabel, { color: theme.textSecondary }]}>{hourFmt.format(dayStart + h * H)}</Text>
                  <View style={[styles.hourLine, { backgroundColor: theme.backgroundSelected }]} />
                </View>
              ))}

              {events.map((e) => {
                const start = Math.max(Date.parse(e.starts_at), dayStart + FIRST_HOUR * H);
                const end = e.ends_at ? Date.parse(e.ends_at) : start + H;
                const top = yOf(start);
                const height = Math.max(22, yOf(end) - top - 2);
                const colors = e.people.length ? e.people.map(colorOf) : [FAMILY_COLOR];
                return (
                  <View
                    key={`${e.event_id}:${e.occurrence_date}`}
                    accessible
                    accessibilityLabel={`${e.title}, ${timeFmt.format(start)} to ${timeFmt.format(end)}`}
                    style={[styles.block, { top, height, backgroundColor: theme.surface, borderColor: theme.backgroundSelected }]}>
                    <View style={styles.colorBar}>
                      {colors.map((c, i) => (
                        <View key={i} style={[styles.flex, { backgroundColor: c }]} />
                      ))}
                    </View>
                    <View style={styles.blockBody}>
                      <Text style={[styles.blockTitle, { color: theme.text }]} numberOfLines={height > 40 ? 2 : 1}>
                        {e.title}
                      </Text>
                      {height > 30 && (
                        <Text style={[styles.blockTime, { color: theme.textSecondary }]} numberOfLines={1}>
                          {timeFmt.format(start)} – {timeFmt.format(end)}
                          {e.people.length ? ` · ${e.people.map((p) => p.nickname).join(', ')}` : ''}
                        </Text>
                      )}
                    </View>
                  </View>
                );
              })}

              {planned.map((item) => {
                const top = yOf(item.start!);
                return (
                  <PlannedBlock
                    key={`${item.kind}:${item.id}`}
                    item={item}
                    top={top}
                    height={Math.max(24, (item.minutes / 60) * HOUR_PX - 2)}
                    onDrop={onDrop}
                    onTap={options}
                    onDragging={setDragging}
                  />
                );
              })}

              {isToday && now > dayStart + FIRST_HOUR * H && now < dayStart + LAST_HOUR * H && (
                <View pointerEvents="none" style={[styles.nowLine, { top: yOf(now) }]}>
                  <View style={[styles.nowDot, { backgroundColor: theme.today }]} />
                  <View style={[styles.flex, { height: 2, backgroundColor: theme.today }]} />
                </View>
              )}
            </View>
          </ScrollView>
        )}

        {/* What still needs a time: tap one to place it, or fit them all in. */}
        <View style={[styles.tray, Readable, { paddingBottom: insets.bottom + Spacing.two, backgroundColor: theme.surface, borderColor: theme.backgroundSelected }]}>
          <View style={styles.trayHead}>
            <ThemedText type="smallBold">
              {waiting.length ? `To fit in (${waiting.length})` : items.length ? 'Everything has a time ✨' : 'No to-dos for this day'}
            </ThemedText>
            <Pressable accessibilityRole="button" onPress={askNbot} hitSlop={8}>
              <ThemedText type="small" style={{ color: theme.accent }}>
                Ask nBOT
              </ThemedText>
            </Pressable>
          </View>
          {waiting.length > 0 && (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                {waiting.map((item) => (
                  <Pressable
                    key={`${item.kind}:${item.id}`}
                    accessibilityRole="button"
                    accessibilityHint="Places it in the next free gap"
                    onPress={() => placeOne(item)}
                    onLongPress={() => options(item)}
                    style={({ pressed }) => [styles.chip, { backgroundColor: theme.accentSoft }, pressed && { opacity: 0.6 }]}>
                    <ThemedText type="small" numberOfLines={1} style={{ color: theme.accent, maxWidth: 200 }}>
                      {item.kind === 'homework' ? '📚 ' : '＋ '}
                      {item.title} · {item.minutes} min
                    </ThemedText>
                  </Pressable>
                ))}
              </ScrollView>
              <Pressable
                accessibilityRole="button"
                onPress={fitAll}
                style={({ pressed }) => [styles.fitButton, { backgroundColor: theme.accent }, pressed && { opacity: 0.8 }]}>
                <Text style={[styles.fitText, { color: theme.onAccent }]}>✨ Fit them all in</Text>
              </Pressable>
            </>
          )}
        </View>
      </ThemedView>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, paddingHorizontal: Spacing.four, paddingBottom: Spacing.two },
  round: { width: 40, height: 40, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  segmentRow: { paddingHorizontal: Spacing.four, paddingBottom: Spacing.two },
  segment: { flexDirection: 'row', borderRadius: 999, padding: 3, alignSelf: 'flex-start' },
  segmentItem: { borderRadius: 999, paddingHorizontal: Spacing.two + 2, paddingVertical: 6 },
  hourRow: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', height: 16, marginTop: -8 },
  hourLabel: { width: GUTTER, textAlign: 'right', paddingRight: Spacing.two, fontSize: 12 },
  hourLine: { flex: 1, height: StyleSheet.hairlineWidth, marginRight: Spacing.three },
  block: {
    position: 'absolute',
    left: GUTTER + 4,
    right: Spacing.three,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    flexDirection: 'row',
  },
  planned: { borderWidth: 0, paddingHorizontal: Spacing.two + 2, paddingVertical: 4, flexDirection: 'column', left: GUTTER + 24 },
  colorBar: { width: 4 },
  blockBody: { flex: 1, paddingHorizontal: Spacing.two, paddingVertical: 4 },
  blockTitle: { fontSize: 14, fontWeight: '600' },
  blockTime: { fontSize: 12, marginTop: 1, opacity: 0.85 },
  inlineTime: { fontSize: 12, fontWeight: '400', opacity: 0.85 },
  nowLine: { position: 'absolute', left: GUTTER - 4, right: Spacing.three, flexDirection: 'row', alignItems: 'center', marginTop: -4, zIndex: 20 },
  nowDot: { width: 9, height: 9, borderRadius: 5 },
  tray: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.three,
    paddingHorizontal: Spacing.four,
    gap: Spacing.two,
    boxShadow: '0 -4px 18px rgba(31, 42, 55, 0.08)',
  },
  trayHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  chips: { gap: Spacing.two },
  chip: { borderRadius: 999, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  fitButton: { borderRadius: 14, alignItems: 'center', paddingVertical: Spacing.three },
  fitText: { fontSize: 16, fontWeight: '600' },
});
