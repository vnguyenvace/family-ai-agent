import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, ErrorText, Field } from '@/components/form';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

/** Shown after sign-in until the person belongs to a household. */
export default function OnboardingScreen() {
  const { refreshMember, signOut } = useSession();
  const [mode, setMode] = useState<'join' | 'create'>('join');
  const [code, setCode] = useState('');
  const [familyName, setFamilyName] = useState('');
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    const { error } =
      mode === 'join'
        ? await supabase.rpc('claim_invite', { p_code: code })
        : await supabase.rpc('create_household', {
            p_name: familyName.trim(),
            p_nickname: nickname.trim(),
            p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          });
    if (error) setError(error.message);
    else await refreshMember();
    setBusy(false);
  }

  return (
    <ThemedView style={styles.flex}>
      <SafeAreaView style={styles.flex}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.container}>
          {mode === 'join' ? (
            <>
              <ThemedText type="subtitle">Join your family</ThemedText>
              <ThemedText themeColor="textSecondary">
                Enter the invite code a parent gave you.
              </ThemedText>
              <Field
                placeholder="Invite code"
                autoCapitalize="characters"
                value={code}
                onChangeText={setCode}
              />
            </>
          ) : (
            <>
              <ThemedText type="subtitle">Set up a new family</ThemedText>
              <ThemedText themeColor="textSecondary">
                You will be its first parent. Invite the others afterwards.
              </ThemedText>
              <Field placeholder="Family name" autoCapitalize="words" value={familyName} onChangeText={setFamilyName} />
              <Field placeholder="Your nickname (e.g. Dad)" autoCapitalize="words" value={nickname} onChangeText={setNickname} />
            </>
          )}
          <ErrorText message={error} />
          <Button title={mode === 'join' ? 'Join' : 'Create family'} onPress={submit} busy={busy} />
          <Button
            variant="secondary"
            title={mode === 'join' ? 'Setting up a new family instead?' : 'Have an invite code?'}
            onPress={() => setMode(mode === 'join' ? 'create' : 'join')}
          />
          <Button variant="secondary" title="Sign out" onPress={signOut} />
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    gap: Spacing.three,
  },
});
