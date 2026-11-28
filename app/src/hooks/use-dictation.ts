import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { useCallback, useRef, useState } from 'react';

import { pickSpeechLocale } from '@/lib/speech-locale';
import { getAutoSendMs, getVoiceLanguage, phoneLocale } from '@/lib/voice-settings';

const MESSAGES: Record<string, string> = {
  'not-allowed': 'Allow Microphone and Speech Recognition for Family Agent in Settings to talk instead of typing.',
  'service-not-allowed': 'Speech recognition is turned off on this phone (Settings → Screen Time → Content & Privacy).',
  'language-not-supported': "Speech recognition isn't available for this phone's language.",
  'audio-capture': "Couldn't use the microphone. Is another app using it?",
  network: "Couldn't reach speech recognition. Check your connection.",
  interrupted: 'Dictation stopped because of a call or alarm.',
};

/**
 * Speech to text for the chat box. Text appears as you speak and is added to
 * whatever is already typed; nothing is sent until the user taps send.
 * Recognition runs on the phone when the phone supports it, so audio stays on the device.
 */
export function useDictation({
  setText,
  onAutoSend,
  hints = [],
}: {
  setText: (text: string) => void;
  /** Called with the full text after the pause set in Settings (if auto-send is on). */
  onAutoSend?: (text: string) => void;
  /** Unusual words to recognise, e.g. the family's nicknames. */
  hints?: string[];
}) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const base = useRef(''); // text in the box when dictation started
  const latest = useRef(''); // full text so far, for auto-send
  const silence = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearSilence = () => {
    if (silence.current) clearTimeout(silence.current);
    silence.current = null;
  };

  useSpeechRecognitionEvent('start', () => setListening(true));
  useSpeechRecognitionEvent('end', () => {
    setListening(false);
    clearSilence();
  });
  useSpeechRecognitionEvent('result', (event) => {
    const spoken = event.results[0]?.transcript?.trim() ?? '';
    if (!spoken) return;
    latest.current = base.current ? `${base.current} ${spoken}` : spoken;
    setText(latest.current);
    // Hands-free: once the person pauses long enough, stop listening and send.
    const wait = getAutoSendMs();
    if (wait && onAutoSend) {
      clearSilence();
      silence.current = setTimeout(() => {
        silence.current = null;
        ExpoSpeechRecognitionModule.stop();
        onAutoSend(latest.current);
      }, wait);
    }
  });
  useSpeechRecognitionEvent('error', (event) => {
    setListening(false);
    clearSilence();
    if (event.error === 'aborted' || event.error === 'no-speech') return; // stopped, or just silence
    setError(MESSAGES[event.error] ?? 'Dictation stopped. Please try again.');
  });

  /** Start listening; `currentText` is what's already in the box, which dictation adds to. */
  const start = useCallback(async (currentText: string) => {
    setError(null);
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted) {
      setError(MESSAGES['not-allowed']);
      return;
    }
    base.current = currentText.trim();
    latest.current = base.current;
    // The phone's locale may be a pair the recognizer doesn't offer (e.g. en-VN): pick a supported one.
    const { locales, installedLocales } = await ExpoSpeechRecognitionModule.getSupportedLocales({}).catch(() => ({
      locales: [] as string[],
      installedLocales: [] as string[],
    }));
    // The language chosen in Settings, or the phone's language if set to Automatic.
    const lang = pickSpeechLocale(getVoiceLanguage() ?? phoneLocale(), locales);
    ExpoSpeechRecognitionModule.start({
      lang,
      interimResults: true,
      continuous: true, // keep listening until the user taps stop
      // Keep audio on the phone when this language is installed for on-device recognition.
      requiresOnDeviceRecognition: installedLocales.includes(lang),
      addsPunctuation: true,
      iosTaskHint: 'dictation',
      contextualStrings: hints.slice(0, 50),
    });
  }, [hints]);

  /** Stop listening without sending (tapping stop cancels a pending auto-send). */
  const stop = useCallback(() => {
    clearSilence();
    ExpoSpeechRecognitionModule.stop();
  }, []);

  return { listening, error, start, stop, clearError: () => setError(null) };
}
