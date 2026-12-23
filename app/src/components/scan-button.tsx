import { requireOptionalNativeModule } from 'expo';
import { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { ScannedCode } from '@/lib/kid-code';

// Builds before 1.0.2 have no camera module: no button there (updates reach every build).
const canScan = requireOptionalNativeModule('ExpoCamera') != null;

/** "Scan QR code": opens the camera and hands back the code it reads. */
export function ScanButton({ onCode }: { onCode: (scanned: ScannedCode) => void }) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  if (!canScan) return null;
  // Loaded only when opened, so builds without the camera module never load expo-camera.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const QrScanner = open ? (require('./qr-scanner') as typeof import('./qr-scanner')).QrScanner : null;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.button, { borderColor: theme.accent }, pressed && styles.pressed]}>
        <ThemedText style={[styles.text, { color: theme.accent }]}>📷  Scan QR code</ThemedText>
      </Pressable>
      {QrScanner && (
        <QrScanner
          onClose={() => setOpen(false)}
          onCode={(scanned) => {
            setOpen(false);
            onCode(scanned);
          }}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  button: { borderRadius: 14, borderWidth: 1.5, paddingVertical: Spacing.three, alignItems: 'center' },
  text: { fontWeight: '600' },
  pressed: { opacity: 0.6 },
});
