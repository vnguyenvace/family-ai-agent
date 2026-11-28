import { useEffect } from 'react';
import { AppState } from 'react-native';

import { syncCalendars } from '@/lib/calendar-sync';
import { useSession } from '@/lib/session';

/** Keep the family calendars current: sync on launch and whenever the app comes back to the foreground. */
export function useCalendarAutoSync() {
  const { member } = useSession();
  const isParent = member?.role === 'parent';

  useEffect(() => {
    if (!isParent) return;
    const run = () =>
      syncCalendars().catch((e: Error) => console.warn('Calendar sync failed:', e.message));
    run();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') run();
    });
    return () => sub.remove();
  }, [isParent]);
}
