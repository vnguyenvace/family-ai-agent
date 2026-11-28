import AppTabs from '@/components/app-tabs';
import { useCalendarAutoSync } from '@/hooks/use-calendar-auto-sync';

export default function TabsLayout() {
  useCalendarAutoSync();
  return <AppTabs />;
}
