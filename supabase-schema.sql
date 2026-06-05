create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key,
  email text not null unique,
  display_name text,
  photo_url text default '',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  pair_key text not null unique,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.conversation_participants (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz default now(),
  primary key (conversation_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references public.conversations(id) on delete cascade,
  user_id uuid not null,
  email text not null,
  name text not null,
  photo_url text default '',
  text text not null check (char_length(text) <= 4000),
  message_type text not null default 'text' check (message_type in ('text', 'image')),
  image_url text,
  reply_to_id uuid references public.messages(id) on delete set null,
  delivered_at timestamptz default now(),
  seen_at timestamptz,
  created_at timestamptz default now()
);

create table if not exists public.calls (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references public.conversations(id) on delete cascade,
  caller_id uuid not null,
  caller_email text not null,
  answered_by_id uuid,
  answered_by_email text,
  offer jsonb,
  answer jsonb,
  answered_at timestamptz,
  created_at timestamptz default now()
);

create table if not exists public.call_candidates (
  id bigint generated always as identity primary key,
  call_id uuid not null references public.calls(id) on delete cascade,
  candidate_type text not null check (candidate_type in ('offer', 'answer')),
  candidate jsonb not null,
  created_at timestamptz default now()
);

alter table public.messages add column if not exists conversation_id uuid references public.conversations(id) on delete cascade;
alter table public.messages add column if not exists message_type text not null default 'text';
alter table public.messages add column if not exists image_url text;
alter table public.messages add column if not exists reply_to_id uuid references public.messages(id) on delete set null;
alter table public.calls add column if not exists conversation_id uuid references public.conversations(id) on delete cascade;

create index if not exists profiles_email_idx on public.profiles(lower(email));
create index if not exists conversation_participants_user_idx on public.conversation_participants(user_id);
create index if not exists messages_conversation_created_idx on public.messages(conversation_id, created_at);
create index if not exists call_candidates_call_id_idx on public.call_candidates(call_id);

alter table public.profiles enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_participants enable row level security;
alter table public.messages enable row level security;
alter table public.calls enable row level security;
alter table public.call_candidates enable row level security;

create or replace function public.is_conversation_participant(check_conversation_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.conversation_participants cp
    where cp.conversation_id = check_conversation_id
      and cp.user_id = auth.uid()
  );
$$;

create or replace function public.is_call_participant(check_call_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.calls c
    join public.conversation_participants cp on cp.conversation_id = c.conversation_id
    where c.id = check_call_id
      and cp.user_id = auth.uid()
  );
$$;

grant execute on function public.is_conversation_participant(uuid) to authenticated;
grant execute on function public.is_call_participant(uuid) to authenticated;

drop policy if exists "profiles are visible to signed in users" on public.profiles;
drop policy if exists "users can create own profile" on public.profiles;
drop policy if exists "users can update own profile" on public.profiles;
drop policy if exists "participants can read conversations" on public.conversations;
drop policy if exists "participants can update conversations" on public.conversations;
drop policy if exists "participants can read participants" on public.conversation_participants;
drop policy if exists "participants can read messages" on public.messages;
drop policy if exists "participants can insert messages" on public.messages;
drop policy if exists "participants can update message status" on public.messages;
drop policy if exists "participants can read calls" on public.calls;
drop policy if exists "participants can create calls" on public.calls;
drop policy if exists "participants can update calls" on public.calls;
drop policy if exists "participants can delete calls" on public.calls;
drop policy if exists "participants can read candidates" on public.call_candidates;
drop policy if exists "participants can create candidates" on public.call_candidates;

drop policy if exists "allowed users can read messages" on public.messages;
drop policy if exists "allowed users can insert messages" on public.messages;
drop policy if exists "allowed users can update seen status" on public.messages;
drop policy if exists "allowed users can read calls" on public.calls;
drop policy if exists "allowed users can create calls" on public.calls;
drop policy if exists "allowed users can update calls" on public.calls;
drop policy if exists "allowed users can delete calls" on public.calls;
drop policy if exists "allowed users can read candidates" on public.call_candidates;
drop policy if exists "allowed users can create candidates" on public.call_candidates;

create policy "profiles are visible to signed in users"
on public.profiles for select
using (auth.uid() is not null);

create policy "users can create own profile"
on public.profiles for insert
with check (auth.uid() = id);

create policy "users can update own profile"
on public.profiles for update
using (auth.uid() = id)
with check (auth.uid() = id);

create policy "participants can read conversations"
on public.conversations for select
using (public.is_conversation_participant(id));

create policy "participants can update conversations"
on public.conversations for update
using (public.is_conversation_participant(id))
with check (public.is_conversation_participant(id));

create policy "participants can read participants"
on public.conversation_participants for select
using (public.is_conversation_participant(conversation_id));

create policy "participants can read messages"
on public.messages for select
using (public.is_conversation_participant(conversation_id));

create policy "participants can insert messages"
on public.messages for insert
with check (
  auth.uid() = user_id
  and email = (auth.jwt() ->> 'email')
  and public.is_conversation_participant(conversation_id)
);

create policy "participants can update message status"
on public.messages for update
using (public.is_conversation_participant(conversation_id))
with check (public.is_conversation_participant(conversation_id));

create policy "participants can read calls"
on public.calls for select
using (public.is_conversation_participant(conversation_id));

create policy "participants can create calls"
on public.calls for insert
with check (
  auth.uid() = caller_id
  and caller_email = (auth.jwt() ->> 'email')
  and public.is_conversation_participant(conversation_id)
);

create policy "participants can update calls"
on public.calls for update
using (public.is_conversation_participant(conversation_id))
with check (public.is_conversation_participant(conversation_id));

create policy "participants can delete calls"
on public.calls for delete
using (public.is_conversation_participant(conversation_id));

create policy "participants can read candidates"
on public.call_candidates for select
using (public.is_call_participant(call_id));

create policy "participants can create candidates"
on public.call_candidates for insert
with check (public.is_call_participant(call_id));

create or replace function public.create_direct_conversation(other_email text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  my_email text := lower(auth.jwt() ->> 'email');
  other_id uuid;
  clean_other_email text := lower(trim(other_email));
  first_id text;
  second_id text;
  direct_pair_key text;
  direct_conversation_id uuid;
begin
  if me is null then
    raise exception 'Not authenticated';
  end if;

  if clean_other_email = my_email then
    raise exception 'You cannot chat with yourself';
  end if;

  select id into other_id
  from public.profiles
  where lower(email) = clean_other_email;

  if other_id is null then
    raise exception 'User not found. Ask them to create account first.';
  end if;

  first_id := least(me::text, other_id::text);
  second_id := greatest(me::text, other_id::text);
  direct_pair_key := first_id || ':' || second_id;

  insert into public.conversations(pair_key)
  values (direct_pair_key)
  on conflict (pair_key) do update set updated_at = now()
  returning id into direct_conversation_id;

  insert into public.conversation_participants(conversation_id, user_id)
  values
    (direct_conversation_id, me),
    (direct_conversation_id, other_id)
  on conflict do nothing;

  return direct_conversation_id;
end;
$$;

grant execute on function public.create_direct_conversation(text) to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'profiles'
  ) then
    alter publication supabase_realtime add table public.profiles;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversations'
  ) then
    alter publication supabase_realtime add table public.conversations;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversation_participants'
  ) then
    alter publication supabase_realtime add table public.conversation_participants;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'calls'
  ) then
    alter publication supabase_realtime add table public.calls;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'call_candidates'
  ) then
    alter publication supabase_realtime add table public.call_candidates;
  end if;
end $$;
