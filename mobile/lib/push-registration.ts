import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { supabase } from './supabase';

const ADMIN_API_URL = process.env.EXPO_PUBLIC_COMPANION_API_URL?.replace(/\/$/, '');

export async function registerPushDevice(): Promise<void> {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return;
  if (!ADMIN_API_URL) {
    console.warn('Push registration skipped: EXPO_PUBLIC_COMPANION_API_URL is not configured.');
    return;
  }

  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return;

  const permission = await Notifications.getPermissionsAsync();
  if (!permission.granted) return;

  let expoPushToken: string | null = null;
  let fcmToken: string | null = null;

  // Native Android FCM token is used for direct Firebase HTTP v1 delivery.
  if (Platform.OS === 'android') {
    try {
      const nativeToken = await Notifications.getDevicePushTokenAsync();
      if (typeof nativeToken.data === 'string') fcmToken = nativeToken.data;
    } catch (error) {
      console.warn('Native FCM token retrieval failed:', error);
    }
  }

  // Keep Expo push registration as a backwards-compatible fallback.
  const projectId =
    Constants.easConfig?.projectId ??
    Constants.expoConfig?.extra?.eas?.projectId;
  if (projectId) {
    try {
      expoPushToken = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    } catch (error) {
      console.warn('Expo push token retrieval failed:', error);
    }
  }

  if (!expoPushToken && !fcmToken) {
    console.warn('Push registration skipped: no Expo or native FCM token could be obtained.');
    return;
  }

  try {
    const response = await fetch(`${ADMIN_API_URL}/api/device/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        ...(expoPushToken ? { expo_push_token: expoPushToken } : {}),
        ...(fcmToken ? { fcm_token: fcmToken } : {}),
        device_name: 'Personal AI Companion Android device',
        platform: Platform.OS,
        notifications_enabled: true,
      }),
    });

    if (!response.ok) {
      const message = await response.text();
      throw new Error(`Device registration failed (${response.status}): ${message}`);
    }
    console.info('Push device registered with Personal AI Companion.', {
      expo: Boolean(expoPushToken),
      fcm: Boolean(fcmToken),
    });
  } catch (error) {
    console.warn('Push device registration failed:', error);
  }
}
