import * as AppleAuthentication from 'expo-apple-authentication';
import * as StoreReview from 'expo-store-review';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { AUTH_REDIRECT, firstName, readAuthRedirect } from './auth-redirect';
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

/**
 * Sign in with Google, on Google's own page in a sheet over the app. Nothing from Google runs
 * inside nBOT. Returns an error message, or null when signed in or cancelled.
 */
export async function signInWithGoogle(): Promise<string | null> {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: AUTH_REDIRECT, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } },
  });
  if (error || !data.url) return error?.message ?? 'Could not start Google sign-in.';
  const result = await WebBrowser.openAuthSessionAsync(data.url, AUTH_REDIRECT);
  if (result.type !== 'success') return null; // closed the sheet
  const back = readAuthRedirect(result.url);
  if (!back) return 'Google sign-in did not finish. Please try again.';
  if (back.kind === 'error') return back.message;
  const { data: signedIn, error: sessionError } =
    back.kind === 'tokens'
      ? await supabase.auth.setSession({ access_token: back.access_token, refresh_token: back.refresh_token })
      : await supabase.auth.exchangeCodeForSession(back.code);
  if (sessionError) return sessionError.message;
  const meta = signedIn.user?.user_metadata;
  const name = firstName(meta?.given_name ?? meta?.full_name ?? meta?.name);
  if (name) localStorage.setItem(SIGNUP_NAME_KEY, name);
  return null;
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
