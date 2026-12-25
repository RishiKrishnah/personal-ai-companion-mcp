import { AppRegistry } from 'react-native';
import messaging from '@react-native-firebase/messaging';
import notifee, { EventType } from '@notifee/react-native';
import App from './App';
import { name as appName } from './app.json';
import { supabase } from './lib/supabase';
import { cancelReminderAlerts } from './lib/reminder-notifications';
import { respondToVoiceCall } from './lib/voice-calls';

messaging().setBackgroundMessageHandler(async (remoteMessage) => {
  // Incoming call notifications are handled by the native FirebaseMessagingService.
  // Do not post a duplicate notification from JavaScript.
  if (remoteMessage.data?.type === 'voice_call') return;
});

notifee.onBackgroundEvent(async ({ type, detail }) => {
  if (type !== EventType.ACTION_PRESS) return;
  const reminderId = detail.notification?.data?.reminderId;
  if (typeof reminderId === 'string' && detail.pressAction?.id === 'complete') {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { error } = await supabase.from('reminders')
      .update({ status: 'completed', completed_at: new Date().toISOString() })
      .eq('id', reminderId).eq('user_id', user.id);
    if (!error) await cancelReminderAlerts(reminderId);
  }
  const sessionId = detail.notification?.data?.session_id;
  if (typeof sessionId === 'string' && detail.pressAction?.id === 'decline') {
    await respondToVoiceCall(sessionId, 'declined');
  }
});

AppRegistry.registerComponent(appName, () => App);
