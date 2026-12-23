import AppTabs from '@/components/app-tabs';
import { ShareHandler } from '@/components/share-handler';
import { useCalendarAutoSync } from '@/hooks/use-calendar-auto-sync';
import { usePushNotifications } from '@/hooks/use-push-notifications';
import { useTimeZoneWatch } from '@/hooks/use-time-zone-watch';

export default function TabsLayout() {
  useCalendarAutoSync();
  usePushNotifications();
  useTimeZoneWatch();
  return (
    <>
      <AppTabs />
      <ShareHandler />
    </>
  );
}
