import 'expo-sqlite/localStorage/install';

import { localeName } from './language-names';

// Voice settings live on the phone: each person may speak a different language.
const LANGUAGE_KEY = 'voice-language';

/** The chosen microphone language (e.g. "vi-VN"), or null for automatic (the phone's language). */
export const getVoiceLanguage = (): string | null => localStorage.getItem(LANGUAGE_KEY);

export function setVoiceLanguage(locale: string | null) {
  if (locale) localStorage.setItem(LANGUAGE_KEY, locale);
  else localStorage.removeItem(LANGUAGE_KEY);
}

/** "Vietnamese (Vietnam)". Hermes has no Intl.DisplayNames, so names come from our own table. */
export const languageName = localeName;

export const phoneLocale = () => Intl.DateTimeFormat().resolvedOptions().locale || 'en-US';

// ---------------------------------------------------------------------------
// Hands-free: send after a pause, and read replies aloud.
// ---------------------------------------------------------------------------
const AUTO_SEND_KEY = 'voice-auto-send-ms';
const READ_ALOUD_KEY = 'voice-read-aloud';

/** Pause lengths offered in Settings (0 = off: tap send yourself). */
export const AUTO_SEND_OPTIONS = [0, 1000, 1500, 2000, 3000] as const;

/** Milliseconds of silence after which dictation sends by itself; 0 = off. */
export function getAutoSendMs(): number {
  const v = Number(localStorage.getItem(AUTO_SEND_KEY) ?? 0);
  return (AUTO_SEND_OPTIONS as readonly number[]).includes(v) ? v : 0;
}
export const setAutoSendMs = (ms: number) => localStorage.setItem(AUTO_SEND_KEY, String(ms));
export const autoSendLabel = (ms: number) => (ms ? `After ${ms / 1000} s pause` : 'Off – tap send');

export type ReadAloud = 'off' | 'voice' | 'always';
export const READ_ALOUD_OPTIONS: { value: ReadAloud; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'voice', label: 'After voice messages' },
  { value: 'always', label: 'Always' },
];
export function getReadAloud(): ReadAloud {
  const v = localStorage.getItem(READ_ALOUD_KEY);
  return v === 'off' || v === 'always' ? v : 'voice';
}
export const setReadAloud = (v: ReadAloud) => localStorage.setItem(READ_ALOUD_KEY, v);
