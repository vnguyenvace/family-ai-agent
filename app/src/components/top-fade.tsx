import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/hooks/use-theme';

const rgba = (hex: string, alpha: number) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
};

/**
 * Content scrolls up behind the status bar; this soft fade under the clock and battery
 * keeps them readable without a solid strip.
 */
export function TopFade() {
  const theme = useTheme();
  const { top } = useSafeAreaInsets();
  return (
    <View
      pointerEvents="none"
      style={[
        styles.fade,
        {
          height: top + 22,
          experimental_backgroundImage: `linear-gradient(to bottom, ${rgba(theme.background, 0.97)} 0%, ${rgba(theme.background, 0.9)} 55%, ${rgba(theme.background, 0)} 100%)`,
        },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  fade: { position: 'absolute', top: 0, left: 0, right: 0 },
});
