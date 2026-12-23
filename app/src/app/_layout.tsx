import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { ShareIntentProvider } from 'expo-share-intent';
import { useColorScheme } from 'react-native';

import { SessionProvider, useSession } from '@/lib/session';

SplashScreen.preventAutoHideAsync();

function RootNavigator() {
  const { loading, session, member } = useSession();

  useEffect(() => {
    if (!loading) SplashScreen.hideAsync();
  }, [loading]);

  if (loading) return null;

  return (
    <Stack screenOptions={{ headerShown: false }}>
      {/* Invite links work signed in or out; the screen redirects to the right place. */}
      <Stack.Screen name="join" />
      <Stack.Protected guard={!session}>
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="kid-sign-in" />
      </Stack.Protected>
      <Stack.Protected guard={!!session && !member}>
        <Stack.Screen name="onboarding" />
      </Stack.Protected>
      <Stack.Protected guard={!!session && !!member}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="calendar" />
        <Stack.Screen name="planner" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const colorScheme = useColorScheme();
  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      {/* "Share to nBOT" from other apps; handled in (tabs) once signed in. */}
      <ShareIntentProvider>
        <SessionProvider>
          <RootNavigator />
        </SessionProvider>
      </ShareIntentProvider>
    </ThemeProvider>
  );
}
