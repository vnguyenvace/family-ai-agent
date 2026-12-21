/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://unistyl.es/), etc.
 */

import '@/global.css';

import { Platform } from 'react-native';

/**
 * Calm palette: warm paper background, soft stone elements, and the nBOT logo's navy
 * as the accent. "today" is a gentle terracotta for what's happening now.
 */
export const Colors = {
  light: {
    text: '#1F2A37',
    background: '#F6F5F2',
    backgroundElement: '#ECEAE4',
    backgroundSelected: '#DEDBD3',
    textSecondary: '#6B7280',
    surface: '#FFFFFF', // cards
    accent: '#3B5B92',
    onAccent: '#FFFFFF',
    accentSoft: '#E3E9F4',
    today: '#C8664A',
    danger: '#B4442E',
    success: '#2F855A',
  },
  dark: {
    text: '#E8E6E1',
    background: '#14161A',
    backgroundElement: '#1F2328',
    backgroundSelected: '#2B3038',
    textSecondary: '#A0A6AE',
    surface: '#1B1E23',
    accent: '#8EA7D6',
    onAccent: '#14161A',
    accentSoft: '#243047',
    today: '#EE8C70',
    danger: '#F0876F',
    success: '#6FC39A',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;

/**
 * Wide screens (the iPhone Duo's inner screen is about 670 points wide, a Pro Max 440):
 * lists and chat stop at a readable width, sign-in forms stay phone-sized, both centred.
 * On normal iPhones these do nothing.
 */
export const Readable = { width: '100%', maxWidth: 720, alignSelf: 'center' } as const;
export const FormColumn = { width: '100%', maxWidth: 440, alignSelf: 'center' } as const;
/** From this width the Full calendar uses roomier day cells and a 4-column year. */
export const WideScreen = 600;
