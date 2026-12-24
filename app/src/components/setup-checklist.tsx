import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { askInChat } from '@/lib/ask-in-chat';
import { helpersFor } from '@/lib/helpers';
import { setupSteps, showSetup, type SetupStep } from '@/lib/setup';
import { supabase } from '@/lib/supabase';

const hiddenKey = (memberId: string) => `nbot.setup.hidden.${memberId}`;
/** Makes each tap a fresh request in Chat. */
const requestId = () => String(Date.now());

/**
 * A new parent's first steps, on Today until they're all done (or hidden). Each step is
 * worked out from the family's data, so it ticks itself off on every phone.
 */
export function SetupChecklist({ memberId }: { memberId: string }) {
  const theme = useTheme();
  const [hidden, setHidden] = useState(() => !!localStorage.getItem(hiddenKey(memberId)));
  const [steps, setSteps] = useState<SetupStep[] | null>(null);

  const load = useCallback(async () => {
    if (localStorage.getItem(hiddenKey(memberId))) return;
    const mine = () => supabase.from('messages').select('id').eq('member_id', memberId).eq('role', 'user').limit(1);
    const [members, household, asked, snapped] = await Promise.all([
      supabase.from('family_members').select('id', { count: 'exact', head: true }),
      supabase.from('households').select('calendar_sync_device').maybeSingle(),
      mine(),
      mine().or('content->0->>text.like.📷*,content->0->>text.like.📎*'),
    ]);
    if (members.error || household.error || asked.error || snapped.error) return; // try again next time
    setSteps(
      setupSteps({
        members: members.count ?? 0,
        snapped: !!snapped.data?.length,
        calendar: !!household.data?.calendar_sync_device,
        asked: !!asked.data?.length,
      }),
    );
  }, [memberId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if (!steps || !showSetup(steps, hidden)) return null;
  const left = steps.filter((s) => !s.done).length;

  function go(id: SetupStep['id']) {
    if (id === 'family' || id === 'calendar') return router.navigate('/family');
    if (id === 'ask') return askInChat("What's on this week? Point out anything that clashes or needs preparing.");
    const snap = helpersFor('parent').find((h) => h.id === 'snap')!.photo!;
    router.navigate({ pathname: '/chat', params: { snap, t: requestId() } });
  }

  function hide() {
    localStorage.setItem(hiddenKey(memberId), '1');
    setHidden(true);
  }

  return (
    <View style={[styles.card, { backgroundColor: theme.surface }]}>
      <View style={styles.head}>
        <View style={styles.flex}>
          <ThemedText type="smallBold">Get started with nBOT</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {left === steps.length ? 'Four quick steps' : `${left} ${left === 1 ? 'step' : 'steps'} left`}
          </ThemedText>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Hide the setup steps" onPress={hide} hitSlop={10}>
          <ThemedText type="small" themeColor="textSecondary">
            Hide
          </ThemedText>
        </Pressable>
      </View>
      {steps.map((s) => (
        <Pressable
          key={s.id}
          accessibilityRole="button"
          accessibilityState={{ checked: s.done }}
          accessibilityLabel={`${s.title}${s.done ? ', done' : ''}`}
          disabled={s.done}
          onPress={() => go(s.id)}
          style={({ pressed }) => [styles.step, { opacity: pressed ? 0.6 : 1 }]}>
          <View
            style={[
              styles.tick,
              s.done ? { backgroundColor: theme.success, borderColor: theme.success } : { borderColor: theme.backgroundSelected },
            ]}>
            {s.done && <Text style={[styles.tickMark, { color: theme.onAccent }]}>✓</Text>}
          </View>
          <View style={styles.flex}>
            <ThemedText
              type="smallBold"
              themeColor={s.done ? 'textSecondary' : undefined}
              style={s.done && styles.doneTitle}>
              {s.emoji}  {s.title}
            </ThemedText>
            {!s.done && (
              <ThemedText type="small" themeColor="textSecondary">
                {s.hint}
              </ThemedText>
            )}
          </View>
          {!s.done && (
            <ThemedText type="smallBold" style={{ color: theme.accent }}>
              ›
            </ThemedText>
          )}
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { borderRadius: 24, padding: Spacing.four, gap: Spacing.two },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two, marginBottom: Spacing.one },
  step: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, paddingVertical: Spacing.one },
  tick: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  tickMark: { fontSize: 14, fontWeight: '700' },
  doneTitle: { textDecorationLine: 'line-through' },
});
