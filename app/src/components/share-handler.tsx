import { router } from 'expo-router';
import { useShareIntentContext } from 'expo-share-intent';
import { useEffect } from 'react';
import { Alert } from 'react-native';

import { useSession } from '@/lib/session';
import { handOverAttachment, pdfFromUri, photoFromUri } from '@/lib/photo';

/**
 * Something shared to nBOT from another app (Mail, Safari, Files, WhatsApp, LINE…):
 * Chat opens as a new conversation with the photo or PDF attached, or the text and link
 * in the message box, ready for a note.
 */
export function ShareHandler() {
  const { member } = useSession();
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();

  useEffect(() => {
    if (!hasShareIntent || !member) return;
    const shared = shareIntent;
    resetShareIntent();
    (async () => {
      const file = shared.files?.[0];
      try {
        if (file?.mimeType?.startsWith('image/')) {
          handOverAttachment(await photoFromUri(file.path, file.width ?? 0));
        } else if (file?.mimeType === 'application/pdf') {
          handOverAttachment(await pdfFromUri(file.path, file.fileName || 'Document.pdf'));
        } else if (file) {
          return Alert.alert('nBOT can read photos and PDFs', `“${file.fileName}” can't be read. Try a screenshot or a PDF.`);
        }
      } catch (e) {
        return Alert.alert("Couldn't open that", (e as Error).message);
      }
      // A link or text (e.g. a message or web page) goes into the message box.
      const title = shared.meta?.title;
      const text = [title && title !== shared.webUrl ? title : null, shared.text].filter(Boolean).join('\n');
      router.navigate({ pathname: '/chat', params: { attached: String(Date.now()), note: file ? '' : text } });
    })();
  }, [hasShareIntent, shareIntent, resetShareIntent, member]);

  return null;
}
