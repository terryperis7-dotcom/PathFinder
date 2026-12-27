-- ============================================================
-- 20261119120000 · the public tutor directory
-- ------------------------------------------------------------
-- Why this file exists
--
-- A tutor could be created and still be invisible. profiles is private — a
-- learner may read their own row and nothing else — so the directory had no way
-- to read a tutor's *name*, and the app quietly fell back to its sample list.
-- Two tutors signed up, an admin granted the role, and the learner side showed
-- nobody. That is the bug this file fixes.
--
-- What it creates
--
--   public.tutor_directory — one row per tutor a learner may see:
--     id, name, subjects, area, mode, rate_kes, bio, slots, tutor_id,
--     profile_id, county, the four checks, verified, verified_at, created_at
--
--   * No email. No school. No stage. No suspension reason. Nothing that is not
--     needed to choose a tutor.
--   * **Verified tutors only** (v39). A row appears when all four checks are
--     recorded and `verified_at` is stamped. A tutor who has signed up but not
--     been checked is not in the public directory; the console's Verification
--     tab is where they wait.
--   * `where suspended = false` — a suspended tutor disappears from the public
--     directory the moment an admin suspends them.
--   * `and not p.demo` — demonstration accounts never appear in a real
--     directory.
--   * `slots` is jsonb — a list of `{day, band}` objects, not the `day|band`
--     strings of the first version of this view. The client reads both, so an
--     older database and this one paint the same grid.
--
-- A view runs with its owner's rights, which is what lets it read the private
-- names. That is deliberate: the columns above ARE the public face of a tutor,
-- and everything else on profiles stays behind row level security. Read it, do
-- not widen it.
--
-- The view is DROPPED and re-created rather than replaced: the column list and
-- the type of `slots` changed, and `create or replace view` cannot do either.
-- Dropping it touches no table and no row. `cascade` is there because
-- `public.v_tutor_listing` (20261227140000) reads this view; that file is
-- re-created by its own migration a moment later, and a view with no rows of its
-- own is the only thing the cascade can reach.
--
-- Safe to run more than once.
-- ============================================================

begin;

drop view if exists public.tutor_directory cascade;

create view public.tutor_directory
with (security_invoker = false) as
select t.id, p.name, t.subjects,
  coalesce(t.area, p.county) as area,
  t.mode, t.rate_kes, t.bio,
  coalesce((select jsonb_agg(jsonb_build_object('day', a.day, 'band', a.band))
              from public.availability a where a.tutor_id = t.id and a.open), '[]'::jsonb) as slots,
  t.id as tutor_id, t.profile_id, p.county,
  t.check_tsc, t.check_id, t.check_conduct, t.check_safe,
  (t.check_tsc and t.check_id and t.check_conduct and t.check_safe) as verified,
  t.verified_at, t.created_at
from public.tutor_profiles t
join public.profiles p on p.id = t.profile_id
where t.suspended = false and not p.suspended and not p.demo
  and t.check_tsc and t.check_id and t.check_conduct and t.check_safe
  and t.verified_at is not null;

comment on view public.tutor_directory is
  'Verified tutors only. No email, demo rows excluded.';

revoke all on public.tutor_directory from public, anon, authenticated;
grant select on public.tutor_directory to authenticated;

commit;

-- ---------- checking it worked ----------
-- How many real tutors a learner can see right now:
--   select count(*) from public.tutor_directory;
--
-- Who they are (this is exactly what the directory page shows):
--   select name, county, subjects, rate_kes, verified from public.tutor_directory;
--
-- A tutor who is missing has one of five reasons — read them in order:
--   select p.name, p.role, p.suspended, p.demo, (t.id is not null) as has_tutor_row,
--          t.check_tsc and t.check_id and t.check_conduct and t.check_safe as checked,
--          t.verified_at
--     from public.profiles p left join public.tutor_profiles t on t.profile_id = p.id
--    where p.email = 'the-tutor@example.com';
--   role must be 'tutor', demo must be false, suspended false, the tutor_profiles
--   row must exist (signing up as a tutor creates it), and all four checks plus
--   verified_at must be recorded — that is the console's Verification tab.
