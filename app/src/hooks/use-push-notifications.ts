import * as Notifications from 'expo-notifications';
import { type Href, router } from 'expo-router';
import { useEffect } from 'react';

import { registerForPush } from '@/lib/push';
import { useSession } from '@/lib/session';

const ALLOWED_URLS = new Set(['/', '/chat', '/family']);

/** Register this phone for reminders, and open the right tab when a notification is tapped. */
export function usePushNotifications() {
  const { member } = useSession();
  const response = Notifications.useLastNotificationResponse();

  useEffect(() => {
    if (!member) return;
    registerForPush()
      .then((r) => r.status !== 'registered' && console.log('Push not registered:', r.reason))
      .catch((e: Error) => console.warn('Push registration failed:', e.message));
  }, [member]);

  useEffect(() => {
    if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const url = response.notification.request.content.data?.url;
    if (typeof url === 'string' && ALLOWED_URLS.has(url)) router.navigate(url as Href);
  }, [response]);
}
