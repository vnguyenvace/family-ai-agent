import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { usePathname } from 'expo-router';
import { TabList, TabSlot, Tabs, TabTrigger, type TabTriggerSlotProps } from 'expo-router/ui';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useEffect } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { useSession } from '@/lib/session';
import { TAB_BAR_HEIGHT, TabBarProvider, useTabBarLayout, useTabBarScroll } from '@/lib/tab-bar';

const glass = isLiquidGlassAvailable();

type TabButtonProps = TabTriggerSlotProps & { icon: SymbolViewProps['name']; label: string };

/** One icon in the bar; the current tab sits on a soft pill in nBOT blue. */
function TabButton({ icon, label, isFocused, ref, ...props }: TabButtonProps) {
  const theme = useTheme();
  return (
    <Pressable
      ref={ref as never} // TabTrigger passes a ref to its child
      {...props}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!isFocused }}
      style={({ pressed }) => [styles.tab, isFocused && { backgroundColor: theme.accentSoft }, pressed && styles.pressed]}>
      <SymbolView name={icon} size={24} weight="regular" tintColor={isFocused ? theme.accent : theme.text} />
    </Pressable>
  );
}

/** The slim floating glass bar. It slides away while scrolling down and returns on the way up. */
function FloatingBar({ helper }: { helper: boolean }) {
  const theme = useTheme();
  const { barBottom } = useTabBarLayout();
  const { shown } = useTabBarScroll();
  const hidden = barBottom + TAB_BAR_HEIGHT + 24;
  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.dock,
        { bottom: barBottom },
        shown && {
          opacity: shown,
          transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [hidden, 0] }) }],
        },
      ]}>
      <View style={styles.shadow}>
      <View style={[styles.bar, !glass && { backgroundColor: theme.surface, borderColor: theme.backgroundSelected, borderWidth: StyleSheet.hairlineWidth }]}>
        {glass && <GlassView style={StyleSheet.absoluteFill} glassEffectStyle="regular" isInteractive />}
        <TabTrigger name="index" asChild>
          <TabButton icon="house" label="Today" />
        </TabTrigger>
        {!helper && (
          <TabTrigger name="chat" asChild>
            <TabButton icon="bubble.left.and.bubble.right" label="Chat" />
          </TabTrigger>
        )}
        <TabTrigger name="family" asChild>
          <TabButton icon="circle.grid.2x2" label="Family and settings" />
        </TabTrigger>
      </View>
      </View>
    </Animated.View>
  );
}

/** Switching tabs always shows the bar again. */
function ShowBarOnTabChange() {
  const { setShown } = useTabBarScroll();
  const pathname = usePathname();
  useEffect(() => {
    setShown?.(true);
  }, [pathname, setShown]);
  return null;
}

export default function AppTabs() {
  const helper = useSession().member?.role === 'helper'; // helpers don't use the assistant
  return (
    <TabBarProvider>
      <Tabs style={styles.flex}>
        <TabSlot style={styles.flex} />
        {/* The routes; the visible buttons are in FloatingBar. */}
        <TabList style={styles.hiddenList}>
          <TabTrigger name="index" href="/" />
          <TabTrigger name="chat" href="/chat" />
          <TabTrigger name="family" href="/family" />
        </TabList>
        <FloatingBar helper={helper} />
        <ShowBarOnTabChange />
      </Tabs>
    </TabBarProvider>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  hiddenList: { display: 'none' },
  dock: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: TAB_BAR_HEIGHT,
    paddingHorizontal: 6,
    borderRadius: TAB_BAR_HEIGHT / 2,
    overflow: 'hidden',
  },
  shadow: { borderRadius: TAB_BAR_HEIGHT / 2, boxShadow: '0 6px 18px rgba(31, 42, 55, 0.14)' },
  tab: { width: 72, height: TAB_BAR_HEIGHT - 12, borderRadius: (TAB_BAR_HEIGHT - 12) / 2, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
});
