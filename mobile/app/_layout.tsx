import { Stack, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Alert } from 'react-native';
import * as Notifications from 'expo-notifications';
import { supabase } from '../lib/supabase';
import { cancelReminderAlerts } from '../lib/reminder-notifications';
import { respondToVoiceCall } from '../lib/voice-calls';

export default function RootLayout() {
  useEffect(() => {
    const { data: authListener } = supabase.auth.onAuthStateChange(() => {});
    const handled = new Set<string>();

    const processResponse = async (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const data = response.notification.request.content.data as Record<string, unknown>;
      const responseKey = `${response.notification.request.identifier}:${response.actionIdentifier}`;
      if (handled.has(responseKey)) return;
      handled.add(responseKey);

      if (data?.type === 'voice_call') {
        const sessionId = data.session_id;
        if (typeof sessionId !== 'string') return;
        try {
          const status = response.actionIdentifier === 'DECLINE_VOICE_CALL' ? 'declined' : 'accepted';
          await respondToVoiceCall(sessionId, status);
          if (status === 'accepted') {
            // The accepted-call route starts Gemini Live automatically; no second
            // "Connect audio" tap is required after answering the notification.
            router.push({
              pathname: '/voice-call/[sessionId]',
              params: { sessionId, autoConnect: '1' },
            });
          }
        } catch (error) {
          Alert.alert('Voice call', error instanceof Error ? error.message : 'Unable to process this call.');
        }
        return;
      }

      if (response.actionIdentifier !== 'COMPLETE_REMINDER') return;
      const reminderId = data?.reminderId;
      if (typeof reminderId !== 'string') return;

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
