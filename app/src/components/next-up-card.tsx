import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { colorOf, FAMILY_COLOR } from '@/lib/member-colors';
import { eventEmoji, nextUp, whenLabel } from '@/lib/next-up';
import type { Row } from '@/lib/occurrences';

const deviceTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Children's Today: one big card for what's happening now or next. */
export function NextUpCard({ events }: { events: Row[] }) {
  // Keep "in 25 min" current while the screen is open.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const next = nextUp(events, now);
  if (!next) {
    return (
      <ThemedView type="backgroundElement" style={styles.card}>
        <ThemedText style={styles.emoji}>🎉</ThemedText>
        <ThemedText type="smallBold">Nothing else this week</ThemedText>
      </ThemedView>
    );
  }
  const when = whenLabel(next, now, deviceTimeZone);
  const color = next.people.length ? colorOf(next.people[0]) : FAMILY_COLOR;
  return (
    <ThemedView
      type="backgroundElement"
      style={[styles.card, { borderLeftColor: color }]}
      accessible
      accessibilityLabel={`Next up: ${next.title}, ${when}${next.location_label ? `, at ${next.location_label}` : ''}`}>
      <ThemedText type="small" themeColor="textSecondary">
        NEXT UP
      </ThemedText>
      <View style={styles.main}>
        <ThemedText style={styles.emoji}>{eventEmoji(next)}</ThemedText>
        <View style={styles.flex}>
          <ThemedText style={styles.title}>{next.title}</ThemedText>
          <ThemedText type="smallBold" style={{ color: when === 'Now' ? '#D93025' : '#1A73E8' }}>
            {when}
            {next.location_label ? <ThemedText type="small" themeColor="textSecondary">{`  ·  ${next.location_label}`}</ThemedText> : null}
          </ThemedText>
          {next.status === 'pending' && (
            <ThemedText type="small" themeColor="textSecondary">
              Waiting for a parent to say yes
            </ThemedText>
          )}
        </View>
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one, marginTop: Spacing.three, borderLeftWidth: 6, borderLeftColor: 'transparent' },
  main: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  emoji: { fontSize: 44, lineHeight: 52 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700' },
});
