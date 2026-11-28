import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';

import { supabase } from './supabase';

// Show notifications that arrive while the app is open, too.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export type PushStatus = 'registered' | 'denied' | 'unavailable';

/**
 * Ask for notification permission and save this device's Expo push token on the
 * signed-in member. Each person gets reminders on the phone they last opened the app on.
 */
export async function registerForPush(): Promise<{ status: PushStatus; reason?: string }> {
  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId) return { status: 'unavailable', reason: 'The app is not linked to an EAS project yet.' };
  if (!Device.isDevice) return { status: 'unavailable', reason: 'Push notifications need a real iPhone.' };

  let perm = await Notifications.getPermissionsAsync();
  if (!perm.granted && perm.canAskAgain) perm = await Notifications.requestPermissionsAsync();
  if (!perm.granted) return { status: 'denied', reason: 'Notifications are off for Family Agent in Settings.' };

  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  const { error } = await supabase.rpc('register_push_token', { p_token: token });
  if (error) return { status: 'unavailable', reason: error.message };
  return { status: 'registered' };
}
