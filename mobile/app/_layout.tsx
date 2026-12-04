import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import * as Notifications from 'expo-notifications';
import { supabase } from '../lib/supabase';
import { cancelReminderAlerts } from '../lib/reminder-notifications';

export default function RootLayout() {
  useEffect(() => {
    const { data: authListener } = supabase.auth.onAuthStateChange(() => {});
    const handled = new Set<string>();

    const processResponse = async (response: Notifications.NotificationResponse | null) => {
      if (!response || response.actionIdentifier !== 'COMPLETE_REMINDER') return;
      const reminderId = response.notification.request.content.data?.reminderId;
      if (typeof reminderId !== 'string') return;

      const responseKey = `${response.notification.request.identifier}:${response.actionIdentifier}`;
      if (handled.has(responseKey)) return;
      handled.add(responseKey);

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { error } = await supabase.from('reminders')
        .update({ status: 'completed', completed_at: new Date().toISOString() })
        .eq('id', reminderId)
        .eq('user_id', user.id);
      if (!error) await cancelReminderAlerts(reminderId);
    };

    const responseListener = Notifications.addNotificationResponseReceivedListener((response) => {
      void processResponse(response);
    });
    void Notifications.getLastNotificationResponseAsync().then(processResponse);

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
