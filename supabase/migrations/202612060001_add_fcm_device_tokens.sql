-- Additive support for native Android Firebase Cloud Messaging tokens.
-- Existing Expo push registrations and dispatch remain unchanged during rollout.
alter table public.companion_devices
  add column if not exists fcm_token text;

-- PostgreSQL unique indexes allow multiple NULL values, preserving legacy Expo rows.
-- A non-partial index also lets PostgREST infer the on_conflict target by columns.
create unique index if not exists companion_devices_user_fcm_token_uidx
  on public.companion_devices(user_id, fcm_token);

create index if not exists companion_devices_fcm_active_idx
  on public.companion_devices(user_id, active)
  where fcm_token is not null;
