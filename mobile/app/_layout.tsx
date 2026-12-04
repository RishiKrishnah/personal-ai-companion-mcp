import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import * as Notifications from 'expo-notifications';
import { supabase } from '../lib/supabase';
import { cancelReminderAlerts } from '../lib/reminder-notifications';

export default function RootLayout() {
  useEffect(() => {
    const { data: authListener } = supabase.auth.onAuthStateChange(() => {});
    const responseListener = Notifications.addNotificationResponseReceivedListener(async (response) => {
      if (response.actionIdentifier !== 'COMPLETE_REMINDER') return;
      const reminderId = response.notification.request.content.data?.reminderId;
      if (typeof reminderId !== 'string') return;
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      await supabase.from('reminders')
        .update({ status: 'completed', completed_at: new Date().toISOString() })
        .eq('id', reminderId)
        .eq('user_id', user.id);
      await cancelReminderAlerts(reminderId);
    });
    return () => {
      authListener.subscription.unsubscribe();
      responseListener.remove();
    };
  }, []);

  return <>
    <StatusBar style="auto" />
    <Stack screenOptions={{ headerShown: false }} />
  </>;
}
