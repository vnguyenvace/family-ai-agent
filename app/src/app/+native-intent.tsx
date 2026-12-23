import { getShareExtensionKey } from 'expo-share-intent';

/**
 * "Share to nBOT" opens the app with a special link; keep the person where they are and let
 * the share handler (components/share-handler.tsx) pick the shared item up.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    if (path.includes(`dataUrl=${getShareExtensionKey()}`)) return '/';
  } catch {
    // fall through to the normal route
  }
  return path;
}
