import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CalendarSyncSection } from '@/components/calendar-sync-section';
import { Button, ErrorText, Field } from '@/components/form';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useSession } from '@/lib/session';
import { supabase, type Member } from '@/lib/supabase';

export default function FamilyScreen() {
  const { member, signOut } = useSession();
  const isParent = member?.role === 'parent';
  const [members, setMembers] = useState<Member[]>([]);
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from('family_members').select('*').order('role').order('nickname');
    setMembers(data ?? []);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function invite(role: 'parent' | 'child') {
    if (!nickname.trim()) return setError('Enter a nickname first.');
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc('invite_member', { p_nickname: nickname.trim(), p_role: role });
    if (error) setError(error.message);
    else {
      setNickname('');
      await load();
    }
    setBusy(false);
  }

  return (
    <ThemedView style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top', 'bottom']}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <ThemedText type="subtitle">{isParent ? 'Family' : 'Me'}</ThemedText>

          {members.map((m) => (
            <ThemedView key={m.id} type="backgroundElement" style={styles.card}>
              <View style={styles.row}>
                <ThemedText type="smallBold">{m.nickname}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {m.role}
                </ThemedText>
              </View>
              {m.invite_code && (
                <ThemedText type="small" themeColor="textSecondary">
                  Invite code: <ThemedText type="code">{m.invite_code}</ThemedText>
                </ThemedText>
              )}
            </ThemedView>
          ))}

          {isParent && (
            <View style={styles.section}>
              <ThemedText type="smallBold">Add someone</ThemedText>
              <Field placeholder="Nickname" autoCapitalize="words" value={nickname} onChangeText={setNickname} />
              <ErrorText message={error} />
              <Button title="Invite a child" onPress={() => invite('child')} busy={busy} />
              <Button variant="secondary" title="Invite a parent" onPress={() => invite('parent')} busy={busy} />
              <ThemedText type="small" themeColor="textSecondary">
                They create an account in the app and enter the code to join.
              </ThemedText>
            </View>
          )}

          {isParent && member && <CalendarSyncSection me={member} members={members} />}

          <View style={styles.section}>
            <Button variant="secondary" title="Sign out" onPress={signOut} />
          </View>
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: Spacing.four, gap: Spacing.two, paddingBottom: Spacing.four },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  section: { gap: Spacing.two, marginTop: Spacing.four },
});
