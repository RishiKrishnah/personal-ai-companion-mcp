import React, { useEffect } from 'react';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import type { LinkingOptions } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import notifee, { EventType } from '@notifee/react-native';
import messaging from '@react-native-firebase/messaging';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import HomeScreen from './app/index';
import NewReminderScreen from './app/new-reminder';
import VoiceCallScreen from './app/voice-call/[sessionId]';
import { supabase } from './lib/supabase';
import { cancelReminderAlerts } from './lib/reminder-notifications';
import { respondToVoiceCall } from './lib/voice-calls';
import { registerPushDevice } from './lib/push-registration';

export type RootStackParamList = {
  Home: undefined;
  NewReminder: undefined;
  VoiceCall: { sessionId: string; callAction?: 'accept' | 'decline' };
};

const Stack = createNativeStackNavigator<RootStackParamList>();
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

const linking: LinkingOptions<RootStackParamList> = {
  prefixes: ['personalai://'],
  config: {
    screens: {
      Home: '',
      NewReminder: 'new-reminder',
      VoiceCall: {
        path: 'voice-call/:sessionId',
        parse: {
          sessionId: (value: string) => value,
          callAction: (value: string) => value as 'accept' | 'decline',
        },
      },
    },
  },
};

export default function App() {
  useEffect(() => {
    const unsubscribeTokenRefresh = messaging().onTokenRefresh(() => {
      void registerPushDevice();
    });

    const unsubscribeNotifications = notifee.onForegroundEvent(async ({ type, detail }) => {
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
      if (typeof sessionId === 'string' && detail.pressAction?.id === 'answer') {
        if (navigationRef.isReady()) navigationRef.navigate('VoiceCall', { sessionId, callAction: 'accept' });
      }
      if (typeof sessionId === 'string' && detail.pressAction?.id === 'decline') {
        await respondToVoiceCall(sessionId, 'declined');
      }
    });

    return () => {
      unsubscribeTokenRefresh();
      unsubscribeNotifications();
    };
  }, []);

  return (
    <SafeAreaProvider>
      <NavigationContainer ref={navigationRef} linking={linking}>
        <Stack.Navigator initialRouteName="Home" screenOptions={{ headerShown: false }}>
          <Stack.Screen name="Home" component={HomeScreen} />
          <Stack.Screen name="NewReminder" component={NewReminderScreen} />
          <Stack.Screen name="VoiceCall" component={VoiceCallScreen} />
        </Stack.Navigator>
      </NavigationContainer>
    </SafeAreaProvider>
  );
}
