import AsyncStorage from '@react-native-async-storage/async-storage';
import notifee, { AndroidImportance, AndroidCategory, TriggerType, TimestampTrigger } from '@notifee/react-native';
import { Platform } from 'react-native';

const CHANNEL_ID = 'deadline-alerts-v2';
const STORAGE_KEY = '@personal-ai-companion/reminder-notification-ids-v1';
const EVERY_MS = 5 * 60 * 1000;
const BEFORE_MS = 15 * 60 * 1000;
const AFTER_MS = 60 * 60 * 1000;

type ReminderAlert = { id: string; title: string; due_at: string; status: string };
type StoredIds = Record<string, string[]>;

async function readIds(): Promise<StoredIds> {
  try { return JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) || '{}') as StoredIds; }
  catch { return {}; }
}
async function writeIds(ids: StoredIds) {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
}

export async function initializeReminderNotifications(): Promise<boolean> {
  try {
    if (Platform.OS === 'android') {
      await notifee.createChannel({
        id: CHANNEL_ID,
        name: 'Deadline alerts',
        description: 'Ringing alerts for approaching reminder deadlines',
        importance: AndroidImportance.HIGH,
        vibration: true,
        vibrationPattern: [0, 900, 350, 900],
        sound: 'default',
      });
    }
    const permission = await notifee.requestPermission();
    return permission.authorizationStatus >= 1;
  } catch (error) {
    console.warn('Notification permission/channel setup failed:', error);
    return false;
  }
}

export async function cancelReminderAlerts(reminderId: string): Promise<void> {
  const ids = await readIds();
  await Promise.all((ids[reminderId] || []).map((id) => notifee.cancelNotification(id)));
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
    const trigger: TimestampTrigger = { type: TriggerType.TIMESTAMP, timestamp };
    const id = `reminder-${reminder.id}-${timestamp}`;
    await notifee.createTriggerNotification({
      id,
      title: 'Personal AI Companion',
      body: reminder.title,
      data: { reminderId: reminder.id },
      android: {
        channelId: CHANNEL_ID,
        category: AndroidCategory.ALARM,
        pressAction: { id: 'default' },
        actions: [
          { title: 'Mark done', pressAction: { id: 'complete' } },
          { title: 'Dismiss', pressAction: { id: 'dismiss' } },
        ],
      },
      ios: { sound: 'default', categoryId: 'REMINDER_ALERT' },
    }, trigger);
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
      await Promise.all(ids[reminderId].map((id) => notifee.cancelNotification(id)));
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
  await notifee.cancelAllNotifications();
  await AsyncStorage.removeItem(STORAGE_KEY);
}
