import * as Updates from 'expo-updates';
import { useEffect } from 'react';
import { AppState, DevSettings } from 'react-native';

import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { currentTimeZone } from '@/lib/time-zone';

// The zone the app started in. Dates and times across the app are formatted for it.
const startupZone = currentTimeZone();

/**
 * Follow the phone's time zone: tell the server where this person is (for the assistant and
 * notification times), and when the phone moves to another time zone, restart the app so every
 * time on screen is shown in the new local time.
 */
export function useTimeZoneWatch() {
  const { member } = useSession();

  useEffect(() => {
    if (!member) return;
    supabase.rpc('set_my_timezone', { p_timezone: startupZone }).then(({ error }) => {
      if (error) console.warn('Could not save time zone:', error.message);
    });
  }, [member]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && currentTimeZone() !== startupZone) restart();
    });
    return () => sub.remove();
  }, []);
}

function restart() {
  if (__DEV__) DevSettings.reload();
  else Updates.reloadAsync().catch((e: Error) => console.warn('Restart failed:', e.message));
}
