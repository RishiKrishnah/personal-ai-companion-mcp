-- Native Firebase Cloud Messaging token support.
-- Safe to apply more than once. PostgreSQL unique indexes allow multiple NULL values,
-- so Expo-only device rows are unaffected.
alter table public.companion_devices
  add column if not exists fcm_token text;

create unique index if not exists companion_devices_user_fcm_token_uidx
  on public.companion_devices (user_id, fcm_token);
