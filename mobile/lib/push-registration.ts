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

  const projectId =
    Constants.easConfig?.projectId ??
    Constants.expoConfig?.extra?.eas?.projectId;

  if (!projectId) {
    console.warn('Push registration skipped: EAS projectId is missing. Run eas init and configure extra.eas.projectId.');
    return;
  }

  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return;

  const permission = await Notifications.getPermissionsAsync();
  if (!permission.granted) return;

  try {
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    const response = await fetch(`${ADMIN_API_URL}/api/device/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        expo_push_token: token,
        device_name: 'Personal AI Companion Android device',
        platform: Platform.OS,
        notifications_enabled: true,
      }),
    });

    if (!response.ok) {
      const message = await response.text();
      throw new Error(`Device registration failed (${response.status}): ${message}`);
    }
    console.info('Push device registered with Personal AI Companion.');
  } catch (error) {
    console.warn('Push device registration failed:', error);
  }
}
