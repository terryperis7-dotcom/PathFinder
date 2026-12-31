-- ============================================================
-- 20261119121500 · the session board and the lesson chat, readable
-- ------------------------------------------------------------
-- Why this file exists
--
-- The client could write a booking and could not read one back. `bookings` and
-- `messages` were one-way: a learner pressed "Request session", a row landed in
-- `bookings`, and from then on both sides read their own localStorage. Two real
-- accounts on two devices never saw each other's session, and the tutor's Accept
-- button moved a number on the tutor's own phone.
--
-- The reason nothing read those tables is the reason the tutor directory had no
-- names: `profiles` is private, so a booking row carries two ids and no names,
-- and the two people in a session cannot look each other up.
--
-- What it creates
--
--   public.session_board      one row per session, with both names on it.
--   public.session_messages   the chat for a booking, with the sender's name.
--
-- Both are filtered to the two participants (and an admin) inside the view, so a
-- security-definer view cannot become a way to read somebody else's sessions.
-- Blocked messages are excluded: the moderation record stays in the table for
-- the safety team and never reaches the other side.
--
-- Safe to run more than once.
-- ============================================================

begin;

-- A newer schema gives this view more columns (the faces), and Postgres will not
-- take columns away from a view in place. Dropping it first keeps this file safe
-- to run on any version; 20261230100002_profile_avatars.sql puts the faces back.
drop view if exists public.session_board;
create or replace view public.session_board
with (security_invoker = false) as
select
  b.id,
  b.learner_id,
  b.tutor_id,
  t.profile_id                       as tutor_profile_id,
  b.subject,
  b.slot_day,
  b.slot_time,
  b.mode,
  b.note,
  b.status,
  b.minutes,
  b.extra_minutes,
  b.started_at,
  b.ended_at,
  b.created_at,
  b.fee_kes,
  b.paid_at,
  lp.name                            as learner_name,
  tp.name                            as tutor_name
from public.bookings b
join public.profiles lp       on lp.id = b.learner_id
join public.tutor_profiles t  on t.id  = b.tutor_id
join public.profiles tp       on tp.id = t.profile_id
where b.learner_id = auth.uid()
   or t.profile_id = auth.uid()
   or public.is_admin();

comment on view public.session_board is
  'The sessions one person is in, with both names on them. Read-only; participants and admins only.';

revoke all on public.session_board from public;
grant select on public.session_board to authenticated;

drop view if exists public.session_messages;
create or replace view public.session_messages
with (security_invoker = false) as
select
  m.id,
  m.booking_id,
  m.sender_id,
  p.name                             as sender_name,
  (b.learner_id = m.sender_id)       as from_learner,
  m.body,
  m.created_at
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

comment on view public.session_messages is
  'The chat on one booking, with the sender''s name. Blocked messages never appear here.';

revoke all on public.session_messages from public;
grant select on public.session_messages to authenticated;

commit;

-- ---------- checking it worked ----------
-- As a learner, the sessions they are in (both names should be filled in):
--   select id, subject, status, tutor_name, learner_name from public.session_board;
--
-- The chat on one of them:
--   select sender_name, body, created_at from public.session_messages
--    where booking_id = 1 order by created_at;
--
-- As somebody else, both answer zero rows — the filter is inside the view.
