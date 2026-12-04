import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

const CHANNEL_ID = 'deadline-alerts';
const CATEGORY_ID = 'REMINDER_ALERT';
const STORAGE_KEY = '@personal-ai-companion/reminder-notification-ids-v1';
const EVERY_MS = 5 * 60 * 1000;
const BEFORE_MS = 15 * 60 * 1000;
const AFTER_MS = 60 * 60 * 1000;

type ReminderAlert = { id: string; title: string; due_at: string; status: string };
type StoredIds = Record<string, string[]>;

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

async function readIds(): Promise<StoredIds> {
  try {
    return JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) || '{}') as StoredIds;
  } catch {
    return {};
  }
}

async function writeIds(ids: StoredIds) {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
}

export async function initializeReminderNotifications(): Promise<boolean> {
  if (Platform.OS === 'android') {
    try {
      await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
        name: 'Deadline alerts',
        description: 'Ringing alerts for approaching reminder deadlines',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 900, 350, 900],
        lightColor: '#315fce',
        sound: 'default',
        enableVibrate: true,
        enableLights: true,
      });
    } catch (error) {
      console.warn('Notification channel initialization unavailable:', error);
    }
  }

  await Notifications.setNotificationCategoryAsync(CATEGORY_ID, [
    {
      identifier: 'COMPLETE_REMINDER',
      buttonTitle: 'Mark done',
      options: { opensAppToForeground: true },
    },
    {
      identifier: 'DISMISS_REMINDER',
      buttonTitle: 'Dismiss',
      options: { opensAppToForeground: false },
    },
  ]);

  await Notifications.setNotificationCategoryAsync('VOICE_CALL', [
    {
      identifier: 'ANSWER_VOICE_CALL',
      buttonTitle: 'Call',
      options: { opensAppToForeground: true },
    },
    {
      identifier: 'DECLINE_VOICE_CALL',
      buttonTitle: 'Decline',
      options: { opensAppToForeground: false },
    },
  ]);

  const current = await Notifications.getPermissionsAsync();
  const permission = current.granted ? current : await Notifications.requestPermissionsAsync();
  return permission.granted;
}

export async function cancelReminderAlerts(reminderId: string): Promise<void> {
  const ids = await readIds();
  await Promise.all((ids[reminderId] || []).map((id) => Notifications.cancelScheduledNotificationAsync(id)));
  delete ids[reminderId];
  await writeIds(ids);
}

export async function scheduleReminderAlerts(reminder: ReminderAlert): Promise<void> {
  await cancelReminderAlerts(reminder.id);
  if (reminder.status !== 'pending') return;
  if (!(await initializeReminderNotifications())) return;

  const due = new Date(reminder.due_at).getTime();
  if (!Number.isFinite(due)) return;

  const now = Date.now();
  const end = due + AFTER_MS;
  if (now > end) return;
  const start = Math.max(due - BEFORE_MS, now + 5000);
  const scheduled: string[] = [];

  for (let timestamp = start; timestamp <= end; timestamp += EVERY_MS) {
    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Personal AI Companion',
        body: reminder.title,
        sound: 'default',
        priority: Notifications.AndroidNotificationPriority.MAX,
        categoryIdentifier: CATEGORY_ID,
        data: { reminderId: reminder.id },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(timestamp),
        ...(Platform.OS === 'android' ? { channelId: CHANNEL_ID } : {}),
      },
    });
    scheduled.push(id);
  }

  const ids = await readIds();
  ids[reminder.id] = scheduled;
  await writeIds(ids);
}

export async function syncReminderAlerts(reminders: ReminderAlert[]): Promise<void> {
  const pending = new Set(reminders.filter((item) => item.status === 'pending').map((item) => item.id));
  const ids = await readIds();
  for (const reminderId of Object.keys(ids)) {
    if (!pending.has(reminderId)) {
      await Promise.all(ids[reminderId].map((id) => Notifications.cancelScheduledNotificationAsync(id)));
      delete ids[reminderId];
    }
  }
  await writeIds(ids);
  for (const reminder of reminders) {
    if (reminder.status === 'pending') await scheduleReminderAlerts(reminder);
    else await cancelReminderAlerts(reminder.id);
  }
}
export async function resetAllReminderAlerts(): Promise<void> {
  await Notifications.cancelAllScheduledNotificationsAsync();
  await AsyncStorage.removeItem(STORAGE_KEY);
}