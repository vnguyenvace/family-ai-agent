import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, ErrorText, Field } from '@/components/form';
import { ScanButton } from '@/components/scan-button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { FormColumn, Spacing } from '@/constants/theme';
import { PENDING_INVITE_KEY } from '@/lib/invite';
import { codeInput, plainCode, type ScannedCode } from '@/lib/kid-code';
import { useSession } from '@/lib/session';
import { SIGNUP_NAME_KEY } from '@/lib/social-sign-in';
import { supabase } from '@/lib/supabase';

/** Shown after sign-in until the person belongs to a household. */
export default function OnboardingScreen() {
  const { refreshMember, signOut } = useSession();
  const [mode, setMode] = useState<'join' | 'create'>('join');
  // Filled in from an invite link opened on this phone, if there was one.
  const [code, setCode] = useState(() => codeInput(localStorage.getItem(PENDING_INVITE_KEY) ?? ''));
  const [familyName, setFamilyName] = useState('');
  // Apple or Google may have told us their first name; suggest it.
  const [nickname, setNickname] = useState(() => localStorage.getItem(SIGNUP_NAME_KEY) ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(scannedCode?: string) {
    setBusy(true);
    setError(null);
    const { error } =
      mode === 'join'
        ? await supabase.rpc('claim_invite', { p_code: plainCode(scannedCode ?? code) })
        : await supabase.rpc('create_household', {
            p_name: familyName.trim(),
            p_nickname: nickname.trim(),
            p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          });
    if (error) setError(error.message);
    else {
      localStorage.removeItem(PENDING_INVITE_KEY);
      localStorage.removeItem(SIGNUP_NAME_KEY);
      await refreshMember();
    }
    setBusy(false);
  }

  // A scanned invite joins straight away; a child's sign-in code belongs on the kids' screen.
  function scanned({ kind, code: found }: ScannedCode) {
    if (kind === 'kid') {
      Alert.alert(
        "That's a child's sign-in code",
        "Children don't need an account. Sign out, then tap \u201cI'm a kid\u201d on the first screen and scan it there.",
      );
      return;
    }
    setCode(codeInput(found));
    submit(found);
  }

  return (
    <ThemedView style={styles.flex}>
      <SafeAreaView style={styles.flex}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={[styles.container, FormColumn]}>
          {mode === 'join' ? (
            <>
              <ThemedText type="subtitle">Join your family</ThemedText>
              <ThemedText themeColor="textSecondary">
                Enter the invite code a parent gave you.
              </ThemedText>
              <Field
                placeholder="Invite code (XXXX-XXXX)"
                autoCapitalize="characters"
                autoCorrect={false}
                autoComplete="off"
                maxLength={9}
                value={code}
                onChangeText={(v) => setCode(codeInput(v))}
                style={code ? styles.code : undefined}
              />
              <ScanButton onCode={scanned} />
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
          <Button title={mode === 'join' ? 'Join' : 'Create family'} onPress={() => submit()} busy={busy} />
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
  code: { fontSize: 22, letterSpacing: 4, textAlign: 'center' },
  flex: { flex: 1 },
  container: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    gap: Spacing.three,
  },
});
