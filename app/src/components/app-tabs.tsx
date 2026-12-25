import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { router, usePathname } from 'expo-router';
import { TabList, TabSlot, Tabs, TabTrigger, type TabTriggerSlotProps } from 'expo-router/ui';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { type ReactNode, useEffect } from 'react';
import { Animated, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Reanimated, { Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { useTheme } from '@/hooks/use-theme';
import { TAB_BAR_HEIGHT, TabBarProvider, useTabBarLayout, useTabBarScroll } from '@/lib/tab-bar';
import { swipeTarget } from '@/lib/tab-swipe';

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
function FloatingBar() {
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
        <TabTrigger name="chat" asChild>
          <TabButton icon="bubble.left.and.bubble.right" label="Chat" />
        </TabTrigger>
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

/**
 * Swipe sideways anywhere on a tab to move to the next one, like turning pages. The page
 * leans with the finger, and the new tab slides in from the side it came from. Sideways
 * scrollers on the page (today's cards, tiles, chips) scroll as before: they win the touch.
 */
function SwipeBetweenTabs({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { width } = useWindowDimensions();
  const lean = useSharedValue(0);

  /** The new tab arrives from the side the finger was moving away from. */
  function arrive(target: string, fromRight: boolean) {
    router.navigate(target as never);
    lean.set(fromRight ? width * 0.3 : -width * 0.3);
    lean.set(withTiming(0, { duration: 240, easing: Easing.out(Easing.cubic) }));
  }

  function finish(dx: number, vx: number) {
    const target = swipeTarget(pathname, dx, vx, width);
    if (!target) {
      lean.set(withSpring(0, { damping: 22, stiffness: 240 }));
      return;
    }
    // Carry on the way the finger was going, then bring the next tab in.
    const out = Math.sign(dx) * width * 0.6;
    lean.set(
      withTiming(out, { duration: 110, easing: Easing.in(Easing.quad) }, (done) => {
        if (done) scheduleOnRN(arrive, target, dx < 0);
      }),
    );
  }

  const pan = Gesture.Pan()
    .activeOffsetX([-24, 24]) // clearly sideways before it counts…
    .failOffsetY([-14, 14]) // …and scrolling up or down always wins
    .onUpdate((e) => {
      lean.set(e.translationX * 0.6); // the page follows the finger
    })
    .onEnd((e) => {
      scheduleOnRN(finish, e.translationX, e.velocityX);
    })
    .onFinalize((_e, success) => {
      if (!success) lean.set(withSpring(0));
    });

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: lean.get() }],
    opacity: 1 - Math.min(Math.abs(lean.get()) / width, 0.5),
  }));

  return (
    <GestureDetector gesture={pan}>
      <Reanimated.View style={[styles.flex, style]}>{children}</Reanimated.View>
    </GestureDetector>
  );
}

export default function AppTabs() {
  return (
    <GestureHandlerRootView style={styles.flex}>
    <TabBarProvider>
      <Tabs style={styles.flex}>
        <SwipeBetweenTabs>
          <TabSlot style={styles.flex} />
        </SwipeBetweenTabs>
        {/* The routes; the visible buttons are in FloatingBar. */}
        <TabList style={styles.hiddenList}>
          <TabTrigger name="index" href="/" />
          <TabTrigger name="chat" href="/chat" />
          <TabTrigger name="family" href="/family" />
        </TabList>
        <FloatingBar />
        <ShowBarOnTabChange />
      </Tabs>
    </TabBarProvider>
    </GestureHandlerRootView>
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
