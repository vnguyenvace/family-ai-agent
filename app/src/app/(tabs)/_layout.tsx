import AppTabs from '@/components/app-tabs';
import { useCalendarAutoSync } from '@/hooks/use-calendar-auto-sync';
import { usePushNotifications } from '@/hooks/use-push-notifications';

export default function TabsLayout() {
  useCalendarAutoSync();
  usePushNotifications();
  return <AppTabs />;
}
