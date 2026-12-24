import { FunctionsHttpError } from '@supabase/supabase-js';
import { Link, router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Animated, KeyboardAvoidingView, Platform, Pressable, RefreshControl, SectionList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AskBar } from '@/components/ask-bar';
import { useEventActions } from '@/components/event-actions';
import { EventRequest, type EventRequestBody } from '@/components/event-request';
import { EventRow } from '@/components/event-row';
import { HelperTiles } from '@/components/helper-tiles';
import { HomeZoneCard } from '@/components/home-zone-card';
import { LaterList } from '@/components/later-list';
import { MorningCard } from '@/components/morning-card';
import { SetupChecklist } from '@/components/setup-checklist';
import { Button } from '@/components/form';
import { TodoChecklist } from '@/components/todo-checklist';
import { TodoRequest } from '@/components/todo-request';
import { type EditableTodo, TodoEdit } from '@/components/todo-edit';
import { TodayStrip } from '@/components/today-strip';
import { TopFade } from '@/components/top-fade';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Readable, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { syncCalendars } from '@/lib/calendar-sync';
import { groupByDay } from '@/lib/day-groups';
import { addDays, localDate } from '@/lib/month-grid';
import { loadOccurrences, type Person, type Row } from '@/lib/occurrences';
import { useSession } from '@/lib/session';
import { helpersFor, type Helper } from '@/lib/helpers';
import { suggestionsFor } from '@/lib/suggestions';
import { EVENT_TEMPLATES, type EventTemplate, repeatLabel, TODO_TEMPLATES, type TodoTemplate } from '@/lib/templates';
import { supabase } from '@/lib/supabase';
import { useTabBarLayout, useTabBarScroll } from '@/lib/tab-bar';
import { syncNextUpWidget } from '@/lib/widget-sync';
import { askInChat } from '@/lib/ask-in-chat';
import { buildTodoList, endOfToday, summaryLine, type HomeworkRow, type TaskRow, type TodoItem } from '@/lib/todos';

type PendingEvent = {
  id: string;
  title: string;
  starts_at: string;
  all_day: boolean;
  repeat_days: number[] | null;
  repeat_month_day: number | null;
  people: Person[];
};

const DAYS = 7;
const LATER_DAYS = 60;
const LATER_COUNT = 5;
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
/** Makes each "Plan my day" a new question in Chat. */
const questionId = () => String(Date.now());
const deviceTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Today: today's events as big swipeable cards, then the rest of the week as a list,
 * with a bar at the bottom to ask the assistant. RLS decides what each person sees.
 */
export default function TodayScreen() {
  const theme = useTheme();
  const { member } = useSession();
  const isParent = member?.role === 'parent';
  const insets = useSafeAreaInsets();
  // Scrolling down hides the tab bar and the ask bar together; scrolling up brings both back.
  const tabBar = useTabBarScroll();
  const { space: tabBarSpace } = useTabBarLayout();
  const [askBarHeight, setAskBarHeight] = useState(64);
  const isChild = member?.role === 'child';
  const isHelper = member?.role === 'helper'; // sees only what's assigned to them; asks nBOT a few times a day
  const [events, setEvents] = useState<Row[]>([]);
  const [laterEvents, setLaterEvents] = useState<Row[]>([]); // the next few events after this week
  const [waiting, setWaiting] = useState<PendingEvent[]>([]); // events children added, for a parent to OK
  const [refreshing, setRefreshing] = useState(false);
  const [loadedAt, setLoadedAt] = useState(() => new Date());
  const [people, setPeople] = useState<Person[]>([]);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [homework, setHomework] = useState<HomeworkRow[]>([]);

  const load = useCallback(async () => {
    setRefreshing(true);
    const now = new Date();
    // From the start of today, so earlier events today still show.
    const from = new Date(now);
    from.setHours(0, 0, 0, 0);
    const to = new Date(from.getTime() + DAYS * 24 * 60 * 60 * 1000);
    // To-dos still open, or ticked off today; homework due by tomorrow, or ticked off today.
    const tomorrow = addDays(localDate(now, deviceTimeZone), 1);
    const [{ rows, people }, afterWeek, { data: pending }, { data: taskRows }, { data: homeworkRows }] = await Promise.all([
      // A day either side: an all-day event is on its date at home, which can start before (or
      // after) midnight here when the phone is away. groupByDay keeps only this week's days.
      loadOccurrences(new Date(from.getTime() - DAY_MS), new Date(to.getTime() + DAY_MS)),
      // After this week, up to two months ahead.
      loadOccurrences(to, new Date(to.getTime() + LATER_DAYS * 24 * 60 * 60 * 1000)),
      isParent
        ? supabase
            .from('events')
            .select('id, title, starts_at, all_day, repeat_days, repeat_month_day, event_members(member_id)')
            .eq('status', 'pending')
            .order('starts_at')
        : Promise.resolve({ data: [] }),
      supabase
        .from('tasks')
        .select('id, title, due_at, status, owner_id, updated_at, approved, created_by')
        .or(`status.eq.open,updated_at.gte.${from.toISOString()}`),
      supabase
        .from('homework')
        .select('id, subject, description, due_date, status, member_id, updated_at')
        .or(`and(status.neq.done,due_date.lte.${tomorrow}),updated_at.gte.${from.toISOString()}`),
    ]);
    const person = (id: string) => people.find((p) => p.id === id);
    setWaiting(
      (pending ?? []).map(({ event_members, ...e }) => ({
        ...e,
        people: event_members.map((l) => person(l.member_id)).filter((p): p is Person => !!p),
      })),
    );
    setEvents(rows);
    setLaterEvents(
      [...afterWeek.rows]
        .filter((r) => r.status !== 'rejected')
        .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
        .slice(0, LATER_COUNT),
    );
    setPeople(people);
    setTasks(taskRows ?? []);
    setHomework(homeworkRows ?? []);
    setLoadedAt(now);
    setRefreshing(false);
  }, [isParent]);

  async function review(e: PendingEvent, approve: boolean) {
    setWaiting((w) => w.filter((x) => x.id !== e.id));
    // On the server, so the child gets a push with the answer.
    const { error } = await supabase.functions.invoke('review-event', {
      body: { event_id: e.id, decision: approve ? 'approve' : 'decline' },
    });
    if (error) {
      const body = error instanceof FunctionsHttpError ? await error.context.json().catch(() => null) : null;
      Alert.alert("Couldn't update it", body?.error ?? 'Check your connection and try again.');
    }
    if (approve) syncCalendars().catch((err: Error) => console.warn('Calendar sync failed:', err.message));
    load();
  }

  function confirmDecline(e: PendingEvent) {
    Alert.alert(`Decline “${e.title}”?`, 'It is removed from their schedule.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Decline', style: 'destructive', onPress: () => review(e, false) },
    ]);
  }

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const sections = useMemo(() => groupByDay(events, loadedAt, deviceTimeZone, DAYS), [events, loadedAt]);

  const todayEvents = useMemo(() => sections[0]?.data ?? [], [sections]);
  const comingUp = sections.slice(1);
  // A whole empty week reads better as one line than six "Nothing planned".
  const weekEmpty = comingUp.every((d) => !d.data.length);
  const later = comingUp.find((d) => d.data.length)?.data[0] ?? null;
  const pendingLabel = isParent ? 'needs your OK (above)' : 'waiting for a parent';
  const names = useMemo(() => people.map((p) => p.nickname), [people]);
  // Parents answer helpers' to-do requests under "Waiting for your OK"; the helper sees them as waiting.
  const waitingTasks = isParent ? tasks.filter((t) => t.approved === false && t.status === 'open') : [];
  const listTasks = isParent ? tasks.filter((t) => t.approved !== false) : tasks;
  // A helper's quick-add forms: an event (from a template or blank) or a to-do template.
  const [eventTemplate, setEventTemplate] = useState<EventTemplate | null>(null);
  const [todoTemplate, setTodoTemplate] = useState<TodoTemplate | null>(null);
  const [editingTodo, setEditingTodo] = useState<EditableTodo | null>(null);
  // Tap an event: details, and Edit / Delete (parents) or Withdraw (your own waiting request).
  const eventActions = useEventActions({ isParent, members: people, onChanged: load });

  /**
   * Long-press to change: parents anything; children their own homework and to-dos they added;
   * helpers to-dos they added. (A job a parent gave them can only be ticked off.)
   */
  const canChange = (item: TodoItem) =>
    isParent ||
    (item.kind === 'task'
      ? tasks.find((t) => t.id === item.id)?.created_by === member?.id
      : item.who?.id === member?.id);
  function editTodo(item: TodoItem) {
    if (item.kind === 'task') {
      const t = tasks.find((x) => x.id === item.id);
      if (t) setEditingTodo({ kind: 'task', id: t.id, title: t.title, due_at: t.due_at, owner_id: t.owner_id });
    } else {
      const h = homework.find((x) => x.id === item.id);
      if (h) setEditingTodo({ kind: 'homework', id: h.id, subject: h.subject, description: h.description, due_date: h.due_date });
    }
  }
  const todos = useMemo(
    () => buildTodoList(listTasks, homework, people, loadedAt, deviceTimeZone),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- listTasks is derived from tasks
    [tasks, homework, people, loadedAt, isParent],
  );

  // Keep the Home Screen / Lock Screen widget in step with what Today shows.
  useEffect(() => {
    if (!member) return;
    syncNextUpWidget(
      todayEvents,
      later,
      todos.filter((t) => !t.done && !t.pending && (t.who === null || t.who.id === member.id)).map((t) => t.title),
    );
  }, [todayEvents, later, todos, member]);

  /** Tick off (or un-tick) a to-do or homework; shown at once, undone if saving fails. */
  async function toggle(item: TodoItem) {
    const stamp = new Date().toISOString();
    const flip = <T extends { id: string; status: string; updated_at: string }>(list: T[], status: string) =>
      list.map((x) => (x.id === item.id ? { ...x, status, updated_at: stamp } : x));
    const before = { tasks, homework };
    let error;
    if (item.kind === 'task') {
      const status = item.done ? 'open' : 'done';
      setTasks((t) => flip(t, status));
      ({ error } = await supabase.from('tasks').update({ status }).eq('id', item.id));
    } else {
      const status = item.done ? 'todo' : 'done';
      setHomework((h) => flip(h, status));
      ({ error } = await supabase.from('homework').update({ status }).eq('id', item.id));
    }
    if (error) {
      setTasks(before.tasks);
      setHomework(before.homework);
      Alert.alert("Couldn't save that", error.message);
    }
  }

  /** A helper's request (event or to-do) goes to the server, which saves it and tells the parents. */
  async function helperRequest(body: Record<string, unknown>) {
    const { error } = await supabase.functions.invoke('helper-request', { body });
    if (error) {
      const msg = error instanceof FunctionsHttpError ? (await error.context.json().catch(() => null))?.error : null;
      Alert.alert("Couldn't send it", msg ?? 'Check your connection and try again.');
      return false;
    }
    load();
    return true;
  }

  async function requestEvent(e: EventRequestBody) {
    const ok = await helperRequest({ kind: 'event', ...e });
    if (ok) {
      setEventTemplate(null);
      Alert.alert('Sent', 'A parent will approve it, then it goes on the calendar.');
    }
    return ok;
  }

  /** A parent answers a helper's to-do request. */
  async function reviewTask(t: TaskRow, approve: boolean) {
    setTasks((list) => (approve ? list.map((x) => (x.id === t.id ? { ...x, approved: true } : x)) : list.filter((x) => x.id !== t.id)));
    const { error } = await supabase.functions.invoke('review-event', {
      body: { task_id: t.id, decision: approve ? 'approve' : 'decline' },
    });
    if (error) {
      const body = error instanceof FunctionsHttpError ? await error.context.json().catch(() => null) : null;
      Alert.alert("Couldn't update it", body?.error ?? 'Check your connection and try again.');
    }
    load();
  }

  /** A quick to-do, due today: for the person adding it, or someone a parent picks. Helpers ask a parent. */
  async function addTodo(title: string, ownerId?: string) {
    if (!member) return false;
    if (isHelper) return helperRequest({ kind: 'task', title, due_at: endOfToday(new Date()) });
    const { data, error } = await supabase
      .from('tasks')
      .insert({ household_id: member.household_id, owner_id: ownerId ?? member.id, title, due_at: endOfToday(new Date()) })
      .select('id, title, due_at, status, owner_id, updated_at, approved, created_by')
      .single();
    if (error || !data) {
      Alert.alert("Couldn't add it", error?.message ?? 'Please try again.');
      return false;
    }
    setTasks((t) => [...t, data]);
    return true;
  }

  /** A family helper tile opens Chat with its request (or the photo picker, or the Tutor). */
  function pickHelper(h: Helper) {
    if (h.ask && !h.tutor && !h.photo) return askInChat(h.ask);
    const params = h.tutor ? { tutor: '1', t: questionId() } : { snap: h.photo!, t: questionId() };
    router.navigate({ pathname: '/chat', params });
  }
  const helpers = helpersFor(member?.role);

  /** Ask the assistant to fit the day's to-dos and homework around the calendar. */
  /** "Plan my day" / "Plan tomorrow": the planner timeline. */
  function planDay(evening: boolean) {
    router.push({ pathname: '/planner', params: { day: evening ? 'tomorrow' : 'today' } });
  }

  return (
    <ThemedView style={styles.flex}>
          {/* The list runs under the status bar and behind the ask bar and tab bar, which float over it. */}
          <SectionList
            sections={weekEmpty ? [] : comingUp}
            keyExtractor={(e) => `${e.event_id}:${e.occurrence_date}`}
            style={Readable}
            // Day headings scroll away (they'd otherwise stick under the clock).
            stickySectionHeadersEnabled={false}
            contentContainerStyle={[
              styles.list,
              { paddingTop: insets.top + Spacing.two, paddingBottom: tabBarSpace + askBarHeight + Spacing.two },
            ]}
            scrollIndicatorInsets={{ top: insets.top, bottom: tabBarSpace }}
            onScroll={tabBar.onScroll}
            scrollEventThrottle={16}
            keyboardShouldPersistTaps="handled"
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} />}
            ListHeaderComponent={
              <View style={styles.header}>
                <MorningCard
                  name={member?.nickname}
                  now={loadedAt}
                  summary={summaryLine(todayEvents.length, todos, member?.id, isParent)}
                  onPlan={isHelper ? undefined : planDay}
                />
                {isParent && member && <SetupChecklist memberId={member.id} />}
                {isParent && <HomeZoneCard onChanged={load} />}

                <View style={styles.sectionHead}>
                  <ThemedText type="smallBold" style={{ color: theme.today }}>
                    TODAY
                  </ThemedText>
                  {todayEvents.length > 0 && (
                    <ThemedText type="small" themeColor="textSecondary">
                      {todayEvents.length} {todayEvents.length === 1 ? 'event' : 'events'}
                    </ThemedText>
                  )}
                </View>
                <TodayStrip events={todayEvents} later={later} pendingLabel={pendingLabel} onPressEvent={eventActions.open} />

                <TodoChecklist
                  items={todos}
                  meId={member?.id}
                  isParent={isParent}
                  onToggle={toggle}
                  onLongPress={editTodo}
                  canChange={canChange}
                  assignees={isParent ? [...people.filter((p) => p.id === member?.id), ...people.filter((p) => p.id !== member?.id && p.role !== 'parent')] : []}
                  onAdd={addTodo}
                />
                {isHelper && (
                  <View style={styles.helpers}>
                    <ThemedText type="smallBold" themeColor="textSecondary">
                      QUICK ADD · A PARENT APPROVES
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      Events
                    </ThemedText>
                    <HelperTiles
                      helpers={EVENT_TEMPLATES.map((t) => ({ ...t, title: t.title || 'Something else', subtitle: t.title ? t.subtitle : 'Any event' }))}
                      onPick={(h) => setEventTemplate(EVENT_TEMPLATES.find((t) => t.id === h.id)!)}
                    />
                    <ThemedText type="small" themeColor="textSecondary">
                      To-dos
                    </ThemedText>
                    <HelperTiles
                      helpers={TODO_TEMPLATES}
                      onPick={(h) => setTodoTemplate(TODO_TEMPLATES.find((t) => t.id === h.id)!)}
                    />
                  </View>
                )}

                {helpers.length > 0 && (
                  <View style={styles.helpers}>
                    <ThemedText type="smallBold" themeColor="textSecondary">
                      NBOT CAN HELP
                    </ThemedText>
                    <HelperTiles helpers={helpers} onPick={pickHelper} />
                  </View>
                )}

                {waiting.length + waitingTasks.length > 0 && (
                  <View style={styles.waiting}>
                    <ThemedText type="smallBold">Waiting for your OK</ThemedText>
                    {waiting.map((e) => (
                      <View key={e.id} style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.accent }]}>
                        <ThemedText type="smallBold">{e.title}</ThemedText>
                        <ThemedText type="small" themeColor="textSecondary">
                          {[
                            e.people.map((p) => p.nickname).join(', ') || 'Family',
                            dayFmt.format(new Date(e.starts_at)) +
                              (e.all_day ? '' : `, ${timeFmt.format(new Date(e.starts_at))}`),
                            repeatLabel(e.repeat_days, e.repeat_month_day),
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </ThemedText>
                        <View style={styles.buttons}>
                          <View style={styles.flex}>
                            <Button title="Approve" onPress={() => review(e, true)} />
                          </View>
                          <View style={styles.flex}>
                            <Button variant="secondary" title="Decline" onPress={() => confirmDecline(e)} />
                          </View>
                        </View>
                      </View>
                    ))}
                    {waitingTasks.map((t) => (
                      <View key={t.id} style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.accent }]}>
                        <ThemedText type="smallBold">{t.title}</ThemedText>
                        <ThemedText type="small" themeColor="textSecondary">
                          {`${people.find((p) => p.id === t.owner_id)?.nickname ?? 'Someone'} asks to add this to-do`}
                        </ThemedText>
                        <View style={styles.buttons}>
                          <View style={styles.flex}>
                            <Button title="Approve" onPress={() => reviewTask(t, true)} />
                          </View>
                          <View style={styles.flex}>
                            <Button variant="secondary" title="Decline" onPress={() => reviewTask(t, false)} />
                          </View>
                        </View>
                      </View>
                    ))}
                  </View>
                )}

                <View style={[styles.sectionHead, styles.comingUpHead]}>
                  <ThemedText type="smallBold" themeColor="textSecondary">
                    COMING UP
                  </ThemedText>
                  <Link href="/calendar" asChild>
                    <Pressable accessibilityRole="button" hitSlop={8}>
                      <ThemedText type="smallBold" style={{ color: theme.accent }}>
                        Full calendar ›
                      </ThemedText>
                    </Pressable>
                  </Link>
                </View>
              </View>
            }
            renderSectionHeader={({ section }) => (
              <ThemedView style={[styles.dayHeader, { borderBottomColor: theme.backgroundSelected }]}>
                <ThemedText type="smallBold">{section.title}</ThemedText>
              </ThemedView>
            )}
            ListFooterComponent={
              <>
                {weekEmpty && !isParent && (
                  <ThemedText type="small" themeColor="textSecondary" style={styles.emptyWeek}>
                    Nothing planned this week
                  </ThemedText>
                )}
                {weekEmpty && isParent && (
                  <View style={[styles.emptyCard, { backgroundColor: theme.surface }]}>
                    <ThemedText type="smallBold">Nothing planned this week yet</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      Tell nBOT what&apos;s coming up, like “Swimming every Tuesday at 4”, or snap a school notice and
                      nBOT adds its dates.
                    </ThemedText>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => pickHelper(helpers.find((h) => h.id === 'snap')!)}
                      style={({ pressed }) => [styles.pill, { backgroundColor: theme.accentSoft, opacity: pressed ? 0.7 : 1 }]}>
                      <ThemedText type="smallBold" style={{ color: theme.accent }}>
                        📸 Snap a notice
                      </ThemedText>
                    </Pressable>
                  </View>
                )}
                <LaterList events={laterEvents} onPress={eventActions.open} />
              </>
            }
            renderSectionFooter={({ section }) =>
              section.data.length ? null : (
                <ThemedText type="small" themeColor="textSecondary" style={styles.empty}>
                  Nothing planned
                </ThemedText>
              )
            }
            renderItem={({ item }) => (
              <EventRow item={item} pendingLabel={pendingLabel} emoji={isChild} onPress={eventActions.open} />
            )}
          />
          <TopFade />
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            pointerEvents="box-none"
            style={[styles.askDock, Readable, { bottom: tabBarSpace - Spacing.two }]}>
            <Animated.View
              style={
                tabBar.shown && {
                  opacity: tabBar.shown,
                  transform: [{ translateY: tabBar.shown.interpolate({ inputRange: [0, 1], outputRange: [tabBarSpace + askBarHeight, 0] }) }],
                }
              }
              onLayout={(e) => setAskBarHeight(e.nativeEvent.layout.height)}>
              <AskBar suggestions={suggestionsFor(member?.role)} names={names} />
            </Animated.View>
          </KeyboardAvoidingView>
          {/* Mounted only while open, so each request starts empty. */}
          {isHelper && eventTemplate && (
            <EventRequest
              visible
              template={eventTemplate.title ? eventTemplate : undefined}
              onClose={() => setEventTemplate(null)}
              onSend={requestEvent}
            />
          )}
          {isHelper && todoTemplate && (
            <TodoRequest
              template={todoTemplate}
              onClose={() => setTodoTemplate(null)}
              onSend={async (title, dueAt) => {
                const ok = await helperRequest({ kind: 'task', title, ...(dueAt ? { due_at: dueAt } : {}) });
                if (ok) setTodoTemplate(null);
                return ok;
              }}
            />
          )}
          {eventActions.form}
          {editingTodo && (
            <TodoEdit
              item={editingTodo}
              assignees={isParent ? [...people.filter((p) => p.id === member?.id), ...people.filter((p) => p.id !== member?.id && p.role !== 'parent')] : []}
              onClose={() => setEditingTodo(null)}
              onSaved={() => {
                setEditingTodo(null);
                load();
              }}
            />
          )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  askDock: { position: 'absolute', left: 0, right: 0 },
  list: { paddingHorizontal: Spacing.four, paddingBottom: Spacing.four },
  header: { gap: Spacing.three, marginBottom: Spacing.one, paddingTop: Spacing.two },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: -Spacing.one },
  comingUpHead: { marginTop: Spacing.two },
  dayHeader: { paddingTop: Spacing.three, paddingBottom: Spacing.one, borderBottomWidth: StyleSheet.hairlineWidth },
  empty: { paddingVertical: Spacing.two, paddingLeft: 72 },
  emptyWeek: { paddingVertical: Spacing.three },
  emptyCard: { borderRadius: 20, padding: Spacing.three, gap: Spacing.one, marginTop: Spacing.two },
  pill: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, marginTop: Spacing.one },
  waiting: { gap: Spacing.two },
  helpers: { gap: Spacing.two },
  card: { padding: Spacing.three, borderRadius: 20, gap: Spacing.one, borderWidth: 1.5 },
  buttons: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.one },
});
