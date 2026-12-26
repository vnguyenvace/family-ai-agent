import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { router, usePathname } from 'expo-router';
import { TabList, TabSlot, Tabs, TabTrigger, type TabTriggerSlotProps } from 'expo-router/ui';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { type ComponentProps, type ReactNode, useEffect } from 'react';
import { Animated, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Reanimated, { type SharedValue, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { useTheme } from '@/hooks/use-theme';
import { TAB_BAR_HEIGHT, TabBarProvider, useTabBarLayout, useTabBarScroll } from '@/lib/tab-bar';
import { dragPosition, pageLook, pageTarget, TAB_NAMES, TAB_ORDER, tabIndex } from '@/lib/tab-swipe';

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

type RenderPage = NonNullable<ComponentProps<typeof TabSlot>['renderFn']>;

/** One tab, laid beside the others. Where it sits and how it looks follow the swipe. */
function Page({ index, pos, width, focused, children }: {
  index: number; pos: SharedValue<number>; width: number; focused: boolean; children: ReactNode;
}) {
  const style = useAnimatedStyle(() => {
    const look = pageLook(index, pos.get(), width);
    return { opacity: look.opacity, transform: [{ translateX: look.translateX }, { scale: look.scale }] };
  });
  return (
    <Reanimated.View
      style={[StyleSheet.absoluteFill, style]}
      pointerEvents={focused ? 'auto' : 'none'}
      accessibilityElementsHidden={!focused}
      importantForAccessibility={focused ? 'auto' : 'no-hide-descendants'}>
      {children}
    </Reanimated.View>
  );
}

/**
 * The three tabs side by side, like pages. Swipe sideways anywhere and they follow the finger;
 * let go and they glide on at the finger's speed and settle, all on the UI thread so a busy app
 * can't make it stutter. All three are loaded from the start, so nothing loads mid-swipe.
 * Sideways scrollers on a page (today's cards, tiles, chips) scroll as before: they win the touch.
 */
function PagedTabs() {
  const pathname = usePathname();
  const { width } = useWindowDimensions();
  const theme = useTheme();
  const current = tabIndex(pathname); // -1 while a screen opened over the tabs is showing
  const pos = useSharedValue(Math.max(0, current)); // which page shows; 0.5 is halfway between two
  const start = useSharedValue(0);
  const heading = useSharedValue(Math.max(0, current)); // the page the pages are gliding to

  // A tap on the bar glides to that page the same way. After a swipe the pages are already on
  // their way, so leave that glide alone (restarting it would lose the finger's speed).
  useEffect(() => {
    if (current < 0 || heading.get() === current) return;
    heading.set(current);
    pos.set(withSpring(current, SETTLE));
  }, [current, pos, heading]);

  function go(target: number) {
    router.navigate(TAB_ORDER[target] as never);
  }

  const pan = Gesture.Pan()
    .activeOffsetX([-24, 24]) // clearly sideways before it counts…
    .failOffsetY([-14, 14]) // …and scrolling up or down always wins
    .onStart((e) => {
      // Pick the pages up exactly where they are, even mid-glide, so nothing jumps.
      start.set(pos.get() + e.translationX / width);
    })
    .onUpdate((e) => {
      pos.set(dragPosition(start.get(), e.translationX, width));
    })
    .onEnd((e) => {
      const from = heading.get();
      const target = pageTarget(from, e.translationX, e.velocityX, width);
      // Carry the finger's speed into the glide, so there's no jolt when it lets go.
      heading.set(target);
      pos.set(withSpring(target, { ...SETTLE, velocity: -e.velocityX / width }));
      if (target !== from) scheduleOnRN(go, target);
    })
    .onFinalize((_e, success) => {
      if (!success) pos.set(withSpring(heading.get(), SETTLE));
    });

  const renderPage: RenderPage = (descriptor, { isFocused }) => {
    const index = TAB_NAMES.indexOf(descriptor.route.name as (typeof TAB_NAMES)[number]);
    if (index < 0) return null;
    return (
      <Page key={descriptor.route.key} index={index} pos={pos} width={width} focused={isFocused}>
        {descriptor.render()}
      </Page>
    );
  };

  return (
    <GestureDetector gesture={pan}>
      <View style={[styles.pages, { backgroundColor: theme.background }]}>
        <TabSlot style={styles.flex} detachInactiveScreens={false} renderFn={renderPage} />
      </View>
    </GestureDetector>
  );
}

/** Settles without bouncing past the page. */
const SETTLE = { damping: 28, stiffness: 260, mass: 1, overshootClamping: true };

export default function AppTabs() {
  return (
    <GestureHandlerRootView style={styles.flex}>
    <TabBarProvider>
      <Tabs style={styles.flex}>
        <PagedTabs />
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
  pages: { flex: 1, overflow: 'hidden' },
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
