import * as AppleAuthentication from 'expo-apple-authentication';
import { GoogleSignin, isErrorWithCode, statusCodes } from '@react-native-google-signin/google-signin';
import * as StoreReview from 'expo-store-review';
import { Platform } from 'react-native';

import { firstName } from './auth-redirect';
import { shouldAskForRating } from './rating';
import { supabase } from './supabase';

/** A name Apple or Google gave at sign-up, to suggest as the nickname when setting up a family. */
export const SIGNUP_NAME_KEY = 'nbot.signup.name';

const cancelled = (e: unknown) => (e as { code?: string })?.code === 'ERR_REQUEST_CANCELED';

export const appleSignInAvailable = () =>
  Platform.OS === 'ios' ? AppleAuthentication.isAvailableAsync() : Promise.resolve(false);

/** Sign in with Apple. Returns an error message, or null when signed in or cancelled. */
export async function signInWithApple(): Promise<string | null> {
  try {
    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
    });
    if (!credential.identityToken) return 'Apple did not confirm who you are. Please try again.';
    // Apple shares the name only the first time someone signs in to the app.
    const given = credential.fullName?.givenName;
    if (given) localStorage.setItem(SIGNUP_NAME_KEY, given);
    const { error } = await supabase.auth.signInWithIdToken({ provider: 'apple', token: credential.identityToken });
    return error ? error.message : null;
  } catch (e) {
    return cancelled(e) ? null : 'Could not sign in with Apple. Please try again.';
  }
}

// nBOT's iOS client in Google Cloud. Not a secret: it is built into the app either way.
const GOOGLE_IOS_CLIENT_ID = '412633634140-34q7jsos0q11muat1l2safahdkci4o0h.apps.googleusercontent.com';
let googleReady = false;

/**
 * Sign in with Google, using Google's own iOS sign-in (so Google shows nBOT, not our server's
 * address). Returns an error message, or null when signed in or cancelled.
 */
export async function signInWithGoogle(): Promise<string | null> {
  try {
    if (!googleReady) {
      GoogleSignin.configure({ iosClientId: GOOGLE_IOS_CLIENT_ID });
      googleReady = true;
    }
    // Always offer the account picker, rather than reusing the last Google account.
    if (GoogleSignin.hasPreviousSignIn()) await GoogleSignin.signOut();
    const result = await GoogleSignin.signIn();
    if (result.type !== 'success') return null; // closed the sheet
    const { idToken, user } = result.data;
    if (!idToken) return 'Google did not confirm who you are. Please try again.';
    const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: idToken });
    if (error) return error.message;
    const name = firstName(user.givenName ?? user.name);
    if (name) localStorage.setItem(SIGNUP_NAME_KEY, name);
    return null;
  } catch (e) {
    if (isErrorWithCode(e) && e.code === statusCodes.SIGN_IN_CANCELLED) return null;
    return 'Could not sign in with Google. Please try again.';
  }
}

/** Did this person sign in with Apple? Their Apple sign-in is cancelled when the account is deleted. */
export async function usesAppleSignIn(): Promise<boolean> {
  const { data } = await supabase.auth.getUser();
  return !!data.user?.identities?.some((i) => i.provider === 'apple');
}

/**
 * Before deleting an account that signs in with Apple: a fresh one-time code from Apple, so the
 * server can cancel nBOT's access to the Apple ID (Apple requires this). Null if cancelled.
 */
export async function appleCodeForDeletion(): Promise<string | null> {
  try {
    const credential = await AppleAuthentication.signInAsync({ requestedScopes: [] });
    return credential.authorizationCode ?? null;
  } catch {
    return null;
  }
}

const CONFIRMS_KEY = 'nbot.rating.confirms';
const ASKED_KEY = 'nbot.rating.asked-at';

/** After a change is confirmed in Chat: count it, and now and then ask for an App Store rating. */
export async function maybeAskForRating(): Promise<void> {
  const confirms = Number(localStorage.getItem(CONFIRMS_KEY) ?? 0) + 1;
  localStorage.setItem(CONFIRMS_KEY, String(confirms));
  const asked = localStorage.getItem(ASKED_KEY);
  const now = Date.now();
  if (!shouldAskForRating(confirms, asked ? Number(asked) : null, now)) return;
  if (!(await StoreReview.hasAction())) return;
  localStorage.setItem(ASKED_KEY, String(now));
  // A moment after the "Added" note appears, so it doesn't interrupt.
  setTimeout(() => StoreReview.requestReview().catch(() => {}), 1500);
}
