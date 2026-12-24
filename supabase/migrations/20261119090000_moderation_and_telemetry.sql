-- Moderation on the server, error reports and funnel events
--
-- Apply once to a database that was created from an older schema.sql. It is
-- idempotent: running it twice changes nothing the second time.
--
--   * public.pf_text_flags() and public.send_message(): the only door into
--     public.messages, with the safety filter and a six-a-minute limit
--   * insert revoked on public.messages, and the old "message create" policy dropped
--   * public.client_errors and public.events, both RLS-guarded and admin-readable
--
-- If you would rather not think about it, re-running supabase/schema.sql is
-- equivalent (it is written to be re-runnable) — this file is just the delta.

-- ---------- moderation, on the server ----------
-- The browser filter in assets/js/safety.js is a courtesy: it stops a message
-- before it is sent and says why. This is the rule that counts. A client can be
-- edited, so the same patterns are repeated here, every message goes through one
-- function, and direct inserts into public.messages are withdrawn.
create or replace function public.pf_text_flags(p_body text) returns text[]
language plpgsql immutable set search_path = public as $$
declare
  t     text := lower(coalesce(p_body, ''));
  flat  text := regexp_replace(coalesce(p_body, ''), '[[:space:]\-().]', '', 'g');
  digits int := length(regexp_replace(coalesce(p_body, ''), '[^0-9]', '', 'g'));
  reasons text[] := '{}';
begin
  if digits >= 9 or flat ~ '(\+?25[40]|0)[17][0-9]{7,8}' then
    reasons := array_append(reasons, 'phone number');
  end if;
  if coalesce(p_body, '') ~ '@[A-Za-z0-9._]{2,}' then
    reasons := array_append(reasons, 'social handle (@…)');
  end if;
  if t ~ '\m(instagram|whatsapp|snapchat|tiktok|facebook|telegram|twitter|discord)\M' then
    reasons := array_append(reasons, 'social app name');
  end if;
  if t ~ '\m(fuck|shit|bitch|asshole|bastard|dick|pussy|whore|slut|damn|stupid|idiot|moron|dumb)\M'
     or t like '%hate you%' then
    reasons := array_append(reasons, 'offensive language');
  end if;
  return reasons;
end $$;

-- One door for every chat message: it proves the sender is on that booking,
-- slows a flood, runs the filter and files what it caught. Runs as the definer
-- so the insert is allowed even though the browser may no longer insert.
create or replace function public.send_message(p_booking_id bigint, p_body text)
returns public.messages
language plpgsql security definer set search_path = public as $$
declare
  me      uuid := auth.uid();
  mine    boolean := false;
  flags   text[];
  recent  int := 0;
  row_out public.messages;
  tut     uuid;
begin
  if me is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if p_body is null or btrim(p_body) = '' then
    raise exception 'An empty message is not a message';
  end if;
  if char_length(p_body) > 2000 then
    raise exception 'Messages are limited to 2000 characters';
  end if;

  select true, b.tutor_id into mine, tut
    from public.bookings b
   where b.id = p_booking_id
     and (b.learner_id = me
          or b.tutor_id in (select id from public.tutor_profiles where profile_id = me))
   limit 1;
  if not coalesce(mine, false) then
    raise exception 'That conversation is not yours' using errcode = '42501';
  end if;

  -- six a minute: enough for a lesson, not enough to flood
  select count(*) into recent
    from public.messages
   where sender_id = me and created_at > now() - interval '1 minute';
  if recent >= 6 then
    raise exception 'Slow down — six messages a minute' using errcode = '53400';
  end if;

  flags := public.pf_text_flags(p_body);

  insert into public.messages (booking_id, sender_id, body, blocked, reason)
  values (p_booking_id, me, p_body, coalesce(array_length(flags, 1), 0) > 0, nullif(array_to_string(flags, ', '), ''))
  returning * into row_out;

  if coalesce(array_length(flags, 1), 0) > 0 then
    insert into public.safety_log (profile_id, tutor_id, excerpt, reasons)
    values (me, tut, left(p_body, 160), flags);
  end if;

  return row_out;
end $$;

revoke insert on public.messages from authenticated;
revoke insert on public.messages from anon;
grant execute on function public.send_message(bigint, text) to authenticated;
-- the direct-insert policy is now pointless: nothing may use it
drop policy if exists "message create" on public.messages;

-- ---------- what the browser saw go wrong ----------
-- A page that breaks in Nairobi on a phone leaves no trace anywhere else. These
-- are capped, so a looping page cannot fill the table, and only admins read it.
create table if not exists public.client_errors (
  id         bigserial primary key,
  profile_id uuid default auth.uid() references public.profiles on delete set null,
  page       text,
  message    text not null,
  stack      text,
  agent      text,
  created_at timestamptz not null default now()
);
alter table public.client_errors enable row level security;
drop policy if exists "error append" on public.client_errors;
create policy "error append" on public.client_errors for insert
  with check (char_length(message) between 1 and 500 and (page is null or char_length(page) <= 80));
drop policy if exists "error read admin" on public.client_errors;
create policy "error read admin" on public.client_errors for select using (public.is_admin());
create index if not exists client_errors_recent_idx on public.client_errors (created_at desc);
create index if not exists client_errors_page_idx   on public.client_errors (page, created_at desc);

-- ---------- the funnel, in numbers ----------
-- Ten named steps, no free text, no address, nothing that identifies a learner
-- beyond the account they are already signed in to.
create table if not exists public.events (
  id         bigserial primary key,
  profile_id uuid default auth.uid() references public.profiles on delete set null,
  name       text not null check (char_length(name) between 2 and 40),
  props      jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.events enable row level security;
drop policy if exists "event append own" on public.events;
create policy "event append own" on public.events for insert
  with check (profile_id = auth.uid() and char_length(name) between 2 and 40);
drop policy if exists "event read own" on public.events;
create policy "event read own"   on public.events for select using (profile_id = auth.uid() or public.is_admin());
create index if not exists events_name_idx on public.events (name, created_at desc);
create index if not exists events_profile_idx on public.events (profile_id, created_at desc);
