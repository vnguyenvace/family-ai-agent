import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, type TextInputInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, ErrorText, Field } from '@/components/form';
import { ScanButton } from '@/components/scan-button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { FormColumn, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { codeInput, type ScannedCode } from '@/lib/kid-code';
import { isPin, kidRequest, kidStatus, rememberedKidCode, type KidRequest } from '@/lib/kid-login';

const POLL_MS = 3000;

export default function KidSignInScreen() {
  const theme = useTheme();
  // Opened from a parent's QR code: familyagent://kid-sign-in?code=…
  const { code: linkedCode } = useLocalSearchParams<{ code?: string }>();
  const [kidCode, setKidCode] = useState(() => codeInput(linkedCode ?? rememberedKidCode()));
  const [seenLink, setSeenLink] = useState(linkedCode);
  if (linkedCode !== seenLink) {
    // A new QR code was scanned while this screen was open.
    setSeenLink(linkedCode);
    if (linkedCode) setKidCode(codeInput(linkedCode));
  }
  const [pin, setPin] = useState('');
  const pinBox = useRef<TextInputInstance>(null);

  // A scanned code fills in the box; then the child types the family PIN.
  function scanned({ kind, code }: ScannedCode) {
    if (kind === 'invite') {
      Alert.alert('That code is for a grown-up', 'It invites a parent or helper. Ask Mum or Dad for your own sign-in QR code from the Family tab.');
      return;
    }
    setKidCode(codeInput(code));
    setTimeout(() => pinBox.current?.focus(), 400);
  }
  const [request, setRequest] = useState<KidRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Waiting for a parent: check every few seconds. Approval signs this phone in, and the app moves on.
  useEffect(() => {
    if (!request) return;
    let stopped = false;
    const timer = setInterval(async () => {
      try {
        const status = await kidStatus(request);
        if (stopped || status === 'pending' || status === 'approved') return;
        setRequest(null);
        setError(
          status === 'denied'
            ? 'A parent said no this time. Ask them, then try again.'
            : 'Nobody approved in time. Ask a parent to open nBOT, then try again.',
        );
      } catch (e) {
        if (!stopped) {
          setRequest(null);
          setError(e instanceof Error ? e.message : 'Something went wrong.');
        }
      }
    }, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [request]);

  async function attempt(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    }
    setBusy(false);
  }

  const ask = () =>
    attempt(async () => {
      if (!kidCode.trim()) throw new Error('Enter your sign-in code.');
      if (!isPin(pin)) throw new Error('Enter the family PIN.');
      try {
        setRequest(await kidRequest(kidCode, pin));
      } finally {
        setPin('');
      }
    });

  function cancel() {
    setPin('');
    setRequest(null);
    setError(null);
  }

  const title = request ? `Hi ${request.nickname}!` : 'Kids sign in';

  return (
    <ThemedView style={styles.flex}>
      <SafeAreaView style={styles.flex}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
          <ScrollView contentContainerStyle={[styles.container, FormColumn]} keyboardShouldPersistTaps="handled">
            <ThemedText type="title" style={styles.center}>
              {title}
            </ThemedText>

            {request ? (
              <>
                <ActivityIndicator size="large" color={theme.text} />
                <ThemedText style={styles.center}>Waiting for a parent to approve…</ThemedText>
                <ThemedText themeColor="textSecondary" style={styles.center}>
                  Mum or Dad gets a notification. They can also approve you in the Family tab.
                </ThemedText>
                <Button variant="secondary" title="Cancel" onPress={cancel} />
              </>
            ) : (
              <>
                <ThemedText themeColor="textSecondary" style={styles.center}>
                  Enter your own sign-in code and the family PIN. A parent can find your code in the Family tab.
                </ThemedText>
                <Field
                  placeholder="My sign-in code (XXXX-XXXX)"
                  autoCapitalize="characters"
                  autoCorrect={false}
                  autoComplete="off"
                  maxLength={9}
                  value={kidCode}
                  onChangeText={(v) => setKidCode(codeInput(v))}
                  style={kidCode ? styles.code : undefined}
                />
                <ScanButton onCode={scanned} />
                <Field
                  ref={pinBox}
                  placeholder="Family PIN"
                  keyboardType="number-pad"
                  secureTextEntry
                  maxLength={6}
                  textContentType="oneTimeCode"
                  autoFocus={!!linkedCode}
                  value={pin}
                  onChangeText={(v) => setPin(v.replace(/[^0-9]/g, ''))}
                  onSubmitEditing={ask}
                  style={pin ? styles.pin : undefined}
                />
                <ErrorText message={error} />
                <Button title="Ask a parent to let me in" onPress={ask} busy={busy} />
              </>
            )}

            <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.back}>
              <ThemedText type="small" themeColor="textSecondary">
                Parents: sign in with email
              </ThemedText>
            </Pressable>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flexGrow: 1, justifyContent: 'center', padding: Spacing.four, gap: Spacing.three },
  center: { textAlign: 'center' },
  pin: { fontSize: 22, letterSpacing: 8, textAlign: 'center' },
  code: { fontSize: 22, letterSpacing: 4, textAlign: 'center' },
  back: { alignItems: 'center', paddingVertical: Spacing.two },
});
