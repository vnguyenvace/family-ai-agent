import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CalendarSyncSection } from '@/components/calendar-sync-section';
import { Button, ErrorText, Field } from '@/components/form';
import { VoiceSection } from '@/components/voice-section';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { assignMissingColors, colorOf, MEMBER_PALETTE } from '@/lib/member-colors';
import { useSession } from '@/lib/session';
import { supabase, type Member } from '@/lib/supabase';

export default function FamilyScreen() {
  const { member, signOut } = useSession();
  const isParent = member?.role === 'parent';
  const [members, setMembers] = useState<Member[]>([]);
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState<string | null>(null); // member whose colour is being chosen

  const load = useCallback(async () => {
    const { data } = await supabase.from('family_members').select('*').order('role').order('nickname');
    let list = data ?? [];
    // Parents give everyone without a colour a distinct one, so all phones show the same colours.
    if (isParent) {
      const missing = assignMissingColors(list);
      for (const m of missing) await supabase.from('family_members').update({ color: m.color }).eq('id', m.id);
      if (missing.length) list = list.map((x) => ({ ...x, color: missing.find((m) => m.id === x.id)?.color ?? x.color }));
    }
    setMembers(list);
  }, [isParent]);

  function confirmDelete() {
    const lastParent =
      isParent && !members.some((m) => m.role === 'parent' && m.auth_user_id && m.id !== member?.id);
    const others = members.filter((m) => m.id !== member?.id && m.auth_user_id).length;
    Alert.alert(
      lastParent && others ? 'Delete your whole family?' : 'Delete your account?',
      lastParent && others
        ? "You're the only parent, so this deletes the family in nBOT: everyone's events, homework, tasks and chats, and the other members' logins. This can't be undone."
        : "This deletes your login, your chats and your homework from nBOT. This can't be undone.",
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: deleteAccount },
      ],
    );
  }

  async function deleteAccount() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.functions.invoke('delete-account', { body: { confirm: 'DELETE' } });
    setBusy(false);
    if (error) return setError('Could not delete the account. Please try again.');
    await signOut();
  }

  async function setColor(id: string, color: string) {
    setPicking(null);
    setMembers((ms) => ms.map((m) => (m.id === id ? { ...m, color } : m)));
    const { error } = await supabase.from('family_members').update({ color }).eq('id', id);
    if (error) setError(error.message);
  }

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
                <View style={styles.nameRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${m.nickname}'s colour`}
                    disabled={!isParent}
                    onPress={() => setPicking(picking === m.id ? null : m.id)}
                    hitSlop={10}>
                    <View style={[styles.dot, { backgroundColor: colorOf(m) }]} />
                  </Pressable>
                  <ThemedText type="smallBold">{m.nickname}</ThemedText>
                </View>
                <ThemedText type="small" themeColor="textSecondary">
                  {m.role}
                </ThemedText>
              </View>
              {picking === m.id && (
                <View style={styles.palette}>
                  {MEMBER_PALETTE.map((c) => (
                    <Pressable
                      key={c}
                      accessibilityRole="button"
                      accessibilityLabel={`Use colour ${c}`}
                      accessibilityState={{ selected: colorOf(m) === c }}
                      onPress={() => setColor(m.id, c)}
                      style={[styles.swatch, { backgroundColor: c }, colorOf(m) === c && styles.swatchSelected]}
                    />
                  ))}
                </View>
              )}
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
                They create an account in the app and enter the code to join. Tap a colour dot to change it.
              </ThemedText>
            </View>
          )}

          {isParent && member && <CalendarSyncSection me={member} members={members} />}

          <VoiceSection />

          <View style={styles.section}>
            <Button variant="secondary" title="Sign out" onPress={signOut} />
            <Pressable accessibilityRole="button" onPress={confirmDelete} disabled={busy} style={styles.danger}>
              <ThemedText type="small" style={styles.dangerText}>
                Delete my account
              </ThemedText>
            </Pressable>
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
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  dot: { width: 14, height: 14, borderRadius: 7 },
  palette: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, marginTop: Spacing.two },
  swatch: { width: 30, height: 30, borderRadius: 15 },
  swatchSelected: { borderWidth: 3, borderColor: '#FFFFFF', outlineWidth: 2, outlineColor: '#000000' },
  section: { gap: Spacing.two, marginTop: Spacing.four },
  danger: { alignItems: 'center', paddingVertical: Spacing.three },
  dangerText: { color: '#D93025' },
});
