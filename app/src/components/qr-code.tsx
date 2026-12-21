import makeQr from 'qrcode-generator';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

/**
 * A QR code drawn with plain views (no native code), always black on white so phone
 * cameras read it in dark mode too.
 */
export function QrCode({ value, size = 200 }: { value: string; size?: number }) {
  const rows = useMemo(() => {
    const qr = makeQr(0, 'M');
    qr.addData(value);
    qr.make();
    const n = qr.getModuleCount();
    return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
  }, [value]);
  const quiet = 4; // the white border scanners need, in modules
  const cell = Math.floor(size / (rows.length + quiet * 2));
  return (
    <View
      accessible
      accessibilityLabel="QR code"
      style={[styles.box, { padding: cell * quiet, width: cell * (rows.length + quiet * 2) }]}>
      {rows.map((row, r) => (
        <View key={r} style={styles.row}>
          {row.map((dark, c) => (
            <View key={c} style={{ width: cell, height: cell, backgroundColor: dark ? '#000000' : '#FFFFFF' }} />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: '#FFFFFF', borderRadius: 12, alignSelf: 'center' },
  row: { flexDirection: 'row' },
});
