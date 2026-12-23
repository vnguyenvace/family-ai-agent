import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';

const dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/**
 * "nBOT 1.0.1 (15) · updated 24 Dec, 12:30": which version and update this phone is running.
 * Tap it to check for a newer update now.
 */
export function AppVersion() {
  const [checking, setChecking] = useState(false);
  const version = Constants.expoConfig?.version ?? '?';
  const build = Constants.platform?.ios?.buildNumber;
  const update = Updates.isEmbeddedLaunch || !Updates.createdAt ? 'as installed' : `updated ${dateFmt.format(Updates.createdAt)}`;
  const label = `nBOT ${version}${build ? ` (${build})` : ''} · ${update}`;

  async function check() {
    if (__DEV__ || !Updates.isEnabled) return Alert.alert(label, 'Updates are off in this test version.');
    setChecking(true);
    try {
      const result = await Updates.checkForUpdateAsync();
      if (!result.isAvailable) {
        Alert.alert("You're up to date", label);
        return;
      }
      await Updates.fetchUpdateAsync();
      Alert.alert('Update ready', 'Restart nBOT to use the newest version.', [
        { text: 'Later', style: 'cancel' },
        { text: 'Restart now', onPress: () => Updates.reloadAsync() },
      ]);
    } catch (e) {
      Alert.alert("Couldn't check for updates", (e as Error).message);
    } finally {
      setChecking(false);
    }
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Checks for a newer version"
      onPress={check}
      disabled={checking}
      style={({ pressed }) => [styles.line, (pressed || checking) && { opacity: 0.5 }]}>
      <ThemedText type="small" themeColor="textSecondary" style={styles.text}>
        {checking ? 'Checking for updates…' : label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  line: { alignItems: 'center', paddingVertical: Spacing.two },
  text: { fontSize: 12, textAlign: 'center' },
});
