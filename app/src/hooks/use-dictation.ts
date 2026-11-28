import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { useCallback, useRef, useState } from 'react';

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
  hints = [],
}: {
  setText: (text: string) => void;
  /** Unusual words to recognise, e.g. the family's nicknames. */
  hints?: string[];
}) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const base = useRef(''); // text in the box when dictation started

  useSpeechRecognitionEvent('start', () => setListening(true));
  useSpeechRecognitionEvent('end', () => setListening(false));
  useSpeechRecognitionEvent('result', (event) => {
    const spoken = event.results[0]?.transcript?.trim() ?? '';
    if (!spoken) return;
    setText(base.current ? `${base.current} ${spoken}` : spoken);
  });
  useSpeechRecognitionEvent('error', (event) => {
    setListening(false);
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
    const locale = Intl.DateTimeFormat().resolvedOptions().locale || 'en-US';
    ExpoSpeechRecognitionModule.start({
      lang: locale,
      interimResults: true,
      continuous: true, // keep listening until the user taps stop
      requiresOnDeviceRecognition: ExpoSpeechRecognitionModule.supportsOnDeviceRecognition(),
      addsPunctuation: true,
      iosTaskHint: 'dictation',
      contextualStrings: hints.slice(0, 50),
    });
  }, [hints]);

  const stop = useCallback(() => ExpoSpeechRecognitionModule.stop(), []);

  return { listening, error, start, stop, clearError: () => setError(null) };
}
