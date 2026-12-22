import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { supabase } from '@/lib/supabase';
import { currentTimeZone, placeName, sameClock } from '@/lib/time-zone';

const DISMISSED_KEY = 'nbot.homeZoneDismissed';

/**
 * For parents whose phone is in a different time zone from the family's home time zone:
 * offer to make where they are now the family's home. "Not now" hides it until they are
 * somewhere else again.
 */
export function HomeZoneCard({ onChanged }: { onChanged?: () => void }) {
  const theme = useTheme();
  const here = currentTimeZone();
  const [home, setHome] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useFocusEffect(
    useCallback(() => {
      supabase
        .from('households')
        .select('timezone')
        .maybeSingle()
        .then(({ data }) => setHome(data?.timezone ?? null));
    }, []),
  );

  if (!home || sameClock(home, here) || localStorage.getItem(DISMISSED_KEY) === `${home}>${here}`) return null;

  function notNow() {
    localStorage.setItem(DISMISSED_KEY, `${home}>${here}`);
    setHome(null);
  }

  async function makeHome() {
    setBusy(true);
    const { error } = await supabase.rpc('set_household_timezone', { p_timezone: here });
    setBusy(false);
    if (error) return Alert.alert("Couldn't change it", error.message);
    setHome(here);
    onChanged?.();
  }

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.accentSoft }]}>
      <View style={styles.row}>
        <Text style={styles.emoji}>🌏</Text>
        <View style={styles.flex}>
          <ThemedText type="smallBold">You’re on {placeName(here)} time</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            The family’s home time is {placeName(home)}. Repeating events, like the school run, follow home time.
          </ThemedText>
        </View>
      </View>
      <View style={styles.buttons}>
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={makeHome}
          style={({ pressed }) => [styles.button, { backgroundColor: theme.accent }, (pressed || busy) && styles.pressed]}>
          <Text style={[styles.buttonText, { color: theme.onAccent }]}>Make {placeName(here)} home</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={notNow}
          style={({ pressed }) => [styles.button, { backgroundColor: theme.backgroundElement }, pressed && styles.pressed]}>
          <ThemedText type="small">Not now</ThemedText>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { borderRadius: 20, borderWidth: 1, padding: Spacing.three, gap: Spacing.three },
  row: { flexDirection: 'row', gap: Spacing.three, alignItems: 'flex-start' },
  emoji: { fontSize: 26 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  button: { borderRadius: 999, paddingHorizontal: Spacing.three, paddingVertical: 8 },
  buttonText: { fontSize: 14, fontWeight: '600' },
  pressed: { opacity: 0.7 },
});
