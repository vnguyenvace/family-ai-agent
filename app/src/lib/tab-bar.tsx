import { createContext, type ReactNode, useContext, useRef, useState } from 'react';
import { Animated, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** The slim floating tab bar: its height and how far it sits above the bottom edge. */
export const TAB_BAR_HEIGHT = 52;
const GAP_ABOVE = 10; // between the bar and what floats above it (e.g. the ask bar)

type TabBarState = { shown: Animated.Value; setShown: (visible: boolean) => void };
const TabBarContext = createContext<TabBarState | null>(null);

/** Holds whether the tab bar (and Today's ask bar) is showing; screens hide it while scrolling down. */
export function TabBarProvider({ children }: { children: ReactNode }) {
  const [shown] = useState(() => new Animated.Value(1));
  const visible = useRef(true);
  const [value] = useState<TabBarState>(() => ({
    shown,
    setShown: (v: boolean) => {
      if (visible.current === v) return;
      visible.current = v;
      Animated.spring(shown, { toValue: v ? 1 : 0, useNativeDriver: true, speed: 18, bounciness: 0 }).start();
    },
  }));
  return <TabBarContext.Provider value={value}>{children}</TabBarContext.Provider>;
}

/** Where the bar sits: just above the home indicator. */
export function useTabBarLayout() {
  const { bottom } = useSafeAreaInsets();
  const barBottom = bottom > 0 ? Math.max(bottom - 8, 8) : 12;
  /** Room a screen leaves at its bottom so nothing ends up behind the bar. */
  const space = barBottom + TAB_BAR_HEIGHT + GAP_ABOVE;
  return { barBottom, space };
}

/**
 * For a tab's scroll view: scrolling down hides the bar, scrolling up (or reaching the top)
 * brings it back. Also returns `shown` (1 = showing, 0 = hidden) to animate other things with it.
 */
export function useTabBarScroll() {
  const ctx = useContext(TabBarContext);
  const lastY = useRef(0);
  function onScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    if (!ctx) return;
    const y = e.nativeEvent.contentOffset.y;
    const delta = y - lastY.current;
    lastY.current = y;
    if (y < 40) ctx.setShown(true);
    else if (delta > 6) ctx.setShown(false);
    else if (delta < -6) ctx.setShown(true);
  }
  return { onScroll, shown: ctx?.shown, setShown: ctx?.setShown };
}
