import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { useCallback, useRef, useState } from 'react';

import { pickSpeechLocale } from '@/lib/speech-locale';
import { getAutoSendMs, getVoiceLanguage, phoneLocale } from '@/lib/voice-settings';

const MESSAGES: Record<string, string> = {
  'not-allowed': 'Allow Microphone and Speech Recognition for nBOT in Settings to talk instead of typing.',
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
  onVolume,
  autoSendMs,
}: {
  setText: (text: string) => void;
  /** Called with the full text after the pause set in Settings (if auto-send is on). */
  onAutoSend?: (text: string) => void;
  /** Unusual words to recognise, e.g. the family's nicknames. */
  hints?: string[];
  /** How loud the person is speaking, 0 (silence) to 1, about 10 times a second. */
  onVolume?: (level: number) => void;
  /** Pause before auto-send, overriding Settings (the voice view always sends by itself). */
  autoSendMs?: number;
}) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const base = useRef(''); // text in the box when dictation started
  const latest = useRef(''); // full text so far, for auto-send
  const silence = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Speech events reach every screen using this hook (tabs stay mounted): only the one that started listens.
  const mine = useRef(false);
  const clearSilence = () => {
    if (silence.current) clearTimeout(silence.current);
    silence.current = null;
  };

  useSpeechRecognitionEvent('start', () => {
    if (mine.current) setListening(true);
  });
  useSpeechRecognitionEvent('end', () => {
    if (!mine.current) return;
    mine.current = false;
    setListening(false);
    // If iOS stopped listening by itself while an auto-send was waiting, send now rather than lose it.
    const waiting = silence.current !== null;
    clearSilence();
    if (waiting && onAutoSend && latest.current.trim()) onAutoSend(latest.current);
  });
  useSpeechRecognitionEvent('result', (event) => {
    if (!mine.current) return;
    const spoken = event.results[0]?.transcript?.trim() ?? '';
    if (!spoken) return;
    latest.current = base.current ? `${base.current} ${spoken}` : spoken;
    setText(latest.current);
    // Hands-free: once the person pauses long enough, stop listening and send.
    const wait = autoSendMs ?? getAutoSendMs();
    if (wait && onAutoSend) {
      clearSilence();
      silence.current = setTimeout(() => {
        silence.current = null;
        ExpoSpeechRecognitionModule.stop();
        onAutoSend(latest.current);
      }, wait);
    }
  });
  useSpeechRecognitionEvent('volumechange', (event) => {
    // -2..10 from the recognizer; below 0 is inaudible.
    if (mine.current && onVolume) onVolume(Math.min(1, Math.max(0, event.value / 10)));
  });
  useSpeechRecognitionEvent('error', (event) => {
    if (!mine.current) return;
    mine.current = false;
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
    mine.current = true;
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
      volumeChangeEventOptions: { enabled: !!onVolume, intervalMillis: 100 },
    });
  }, [hints, onVolume]);

  /** Stop listening without sending (tapping stop cancels a pending auto-send). */
  const stop = useCallback(() => {
    clearSilence();
    ExpoSpeechRecognitionModule.stop();
  }, []);

  return { listening, error, start, stop, clearError: () => setError(null) };
}
