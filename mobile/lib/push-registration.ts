import messaging from '@react-native-firebase/messaging';
import notifee from '@notifee/react-native';
import Config from 'react-native-config';
import { Platform } from 'react-native';
import { supabase } from './supabase';

const ADMIN_API_URL = Config.COMPANION_API_URL?.replace(/\/$/, '');

export async function registerPushDevice(): Promise<void> {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return;
  if (!ADMIN_API_URL) {
    console.warn('Push registration skipped: COMPANION_API_URL is not configured.');
    return;
  }

  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) {
      console.info('Push registration deferred: user is not signed in.');
      return;
    }

    const permission = await notifee.requestPermission();
    if (permission.authorizationStatus < 1) {
      console.warn('Push registration blocked: notification permission is not granted.', {
        authorizationStatus: permission.authorizationStatus,
      });
      return;
    }

    await messaging().registerDeviceForRemoteMessages();
    const fcmToken = await messaging().getToken();
    if (!fcmToken) throw new Error('Firebase did not return a registration token.');

    const response = await fetch(`${ADMIN_API_URL}/api/device/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        fcm_token: fcmToken,
        device_name: `Personal AI Companion ${Platform.OS} device`,
        platform: Platform.OS,
        notifications_enabled: true,
      }),
    });

    if (!response.ok) {
      throw new Error(`Device registration failed (${response.status}): ${await response.text()}`);
    }
    console.info('Native FCM device registered with admin API.', {
      httpStatus: response.status,
      platform: Platform.OS,
    });
  } catch (error) {
    console.warn('Native FCM registration failed:', error);
  }
}
