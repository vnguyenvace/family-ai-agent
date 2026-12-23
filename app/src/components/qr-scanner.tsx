import { CameraView, useCameraPermissions } from 'expo-camera';
import { SymbolView } from 'expo-symbols';
import { useRef, useState } from 'react';
import { Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/form';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { readScannedCode, type ScannedCode } from '@/lib/kid-code';

/** Full-screen camera that reads an nBOT QR code and hands back its code. Loaded only on builds with the camera module. */
export function QrScanner({ onCode, onClose }: { onCode: (scanned: ScannedCode) => void; onClose: () => void }) {
  const [permission, requestPermission] = useCameraPermissions();
  const [hint, setHint] = useState<string | null>(null);
  const done = useRef(false);
  const lastBad = useRef('');

  function scanned({ data }: { data: string }) {
    if (done.current) return;
    const code = readScannedCode(data);
    if (!code) {
      if (lastBad.current !== data) {
        lastBad.current = data;
        setHint('That isn’t an nBOT code. Scan the QR code from the Family tab or the invite page.');
      }
      return;
    }
    done.current = true;
    onCode(code);
  }

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      {permission?.granted ? (
        <View style={styles.camera}>
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={scanned}
          />
          <SafeAreaView style={styles.overlay} edges={['top', 'bottom']}>
            <View style={styles.top}>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={12}>
                <SymbolView name="xmark.circle.fill" size={34} tintColor="rgba(255,255,255,0.9)" />
              </Pressable>
            </View>
            <View style={styles.frame} accessibilityLabel="Point the camera at the QR code" />
            <View style={styles.bottom}>
              <Text style={styles.title}>Point at the nBOT QR code</Text>
              <Text style={styles.text}>{hint ?? 'It is read by itself. No need to take a photo.'}</Text>
            </View>
          </SafeAreaView>
        </View>
      ) : (
        <ThemedView style={styles.flex}>
          <SafeAreaView style={styles.ask}>
            <Text style={styles.emoji}>📷</Text>
            <ThemedText type="subtitle" style={styles.center}>
              Scan with the camera
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.center}>
              {permission && !permission.canAskAgain
                ? 'Camera access is off for nBOT. Turn it on in Settings to scan the code, or type the code instead.'
                : 'nBOT needs the camera to read the QR code. Nothing is recorded.'}
            </ThemedText>
            {permission && !permission.canAskAgain ? (
              <Button title="Open Settings" onPress={() => Linking.openSettings()} />
            ) : (
              <Button title="Allow camera" onPress={requestPermission} />
            )}
            <Button variant="secondary" title="Type the code instead" onPress={onClose} />
          </SafeAreaView>
        </ThemedView>
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  camera: { flex: 1, backgroundColor: '#000' },
  overlay: { flex: 1, justifyContent: 'space-between', alignItems: 'center' },
  top: { alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'flex-end', padding: Spacing.three },
  frame: { width: 250, height: 250, borderRadius: 28, borderWidth: 4, borderColor: 'rgba(255,255,255,0.9)' },
  bottom: {
    margin: Spacing.four,
    padding: Spacing.three,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.55)',
    gap: Spacing.one,
    alignSelf: 'stretch',
  },
  title: { color: '#fff', fontSize: 18, fontWeight: '700', textAlign: 'center' },
  text: { color: 'rgba(255,255,255,0.85)', fontSize: 15, textAlign: 'center' },
  ask: { flex: 1, justifyContent: 'center', padding: Spacing.four, gap: Spacing.three },
  emoji: { fontSize: 56, textAlign: 'center' },
  center: { textAlign: 'center' },
});
