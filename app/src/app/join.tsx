import { Redirect, useLocalSearchParams } from 'expo-router';

import { PENDING_INVITE_KEY } from '@/lib/invite';
import { plainCode } from '@/lib/kid-code';
import { useSession } from '@/lib/session';

/**
 * familyagent://join?code=… (from an invite link or QR code). Keeps the code on this
 * phone so "Join your family" is filled in after signing up, then moves on.
 */
export default function JoinLink() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const { session, member } = useSession();
  const clean = code ? plainCode(code) : '';
  if (clean.length === 8 && !member) localStorage.setItem(PENDING_INVITE_KEY, clean);
  if (!session) return <Redirect href="/sign-in" />;
  if (!member) return <Redirect href="/onboarding" />;
  return <Redirect href="/" />; // already in a family: nothing to join
}
