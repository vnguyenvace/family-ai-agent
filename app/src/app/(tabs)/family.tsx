import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppVersion } from '@/components/app-version';
import { CalendarSyncSection } from '@/components/calendar-sync-section';
import { Button, ErrorText, Field } from '@/components/form';
import { VoiceSection } from '@/components/voice-section';
import { QrCode } from '@/components/qr-code';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { TopFade } from '@/components/top-fade';
import { Readable, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { inviteLink, inviteMessage } from '@/lib/invite';
import { formatKidCode, isPin, kidSignInLink } from '@/lib/kid-code';
import { assignMissingColors, colorOf, MEMBER_PALETTE } from '@/lib/member-colors';
import { useSession } from '@/lib/session';
import { appleCodeForDeletion, usesAppleSignIn } from '@/lib/social-sign-in';
import { useTabBarLayout, useTabBarScroll } from '@/lib/tab-bar';
import { supabase, type Member } from '@/lib/supabase';

type KidRequestRow = { id: string; member_id: string; created_at: string };

const inviteExpired = (m: Member) => !!m.invite_expires_at && Date.parse(m.invite_expires_at) <= Date.now();

/** "Expires in 5 days", "Expires today", or "Expired: make a new code". */
function expiryLabel(m: Member) {
  if (!m.invite_expires_at) return 'Waiting to join';
  const days = Math.ceil((Date.parse(m.invite_expires_at) - Date.now()) / 86_400_000);
  if (days <= 0) return 'Expired: make a new code';
  if (days === 1) return 'Expires within a day';
  return `Expires in ${days} days`;
}

export default function FamilyScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const tabBar = useTabBarScroll();
  const { space: tabBarSpace } = useTabBarLayout();
  const { member, signOut } = useSession();
  const isParent = member?.role === 'parent';
  const [members, setMembers] = useState<Member[]>([]);
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qrFor, setQrFor] = useState<string | null>(null); // the child whose QR code is showing
  const [picking, setPicking] = useState<string | null>(null); // member whose colour is being chosen
  const [pinSet, setPinSet] = useState(false);
  const [editingPin, setEditingPin] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [pinNotice, setPinNotice] = useState<string | null>(null);
  const [requests, setRequests] = useState<KidRequestRow[]>([]); // children waiting to be let in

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
    if (isParent) {
      const { data: isSet } = await supabase.rpc('family_pin_is_set');
      setPinSet(!!isSet);
    }
  }, [isParent]);

  const loadRequests = useCallback(async () => {
    if (!isParent) return;
    const { data } = await supabase
      .from('kid_requests')
      .select('id, member_id, created_at')
      .eq('status', 'pending')
      .gt('expires_at', new Date().toISOString())
      .order('created_at');
    setRequests(data ?? []);
  }, [isParent]);

  async function decide(id: string, approve: boolean) {
    setRequests((rs) => rs.filter((r) => r.id !== id));
    const { error } = await supabase.rpc('decide_kid_request', { p_request: id, p_approve: approve });
    if (error) setError(error.message);
    else if (approve) setTimeout(load, 4000); // their login appears once their phone signs in
  }

  function confirmNewCode(kid: Member) {
    Alert.alert(
      `New sign-in code for ${kid.nickname}?`,
      "The old code stops working. Phones they're already signed in on stay signed in.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'New code',
          onPress: async () => {
            const { data, error } = await supabase.rpc('new_kid_code', { p_member: kid.id });
            if (error) return setError(error.message);
            setMembers((ms) => ms.map((m) => (m.id === kid.id ? { ...m, kid_code: data } : m)));
          },
        },
      ],
    );
  }

  async function saveFamilyPin() {
    if (!isPin(newPin)) return setError('The family PIN is 4 to 6 numbers.');
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc('set_family_pin', { p_pin: newPin });
    setBusy(false);
    if (error) return setError(error.message);
    setPinSet(true);
    setEditingPin(false);
    setNewPin('');
    setPinNotice('Family PIN saved. Tell your children – they type it when they sign in, then you approve.');
  }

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
    // Signed in with Apple: Apple requires nBOT to give up its access to the Apple ID too,
    // which takes a fresh confirmation from Apple.
    let appleCode: string | null = null;
    if (await usesAppleSignIn()) {
      appleCode = await appleCodeForDeletion();
      if (!appleCode) {
        setBusy(false);
        return setError('To delete your account, confirm with Apple when asked.');
      }
    }
    const { error } = await supabase.functions.invoke('delete-account', {
      body: { confirm: 'DELETE', ...(appleCode ? { apple_code: appleCode } : {}) },
    });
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
      // While the Family tab is open, keep an eye out for children asking to sign in.
      loadRequests();
      const timer = setInterval(loadRequests, 5000);
      return () => clearInterval(timer);
    }, [load, loadRequests]),
  );

  /** A helper who no longer works for the family loses access straight away. */
  function confirmRemoveHelper(m: Member) {
    Alert.alert(
      `Remove ${m.nickname}?`,
      "They can no longer see your family's to-dos or events. To-dos you gave them stay on the list, unassigned.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            const { error } = await supabase.from('family_members').delete().eq('id', m.id).eq('role', 'helper');
            if (error) Alert.alert("Couldn't remove them", error.message);
            else setMembers((ms) => ms.filter((x) => x.id !== m.id));
          },
        },
      ],
    );
  }

  /** An unclaimed invite: a fresh code and another 7 days (the old code stops working). */
  async function renewInvite(m: Member) {
    const { data, error } = await supabase.rpc('renew_invite', { p_member: m.id });
    if (error) return Alert.alert("Couldn't make a new code", error.message);
    const expires = new Date(Date.now() + 7 * 86_400_000).toISOString();
    setMembers((ms) => ms.map((x) => (x.id === m.id ? { ...x, invite_code: data, invite_expires_at: expires } : x)));
  }

  function confirmCancelInvite(m: Member) {
    Alert.alert(`Cancel ${m.nickname}'s invite?`, 'The code stops working straight away.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Cancel invite',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.rpc('cancel_invite', { p_member: m.id });
          if (error) Alert.alert("Couldn't cancel it", error.message);
          else setMembers((ms) => ms.filter((x) => x.id !== m.id));
        },
      },
    ]);
  }

  async function invite(role: 'parent' | 'child' | 'helper') {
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
      {/* Runs under the status bar and behind the tab bar, which floats over it. */}
        <ScrollView
          contentContainerStyle={[styles.content, Readable, { paddingTop: insets.top + Spacing.four, paddingBottom: tabBarSpace + Spacing.three }]}
          scrollIndicatorInsets={{ top: insets.top, bottom: tabBarSpace }}
          onScroll={tabBar.onScroll}
          scrollEventThrottle={16}
          keyboardShouldPersistTaps="handled">
          <ThemedText type="subtitle">{isParent ? 'Family' : 'Me'}</ThemedText>

          {requests.map((r) => {
            const kid = members.find((m) => m.id === r.member_id);
            return (
              <ThemedView key={r.id} type="backgroundElement" style={[styles.card, styles.request, { borderColor: theme.accent }]}>
                <ThemedText type="smallBold">{kid?.nickname ?? 'A child'} wants to sign in</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  They typed the family PIN on a phone. Only approve if you know it&apos;s them.
                </ThemedText>
                <View style={styles.pinRow}>
                  <View style={styles.flex}>
                    <Button title="Approve" onPress={() => decide(r.id, true)} />
                  </View>
                  <View style={styles.flex}>
                    <Button variant="secondary" title="Deny" onPress={() => decide(r.id, false)} />
                  </View>
                </View>
              </ThemedView>
            );
          })}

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
              {m.invite_code && m.role !== 'child' && (
                <>
                  <View style={styles.row}>
                    <ThemedText type="small" themeColor="textSecondary">
                      Invite code{' '}
                      <ThemedText type="code" selectable>
                        {formatKidCode(m.invite_code)}
                      </ThemedText>
                    </ThemedText>
                    {isParent && !inviteExpired(m) && (
                      <View style={styles.links}>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => setQrFor((id) => (id === m.id ? null : m.id))}
                          hitSlop={6}>
                          <ThemedText type="small" style={[styles.link, { color: theme.accent }]}>
                            {qrFor === m.id ? 'Hide QR' : 'QR code'}
                          </ThemedText>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => Share.share({ message: inviteMessage(m.nickname, m.invite_code!, m.role) })}
                          hitSlop={6}>
                          <ThemedText type="small" style={[styles.link, { color: theme.accent }]}>
                            Share invite
                          </ThemedText>
                        </Pressable>
                      </View>
                    )}
                  </View>
                  {isParent && (
                    <View style={styles.row}>
                      <ThemedText
                        type="small"
                        style={{ color: inviteExpired(m) ? theme.danger : theme.textSecondary }}>
                        {expiryLabel(m)}
                      </ThemedText>
                      <View style={styles.links}>
                        <Pressable accessibilityRole="button" onPress={() => renewInvite(m)} hitSlop={6}>
                          <ThemedText type="small" style={[styles.link, { color: theme.accent }]}>
                            New code
                          </ThemedText>
                        </Pressable>
                        <Pressable accessibilityRole="button" onPress={() => confirmCancelInvite(m)} hitSlop={6}>
                          <ThemedText type="small" style={[styles.link, { color: theme.danger }]}>
                            Cancel invite
                          </ThemedText>
                        </Pressable>
                      </View>
                    </View>
                  )}
                  {qrFor === m.id && !inviteExpired(m) && (
                    <View style={styles.qr}>
                      <QrCode value={inviteLink(m.invite_code)} />
                      <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
                        {m.nickname} points their iPhone camera here. It opens a page to get nBOT and join with this
                        code.
                      </ThemedText>
                    </View>
                  )}
                </>
              )}
              {isParent && m.role === 'helper' && (
                <View style={styles.row}>
                  <ThemedText type="small" themeColor="textSecondary" style={styles.flex}>
                    Sees only the to-dos and events you assign to them.
                  </ThemedText>
                  <Pressable accessibilityRole="button" onPress={() => confirmRemoveHelper(m)} hitSlop={6}>
                    <ThemedText type="small" style={{ color: theme.danger }}>
                      Remove
                    </ThemedText>
                  </Pressable>
                </View>
              )}
              {isParent && m.role === 'child' && (
                <>
                  <View style={styles.row}>
                    <ThemedText type="small" themeColor="textSecondary">
                      Sign-in code{' '}
                      <ThemedText type="code" selectable>
                        {formatKidCode(m.kid_code)}
                      </ThemedText>
                    </ThemedText>
                    <View style={styles.links}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setQrFor((id) => (id === m.id ? null : m.id))}
                        hitSlop={6}>
                        <ThemedText type="small" style={[styles.link, { color: theme.accent }]}>
                          {qrFor === m.id ? 'Hide QR' : 'QR code'}
                        </ThemedText>
                      </Pressable>
                      <Pressable accessibilityRole="button" onPress={() => confirmNewCode(m)} hitSlop={6}>
                        <ThemedText type="small" style={[styles.link, { color: theme.accent }]}>
                          New code
                        </ThemedText>
                      </Pressable>
                    </View>
                  </View>
                  {qrFor === m.id && (
                    <View style={styles.qr}>
                      <QrCode value={kidSignInLink(m.kid_code)} />
                      <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
                        On {m.nickname}&apos;s phone, open the Camera and point it here, then tap the nBOT link. nBOT
                        must be installed first. {m.nickname} only types the family PIN, then you approve.
                      </ThemedText>
                    </View>
                  )}
                  {!m.auth_user_id && (
                    <ThemedText type="small" themeColor="textSecondary">
                      Not signed in yet. On their phone: &quot;I&apos;m a kid&quot;, this code and the family PIN –
                      then you approve.
                    </ThemedText>
                  )}
                </>
              )}
            </ThemedView>
          ))}

          {isParent && members.length === 1 && (
            <ThemedText themeColor="textSecondary">
              It&apos;s just you so far. Add your partner, the children and any helper, so nBOT knows who&apos;s who
              and everyone sees their own day.
            </ThemedText>
          )}

          {isParent && (
            <View style={styles.section}>
              <ThemedText type="smallBold">Add someone</ThemedText>
              <Field placeholder="Nickname" autoCapitalize="words" value={nickname} onChangeText={setNickname} />
              <ErrorText message={error} />
              <Button title="Invite a child" onPress={() => invite('child')} busy={busy} />
              <Button variant="secondary" title="Invite a parent" onPress={() => invite('parent')} busy={busy} />
              <Button variant="secondary" title="Invite a helper" onPress={() => invite('helper')} busy={busy} />
              <ThemedText type="small" themeColor="textSecondary">
                Children sign in with their own code (on their card above) and the family PIN below, and you approve
                them – no email needed.
                Parents create an account with email and enter their invite code. A helper (housekeeper, nanny…) does
                the same, and sees only the to-dos and events you assign to them – nothing else of the family&apos;s.
                Tap a colour dot to change a colour.
              </ThemedText>
            </View>
          )}

          {isParent && (
            <ThemedView type="backgroundElement" style={[styles.card, styles.section]}>
              <ThemedText type="smallBold">Kids&apos; sign-in</ThemedText>
              <View style={styles.row}>
                <ThemedText type="small" themeColor="textSecondary">
                  Family PIN
                </ThemedText>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setEditingPin(!editingPin);
                    setNewPin('');
                    setPinNotice(null);
                  }}
                  hitSlop={6}>
                  <ThemedText type="small" style={[styles.link, { color: theme.accent }]}>
                    {pinSet ? '•••• Change' : 'Set the PIN'}
                  </ThemedText>
                </Pressable>
              </View>
              {editingPin && (
                <View style={styles.pinRow}>
                  <Field
                    placeholder="New family PIN, 4–6 numbers"
                    keyboardType="number-pad"
                    maxLength={6}
                    value={newPin}
                    onChangeText={(v) => setNewPin(v.replace(/[^0-9]/g, ''))}
                    style={styles.flex}
                  />
                  <Button title="Save" onPress={saveFamilyPin} busy={busy} />
                </View>
              )}
              {pinNotice && <ThemedText type="small">{pinNotice}</ThemedText>}
              <ThemedText type="small" themeColor="textSecondary">
                Each child has their own sign-in code; the PIN is the same for all of them. When a child signs in, you
                get a notification to approve them.
              </ThemedText>
            </ThemedView>
          )}

          {isParent && member && <CalendarSyncSection me={member} members={members} />}

          {member?.role !== 'helper' && <VoiceSection />}

          <View style={styles.section}>
            <Button variant="secondary" title="Sign out" onPress={signOut} />
            <Pressable accessibilityRole="button" onPress={confirmDelete} disabled={busy} style={styles.danger}>
              <ThemedText type="small" style={{ color: theme.danger }}>
                Delete my account
              </ThemedText>
            </Pressable>
            <AppVersion />
          </View>
        </ScrollView>
      <TopFade />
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
  link: {},
  links: { flexDirection: 'row', gap: Spacing.three },
  qr: { gap: Spacing.two, marginTop: Spacing.two, alignItems: 'center' },
  center: { textAlign: 'center' },
  request: { borderWidth: 2 },
  pinRow: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center', marginTop: Spacing.one },
  danger: { alignItems: 'center', paddingVertical: Spacing.three },
});
