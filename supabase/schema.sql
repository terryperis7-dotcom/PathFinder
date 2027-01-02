-- ============================================================
-- PathFinder Kenya — Supabase schema
-- Run this once in the Supabase SQL editor, then `npm run seed`.
-- Model: one row per learner/tutor/admin, everything else keyed to it.
-- Row Level Security is on for every table: a learner can only read
-- and write their own rows, and only admins can read the safety queue.
-- ============================================================

create extension if not exists "pgcrypto";

-- ---------- enums ----------
do $$ begin
  create type public.app_role as enum ('student', 'tutor', 'admin');
exception when duplicate_object then null; end $$;

do $$ begin
  /* the eight states a lesson can be in; migrations/20261119090250 adds the
     four that arrived after this file was first written */
  create type public.booking_status as enum (
    'Requested', 'Confirmed', 'Running', 'Ended', 'Paid', 'Completed', 'Declined', 'Cancelled',
    /* v32: the end of a session — the learner asks, an admin decides */
    'Refund requested', 'Refunded'
  );
exception when duplicate_object then null; end $$;

-- ---------- people ----------
create table if not exists public.profiles (
  id          uuid primary key references auth.users on delete cascade,
  name        text not null,
  email       text not null,
  role        public.app_role not null default 'student',
  county      text,
  school      text,
  stage       text default 'KCSE Form 3–4',
  demo        boolean not null default false,
  suspended   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.tutor_profiles (
  id             uuid primary key default gen_random_uuid(),
  profile_id     uuid not null references public.profiles on delete cascade,
  subjects       text[] not null default '{}',
  area           text,
  mode           text not null default 'both' check (mode in ('online','inperson','both')),
  rate_kes       integer not null default 450 check (rate_kes between 300 and 2500),
  bio            text,
  -- nothing is shown as verified until a reviewer records it
  check_tsc      boolean not null default false,
  check_id       boolean not null default false,
  check_conduct  boolean not null default false,
  check_safe     boolean not null default false,
  verified_at    timestamptz,
  verified_by    uuid references public.profiles(id),
  suspended      boolean not null default false,
  suspended_at   timestamptz,
  created_at     timestamptz not null default now(),
  unique (profile_id)
);

-- ---------- learner data ----------
create table if not exists public.grades (
  profile_id uuid not null default auth.uid() references public.profiles on delete cascade,
  subject    text not null,
  grade      text not null,
  primary key (profile_id, subject)
);

create table if not exists public.quiz_answers (
  profile_id uuid not null default auth.uid() references public.profiles on delete cascade,
  question   smallint not null check (question between 0 and 5),
  choice     smallint not null check (choice between 0 and 3),
  primary key (profile_id, question)
);

create table if not exists public.pathway_matches (
  profile_id uuid not null default auth.uid() references public.profiles on delete cascade,
  pathway_id text not null,
  match_pct  smallint not null,
  weighted   numeric(4,1) not null,
  computed_at timestamptz not null default now(),
  primary key (profile_id, pathway_id)
);

create table if not exists public.assessments (
  id         bigserial primary key,
  profile_id uuid not null default auth.uid() references public.profiles on delete cascade,
  subject    text not null,
  score      smallint not null check (score between 0 and 100),
  taken_on   date not null default current_date,
  target     text,
  created_at timestamptz not null default now()
);

create table if not exists public.shortlists (
  profile_id    uuid not null default auth.uid() references public.profiles on delete cascade,
  institution_id text not null,
  created_at    timestamptz not null default now(),
  primary key (profile_id, institution_id)
);

-- ---------- tutor sessions ----------
create table if not exists public.bookings (
  id          bigserial primary key,
  learner_id  uuid not null default auth.uid() references public.profiles on delete cascade,
  tutor_id    uuid not null references public.tutor_profiles on delete cascade,
  subject     text not null,
  slot_day    text,
  slot_time   text,
  mode        text,
  note        text,
  status      text not null default 'Requested',
  -- the timer: the tutor agrees the length when confirming, the session runs
  -- between started_at and ended_at, and the fee follows the minutes used
  minutes     integer not null default 60,
  extra_minutes integer not null default 0,
  started_at  timestamptz,
  ended_at    timestamptz,
  created_at  timestamptz not null default now()
);

-- databases created before the timer existed: the same columns, added in place
alter table public.bookings add column if not exists minutes integer not null default 60;
alter table public.bookings add column if not exists extra_minutes integer not null default 0;
alter table public.bookings add column if not exists started_at timestamptz;
alter table public.bookings add column if not exists ended_at timestamptz;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'bookings_extra_range') then
    alter table public.bookings
      add constraint bookings_extra_range check (extra_minutes between 0 and 240);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'bookings_minutes_range') then
    alter table public.bookings
      add constraint bookings_minutes_range check (minutes between 15 and 240);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'bookings_timer_order') then
    alter table public.bookings
      add constraint bookings_timer_order
      check (ended_at is null or started_at is null or ended_at >= started_at);
  end if;
end $$;

alter table public.bookings add column if not exists paid_at       timestamptz;
alter table public.bookings add column if not exists completed_at  timestamptz;
alter table public.bookings add column if not exists cancelled_at  timestamptz;
alter table public.bookings add column if not exists cancel_reason text;
alter table public.bookings add column if not exists fee_kes       integer;
alter table public.bookings add column if not exists rate_kes      integer;
/* the refund case: session_board reads these, so the columns are declared here
   as well as in 20261119090800_session_refunds.sql — a fresh schema.sql run
   would otherwise create a view over columns that do not exist yet */
alter table public.bookings add column if not exists refund_reason     text;
alter table public.bookings add column if not exists refund_asked_at   timestamptz;
alter table public.bookings add column if not exists refund_due_at     timestamptz;
alter table public.bookings add column if not exists refund_decision   text;
alter table public.bookings add column if not exists refund_note       text;
alter table public.bookings add column if not exists refund_decided_at timestamptz;
alter table public.bookings add column if not exists refunded_at       timestamptz;
/* the safety onboarding is a fact about the account, not about the browser: a
   tutor signing in on a second device is not asked to sign the documents again */
alter table public.profiles add column if not exists onboarded_at timestamptz;
/* v41: the picture belongs to the account, not to the browser that picked it.
   An image data URL or an https URL only — a data:text/html "picture" would be
   a script with a face on it — and capped so a row cannot be used as a file
   host. See supabase/migrations/20261230100002_profile_avatars.sql. */
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists avatar_updated_at timestamptz;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_avatar_url_shape') then
    alter table public.profiles
      add constraint profiles_avatar_url_shape
      check (
        avatar_url is null
        or (
          char_length(avatar_url) <= 200000
          and (
            avatar_url ~* '^data:image/(png|jpeg|jpg|webp);base64,'
            or avatar_url ~* '^https://'
          )
        )
      );
  end if;
end $$;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'bookings_status_check') then
    alter table public.bookings
      add constraint bookings_status_check check (
        status::text in ('Requested', 'Confirmed', 'Running', 'Ended', 'Paid', 'Completed',
                         'Declined', 'Cancelled', 'Refund requested', 'Refunded')
      );
  end if;
end $$;

-- ---------- the session lifecycle: one vocabulary ----------
--   Requested → Confirmed → Running → Ended → Paid → Completed
--                    ↘ Declined        ↘ Cancelled (before Running)
create table if not exists public.session_events (
  id          bigserial primary key,
  booking_id  bigint not null references public.bookings on delete cascade,
  actor_id    uuid references public.profiles on delete set null,
  actor_role  text,
  from_status text,
  to_status   text not null,
  minutes     integer,
  fee_kes     integer,
  note        text,
  created_at  timestamptz not null default now()
);
create index if not exists session_events_booking_idx on public.session_events (booking_id, created_at desc);
create index if not exists session_events_actor_idx   on public.session_events (actor_id, created_at desc);

create or replace function public.pf_transition_ok(from_s text, to_s text)
returns boolean language sql immutable as $$
  select case coalesce(from_s, '')
    when 'Requested' then to_s in ('Confirmed', 'Declined', 'Cancelled')
    when 'Confirmed' then to_s in ('Running', 'Ended', 'Cancelled')
    when 'Running'   then to_s in ('Ended', 'Cancelled')
    when 'Ended'     then to_s in ('Paid', 'Completed')
    when 'Paid'      then to_s in ('Completed')
    else false
  end;
$$;
-- Who may make each move. Same table as canTransition() in rules.ts.
create or replace function public.pf_transition_actor(from_s text, to_s text)
returns text language sql immutable as $$
  select case
    when from_s = 'Requested' and to_s in ('Confirmed', 'Declined') then 'tutor'
    when from_s = 'Requested' and to_s = 'Cancelled'                   then 'learner'
    when from_s = 'Ended'     and to_s = 'Paid'                        then 'system'
    when to_s = 'Completed'                                            then 'tutor'
    else 'both'
  end;
$$;

-- The price of a session, in one place. Mirrors amountForSession() in
-- supabase/functions/_shared/rules.ts: an hourly rate, minutes actually used,
-- rounded to 10 KES with a 10 KES floor, capped at the agreed length plus any
-- extension plus a 15 minute grace. A session that never started owes its slot.
create or replace function public.pf_session_fee(
  p_rate      integer,
  p_agreed    integer,
  p_extra     integer,
  p_started   timestamptz,
  p_ended     timestamptz
) returns integer language plpgsql immutable as $$
declare
  rate   integer := coalesce(p_rate, 0);
  agreed integer := least(240, greatest(15, coalesce(nullif(p_agreed, 0), 60)));
  extra  integer := least(240, greatest(0, coalesce(p_extra, 0)));
  used   integer := 0;
  billed integer;
begin
  if rate < 10 then return 0; end if;
  if p_started is not null and p_ended is not null and p_ended > p_started then
    used := round(extract(epoch from (p_ended - p_started)) / 60)::int;
  end if;
  if p_started is not null then
    billed := least(greatest(used, 1), agreed + extra + 15);
  else
    billed := agreed;
  end if;
  return greatest(10, least(100000, round((rate::numeric * billed) / 60 / 10) * 10))::int;
end $$;

create or replace function public.pf_actor_role()
returns text language sql stable security definer set search_path = public as $$
  select case
    when current_setting('pf.system', true) = '1' then 'system'
    else coalesce((select role::text from public.profiles where id = auth.uid()), 'system')
  end;
$$;

create table if not exists public.messages (
  id         bigserial primary key,
  booking_id bigint not null references public.bookings on delete cascade,
  sender_id  uuid not null default auth.uid() references public.profiles on delete cascade,
  body       text not null check (char_length(body) <= 2000),
  blocked    boolean not null default false,
  reason     text,
  created_at timestamptz not null default now()
);

create table if not exists public.availability (
  tutor_id uuid not null references public.tutor_profiles on delete cascade,
  day      text not null,
  band     text not null,
  open     boolean not null default true,
  primary key (tutor_id, day, band)
);

-- ---------- safety ----------
create table if not exists public.reports (
  id          bigserial primary key,
  tutor_id    uuid not null references public.tutor_profiles on delete cascade,
  reporter_id uuid default auth.uid() references public.profiles on delete set null,
  reason      text not null,
  details     text,
  status      text not null default 'open' check (status in ('open','suspended','dismissed')),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id)
);

create table if not exists public.safety_log (
  id         bigserial primary key,
  profile_id uuid default auth.uid() references public.profiles on delete set null,
  tutor_id   uuid references public.tutor_profiles on delete set null,
  excerpt    text,
  reasons    text[] not null default '{}',
  created_at timestamptz not null default now()
);

-- ---------- reference data (written only by the seed script) ----------
create table if not exists public.institutions (
  id        text primary key,
  code      text not null,
  name      text not null,
  type      text not null,
  region    text not null,
  field     text not null,
  cut_off   text,
  fees      text,
  funding   text,
  programmes text[] not null default '{}',
  website   text
);

create table if not exists public.scholarships (
  id      bigserial primary key,
  name    text not null,
  audience text,
  covers  text,
  "window"  text,
  url     text not null check (url like 'https://%')
);

create table if not exists public.counties (id bigserial primary key, name text not null unique);
create table if not exists public.clusters (id bigserial primary key, name text not null, subject_slots jsonb not null);
create table if not exists public.funding_bands (id bigserial primary key, band int not null, tagline text, split text, detail text);
create table if not exists public.pathways (id text primary key, name text not null, target_points int, interest_weights jsonb);

-- ---------- helpers ----------
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin');
$$;

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
for each row execute function public.touch_updated_at();


-- ---------- report outcome columns ----------
alter table public.reports add column if not exists resolution text;
alter table public.reports add column if not exists resolved_at timestamptz;
alter table public.reports add column if not exists resolved_by uuid references public.profiles;

-- ---------- notifications ----------
-- One inbox per role. `audience` mirrors the client's student/tutor/admin/all
-- scoping, and `profile_id` is filled when a row is addressed to one person.
create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  audience    public.app_role,                     -- null = everyone
  profile_id  uuid references public.profiles on delete cascade,
  kind        text not null default 'system' check (kind in ('message','request','safety','result','funding','system')),
  sender      text not null default 'PathFinder',
  title       text not null,
  body        text not null default '',
  link        text,                                 -- an in-app view key, never a URL
  read_at     timestamptz,
  demo        boolean not null default false,
  created_at  timestamptz not null default now()
);

-- ---------- learner targets + reviews ----------
create table if not exists public.targets (
  profile_id  uuid not null default auth.uid() references public.profiles on delete cascade,
  subject     text not null,
  target_grade text not null,
  updated_at  timestamptz not null default now(),
  primary key (profile_id, subject)
);

create table if not exists public.reviews (
  id          uuid primary key default gen_random_uuid(),
  booking_id  bigint not null references public.bookings on delete cascade,
  learner_id  uuid not null default auth.uid() references public.profiles on delete cascade,
  tutor_id    uuid not null references public.tutor_profiles on delete cascade,
  stars       int  not null check (stars between 1 and 5),
  body        text not null default '',
  -- a review is private to the learner and the reviewer until moderated
  published   boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (booking_id, learner_id)
);

-- ---------- tutor verification evidence + outcome ----------
create table if not exists public.verify_checks (
  tutor_id    uuid not null references public.tutor_profiles on delete cascade,
  check_key   text not null check (check_key in ('tsc','id','conduct','safe')),
  recorded    boolean not null default false,
  recorded_by uuid references public.profiles,
  recorded_at timestamptz,
  primary key (tutor_id, check_key)
);

create table if not exists public.verify_submissions (
  id          uuid primary key default gen_random_uuid(),
  tutor_id    uuid not null references public.tutor_profiles on delete cascade,
  check_key   text not null check (check_key in ('tsc','id','conduct','safe')),
  reference   text not null,
  note        text not null default '',
  reviewed    boolean not null default false,
  created_at  timestamptz not null default now()
);

-- ---------- tutor applications ----------
create table if not exists public.tutor_applications (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid default auth.uid() references public.profiles on delete set null,
  name        text not null,
  subject     text not null,
  rate_kes    integer not null default 450,
  status      text not null default 'new' check (status in ('new','in_review','approved','rejected')),
  decision    text,
  decided_by  uuid references public.profiles,
  decided_at  timestamptz,
  created_at  timestamptz not null default now()
);

-- ---------- suspensions ----------
create table if not exists public.suspensions (
  tutor_id    uuid primary key references public.tutor_profiles on delete cascade,
  report_id   bigint references public.reports on delete set null,
  reason      text,
  active      boolean not null default true,
  created_by  uuid references public.profiles,
  created_at  timestamptz not null default now(),
  lifted_at   timestamptz
);

-- ---------- completed sessions (the tutor's ledger) ----------
create table if not exists public.session_log (
  id          uuid primary key default gen_random_uuid(),
  booking_id  bigint not null references public.bookings on delete cascade,
  tutor_id    uuid not null references public.tutor_profiles on delete cascade,
  learner_id  uuid references public.profiles on delete set null,
  subject     text,
  slot        text,
  fee_kes     integer not null default 0,
  completed_at timestamptz not null default now()
);

-- ---------- admin action trail ----------
-- Append-only. Written by admins on every decision, read back only by admins.
create table if not exists public.admin_actions (
  id          bigserial primary key,
  actor_id    uuid not null default auth.uid() references public.profiles on delete cascade,
  action      text not null,
  target      text not null default '',
  tone        text not null default 'sky',
  created_at  timestamptz not null default now()
);

-- ---------- row level security ----------
-- Re-runnable: drop the policies this file owns before recreating them.
do $$
declare p record;
begin
  for p in select policyname, tablename from pg_policies where schemaname = 'public'
  loop
    execute format('drop policy if exists %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;
alter table public.profiles        enable row level security;
alter table public.tutor_profiles  enable row level security;
alter table public.grades          enable row level security;
alter table public.quiz_answers    enable row level security;
alter table public.pathway_matches enable row level security;
alter table public.assessments     enable row level security;
alter table public.shortlists      enable row level security;
alter table public.bookings        enable row level security;
alter table public.messages        enable row level security;
alter table public.availability    enable row level security;
alter table public.reports         enable row level security;
alter table public.safety_log      enable row level security;
alter table public.institutions    enable row level security;
alter table public.scholarships    enable row level security;
alter table public.counties        enable row level security;
alter table public.clusters        enable row level security;
alter table public.funding_bands   enable row level security;
alter table public.pathways        enable row level security;

-- own profile, admins see all
create policy "profile self read"   on public.profiles for select using (id = auth.uid() or public.is_admin());
create policy "profile self write"  on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());
create policy "profile admin write" on public.profiles for update using (public.is_admin());

-- tutor profile: public directory read of non-suspended tutors, owner writes
create policy "tutor read" on public.tutor_profiles for select
  using (suspended = false or profile_id = auth.uid() or public.is_admin());
create policy "tutor self write" on public.tutor_profiles for all
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());
-- (verification and suspension columns are locked by guard_tutor_profile below)
create policy "admin tutors" on public.tutor_profiles for all using (public.is_admin());

-- ---------- the public face of a tutor ----------
-- profiles is private (self or admin), so a learner cannot read a tutor's name
-- from the table. This view is the one place a name becomes public, and it holds
-- exactly the columns a learner needs to choose somebody — no email, no school,
-- and demonstration rows excluded.
create or replace view public.tutor_directory
with (security_invoker = false) as
select t.id, p.name, t.subjects,
  coalesce(t.area, p.county) as area,
  t.mode, t.rate_kes, t.bio,
  coalesce((select jsonb_agg(jsonb_build_object('day', a.day, 'band', a.band))
              from public.availability a where a.tutor_id = t.id and a.open), '[]'::jsonb) as slots,
  t.id as tutor_id, t.profile_id, p.county,
  t.check_tsc, t.check_id, t.check_conduct, t.check_safe,
  (t.check_tsc and t.check_id and t.check_conduct and t.check_safe) as verified,
  t.verified_at, t.created_at,
  p.avatar_url
from public.tutor_profiles t
join public.profiles p on p.id = t.profile_id
where t.suspended = false and not p.suspended and not p.demo
  and t.check_tsc and t.check_id and t.check_conduct and t.check_safe
  and t.verified_at is not null;

comment on view public.tutor_directory is
  'Verified tutors only. No email, demo rows excluded.';

revoke all on public.tutor_directory from public, anon, authenticated;
grant select on public.tutor_directory to authenticated;

-- ---------- what one person's sessions look like, read back ----------
-- The other half of the same problem: bookings and messages were write-only
-- from the browser, because a row carries two ids and `profiles` is private, so
-- neither side could put a name on the other. These two views carry the names
-- and are filtered to the participants (and an admin) inside the view itself.
drop view if exists public.session_board;
create or replace view public.session_board
with (security_invoker = false) as
select
  b.id, b.learner_id, b.tutor_id,
  t.profile_id                       as tutor_profile_id,
  b.subject, b.slot_day, b.slot_time, b.mode, b.note,
  b.status, b.minutes, b.extra_minutes,
  b.started_at, b.ended_at, b.created_at,
  b.fee_kes, b.paid_at,
  lp.name                            as learner_name,
  tp.name                            as tutor_name,
  lp.avatar_url                      as learner_avatar,
  tp.avatar_url                      as tutor_avatar,
  b.rate_kes,
  b.refund_reason,
  b.refund_asked_at,
  b.refund_due_at,
  b.refund_decision,
  b.refund_note,
  b.refunded_at
from public.bookings b
join public.profiles lp       on lp.id = b.learner_id
join public.tutor_profiles t  on t.id  = b.tutor_id
join public.profiles tp       on tp.id = t.profile_id
where b.learner_id = auth.uid()
   or t.profile_id = auth.uid()
   or public.is_admin();

revoke all on public.session_board from public;
grant select on public.session_board to authenticated;

-- dropped first: a later migration adds columns to this view, and `create or
-- replace` refuses to narrow it back on a re-run of this file
drop view if exists public.session_messages;
create or replace view public.session_messages
with (security_invoker = false) as
select
  m.id, m.booking_id, m.sender_id,
  p.name                             as sender_name,
  (b.learner_id = m.sender_id)       as from_learner,
  m.body, m.created_at,
  p.avatar_url                       as sender_avatar
from public.messages m
join public.bookings b        on b.id = m.booking_id
join public.tutor_profiles t  on t.id = b.tutor_id
join public.profiles p        on p.id = m.sender_id
where not m.blocked
  and (
    b.learner_id = auth.uid()
    or t.profile_id = auth.uid()
    or public.is_admin()
  );

revoke all on public.session_messages from public;
grant select on public.session_messages to authenticated;

-- learner-owned tables
create policy "own grades"      on public.grades          for all using (profile_id = auth.uid()) with check (profile_id = auth.uid());
create policy "own answers"     on public.quiz_answers    for all using (profile_id = auth.uid()) with check (profile_id = auth.uid());
create policy "own matches"     on public.pathway_matches for all using (profile_id = auth.uid()) with check (profile_id = auth.uid());
create policy "own assessments" on public.assessments     for all using (profile_id = auth.uid()) with check (profile_id = auth.uid());
create policy "own shortlist"   on public.shortlists      for all using (profile_id = auth.uid()) with check (profile_id = auth.uid());

-- bookings: either side of the session can read; learner creates
create policy "booking read" on public.bookings for select
  using (learner_id = auth.uid()
         or tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid())
         or public.is_admin());
create policy "booking create" on public.bookings for insert with check (learner_id = auth.uid());
create policy "booking update" on public.bookings for update
  using (learner_id = auth.uid()
         or tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid())
         or public.is_admin());

-- session_events: the two participants and the admin can read the trail
alter table public.session_events enable row level security;
drop policy if exists "session event read" on public.session_events;
create policy "session event read" on public.session_events for select
  using (
    booking_id in (
      select b.id from public.bookings b
       where b.learner_id = auth.uid()
          or b.tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid())
    )
    or public.is_admin()
  );

-- messages: only the two parties on that booking
create policy "message read" on public.messages for select using (
  public.is_admin()
  or (booking_id in (select id from public.bookings b
        where b.learner_id = auth.uid()
           or b.tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid()))
      and (not blocked or sender_id = auth.uid())));
-- There is deliberately no insert policy: a message is written by
-- public.send_message() at the end of this file, which repeats the safety
-- filter and keeps the audit row. See "moderation, on the server".

create policy "availability read"  on public.availability for select using (true);
create policy "availability write" on public.availability for all
  using (tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid()));

-- safety: a learner may file a report, only admins read the queue
create policy "report create" on public.reports for insert with check (reporter_id = auth.uid());
create policy "report admin"  on public.reports for select using (public.is_admin() or reporter_id = auth.uid());
create policy "report admin write" on public.reports for update using (public.is_admin());
create policy "safety log admin" on public.safety_log for all using (public.is_admin());
create policy "safety log append" on public.safety_log for insert with check (profile_id = auth.uid());

-- reference data is world-readable, written only by the service role / seed script
create policy "reference read" on public.institutions  for select using (true);
create policy "reference read" on public.scholarships  for select using (true);
create policy "reference read" on public.counties      for select using (true);
create policy "reference read" on public.clusters      for select using (true);
create policy "reference read" on public.funding_bands for select using (true);
create policy "reference read" on public.pathways      for select using (true);

-- ---------- row level security: new tables ----------
alter table public.notifications      enable row level security;
alter table public.targets            enable row level security;
alter table public.reviews            enable row level security;
alter table public.verify_checks      enable row level security;
alter table public.verify_submissions enable row level security;
alter table public.tutor_applications enable row level security;
alter table public.suspensions        enable row level security;
alter table public.session_log        enable row level security;
alter table public.admin_actions      enable row level security;

-- notifications: your own rows, or a broadcast aimed at your role
create policy "notification read" on public.notifications for select using (
  public.is_admin()
  or (profile_id = auth.uid())
  or (profile_id is null and (audience is null or audience = (select role from public.profiles where id = auth.uid())))
);
create policy "notification write own" on public.notifications for update using (profile_id = auth.uid());
create policy "notification admin"     on public.notifications for all using (public.is_admin());

-- targets follow the learner
create policy "own targets" on public.targets for all
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());

-- reviews: the learner who wrote it and the tutor it is about can read it;
-- nobody else can, and only the author may publish it
create policy "review read" on public.reviews for select using (
  learner_id = auth.uid()
  or tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid())
  or public.is_admin()
);
create policy "review write" on public.reviews for insert with check (learner_id = auth.uid() and published = false);
create policy "review update" on public.reviews for update using (learner_id = auth.uid()) with check (learner_id = auth.uid() and published = false);
create policy "review admin" on public.reviews for all using (public.is_admin());

-- verification: the tutor may read their own state and file evidence; only an
-- admin may record a check
create policy "verify read own" on public.verify_checks for select using (
  tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid()) or public.is_admin()
);
create policy "verify admin" on public.verify_checks for all using (public.is_admin());
create policy "verify sub own" on public.verify_submissions for all
  using (tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid()) or public.is_admin())
  with check (tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid()) and reviewed = false);
create policy "verify sub read admin" on public.verify_submissions for select using (public.is_admin());

-- applications: the applicant sees their own row, admins see the queue
create policy "application own" on public.tutor_applications for select using (profile_id = auth.uid() or public.is_admin());
create policy "application create" on public.tutor_applications for insert with check (profile_id = auth.uid() and status = 'new');
create policy "application admin" on public.tutor_applications for all using (public.is_admin());

-- suspensions are admin-only in both directions
create policy "suspension admin" on public.suspensions for all using (public.is_admin());
create policy "suspension self read" on public.suspensions for select
  using (tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid()));

-- the ledger: the tutor it belongs to and the learner who attended
create policy "ledger read" on public.session_log for select using (
  learner_id = auth.uid()
  or tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid())
  or public.is_admin()
);
create policy "ledger tutor write" on public.session_log for insert with check (
  tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid())
);

-- the action trail is append-only for admins and readable only by admins
create policy "actions read admin"   on public.admin_actions for select using (public.is_admin());
create policy "actions create admin" on public.admin_actions for insert with check (public.is_admin() and actor_id = auth.uid());

-- ---------- indexes ----------
create index if not exists assessments_profile_idx on public.assessments (profile_id, taken_on desc);
create index if not exists bookings_tutor_idx      on public.bookings (tutor_id, status);
create index if not exists bookings_learner_idx    on public.bookings (learner_id, created_at desc);
create index if not exists messages_booking_idx    on public.messages (booking_id, created_at);
create index if not exists reports_open_idx        on public.reports (status) where status = 'open';
create index if not exists notifications_audience_idx on public.notifications (audience, created_at desc);
create index if not exists notifications_unread_idx  on public.notifications (profile_id) where read_at is null;
create index if not exists reviews_tutor_idx         on public.reviews (tutor_id, created_at desc);
create index if not exists verify_sub_tutor_idx      on public.verify_submissions (tutor_id, reviewed);
create index if not exists session_log_tutor_idx     on public.session_log (tutor_id, completed_at desc);
create index if not exists admin_actions_actor_idx   on public.admin_actions (actor_id, created_at desc);
create index if not exists applications_status_idx   on public.tutor_applications (status);

-- ---------- triggers ----------
-- Decisions on a booking reach the learner's bell without the client having to
-- remember to write it. Runs as the definer so the learner cannot be blocked by
-- RLS when the row is created on their behalf.
create or replace function public.notify_booking_decision() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status and new.status in ('Confirmed','Declined','Completed') then
    insert into public.notifications (profile_id, kind, sender, title, body, link)
    values (
      new.learner_id, 'request', 'PathFinder',
      case new.status
        when 'Confirmed' then 'Match approved'
        when 'Declined'  then 'Request declined'
        else 'Session completed'
      end,
      coalesce(new.subject, 'Session') || ' · ' || trim(coalesce(new.slot_day, '') || ' ' || coalesce(new.slot_time, '')) || ' is ' || lower(new.status::text) || '.',
      'tutors'
    );
  end if;
  return new;
end $$;

drop trigger if exists booking_decision_notify on public.bookings;
create trigger booking_decision_notify
  after update on public.bookings
  for each row execute function public.notify_booking_decision();

-- One funnel: a new report always reaches the safety queue as a notification.
create or replace function public.notify_new_report() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (audience, kind, sender, title, body, link)
  values ('admin', 'safety', 'Learner report', 'New safety report', coalesce(new.reason, 'Reported'), 'admin-safety');
  return new;
end $$;

drop trigger if exists report_notify on public.reports;
create trigger report_notify
  after insert on public.reports
  for each row execute function public.notify_new_report();

-- ---------- accounts ----------
-- The profile row is created here, from the sign-up metadata, never by the
-- browser. Only student and tutor can be asked for; admin is granted by hand.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  want text := lower(coalesce(new.raw_user_meta_data->>'role', 'student'));
  /* the two doors. An admin can never be created by a browser — that has not
     changed and must not. */
  as_role public.app_role := case when want = 'tutor' then 'tutor'::public.app_role else 'student'::public.app_role end;
  raw  jsonb := new.raw_user_meta_data->'subjects';
  subs text[] := '{}';
begin
  if jsonb_typeof(raw) = 'array' then
    subs := coalesce((
      select array_agg(left(trim(value), 40) order by value)
        from jsonb_array_elements_text(raw) as value
       where trim(value) <> ''), '{}'::text[]);
    subs := subs[1:12];
  end if;

  insert into public.profiles (id, name, email, role, county, stage)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data->>'name'), ''), split_part(new.email, '@', 1)),
    new.email,
    as_role,
    nullif(new.raw_user_meta_data->>'county', ''),
    /* a tutor has no KCSE stage; a learner keeps the one they chose */
    case when as_role = 'tutor' then null
         else coalesce(nullif(new.raw_user_meta_data->>'stage', ''), 'KCSE Form 3–4') end
  )
  on conflict (id) do nothing;

  /* the row the directory reads. It is unverified — the role is not a badge —
     but it exists, which is what makes a tutor findable on the day they join. */
  if as_role = 'tutor' then
    insert into public.tutor_profiles (profile_id, subjects, area, rate_kes)
    values (
      new.id,
      subs,
      nullif(new.raw_user_meta_data->>'county', ''),
      450
    )
    on conflict (profile_id) do nothing;
  end if;

  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- guards ----------
-- RLS decides which rows you can touch; these decide which columns.
create or replace function public.is_owner() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and lower(p.email) = 'terryperis7@gmail.com' and p.role = 'admin');
$$;

create or replace function public.guard_profile() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if lower(old.email) = 'terryperis7@gmail.com' then
    new.role := old.role; new.suspended := old.suspended; new.email := old.email;
  end if;
  if not public.is_admin() then
    new.role := old.role; new.email := old.email; new.demo := old.demo; new.suspended := old.suspended;
  elsif not public.is_owner() then
    new.email := old.email;
    if old.role = 'admin' or new.role = 'admin' then new.role := old.role; end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile();

/* v41: a changed picture is stamped with its time by the database, so the
   browser does not have to remember to send it (and cannot lie about it) */
create or replace function public.touch_avatar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.avatar_url is distinct from old.avatar_url then
    new.avatar_updated_at := now();
  end if;
  return new;
end $$;
drop trigger if exists profiles_avatar_touch on public.profiles;
create trigger profiles_avatar_touch before update on public.profiles
  for each row execute function public.touch_avatar();

create or replace function public.guard_tutor_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and auth.uid() is not null then
    if tg_op = 'INSERT' then
      new.check_tsc := false; new.check_id := false; new.check_conduct := false; new.check_safe := false;
      new.verified_at := null; new.verified_by := null; new.suspended := false; new.suspended_at := null;
    else
      new.check_tsc := old.check_tsc; new.check_id := old.check_id;
      new.check_conduct := old.check_conduct; new.check_safe := old.check_safe;
      new.verified_at := old.verified_at; new.verified_by := old.verified_by;
      new.suspended := old.suspended; new.suspended_at := old.suspended_at;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists tutor_profiles_guard on public.tutor_profiles;
create trigger tutor_profiles_guard before insert or update on public.tutor_profiles
  for each row execute function public.guard_tutor_profile();

-- ---------- the one door to a role ----------
-- Sign-up makes a learner, again and always (handle_new_user ignores the role a
-- browser asks for). Tutor and admin exist only through this function, which
-- only an admin can call: it refuses a self-change, refuses to remove the last
-- admin who can still sign in, grants the tutor row the directory needs, and
-- writes every change into the trail with the admin's id on it.
create or replace function public.pf_set_role(p_profile uuid, p_role text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  me     uuid := auth.uid();
  was    text;
  mail   text;
  admins integer;
begin
  if me is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if not public.is_admin() then
    raise exception 'Only an admin can change a role' using errcode = '42501';
  end if;
  if p_profile is null then
    raise exception 'Which account?' using errcode = '22023';
  end if;
  if p_profile = me then
    raise exception 'You cannot change your own role — ask another admin' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('student', 'admin') then
    /* tutor is not a promotion the console can hand out: it is what a person
       chose when they signed up to teach */
    raise exception 'The console can only grant or remove administrator access. A tutor account is created by signing up as a tutor.'
      using errcode = '42501';
  end if;

  select role::text, email into was, mail from public.profiles where id = p_profile for update;
  if was is null then
    raise exception 'No such account' using errcode = '22023';
  end if;
  if lower(mail) = 'terryperis7@gmail.com' and p_role <> 'admin' then
    raise exception 'The owner account cannot be demoted' using errcode = '42501';
  end if;
  if was = 'tutor' and p_role = 'student' then
    raise exception 'A tutor account stays a tutor account. Remove the tutor record instead if they must not be listed.'
      using errcode = '23514';
  end if;
  if was = p_role then
    return p_role;
  end if;
  if (was = 'admin' or p_role = 'admin') and not public.is_owner() then
    raise exception 'Only the owner can grant or remove administrator access' using errcode = '42501';
  end if;

  if was = 'admin' then
    select count(*) into admins from public.profiles
     where role = 'admin' and not coalesce(suspended, false);
    if admins <= 1 then
      raise exception 'That is the last admin — promote someone else first' using errcode = '23514';
    end if;
  end if;

  update public.profiles
     set role = p_role::public.app_role,
         updated_at = now()
   where id = p_profile;

  insert into public.events (profile_id, name, props)
  values (me, 'role_change', jsonb_build_object('profile', p_profile, 'from', was, 'to', p_role));

  return p_role;
end $$;

/* A ban is a deletion. Deleting the auth user is the only way to be sure the door
   is shut — a profile row can be re-created by a trigger. Everything hanging off
   the account goes with it in one transaction; the trail row belongs to the admin
   who did it and keeps the name and email of the account that was removed. */
create or replace function public.pf_ban_user(p_profile uuid, p_reason text default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  me     uuid := auth.uid();
  who    record;
  admins integer;
begin
  if me is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if not public.is_admin() then
    raise exception 'Only an admin can delete an account' using errcode = '42501';
  end if;
  if p_profile is null then
    raise exception 'Which account?' using errcode = '22023';
  end if;
  if p_profile = me then
    raise exception 'You cannot delete your own account' using errcode = '42501';
  end if;

  select id, name, email, role into who from public.profiles where id = p_profile;
  if who.id is null then
    raise exception 'No such account' using errcode = '22023';
  end if;

  if lower(who.email) = 'terryperis7@gmail.com' then
    raise exception 'The owner account cannot be deleted' using errcode = '42501';
  end if;
  if who.role = 'admin' and not public.is_owner() then
    raise exception 'Only the owner can delete an administrator' using errcode = '42501';
  end if;
  if who.role = 'admin' then
    select count(*) into admins from public.profiles
     where role = 'admin' and not coalesce(suspended, false);
    if admins <= 1 then
      raise exception 'That is the last admin — promote somebody else first' using errcode = '23514';
    end if;
  end if;

  /* the record of the decision, written before the row it is about disappears */
  insert into public.events (profile_id, name, props)
  values (
    me,
    'account_deleted',
    jsonb_build_object(
      'profile', p_profile,
      'name', who.name,
      'email', who.email,
      'role', who.role::text,
      'reason', coalesce(nullif(trim(p_reason), ''), 'no reason given')
    )
  );

  delete from auth.users where id = p_profile;

  return 'deleted';
end $$;

revoke all on function public.pf_ban_user(uuid, text) from public, anon;
grant execute on function public.pf_ban_user(uuid, text) to authenticated;

/* the safety onboarding, recorded on the account */
create or replace function public.pf_onboarded()
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  update public.profiles
     set onboarded_at = coalesce(onboarded_at, now())
   where id = auth.uid()
  returning onboarded_at into at;
  return at;
end $$;

revoke all on function public.pf_onboarded() from public, anon;
grant execute on function public.pf_onboarded() to authenticated;

revoke all on function public.pf_set_role(uuid, text) from public, anon;
grant execute on function public.pf_set_role(uuid, text) to authenticated;

/* the price a session was booked at. The learner agreed to the rate on the tutor's
   card that day; a rate published later belongs to the next booking. */
create or replace function public.pf_booking_rate(p_rate integer, p_tutor uuid) returns integer
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(p_rate, 0), (select t.rate_kes from public.tutor_profiles t where t.id = p_tutor), 0)
$$;
revoke all on function public.pf_booking_rate(integer, uuid) from public;
grant execute on function public.pf_booking_rate(integer, uuid) to authenticated;

-- A learner can edit the note on a request but cannot approve it or re-route it.
-- The lifecycle trigger owns status; this guard only freezes what a browser
-- must never rewrite: who is on the session, when it began, what it costs.
create or replace function public.guard_booking() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.learner_id    := old.learner_id;
    new.tutor_id      := old.tutor_id;
    new.created_at    := old.created_at;
    new.fee_kes       := old.fee_kes;
    new.rate_kes      := old.rate_kes;
    new.paid_at       := old.paid_at;
    new.completed_at  := old.completed_at;
    new.cancelled_at  := old.cancelled_at;
    /* Phase 1 (S4): the fee is computed from these five, so a page may not touch
       them. Only a server function passes — pf.system (the payment path) or
       pf.quiet (the lesson room: start, extend, finish). */
    if coalesce(current_setting('pf.system', true), '') <> '1'
       and coalesce(current_setting('pf.quiet', true), '') <> '1'
       and coalesce(current_setting('pf.clock', true), '') <> '1' then
      new.minutes       := old.minutes;
      new.extra_minutes := old.extra_minutes;
      new.started_at    := old.started_at;
      new.ended_at      := old.ended_at;
      new.fee_kes       := old.fee_kes;
    end if;
    /* the subject is what the tutor agreed to teach */
    new.subject := old.subject;
    /* Phase 1 (S4b): the refund case and the signature belong to the server, even
       for the person they belong to. `pf.case` is transaction-local and a browser
       cannot set it. */
    if coalesce(current_setting('pf.case', true), '') <> '1' then
      new.refund_reason     := old.refund_reason;
      new.refund_asked_at   := old.refund_asked_at;
      new.refund_due_at     := old.refund_due_at;
      new.refund_decision   := old.refund_decision;
      new.refund_note       := old.refund_note;
      new.refund_decided_at := old.refund_decided_at;
      new.refunded_at       := old.refunded_at;
      new.signed_at         := old.signed_at;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists bookings_guard on public.bookings;
create trigger bookings_guard before update on public.bookings
  for each row execute function public.guard_booking();

-- The lifecycle guard: legal moves only, timestamps stamped, every move recorded
-- in session_events and announced to the other person.
-- The lifecycle guard: legal moves only, price derived, every move recorded in
-- session_events, and the other person told. This is the one place a session
-- changes phase; no page and no edge function writes status on its own.
create or replace function public.bookings_lifecycle()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  role_now text := public.pf_actor_role();
  allowed  text;
  who      text;
  to_id    uuid;
  tell     boolean := false;
  rate     integer;
begin
  if tg_op = 'INSERT' then
    /* Phase 1 (S3): a page creates a request and nothing else — no status it
       chose, no paid_at, no fee, no clock. An admin row keeps its own shape. */
    if auth.uid() is not null and not public.is_admin() then
      new.status        := 'Requested';
      new.minutes       := coalesce(new.minutes, 60);
      new.extra_minutes := 0;
      new.started_at    := null;
      new.ended_at      := null;
      new.paid_at       := null;
      new.completed_at  := null;
      new.cancelled_at  := null;
      new.fee_kes       := null;
    else
      new.status        := coalesce(new.status, 'Requested');
      new.extra_minutes := coalesce(new.extra_minutes, 0);
    end if;
    /* the rate is taken from the tutor's card now, whatever the page sent, and it
       stays: raising it tomorrow prices the next booking, never this one */
    if auth.uid() is not null and not public.is_admin() then new.rate_kes := null; end if;
    new.rate_kes := public.pf_booking_rate(new.rate_kes, new.tutor_id);
    return new;
  end if;
  if new.status is not distinct from old.status then return new; end if;

  if not public.pf_transition_ok(old.status, new.status) then
    raise exception 'A % session cannot become %', lower(old.status), lower(new.status)
      using errcode = 'check_violation';
  end if;
  allowed := public.pf_transition_actor(old.status, new.status);
  if role_now <> 'admin' and role_now <> 'system' and allowed <> 'both' and allowed <> role_now then
    raise exception 'Only the % can move this session to %', allowed, lower(new.status)
      using errcode = 'insufficient_privilege';
  end if;

  /* stamps, so no page has to remember to set them */
  if new.status = 'Running'   then new.started_at   := coalesce(new.started_at, now());   end if;
  if new.status = 'Ended'     then new.ended_at     := coalesce(new.ended_at, now());     end if;
  if new.status = 'Paid'      then new.paid_at      := coalesce(new.paid_at, now());      end if;
  if new.status = 'Completed' then new.completed_at := coalesce(new.completed_at, now()); end if;
  if new.status = 'Cancelled' then new.cancelled_at := coalesce(new.cancelled_at, now()); end if;

  /* the price is worked out here, from the rate the session was booked at */
  if new.status = 'Ended' then
    rate := public.pf_booking_rate(new.rate_kes, new.tutor_id);
    new.fee_kes := public.pf_session_fee(rate, new.minutes, new.extra_minutes, new.started_at, new.ended_at);
  end if;

  /* pf.quiet is set by the lesson room, which moves a request through two
     states in one go; it writes its own single event and its own one note. */
  if coalesce(current_setting('pf.quiet', true), '') <> '1' then
  insert into public.session_events (booking_id, actor_id, actor_role, from_status, to_status, fee_kes, note)
  values (new.id, auth.uid(), role_now, old.status, new.status, new.fee_kes, null);

  /* one row for the other person — money is announced by notify_payment() */
  if new.status <> 'Paid' then
    who := case new.status
             when 'Confirmed' then 'Session confirmed'
             when 'Running'   then 'Session started'
             when 'Ended'     then 'Session finished'
             when 'Completed' then 'Session completed'
             when 'Declined'  then 'Request declined'
             when 'Cancelled' then 'Session cancelled'
             else 'Session updated' end;
    if role_now = 'tutor' then
      to_id := new.learner_id; tell := true;
    elsif role_now = 'learner' then
      select t.profile_id into to_id from public.tutor_profiles t where t.id = new.tutor_id;
      tell := to_id is not null;
    end if;
    if tell then
      insert into public.notifications (profile_id, kind, sender, title, body, link)
      values (to_id, 'request', 'PathFinder', who,
              coalesce(new.subject, 'Session') || ' · ' || lower(new.status), 'sessions');
    end if;
  end if;
  end if;

  return new;
end $$;
drop trigger if exists bookings_lifecycle on public.bookings;
create trigger bookings_lifecycle before insert or update on public.bookings
  for each row execute function public.bookings_lifecycle();

-- ---------- promote your admin ----------
-- update public.profiles set role = 'admin' where email = 'you@example.com';

-- Reviews stay private until an admin publishes them.
create or replace function public.guard_review() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then new.published := false; end if;
  return new;
end $$;
drop trigger if exists reviews_guard on public.reviews;
create trigger reviews_guard before insert or update on public.reviews
  for each row execute function public.guard_review();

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
create policy "error append" on public.client_errors for insert
  with check (char_length(message) between 1 and 500 and (page is null or char_length(page) <= 80));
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
create policy "event append own" on public.events for insert
  with check (profile_id = auth.uid() and char_length(name) between 2 and 40);
create policy "event read own"   on public.events for select using (profile_id = auth.uid() or public.is_admin());
create index if not exists events_name_idx on public.events (name, created_at desc);
create index if not exists events_profile_idx on public.events (profile_id, created_at desc);

-- ---------- M-Pesa (Daraja) ----------
-- Money is the one thing a browser must never be believed about, so this table is
-- written by the edge functions only: the amount is taken from the tutor's
-- published rate in this database, never from the request body, and the browser
-- has no insert, update or delete grant on it at all.
do $$ begin
  if not exists (select 1 from pg_type where typname = 'payment_status') then
    create type public.payment_status as enum ('pending','sent','success','failed','cancelled','timeout');
  end if;
end $$;

create table if not exists public.payments (
  id                  uuid primary key default gen_random_uuid(),
  booking_id          bigint not null references public.bookings on delete cascade,
  learner_id          uuid not null default auth.uid() references public.profiles on delete cascade,
  tutor_id            uuid references public.tutor_profiles on delete set null,
  amount_kes          integer not null check (amount_kes between 1 and 100000),
  -- the full MSISDN is used once, to ask Safaricom for a prompt; what is kept is
  -- a mask, so a stolen database backup cannot be used to ring a learner
  msisdn_masked       text not null check (char_length(msisdn_masked) between 9 and 20),
  status              public.payment_status not null default 'pending',
  merchant_request_id text,
  checkout_request_id text unique,
  mpesa_receipt       text,
  result_code         integer,
  result_desc         text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

alter table public.payments enable row level security;
create policy "payment read own" on public.payments for select
  using (
    learner_id = auth.uid()
    or tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid())
    or public.is_admin()
  );
alter table public.payments add column if not exists mode text not null default 'mpesa';
alter table public.payments add column if not exists fee_kes integer;
-- the ledger holds money and nothing else: a rehearsal in the simulator is not a row
delete from public.payments where mode <> 'mpesa';
alter table public.payments drop constraint if exists payments_mode_check;
alter table public.payments add constraint payments_mode_check check (mode = 'mpesa');

/** A successful payment settles its session: Ended → Paid, once. */
create or replace function public.payments_settle()
returns trigger language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  /* phase 1 (S2): only money settles a session — a demo row is a rehearsal */
  if new.status = 'success' and new.mode = 'mpesa'
     and (tg_op = 'INSERT' or old.status is distinct from 'success') then
    select * into b from public.bookings where id = new.booking_id for update;
    if found and b.status = 'Ended' then
      perform set_config('pf.system', '1', true);
      update public.bookings
         set status = 'Paid',
             paid_at = coalesce(paid_at, now()),
             fee_kes = coalesce(fee_kes, new.amount_kes)
       where id = new.booking_id;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists payments_settle on public.payments;
create trigger payments_settle after insert or update on public.payments
  for each row execute function public.payments_settle();

-- Phase 1 (S1): the browser never writes a payment row. There is no policy and
-- no INSERT grant for it; this trigger is the second lock on the same door, in
-- case a grant is ever added back by accident. The payment function writes with
-- the service role, where auth.uid() is null.
create or replace function public.guard_payment() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    raise exception 'A payment is recorded by the payment server, never by this page.'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
drop trigger if exists payments_guard on public.payments;
create trigger payments_guard before insert on public.payments
  for each row execute function public.guard_payment();

/* Phase 1 (S1): no INSERT policy at all. A learner could insert a row that the
   guard stamped success with a DEMO receipt — a paid session for free. */
drop policy if exists "payment demo insert" on public.payments;

-- a session is paid for once
drop index if exists public.payments_paid_once;
create unique index if not exists payments_paid_once on public.payments (booking_id) where status = 'success';

create index if not exists payments_created_idx on public.payments (created_at desc);
create index if not exists payments_status_idx  on public.payments (status);
create index if not exists bookings_status_idx  on public.bookings (status);

-- Writes: nobody signed in writes a payment. Every row comes from the edge
-- function, which holds the service key and answers to Safaricom.
revoke insert, update, delete on public.payments from authenticated;
revoke all on public.payments from anon;
grant select on public.payments to authenticated;

-- Phase 1 (S6): a hash of the paying number, so STK pushes can be limited per
-- number without ever storing the number itself.
alter table public.payments add column if not exists msisdn_hash text;
create index if not exists payments_msisdn_hash_idx
  on public.payments (msisdn_hash, created_at desc) where msisdn_hash is not null;

create index if not exists payments_booking_idx on public.payments (booking_id, created_at desc);
create index if not exists payments_checkout_idx on public.payments (checkout_request_id);
create index if not exists payments_learner_idx on public.payments (learner_id, created_at desc);

drop trigger if exists payments_touch on public.payments;
create trigger payments_touch before update on public.payments
  for each row execute function public.touch_updated_at();

-- One message per state change, written by the database. A learner who pays gets
-- a receipt number in their bell; a tutor is told the session was paid for. The
-- wording never claims a session happened — only that money arrived.
create or replace function public.notify_payment() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.mode = 'mpesa'
     and new.status in ('success','failed')
     and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    insert into public.notifications (profile_id, kind, sender, title, body)
    values (
      new.learner_id, 'system', 'M-Pesa',
      case new.status when 'success' then 'Payment received' else 'Payment did not go through' end,
      case new.status
        when 'success' then 'KES ' || new.amount_kes || ' · receipt ' || coalesce(new.mpesa_receipt, 'pending')
        else coalesce(new.result_desc, 'Safaricom did not complete the request.') || ' Nothing was charged.'
      end
    );
    if new.status = 'success' and new.tutor_id is not null then
      insert into public.notifications (profile_id, kind, sender, title, body)
      select t.profile_id, 'system', 'M-Pesa', 'A session was paid for',
             'KES ' || new.amount_kes || ' for ' || coalesce(b.subject, 'a session') || ' · receipt ' || coalesce(new.mpesa_receipt, '')
        from public.tutor_profiles t
        join public.bookings b on b.id = new.booking_id
       where t.id = new.tutor_id;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists payment_notify on public.payments;
create trigger payment_notify after insert or update on public.payments
  for each row execute function public.notify_payment();

-- ============================================================
--  The live lesson room
--
--  A lesson is a booking (bookings is the session table, and it is not being
--  renamed for this). The room hangs off it: the conversation, the notes, the
--  whiteboard and the raised hands are all keyed on booking_id, so they belong
--  to that lesson and are deleted with it.
--
--  Two rules run through everything here:
--    * the browser never decides who it is. lesson_role() reads the booking and
--      answers "tutor", "learner" or nothing, and every other function asks it.
--    * the browser never writes these tables directly. Reads are row-level
--      filtered; writes go through the functions below, which check identity,
--      size and rate first.
-- ============================================================

create table if not exists public.lesson_messages (
  id          uuid primary key default gen_random_uuid(),
  booking_id  bigint not null references public.bookings on delete cascade,
  sent_by     uuid not null references public.profiles on delete cascade,
  author_name text not null check (char_length(author_name) between 1 and 60),
  body        text not null check (char_length(btrim(body)) between 1 and 500),
  created_at  timestamptz not null default now()
);
create index if not exists lesson_messages_booking_idx on public.lesson_messages (booking_id, created_at);

create table if not exists public.lesson_notes (
  booking_id  bigint primary key references public.bookings on delete cascade,
  body        text not null default '' check (char_length(body) <= 4000),
  updated_by  uuid references public.profiles on delete set null,
  updated_at  timestamptz not null default now()
);

/* What the tutor means to get through. It belongs to the lesson, it is set
   before the call starts, and only the tutor may write it (the function below
   is the door; the table itself is read-only to everyone). */
create table if not exists public.lesson_agendas (
  booking_id  bigint primary key references public.bookings on delete cascade,
  items       jsonb not null default '[]'::jsonb,
  updated_by  uuid references public.profiles on delete set null,
  updated_at  timestamptz not null default now(),
  constraint lesson_agendas_is_list check (jsonb_typeof(items) = 'array'),
  constraint lesson_agendas_size check (jsonb_array_length(items) <= 8)
);

create table if not exists public.lesson_boards (
  booking_id  bigint primary key references public.bookings on delete cascade,
  strokes     jsonb not null default '[]'::jsonb,
  updated_by  uuid references public.profiles on delete set null,
  updated_at  timestamptz not null default now(),
  constraint lesson_boards_is_list check (jsonb_typeof(strokes) = 'array'),
  constraint lesson_boards_size check (pg_column_size(strokes) < 400000)
);

create table if not exists public.lesson_hands (
  booking_id  bigint not null references public.bookings on delete cascade,
  person_id   uuid not null references public.profiles on delete cascade,
  raised      boolean not null default true,
  raised_at   timestamptz not null default now(),
  primary key (booking_id, person_id)
);

-- ---------- who am I in this lesson ----------
-- The single source of truth for role. Returns null for anyone not connected to
-- the booking, which is what turns a stranger away from the room and from every
-- function below.
create table if not exists public.lesson_settlements (
  booking_id        bigint primary key references public.bookings on delete cascade,
  amount_kes        integer not null check (amount_kes between 0 and 100000),
  minutes_billed    integer not null default 0 check (minutes_billed between 0 and 600),
  rate_kes          integer not null default 0 check (rate_kes between 0 and 100000),
  opened_by         uuid references public.profiles on delete set null,
  opened_at         timestamptz not null default now(),
  tutor_id          uuid references public.profiles on delete set null,
  tutor_name        text,
  tutor_signed_at   timestamptz,
  tutor_signature   jsonb,
  learner_id        uuid references public.profiles on delete set null,
  learner_name      text,
  learner_signed_at timestamptz,
  learner_signature jsonb,
  agreed_at         timestamptz,
  constraint lesson_settlements_tutor_sig check (
    tutor_signature is null or jsonb_typeof(tutor_signature) = 'object'
  ),
  constraint lesson_settlements_learner_sig check (
    learner_signature is null or jsonb_typeof(learner_signature) = 'object'
  )
);

create or replace function public.lesson_role(p_booking bigint) returns text
language sql stable security definer set search_path = public as $$
  select case
    when b.learner_id = auth.uid() then 'learner'
    when exists (
      select 1 from public.tutor_profiles t
       where t.id = b.tutor_id and t.profile_id = auth.uid()
    ) then 'tutor'
    else null
  end
  from public.bookings b
  where b.id = p_booking
$$;

-- Everything the lobby needs to draw itself, or null when the lesson is not the
-- caller's. The browser uses the role from here for its buttons; it does not
-- guess, and it cannot send a role back.
create or replace function public.lesson_brief(p_booking bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me    uuid := auth.uid();
  b     public.bookings;
  r     text;
  tname text;
  lname text;
  rate  int;
  fee   int;
  st    public.lesson_settlements;
begin
  if me is null then return null; end if;

  select * into b from public.bookings where id = p_booking;
  if not found then return null; end if;

  select p.name, t.rate_kes into tname, rate
    from public.tutor_profiles t
    join public.profiles p on p.id = t.profile_id
   where t.id = b.tutor_id;
  rate := public.pf_booking_rate(b.rate_kes, b.tutor_id);
  select p.name into lname from public.profiles p where p.id = b.learner_id;

  r := public.lesson_role(p_booking);
  if r is null then return null; end if;

  select * into st from public.lesson_settlements where booking_id = p_booking;

  fee := coalesce(b.fee_kes, public.pf_session_fee(coalesce(rate, 450), b.minutes, b.extra_minutes, b.started_at, coalesce(b.ended_at, now())));

  return jsonb_build_object(
    'booking_id',   b.id,
    'role',         r,
    'state',        b.status,
    'subject',      b.subject,
    'slot_label',   nullif(concat_ws(' · ', b.slot_day, b.slot_time), ''),
    'mode_label',   case coalesce(b.mode, 'online') when 'inperson' then 'In person' else 'Online' end,
    'minutes',      b.minutes,
    'extra_minutes', coalesce(b.extra_minutes, 0),
    'duration_label', b.minutes || ' min',
    'started_at',   b.started_at,
    'ended_at',     b.ended_at,
    'server_now',   now(),
    'rate_kes',     coalesce(rate, 0),
    'fee_kes',      fee,
    'tutor_name',   tname,
    'learner_name', lname,
    'my_id',        me,
    'my_name',      case when r = 'tutor' then tname else lname end,
    'people_total', 2,
    'fee_label',    'KSh ' || to_char(fee, 'FM999,999'),
    'paid',         b.paid_at is not null,
    'agenda',       coalesce((select items from public.lesson_agendas where booking_id = p_booking), '[]'::jsonb),
    'settlement',   case when st.booking_id is null then null
                    else jsonb_build_object(
                      'amount_kes', st.amount_kes,
                      'minutes_billed', st.minutes_billed,
                      'rate_kes', st.rate_kes,
                      'tutor_signed_at', st.tutor_signed_at,
                      'learner_signed_at', st.learner_signed_at,
                      'tutor_name', st.tutor_name,
                      'learner_name', st.learner_name,
                      'agreed_at', st.agreed_at) end
  );
end $$;

-- The room as it stands: what a late joiner missed.
create or replace function public.lesson_state(p_booking bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  r  text;
  b  public.bookings;
  st public.lesson_settlements;
begin
  r := public.lesson_role(p_booking);
  if r is null then return null; end if;
  select * into b from public.bookings where id = p_booking;
  select * into st from public.lesson_settlements where booking_id = p_booking;

  return jsonb_build_object(
    'chat', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id, 'name', m.author_name, 'body', m.body,
               'from_id', m.sent_by, 'at', m.created_at) order by m.created_at)
        from (select * from public.lesson_messages
               where booking_id = p_booking
               order by created_at desc limit 200) m), '[]'::jsonb),
    'notes', coalesce((select body from public.lesson_notes where booking_id = p_booking), ''),
    'agenda', coalesce((select items from public.lesson_agendas where booking_id = p_booking), '[]'::jsonb),
    'strokes', coalesce((select strokes from public.lesson_boards where booking_id = p_booking), '[]'::jsonb),
    'hands', coalesce((
      select jsonb_agg(jsonb_build_object('person_id', h.person_id, 'raised', h.raised))
        from public.lesson_hands h
       where h.booking_id = p_booking and h.raised), '[]'::jsonb),
    /* the clock, so a rejoin lands on the same second as everyone else */
    'timer', jsonb_build_object(
      'state', b.status,
      'minutes', b.minutes,
      'extra_minutes', coalesce(b.extra_minutes, 0),
      'started_at', b.started_at,
      'ended_at', b.ended_at,
      'server_now', now()),
    'settlement', case when st.booking_id is null then null
                   else jsonb_build_object(
                     'amount_kes', st.amount_kes,
                     'minutes_billed', st.minutes_billed,
                     'rate_kes', st.rate_kes,
                     'tutor_signed_at', st.tutor_signed_at,
                     'learner_signed_at', st.learner_signed_at,
                     'tutor_name', st.tutor_name,
                     'learner_name', st.learner_name,
                     'agreed_at', st.agreed_at) end
  );
end $$;

-- ---------- writes ----------
-- A message in the room: same server-side filter as the inbox, same reason for
-- it. A live room is exactly where a phone number gets typed, so a message that
-- shares contact details is stopped and filed rather than quietly sent.
create or replace function public.lesson_chat(p_booking bigint, p_body text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me     uuid := auth.uid();
  r      text;
  name   text;
  flags  text[];
  recent int;
  out_row jsonb;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  r := public.lesson_role(p_booking);
  if r is null then raise exception 'That lesson is not yours' using errcode = '42501'; end if;
  if p_body is null or btrim(p_body) = '' then raise exception 'Write a message first'; end if;
  if char_length(p_body) > 500 then raise exception 'Messages are limited to 500 characters'; end if;

  flags := public.pf_text_flags(p_body);
  if coalesce(array_length(flags, 1), 0) > 0 then
    insert into public.safety_log (profile_id, excerpt, reasons)
    values (me, left(p_body, 160), flags);
    raise exception 'That message was not sent: it looks like it shares %', array_to_string(flags, ', ');
  end if;

  select count(*) into recent
    from public.lesson_messages
   where sent_by = me and created_at > now() - interval '1 minute';
  if recent >= 30 then
    raise exception 'Slow down — thirty messages a minute' using errcode = '53400';
  end if;

  select p.name into name from public.profiles p where p.id = me;

  insert into public.lesson_messages (booking_id, sent_by, author_name, body)
  values (p_booking, me, coalesce(nullif(btrim(name), ''), 'Someone'), btrim(p_body))
  returning jsonb_build_object(
    'id', id, 'name', author_name, 'body', body, 'from_id', sent_by, 'at', created_at)
  into out_row;

  return out_row;
end $$;

-- Shared notes, one row per lesson, last writer wins. Both people may write.
create or replace function public.lesson_notes_save(p_booking bigint, p_body text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me  uuid := auth.uid();
  r   text;
  out_row jsonb;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  r := public.lesson_role(p_booking);
  if r is null then raise exception 'That lesson is not yours' using errcode = '42501'; end if;
  if char_length(coalesce(p_body, '')) > 4000 then
    raise exception 'Notes are limited to 4000 characters';
  end if;

  insert into public.lesson_notes (booking_id, body, updated_by, updated_at)
  values (p_booking, coalesce(p_body, ''), me, now())
  on conflict (booking_id) do update
    set body = excluded.body, updated_by = excluded.updated_by, updated_at = now()
  returning jsonb_build_object('body', body, 'updated_at', updated_at) into out_row;

  return out_row;
end $$;

-- A raised hand is a row, not a broadcast: a tutor looking at the people list
-- after a reconnect still sees who is waiting.
create or replace function public.lesson_hand(p_booking bigint, p_raised boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  r  text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  r := public.lesson_role(p_booking);
  if r is null then raise exception 'That lesson is not yours' using errcode = '42501'; end if;

  insert into public.lesson_hands (booking_id, person_id, raised, raised_at)
  values (p_booking, me, coalesce(p_raised, true), now())
  on conflict (booking_id, person_id) do update
    set raised = excluded.raised, raised_at = now();

  return jsonb_build_object('person_id', me, 'raised', coalesce(p_raised, true));
end $$;

-- The agenda: one row per lesson, written by the tutor and by nobody else.
-- Lines are trimmed, emptied ones dropped, capped at eight of 120 characters, so
-- the lobby and the board column can print it without measuring anything first.
create or replace function public.lesson_agenda_save(p_booking bigint, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me      uuid := auth.uid();
  r       text;
  clean   jsonb;
  out_row jsonb;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  r := public.lesson_role(p_booking);
  if r is null then raise exception 'That lesson is not yours' using errcode = '42501'; end if;
  if r <> 'tutor' then
    raise exception 'Only the tutor sets the agenda' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'The agenda must be a list of lines';
  end if;
  if jsonb_array_length(p_items) > 8 then
    raise exception 'An agenda has at most eight lines';
  end if;

  select coalesce(jsonb_agg(left(btrim(t.x), 120) order by t.i), '[]'::jsonb)
    into clean
    from jsonb_array_elements_text(p_items) with ordinality as t(x, i)
   where btrim(t.x) <> '';

  insert into public.lesson_agendas (booking_id, items, updated_by, updated_at)
  values (p_booking, clean, me, now())
  on conflict (booking_id) do update
    set items = excluded.items, updated_by = excluded.updated_by, updated_at = now()
  returning jsonb_build_object('items', items, 'updated_at', updated_at) into out_row;

  return out_row;
end $$;

-- Saving the board. Bounded, so one lesson cannot fill the database with a
-- scribble, and validated, so the canvas cannot be handed something it will
-- choke on when it repaints.
create or replace function public.lesson_board_save(p_booking bigint, p_strokes jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  r  text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  r := public.lesson_role(p_booking);
  if r is null then raise exception 'That lesson is not yours' using errcode = '42501'; end if;
  if p_strokes is null or jsonb_typeof(p_strokes) <> 'array' then
    raise exception 'The board must be a list of strokes';
  end if;
  if jsonb_array_length(p_strokes) > 400 then
    raise exception 'The board is full — clear it before drawing more';
  end if;
  if pg_column_size(p_strokes) >= 400000 then
    raise exception 'The board is too large to save';
  end if;

  insert into public.lesson_boards (booking_id, strokes, updated_by, updated_at)
  values (p_booking, p_strokes, me, now())
  on conflict (booking_id) do update
    set strokes = excluded.strokes, updated_by = excluded.updated_by, updated_at = now();

  return jsonb_build_object('strokes', jsonb_array_length(p_strokes));
end $$;

-- Only the tutor clears the board. The button is hidden for a learner, and this
-- is what makes that a rule rather than a request.
create or replace function public.lesson_board_clear(p_booking bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  r  text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  r := public.lesson_role(p_booking);
  if r is null then raise exception 'That lesson is not yours' using errcode = '42501'; end if;
  if r <> 'tutor' then
    raise exception 'Only the tutor can clear the board' using errcode = '42501';
  end if;

  insert into public.lesson_boards (booking_id, strokes, updated_by, updated_at)
  values (p_booking, '[]'::jsonb, me, now())
  on conflict (booking_id) do update
    set strokes = '[]'::jsonb, updated_by = excluded.updated_by, updated_at = now();

  return jsonb_build_object('strokes', 0);
end $$;

-- ---------- row level security ----------
-- Read: only the two people on the lesson. Write: nobody, directly — the
-- functions above are the only door, and they are granted to signed-in users.
alter table public.lesson_messages enable row level security;
alter table public.lesson_notes    enable row level security;
alter table public.lesson_agendas  enable row level security;
alter table public.lesson_boards   enable row level security;
alter table public.lesson_hands    enable row level security;

drop policy if exists "lesson messages read" on public.lesson_messages;
create policy "lesson messages read" on public.lesson_messages for select
  using (public.lesson_role(booking_id) is not null);

drop policy if exists "lesson notes read" on public.lesson_notes;
create policy "lesson notes read" on public.lesson_notes for select
  using (public.lesson_role(booking_id) is not null);

drop policy if exists "lesson agenda read" on public.lesson_agendas;
create policy "lesson agenda read" on public.lesson_agendas for select
  using (public.lesson_role(booking_id) is not null);

drop policy if exists "lesson board read" on public.lesson_boards;
create policy "lesson board read" on public.lesson_boards for select
  using (public.lesson_role(booking_id) is not null);

drop policy if exists "lesson hands read" on public.lesson_hands;
create policy "lesson hands read" on public.lesson_hands for select
  using (public.lesson_role(booking_id) is not null);

revoke insert, update, delete on public.lesson_messages from anon, authenticated;
revoke insert, update, delete on public.lesson_notes    from anon, authenticated;
revoke insert, update, delete on public.lesson_agendas  from anon, authenticated;
revoke insert, update, delete on public.lesson_boards   from anon, authenticated;
revoke insert, update, delete on public.lesson_hands    from anon, authenticated;

grant select on public.lesson_messages, public.lesson_notes, public.lesson_boards, public.lesson_hands, public.lesson_agendas to authenticated;

grant execute on function public.lesson_role(bigint)         to authenticated;
grant execute on function public.lesson_brief(bigint)        to authenticated;
grant execute on function public.lesson_state(bigint)        to authenticated;
grant execute on function public.lesson_chat(bigint, text)   to authenticated;
grant execute on function public.lesson_notes_save(bigint, text) to authenticated;
grant execute on function public.lesson_agenda_save(bigint, jsonb) to authenticated;
grant execute on function public.lesson_hand(bigint, boolean) to authenticated;
grant execute on function public.lesson_board_save(bigint, jsonb) to authenticated;
grant execute on function public.lesson_board_clear(bigint)  to authenticated;

-- ============================================================
--  The settlement: when the clock runs out, both sides agree and sign
--
--  A lesson ends with a number. Before the money moves, both people see the
--  same figure — the tutor's published rate applied to the minutes actually
--  used, which is the rule pf_session_fee() already applies — and both sign it.
--  The signatures are the record that neither side was surprised.
--
--  The amount is computed on the server from the booking's own timestamps, so
--  the figure cannot be talked up or down by a browser.
-- ============================================================

-- (the table itself is created above, before the functions that read its row type)

-- Extending the clock. Either person may do it, before the session is priced.
create or replace function public.lesson_extend(p_booking bigint, p_minutes integer default 15)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me    uuid := auth.uid();
  r     text;
  add   integer := least(60, greatest(5, coalesce(p_minutes, 15)));
  b     public.bookings;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  r := public.lesson_role(p_booking);
  if r is null then raise exception 'That lesson is not yours' using errcode = '42501'; end if;

  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'No such lesson'; end if;
  if b.status in ('Ended', 'Paid', 'Completed', 'Cancelled', 'Declined') then
    raise exception 'This lesson has finished, so it cannot be extended';
  end if;
  if coalesce(b.extra_minutes, 0) + add > 240 then
    raise exception 'That is as long as a lesson can be extended';
  end if;

  /* Phase 1 (S4): the clock belongs to the server, so the extend says so before
     it touches it. pending_pushes a page cannot set this flag. */
  perform set_config('pf.clock', '1', true);
  update public.bookings
     set extra_minutes = coalesce(extra_minutes, 0) + add
   where id = p_booking
  returning * into b;
  perform set_config('pf.clock', '0', true);

  return jsonb_build_object(
    'extra_minutes', b.extra_minutes,
    'minutes', b.minutes,
    'ends_at', case when b.started_at is null then null
                    else b.started_at + make_interval(mins => b.minutes + b.extra_minutes) end
  );
end $$;

-- Opening (or refreshing) the settlement. The figure is the server's.
create or replace function public.lesson_settle_open(p_booking bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me      uuid := auth.uid();
  r       text;
  b       public.bookings;
  rate    integer := 0;
  amount  integer := 0;
  used    integer := 0;
  tname   text;
  lname   text;
  tid     uuid;
  lid     uuid;
  row_out public.lesson_settlements;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  r := public.lesson_role(p_booking);
  if r is null then raise exception 'That lesson is not yours' using errcode = '42501'; end if;

  select * into b from public.bookings where id = p_booking;
  if not found then raise exception 'No such lesson'; end if;

  select t.rate_kes, t.profile_id, p.name into rate, tid, tname
    from public.tutor_profiles t join public.profiles p on p.id = t.profile_id
   where t.id = b.tutor_id;
  rate := public.pf_booking_rate(b.rate_kes, b.tutor_id);
  select p.name into lname from public.profiles p where p.id = b.learner_id;
  lid := b.learner_id;

  amount := public.pf_session_fee(rate, b.minutes, b.extra_minutes, b.started_at, coalesce(b.ended_at, now()));
  if b.started_at is not null then
    used := least(
      greatest(round(extract(epoch from (coalesce(b.ended_at, now()) - b.started_at)) / 60)::int, 1),
      b.minutes + coalesce(b.extra_minutes, 0) + 15
    );
  else
    used := b.minutes;
  end if;

  insert into public.lesson_settlements as s
    (booking_id, amount_kes, minutes_billed, rate_kes, opened_by, tutor_id, tutor_name, learner_id, learner_name)
  values (p_booking, amount, used, coalesce(rate, 0), me, tid, tname, lid, lname)
  on conflict (booking_id) do update
    set amount_kes     = case when s.agreed_at is null then excluded.amount_kes else s.amount_kes end,
        minutes_billed = case when s.agreed_at is null then excluded.minutes_billed else s.minutes_billed end,
        rate_kes       = case when s.agreed_at is null then excluded.rate_kes else s.rate_kes end,
        tutor_name     = coalesce(s.tutor_name, excluded.tutor_name),
        learner_name   = coalesce(s.learner_name, excluded.learner_name)
  returning * into row_out;

  return to_jsonb(row_out);
end $$;

-- Signing: one row per side. When both are in, the figure is pinned to the
-- booking, so the payment page and the M-Pesa request cannot ask for anything else.
create or replace function public.lesson_sign(p_booking bigint, p_signature jsonb, p_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me      uuid := auth.uid();
  r       text;
  sig     jsonb := p_signature;
  d       text;
  ticked  boolean;
  name    text := left(coalesce(nullif(btrim(p_name), ''), ''), 60);
  row_out public.lesson_settlements;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  r := public.lesson_role(p_booking);
  if r is null then raise exception 'That lesson is not yours' using errcode = '42501'; end if;

  if sig is null or jsonb_typeof(sig) <> 'object' then
    raise exception 'A signature is needed before the amount is agreed';
  end if;
  d := coalesce(sig->>'d', '');
  /* a device with no finger or mouse agrees by ticking instead; the record has
     to say which of the two it was, because one carries ink and one does not */
  ticked := coalesce((sig->>'ticked')::boolean, false);
  if not ticked and char_length(d) < 8 then
    raise exception 'That signature looks empty — sign again, or tick to agree';
  end if;
  if char_length(d) > 20000 then
    raise exception 'That signature is too large to store';
  end if;
  /* keep only what a signature needs: a path, its box, and whether it was a tick */
  sig := jsonb_build_object('v', 1, 'd', d, 'box', coalesce(sig->>'box', '0 0 600 200'));
  if ticked then
    sig := sig || jsonb_build_object('ticked', true);
  end if;

  insert into public.lesson_settlements as s (booking_id, amount_kes, minutes_billed, rate_kes, opened_by)
  values (p_booking, 0, 0, 0, me)
  on conflict (booking_id) do nothing;

  if r = 'tutor' then
    update public.lesson_settlements
       set tutor_signature = sig,
           tutor_signed_at = now(),
           tutor_name = coalesce(nullif(name, ''), tutor_name)
     where booking_id = p_booking
    returning * into row_out;
  else
    update public.lesson_settlements
       set learner_signature = sig,
           learner_signed_at = now(),
           learner_name = coalesce(nullif(name, ''), learner_name)
     where booking_id = p_booking
    returning * into row_out;
  end if;

  /* both signed: the amount becomes the lesson's price */
  if row_out.tutor_signature is not null and row_out.learner_signature is not null and row_out.agreed_at is null then
    update public.lesson_settlements set agreed_at = now() where booking_id = p_booking
    returning * into row_out;
    update public.bookings set fee_kes = row_out.amount_kes where id = p_booking;
  end if;

  return to_jsonb(row_out);
end $$;

-- ---------- the settlement's own door ----------
alter table public.lesson_settlements enable row level security;

drop policy if exists "lesson settlement read" on public.lesson_settlements;
create policy "lesson settlement read" on public.lesson_settlements for select
  using (public.lesson_role(booking_id) is not null);

revoke insert, update, delete on public.lesson_settlements from anon, authenticated;
grant select on public.lesson_settlements to authenticated;

grant execute on function public.lesson_extend(bigint, integer)         to authenticated;
grant execute on function public.lesson_settle_open(bigint)             to authenticated;
grant execute on function public.lesson_sign(bigint, jsonb, text)       to authenticated;

-- ---------- the clock starts when the first person walks in ----------
-- Every session is a video session, including one the tutor has not confirmed
-- yet, so the room itself is what makes a lesson real: the first person to join
-- starts the clock. A request becomes confirmed and then running, quietly — the
-- person joining should not get three notifications for clicking Join.
create or replace function public.lesson_start(p_booking bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me  uuid := auth.uid();
  b   public.bookings;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if public.lesson_role(p_booking) is null then
    raise exception 'That lesson is not yours' using errcode = '42501';
  end if;

  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'No such lesson'; end if;
  if b.status in ('Ended', 'Paid', 'Completed', 'Cancelled', 'Declined') then
    raise exception 'This lesson has already finished';
  end if;

  perform set_config('pf.quiet', '1', true);
  if b.status = 'Requested' then
    update public.bookings set status = 'Confirmed' where id = p_booking returning * into b;
  end if;
  if b.status = 'Confirmed' then
    update public.bookings
       set status = 'Running', started_at = coalesce(started_at, now()), ended_at = null
     where id = p_booking
    returning * into b;
  elsif b.started_at is null then
    update public.bookings set started_at = now() where id = p_booking returning * into b;
  end if;
  perform set_config('pf.quiet', '0', true);

  return jsonb_build_object(
    'state', b.status,
    'started_at', b.started_at,
    'minutes', b.minutes,
    'extra_minutes', coalesce(b.extra_minutes, 0),
    'ends_at', case when b.started_at is null then null
                    else b.started_at + make_interval(mins => b.minutes + coalesce(b.extra_minutes, 0)) end
  );
end $$;

-- ---------- and it stops when either of them says so ----------
-- At 00:00 either person may finish. The clock stops, the fee becomes final,
-- and the settlement opens — the room stays up so the two of them can sign and
-- say goodbye instead of being cut off mid-sentence.
create or replace function public.lesson_finish(p_booking bigint, p_started_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me      uuid := auth.uid();
  r       text;
  b       public.bookings;
  rate    integer := 0;
  fee     integer;
  other   uuid;
  title   text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  r := public.lesson_role(p_booking);
  if r is null then raise exception 'That lesson is not yours' using errcode = '42501'; end if;

  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'No such lesson'; end if;
  if b.status in ('Cancelled', 'Declined') then
    raise exception 'This lesson was called off, so there is nothing to settle';
  end if;

  if b.status in ('Ended', 'Paid', 'Completed') then
    /* already finished: opening the settlement again is a read, not a move */
    return public.lesson_settle_open(p_booking);
  end if;

  rate := public.pf_booking_rate(b.rate_kes, b.tutor_id);
  fee := public.pf_session_fee(rate, b.minutes, b.extra_minutes,
                               coalesce(b.started_at, p_started_at, now()), now());

  perform set_config('pf.quiet', '1', true);
  if b.status = 'Requested' then
    update public.bookings set status = 'Confirmed' where id = p_booking returning * into b;
  end if;
  if b.status = 'Confirmed' then
    update public.bookings
       set status = 'Running', started_at = coalesce(started_at, p_started_at, now())
     where id = p_booking
    returning * into b;
  end if;
  update public.bookings
     set status = 'Ended',
         started_at = coalesce(started_at, p_started_at, now()),
         ended_at = now(),
         fee_kes = fee
   where id = p_booking
  returning * into b;
  perform set_config('pf.quiet', '0', true);

  insert into public.session_events (booking_id, actor_id, actor_role, from_status, to_status, fee_kes, note)
  values (p_booking, me, r, 'Running', 'Ended', fee, 'Finished in the lesson room');

  if r = 'tutor' then
    other := b.learner_id;
  else
    select t.profile_id into other from public.tutor_profiles t where t.id = b.tutor_id;
  end if;
  title := 'Session finished';
  if other is not null then
    insert into public.notifications (profile_id, kind, sender, title, body, link)
    values (other, 'request', 'PathFinder', title,
            coalesce(b.subject, 'Session') || ' — agree the fee of KSh ' ||
            to_char(fee, 'FM999,999') || ' and pay from your sessions page', 'sessions');
  end if;

  return public.lesson_settle_open(p_booking);
end $$;
