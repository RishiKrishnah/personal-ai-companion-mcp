-- In-app VoIP calling foundation. No PSTN numbers or carrier calls are used.
-- Voice calling is opt-in and is disabled until the user enables it in the app.

create table if not exists public.voice_call_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  incoming_mode text not null default 'both'
    check (incoming_mode in ('automatic', 'notification', 'both')),
  quiet_hours_start time,
  quiet_hours_end time,
  timezone text not null default 'Asia/Kolkata',
  max_calls_per_day integer not null default 5
    check (max_calls_per_day between 0 and 30),
  updated_at timestamptz not null default now(),
  check (
    (quiet_hours_start is null and quiet_hours_end is null)
    or (quiet_hours_start is not null and quiet_hours_end is not null)
  )
);

create table if not exists public.voice_call_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  reminder_id uuid references public.reminders(id) on delete set null,
  status text not null default 'ringing'
    check (status in ('ringing','accepted','declined','expired','connecting','active','completed','failed','cancelled')),
  initiation_mode text not null
    check (initiation_mode in ('automatic','notification')),
  transport text not null default 'webrtc'
    check (transport = 'webrtc'),
  ai_provider text not null default 'openai_realtime'
    check (ai_provider = 'openai_realtime'),
  title text not null,
  context jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  ringing_at timestamptz not null default now(),
  accepted_at timestamptz,
  ended_at timestamptz,
  end_reason text,
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  summary text
);
create index if not exists voice_call_sessions_user_created_idx
  on public.voice_call_sessions(user_id, created_at desc);
create index if not exists voice_call_sessions_pending_idx
  on public.voice_call_sessions(status, ringing_at)
  where status in ('ringing','accepted','connecting','active');
create index if not exists voice_call_sessions_reminder_idx
  on public.voice_call_sessions(reminder_id, created_at desc);

create table if not exists public.voice_call_events (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.voice_call_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  event text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists voice_call_events_session_idx
  on public.voice_call_events(session_id, created_at);

alter table public.voice_call_preferences enable row level security;
alter table public.voice_call_sessions enable row level security;
alter table public.voice_call_events enable row level security;
-- All voice-call state is accessed through the authenticated server API.
-- No client policies are added. The service-role key must remain server-side.
