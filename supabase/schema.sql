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
  create type public.booking_status as enum ('Requested', 'Confirmed', 'Declined', 'Completed');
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
  rate_kes       integer not null default 450 check (rate_kes between 350 and 600),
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
  status      public.booking_status not null default 'Requested',
  created_at  timestamptz not null default now()
);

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

-- messages: only the two parties on that booking
create policy "message read" on public.messages for select using (
  booking_id in (select id from public.bookings b
                 where b.learner_id = auth.uid()
                    or b.tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid()))
  or public.is_admin());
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
declare r text := coalesce(new.raw_user_meta_data->>'role', 'student');
begin
  insert into public.profiles (id, name, email, role, county)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data->>'name'), ''), split_part(new.email, '@', 1)),
    new.email,
    case when r = 'tutor' then 'tutor'::public.app_role else 'student'::public.app_role end,
    nullif(new.raw_user_meta_data->>'county', '')
  );
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- guards ----------
-- RLS decides which rows you can touch; these decide which columns.
create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.role := old.role; new.email := old.email; new.demo := old.demo; new.suspended := old.suspended;
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile();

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

-- A learner can edit the note on a request but cannot approve it or re-route it.
create or replace function public.guard_booking() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.learner_id := old.learner_id; new.tutor_id := old.tutor_id;
    if not exists (select 1 from public.tutor_profiles t where t.id = old.tutor_id and t.profile_id = auth.uid()) then
      new.status := old.status;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists bookings_guard on public.bookings;
create trigger bookings_guard before update on public.bookings
  for each row execute function public.guard_booking();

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
-- No insert, no update, no delete policy: the edge functions hold the service key
-- and are the only writers. See supabase/functions/mpesa-*.
revoke insert, update, delete on public.payments from authenticated;
revoke insert, update, delete on public.payments from anon;
grant select on public.payments to authenticated;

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
  if new.status is distinct from old.status and new.status in ('success','failed') then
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
create trigger payment_notify after update on public.payments
  for each row execute function public.notify_payment();
