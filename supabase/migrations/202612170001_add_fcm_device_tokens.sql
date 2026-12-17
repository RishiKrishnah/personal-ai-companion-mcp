-- Native Firebase Cloud Messaging token support.
-- Safe to apply more than once.
alter table public.companion_devices
  add column if not exists fcm_token text;

create unique index if not exists companion_devices_user_fcm_token_uidx
  on public.companion_devices (user_id, fcm_token)
  where fcm_token is not null;
