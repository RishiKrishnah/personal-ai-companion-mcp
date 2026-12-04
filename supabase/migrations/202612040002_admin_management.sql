-- Admin operations: settings, device registrations, push receipts and audit trail.
create table if not exists public.notification_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true,
  lead_minutes integer not null default 15 check (lead_minutes between 0 and 1440),
  repeat_minutes integer not null default 5 check (repeat_minutes between 1 and 1440),
  repeat_until_minutes integer not null default 60 check (repeat_until_minutes between 0 and 10080),
  sound_enabled boolean not null default true,
  vibration_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.companion_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_name text not null default 'Android device',
  platform text not null default 'android',
  expo_push_token text,
  notifications_enabled boolean not null default false,
  active boolean not null default true,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique(user_id, expo_push_token)
);
create index if not exists companion_devices_user_active_idx on public.companion_devices(user_id, active);

create table if not exists public.push_deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid references public.companion_devices(id) on delete set null,
  reminder_id uuid references public.reminders(id) on delete set null,
  provider text not null default 'expo',
  status text not null check (status in ('sent','failed')),
  provider_response jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists push_deliveries_created_idx on public.push_deliveries(created_at desc);

create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists activity_logs_created_idx on public.activity_logs(created_at desc);

alter table public.notification_settings enable row level security;
alter table public.companion_devices enable row level security;
alter table public.push_deliveries enable row level security;
alter table public.activity_logs enable row level security;
-- These operational tables are accessed only by the server-side service role.
-- No authenticated-client policies are created intentionally.
