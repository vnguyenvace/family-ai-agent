import 'expo-sqlite/localStorage/install';

// Voice settings live on the phone: each person may speak a different language.
const LANGUAGE_KEY = 'voice-language';

/** The chosen microphone language (e.g. "vi-VN"), or null for automatic (the phone's language). */
export const getVoiceLanguage = (): string | null => localStorage.getItem(LANGUAGE_KEY);

export function setVoiceLanguage(locale: string | null) {
  if (locale) localStorage.setItem(LANGUAGE_KEY, locale);
  else localStorage.removeItem(LANGUAGE_KEY);
}

/** "Vietnamese (Vietnam)" where the engine supports it, otherwise the code itself. */
export function languageName(locale: string): string {
  try {
    const [lang, region] = locale.split('-');
    const names = new Intl.DisplayNames(undefined, { type: 'language' });
    const regions = new Intl.DisplayNames(undefined, { type: 'region' });
    const name = names.of(lang);
    const place = region ? regions.of(region.toUpperCase()) : undefined;
    return name ? (place ? `${name} (${place})` : name) : locale;
  } catch {
    return locale;
  }
}

export const phoneLocale = () => Intl.DateTimeFormat().resolvedOptions().locale || 'en-US';
