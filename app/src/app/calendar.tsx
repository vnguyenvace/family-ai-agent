import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, SectionList, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useEventActions } from '@/components/event-actions';
import { EventRow } from '@/components/event-row';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Readable, Spacing, WideScreen } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { colorOf, FAMILY_COLOR } from '@/lib/member-colors';
import { addDays, byLocalDate, localDate, monthGrid, monthStart } from '@/lib/month-grid';
import { loadOccurrences, type Row } from '@/lib/occurrences';
import { useSession } from '@/lib/session';

type View3 = 'list' | 'month' | 'year';

const WEEK_STARTS_ON = 1; // Monday
const deviceTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const monthFmt = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortMonthFmt = new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' });
const dayTitleFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const weekdayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'narrow', timeZone: 'UTC' });

const noon = (date: string) => new Date(`${date}T12:00:00Z`);
/** Local midnight at the start of a 'YYYY-MM-DD' date on this phone. */
const localMidnight = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const partsOf = (date: string) => ({ year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) });

/** The whole family calendar, like Apple Calendar: a list, a month grid and a year at a glance. */
export default function CalendarScreen() {
  const theme = useTheme();
  const { member } = useSession();
  const isParent = member?.role === 'parent';
  const today = localDate(new Date(), deviceTimeZone);
  const wide = useWindowDimensions().width >= WideScreen; // e.g. the iPhone Duo unfolded; updates on fold/unfold

  const [view, setView] = useState<View3>('month');
  const [cursor, setCursor] = useState(() => partsOf(today)); // the month (or year) on screen
  const [selected, setSelected] = useState(today);
  const [loaded, setLoaded] = useState<{ key: string; rows: Row[] }>({ key: '', rows: [] });

  const grid = useMemo(() => monthGrid(cursor.year, cursor.month, WEEK_STARTS_ON), [cursor]);

  // What to fetch: the whole year in Year view, otherwise the weeks the month grid shows.
  const range = useMemo(() => {
    if (view === 'year') return { from: `${cursor.year}-01-01`, to: `${cursor.year + 1}-01-01` };
    return { from: grid[0][0], to: addDays(grid[grid.length - 1][6], 1) };
  }, [view, cursor, grid]);

  // `version` goes up after an edit, to load the same range again.
  const [version, setVersion] = useState(0);
  const [people, setPeople] = useState<{ id: string; nickname: string; role?: string }[]>([]);
  const key = `${range.from}/${range.to}/${version}`;
  useEffect(() => {
    let current = true;
    // A day either side, for all-day events on their date at home when this phone is away.
    loadOccurrences(localMidnight(addDays(range.from, -1)), localMidnight(addDays(range.to, 1))).then(({ rows, people }) => {
      if (!current) return;
      setLoaded({ key: `${range.from}/${range.to}/${version}`, rows });
      setPeople(people);
    });
    return () => {
      current = false; // a newer range was asked for; ignore this answer
    };
  }, [range.from, range.to, version]);
  // Tap an event: details, and Edit / Delete (parents) or Withdraw (your own waiting request).
  const eventActions = useEventActions({ isParent, members: people, onChanged: () => setVersion((v) => v + 1) });
  const loading = loaded.key !== key;

  const byDate = useMemo(() => byLocalDate(loaded.rows, deviceTimeZone), [loaded.rows]);

  function shift(n: number) {
    if (view === 'year') setCursor((c) => ({ ...c, year: c.year + n }));
    else {
      const next = partsOf(monthStart(cursor.year, cursor.month + n));
      setCursor(next);
      setSelected(next.year === partsOf(today).year && next.month === partsOf(today).month ? today : monthStart(next.year, next.month));
    }
  }

  function goToday() {
    setCursor(partsOf(today));
    setSelected(today);
  }

  function openMonth(month: number) {
    setCursor({ year: cursor.year, month });
    setSelected(monthStart(cursor.year, month) <= today && today < monthStart(cursor.year, month + 1) ? today : monthStart(cursor.year, month));
    setView('month');
  }

  const pendingLabel = isParent ? 'needs your OK (Today tab)' : 'waiting for a parent';
  const navTitle = view === 'year' ? String(cursor.year) : monthFmt.format(noon(monthStart(cursor.year, cursor.month)));

  return (
    <ThemedView style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top', 'bottom']}>
        <View style={[styles.flex, Readable]}>
        <View style={styles.topBar}>
          <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.back()}>
            <ThemedText style={[styles.link, { color: theme.accent }]}>‹ Today</ThemedText>
          </Pressable>
          <ThemedText type="smallBold" numberOfLines={1} maxFontSizeMultiplier={1.3}>
            Full calendar
          </ThemedText>
          <Pressable accessibilityRole="button" hitSlop={8} onPress={goToday}>
            <ThemedText style={[styles.link, { color: theme.accent }]}>Go to today</ThemedText>
          </Pressable>
        </View>

        <View style={[styles.segments, { backgroundColor: theme.backgroundElement }]}>
          {(['list', 'month', 'year'] as const).map((v) => (
            <Pressable
              key={v}
              accessibilityRole="button"
              accessibilityState={{ selected: view === v }}
              onPress={() => setView(v)}
              style={[styles.segment, view === v && { backgroundColor: theme.background }]}>
              <ThemedText type="smallBold" maxFontSizeMultiplier={1.6}>{v === 'list' ? 'List' : v === 'month' ? 'Month' : 'Year'}</ThemedText>
            </Pressable>
          ))}
        </View>

        <View style={styles.nav}>
          <Pressable accessibilityRole="button" accessibilityLabel="Previous" hitSlop={12} onPress={() => shift(-1)}>
            <ThemedText style={[styles.arrow, { color: theme.accent }]}>‹</ThemedText>
          </Pressable>
          <View style={styles.navTitle}>
            <ThemedText type="subtitle" numberOfLines={1} adjustsFontSizeToFit style={styles.navText}>
              {navTitle}
            </ThemedText>
            {loading && <ActivityIndicator size="small" />}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Next" hitSlop={12} onPress={() => shift(1)}>
            <ThemedText style={[styles.arrow, { color: theme.accent }]}>›</ThemedText>
          </Pressable>
        </View>

        {view === 'month' && (
          <ScrollView contentContainerStyle={styles.pad}>
            <View style={styles.week}>
              {grid[0].map((d) => (
                <ThemedText key={d} type="small" themeColor="textSecondary" style={styles.weekday} maxFontSizeMultiplier={1.4}>
                  {weekdayFmt.format(noon(d))}
                </ThemedText>
              ))}
            </View>
            {grid.map((week) => (
              <View key={week[0]} style={[styles.week, { borderTopColor: theme.backgroundSelected }, styles.weekLine]}>
                {week.map((d) => {
                  const inMonth = partsOf(d).month === cursor.month;
                  const isToday = d === today;
                  const isSelected = d === selected;
                  const colors = dotColors(byDate.get(d) ?? []);
                  return (
                    <Pressable
                      key={d}
                      accessibilityRole="button"
                      accessibilityLabel={dayTitleFmt.format(noon(d))}
                      onPress={() => setSelected(d)}
                      style={[styles.cell, wide && styles.cellWide]}>
                      <View
                        style={[
                          styles.dayCircle,
                          isSelected && { backgroundColor: isToday ? theme.today : theme.accent },
                        ]}>
                        <ThemedText
                          type="small"
                          maxFontSizeMultiplier={1.4}
                          style={[
                            !inMonth && { opacity: 0.35 },
                            isToday && !isSelected && { color: theme.today, fontWeight: '700' },
                            isSelected && { color: theme.onAccent, fontWeight: '700' },
                          ]}>
                          {Number(d.slice(8))}
                        </ThemedText>
                      </View>
                      <View style={styles.dots}>
                        {colors.map((c) => (
                          <View key={c} style={[styles.dot, { backgroundColor: c }, !inMonth && { opacity: 0.35 }]} />
                        ))}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ))}

            <View style={[styles.dayHeader, { borderBottomColor: theme.backgroundSelected }]}>
              <ThemedText type="smallBold" style={selected === today ? { color: theme.today } : undefined}>
                {selected === today ? `Today · ${dayTitleFmt.format(noon(selected))}` : dayTitleFmt.format(noon(selected))}
              </ThemedText>
            </View>
            {(byDate.get(selected) ?? []).map((item) => (
              <EventRow
                key={`${item.event_id}:${item.occurrence_date}`}
                item={item}
                pendingLabel={pendingLabel}
                emoji={member?.role === 'child'}
                onPress={eventActions.open}
              />
            ))}
            {!loading && !(byDate.get(selected) ?? []).length && (
              <ThemedText type="small" themeColor="textSecondary" style={styles.empty}>
                No events
              </ThemedText>
            )}
          </ScrollView>
        )}

        {view === 'list' && (
          <SectionList
            sections={[...byDate.entries()]
              .filter(([d]) => partsOf(d).month === cursor.month && partsOf(d).year === cursor.year)
              .map(([date, data]) => ({ date, data }))}
            keyExtractor={(e) => `${e.event_id}:${e.occurrence_date}`}
            contentContainerStyle={styles.pad}
            stickySectionHeadersEnabled
            renderSectionHeader={({ section }) => (
              <ThemedView style={[styles.dayHeader, { borderBottomColor: theme.backgroundSelected }]}>
                <ThemedText type="smallBold" style={section.date === today ? { color: theme.today } : undefined}>
                  {section.date === today ? 'Today' : dayTitleFmt.format(noon(section.date))}
                </ThemedText>
              </ThemedView>
            )}
            renderItem={({ item }) => (
              <EventRow item={item} pendingLabel={pendingLabel} emoji={member?.role === 'child'} onPress={eventActions.open} />
            )}
            ListEmptyComponent={
              loading ? undefined : (
                <ThemedText type="small" themeColor="textSecondary" style={styles.emptyList}>
                  No events this month
                </ThemedText>
              )
            }
          />
        )}

        {view === 'year' && (
          <ScrollView contentContainerStyle={[styles.pad, styles.year]}>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((month) => {
              const isThisMonth = partsOf(today).year === cursor.year && partsOf(today).month === month;
              return (
                <Pressable
                  key={month}
                  accessibilityRole="button"
                  accessibilityLabel={monthFmt.format(noon(monthStart(cursor.year, month)))}
                  onPress={() => openMonth(month)}
                  style={[styles.miniMonth, wide && styles.miniMonthWide]}>
                  <ThemedText type="smallBold" style={isThisMonth ? { color: theme.today } : undefined}>
                    {shortMonthFmt.format(noon(monthStart(cursor.year, month)))}
                  </ThemedText>
                  {monthGrid(cursor.year, month, WEEK_STARTS_ON).map((week) => (
                    <View key={week[0]} style={styles.miniWeek}>
                      {week.map((d) => {
                        const inMonth = partsOf(d).month === month;
                        const busy = inMonth && byDate.has(d);
                        return (
                          <View key={d} style={[styles.miniDay, inMonth && d === today && { backgroundColor: theme.today }]}>
                            {inMonth && (
                              <ThemedText
                                maxFontSizeMultiplier={1.2}
                                style={[
                                  styles.miniText,
                                  wide && styles.miniTextWide,
                                  busy && styles.miniBusy,
                                  d === today && { color: theme.onAccent },
                                ]}>
                                {Number(d.slice(8))}
                              </ThemedText>
                            )}
                          </View>
                        );
                      })}
                    </View>
                  ))}
                </Pressable>
              );
            })}
            <ThemedText type="small" themeColor="textSecondary" style={styles.yearHint}>
              Bold days have events. Tap a month to open it.
            </ThemedText>
          </ScrollView>
        )}
        </View>
      </SafeAreaView>
      {eventActions.form}
    </ThemedView>
  );
}

/** Up to 3 dots under a day: one colour per person with events that day. */
function dotColors(events: Row[]) {
  const colors: string[] = [];
  for (const e of events) {
    for (const c of e.people.length ? e.people.map(colorOf) : [FAMILY_COLOR]) {
      if (!colors.includes(c)) colors.push(c);
    }
  }
  return colors.slice(0, 3);
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pad: { paddingHorizontal: Spacing.four, paddingBottom: Spacing.four },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
  },
  link: { fontWeight: '600' },
  segments: {
    flexDirection: 'row',
    marginHorizontal: Spacing.four,
    padding: 2,
    borderRadius: Spacing.two,
  },
  segment: { flex: 1, alignItems: 'center', paddingVertical: Spacing.one, borderRadius: Spacing.two - 2 },
  nav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
  },
  navTitle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, flexShrink: 1 },
  navText: { flexShrink: 1 },
  arrow: { fontSize: 30, lineHeight: 34, paddingHorizontal: Spacing.two },
  week: { flexDirection: 'row' },
  weekLine: { borderTopWidth: StyleSheet.hairlineWidth },
  weekday: { flex: 1, textAlign: 'center', paddingBottom: Spacing.one },
  cell: { flex: 1, alignItems: 'center', paddingVertical: Spacing.one, minHeight: 52 },
  cellWide: { minHeight: 72, paddingVertical: Spacing.two },
  dayCircle: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  dots: { flexDirection: 'row', gap: 2, marginTop: 2, height: 6 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  dayHeader: { paddingTop: Spacing.three, paddingBottom: Spacing.one, borderBottomWidth: StyleSheet.hairlineWidth },
  empty: { paddingVertical: Spacing.two, paddingLeft: 72 },
  emptyList: { paddingVertical: Spacing.four, textAlign: 'center' },
  year: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: Spacing.three },
  miniMonth: { width: '31%', gap: 1 },
  miniMonthWide: { width: '23%' },
  miniWeek: { flexDirection: 'row' },
  miniDay: { flex: 1, aspectRatio: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 99 },
  miniText: { fontSize: 9, lineHeight: 11 },
  miniTextWide: { fontSize: 11, lineHeight: 13 },
  miniBusy: { fontWeight: '800' },
  yearHint: { width: '100%', textAlign: 'center', marginTop: Spacing.two },
});
