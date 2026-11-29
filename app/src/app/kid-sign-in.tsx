import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, ErrorText, Field } from '@/components/form';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  isPin,
  kidFamily,
  kidRequest,
  kidStatus,
  rememberedFamilyCode,
  type KidChild,
  type KidFamily,
  type KidRequest,
} from '@/lib/kid-login';
import { colorOf } from '@/lib/member-colors';

const POLL_MS = 3000;

export default function KidSignInScreen() {
  const theme = useTheme();
  const [familyCode, setFamilyCode] = useState(rememberedFamilyCode);
  const [family, setFamily] = useState<KidFamily | null>(null);
  const [child, setChild] = useState<KidChild | null>(null);
  const [pin, setPin] = useState('');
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

  const findFamily = () =>
    attempt(async () => {
      if (!familyCode.trim()) throw new Error('Enter your family code.');
      const f = await kidFamily(familyCode);
      setFamily(f);
      setChild(f.children.length === 1 ? f.children[0] : null);
      if (!f.children.length) throw new Error('No children in this family yet. Ask a parent to add you first.');
    });

  const ask = () =>
    attempt(async () => {
      if (!child) return;
      if (!isPin(pin)) throw new Error('Enter the family PIN.');
      try {
        setRequest(await kidRequest(familyCode, child.id, pin));
      } finally {
        setPin('');
      }
    });

  function startOver() {
    setFamily(null);
    setChild(null);
    setPin('');
    setRequest(null);
    setError(null);
  }

  const title = request ? 'Ask a parent' : family ? 'Who are you?' : 'Kids sign in';

  return (
    <ThemedView style={styles.flex}>
      <SafeAreaView style={styles.flex}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
          <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
            <ThemedText type="title" style={styles.center}>
              {title}
            </ThemedText>

            {request ? (
              <>
                <ActivityIndicator size="large" color={theme.text} />
                <ThemedText style={styles.center}>
                  Waiting for a parent to approve{child ? `, ${child.nickname}` : ''}…
                </ThemedText>
                <ThemedText themeColor="textSecondary" style={styles.center}>
                  Mum or Dad gets a notification. They can also approve you in the Family tab.
                </ThemedText>
                <Button variant="secondary" title="Cancel" onPress={startOver} />
              </>
            ) : !family ? (
              <>
                <ThemedText themeColor="textSecondary" style={styles.center}>
                  Enter your family code. A parent can find it in the Family tab.
                </ThemedText>
                <Field
                  placeholder="Family code"
                  autoCapitalize="characters"
                  autoCorrect={false}
                  value={familyCode}
                  onChangeText={setFamilyCode}
                  onSubmitEditing={findFamily}
                />
                <ErrorText message={error} />
                <Button title="Next" onPress={findFamily} busy={busy} />
              </>
            ) : (
              <>
                <ThemedText themeColor="textSecondary" style={styles.center}>
                  {family.family_name}
                </ThemedText>
                <View style={styles.names}>
                  {family.children.map((c) => {
                    const selected = child?.id === c.id;
                    return (
                      <Pressable
                        key={c.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => {
                          setChild(c);
                          setError(null);
                        }}
                        style={[
                          styles.name,
                          { borderColor: colorOf(c), backgroundColor: selected ? colorOf(c) : 'transparent' },
                        ]}>
                        <ThemedText type="smallBold" style={selected ? styles.selectedText : undefined}>
                          {c.nickname}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </View>
                {child && (
                  <>
                    <Field
                      placeholder="Family PIN"
                      keyboardType="number-pad"
                      secureTextEntry
                      maxLength={6}
                      textContentType="oneTimeCode"
                      value={pin}
                      onChangeText={(v) => setPin(v.replace(/[^0-9]/g, ''))}
                      onSubmitEditing={ask}
                      style={pin ? styles.pin : undefined}
                    />
                    <ErrorText message={error} />
                    <Button title="Ask a parent to let me in" onPress={ask} busy={busy} />
                  </>
                )}
                {!child && <ErrorText message={error} />}
                <Button variant="secondary" title="Different family code" onPress={startOver} />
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
  names: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, justifyContent: 'center' },
  name: { borderWidth: 2, borderRadius: 999, paddingHorizontal: Spacing.four, paddingVertical: Spacing.two },
  selectedText: { color: '#FFFFFF' },
  back: { alignItems: 'center', paddingVertical: Spacing.two },
});
