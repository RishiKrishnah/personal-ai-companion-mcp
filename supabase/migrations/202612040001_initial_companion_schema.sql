-- Personal AI Companion: shared durable data for MCP and Android.
-- Apply in Supabase SQL Editor or with Supabase CLI.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 200),
  notes text not null default '',
  due_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','completed','cancelled')),
  mode text not null default 'supabase',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists reminders_user_due_idx on public.reminders(user_id, due_at);
create index if not exists reminders_due_pending_idx on public.reminders(due_at) where status = 'pending';

create table if not exists public.call_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scheduled_for timestamptz not null,
  reason text not null,
  urgency text not null default 'normal' check (urgency in ('low','normal','high')),
  status text not null default 'queued_mock',
  mode text not null default 'mock',
  note text not null default 'No phone call was placed.',
  created_at timestamptz not null default now()
);

create table if not exists public.assistant_instructions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  instruction text not null,
  priority text not null default 'normal' check (priority in ('low','normal','high')),
  status text not null default 'received_mock',
  mode text not null default 'mock',
  note text not null default 'Stored for demonstration only; no external action was performed.',
  created_at timestamptz not null default now()
);

create index if not exists call_requests_user_created_idx on public.call_requests(user_id, created_at desc);
create index if not exists instructions_user_created_idx on public.assistant_instructions(user_id, created_at desc);

alter table public.profiles enable row level security;
alter table public.reminders enable row level security;
alter table public.call_requests enable row level security;
alter table public.assistant_instructions enable row level security;

drop policy if exists "Users read own profile" on public.profiles;
create policy "Users read own profile" on public.profiles for select to authenticated using (id = (select auth.uid()));
drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

drop policy if exists "Users manage own reminders" on public.reminders;
create policy "Users manage own reminders" on public.reminders for all to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "Users manage own call requests" on public.call_requests;
create policy "Users manage own call requests" on public.call_requests for all to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "Users manage own instructions" on public.assistant_instructions;
create policy "Users manage own instructions" on public.assistant_instructions for all to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.reminders, public.call_requests, public.assistant_instructions to authenticated;
grant select, update on public.profiles to authenticated;

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
drop trigger if exists reminders_set_updated_at on public.reminders;
create trigger reminders_set_updated_at before update on public.reminders
for each row execute function public.set_updated_at();
drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
for each row execute function public.set_updated_at();

-- Create a profile row automatically for new Auth users.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'name', new.raw_user_meta_data ->> 'full_name'))
  on conflict (id) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile after insert on auth.users
for each row execute procedure public.handle_new_user();
