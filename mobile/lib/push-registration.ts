import messaging from '@react-native-firebase/messaging';
import notifee from '@notifee/react-native';
import Config from 'react-native-config';
import { Platform } from 'react-native';
import { supabase } from './supabase';

const ADMIN_API_URL = Config.COMPANION_API_URL?.replace(/\/$/, '');

export async function registerPushDevice(refreshedToken?: string): Promise<void> {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return;
  if (!ADMIN_API_URL) {
    console.warn('Push registration skipped: COMPANION_API_URL is not configured.');
    return;
  }

  try {
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (!session?.access_token) {
      console.info('Push registration deferred: user is not signed in.');
      return;
    }

    // Notification display permission is independent of FCM token registration.
    // Keep the backend's notification flag in sync with the OS permission state.
    let notificationsEnabled = false;
    try {
      const settings = await notifee.getNotificationSettings();
      notificationsEnabled = settings.authorizationStatus >= 1;
    } catch (error) {
      console.warn('Unable to read notification permission; registering device as notifications-disabled.', error);
    }

    await messaging().registerDeviceForRemoteMessages();
    const fcmToken = refreshedToken || await messaging().getToken();
    if (!fcmToken) throw new Error('Firebase did not return a registration token.');

    console.info('Submitting native FCM device registration.', {
      platform: Platform.OS,
      notificationsEnabled,
      tokenSource: refreshedToken ? 'token-refresh' : 'get-token',
    });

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
        notifications_enabled: notificationsEnabled,
      }),
    });

    if (!response.ok) {
      const responseBody = await response.text();
      throw new Error(`Device registration failed (${response.status}): ${responseBody}`);
    }

    console.info('Native FCM device registered with admin API.', {
      httpStatus: response.status,
      platform: Platform.OS,
      notificationsEnabled,
      tokenSource: refreshedToken ? 'token-refresh' : 'get-token',
    });
  } catch (error) {
    console.warn('Native FCM registration failed:', error);
  }
}

/**
 * Keep the backend in sync when Firebase rotates this installation's token.
 * The listener never logs or exposes the token itself.
 */
export function subscribeToFcmTokenRefresh(): () => void {
  return messaging().onTokenRefresh((token) => {
    console.info('Firebase issued a refreshed FCM registration token.');
    void registerPushDevice(token);
  });
}
