import { StyleSheet, Text, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { parseFormatted } from '@/lib/format';

/** An assistant reply with **bold** and simple lists drawn properly. Selectable for copying. */
export function FormattedText({ text }: { text: string }) {
  const lines = parseFormatted(text);
  return (
    <View style={styles.wrap}>
      {lines.map((line, i) => {
        const body = line.spans.map((s, j) => (
          <Text key={j} style={s.bold ? styles.bold : undefined}>
            {s.text}
          </Text>
        ));
        if (line.kind === 'text') {
          // A blank line becomes a small gap rather than a full empty line.
          if (!line.spans.length) return <View key={i} style={styles.gap} />;
          return (
            <ThemedText key={i} selectable>
              {body}
            </ThemedText>
          );
        }
        return (
          <View key={i} style={styles.item}>
            <ThemedText style={styles.marker}>{line.marker}</ThemedText>
            <ThemedText selectable style={styles.flex}>
              {body}
            </ThemedText>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { gap: 2 },
  gap: { height: Spacing.one },
  bold: { fontWeight: '700' },
  item: { flexDirection: 'row', gap: Spacing.two, paddingLeft: Spacing.one },
  marker: { minWidth: 14 },
});
