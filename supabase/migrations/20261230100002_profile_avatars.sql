-- ============================================================
-- 20261230100002 · a profile picture that survives a new phone
-- ------------------------------------------------------------
-- Why this file exists
--
-- The avatar picker was complete and honest and wrong in one way: it wrote
-- `{kind:"upload", data:"data:image/jpeg;base64,…"}` into this browser's
-- `pf-prof-v1` key and nowhere else. Sign in on a second phone and the picture
-- was gone — the initials came back. A tutor's photograph was worse: learners
-- were told "your photo is on your card" while the directory, which reads
-- Postgres, had no column to put it in.
--
-- The fix is one nullable text column and three views. `profiles.avatar_url`
-- holds the same data URL the picker already makes (160 px, JPEG, ~12 KB), so
-- nothing about the client's shape has to change;
--
--   * `tutor_directory` (what a learner reads) gains the tutor's picture,
--   * `session_board` (the two people in a session) gains both pictures, so a
--     session row carries a face without opening `profiles`,
--   * `session_messages` gains the sender's picture, so a thread does too.
--
-- Two rules on the column, both enforced in the database rather than by
-- trusting the browser:
--
--   * only an image data URL or an https URL may be stored — a `javascript:`
--     or `data:text/html` picture would be a script with a face on it;
--   * the size is capped (200,000 chars, ~150 KB base64) so a row cannot be
--     used as a file host.
--
-- Safe to run more than once.
-- ============================================================

begin;

/* ---------- 1. the column ---------- */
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

comment on column public.profiles.avatar_url is
  'A 160px picture as an image data URL or an https URL. Null means "use the initials or the illustrated face".';

/* ---------- 2. keep the timestamp honest ----------
   The column is written by the owner (RLS "profile self write" already allows
   it); the timestamp is not something a browser should have to remember. */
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

/* ---------- 3. the directory carries the face ----------
   Same view as 20261119120000_tutor_directory.sql with one column added. The
   security_invoker = false and the verified-only WHERE clause are unchanged:
   this file does not widen who may be listed. */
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

revoke all on public.tutor_directory from public, anon, authenticated;
grant select on public.tutor_directory to authenticated;

/* ---------- 4. a session row carries both faces ---------- */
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
  tp.avatar_url                      as tutor_avatar
from public.bookings b
join public.profiles lp       on lp.id = b.learner_id
join public.tutor_profiles t  on t.id  = b.tutor_id
join public.profiles tp       on tp.id = t.profile_id
where b.learner_id = auth.uid()
   or t.profile_id = auth.uid()
   or public.is_admin();

revoke all on public.session_board from public;
grant select on public.session_board to authenticated;

/* ---------- 5. and so does each message's sender ---------- */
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

commit;
