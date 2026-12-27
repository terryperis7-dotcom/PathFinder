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
--     tutor_id, profile_id, name, county, area, subjects, mode, rate_kes, bio,
--     the four verification checks, verified_at, slots, created_at
--
--   * No email. No school. No stage. No suspension reason. No id of the person
--     who verified them. Nothing that is not needed to choose a tutor.
--   * `where suspended = false` — a suspended tutor disappears from the public
--     directory the moment an admin suspends them.
--   * `and not p.demo` — demonstration accounts never appear in a real
--     directory. The console still sees them, because the console reads the
--     tables directly and it is the console's job to test with them.
--   * reopening a profile is fine: a tutor who is switched back on comes back.
--
-- A view runs with its owner's rights, which is what lets it read the private
-- names. That is deliberate: the columns above ARE the public face of a tutor,
-- and everything else on profiles stays behind row level security. Read it, do
-- not widen it.
--
-- Safe to run more than once.
-- ============================================================

begin;

create or replace view public.tutor_directory
with (security_invoker = false) as
select
  t.id                                   as tutor_id,
  t.profile_id,
  p.name,
  p.county,
  coalesce(t.area, p.county)             as area,
  t.subjects,
  t.mode,
  t.rate_kes,
  t.bio,
  t.check_tsc,
  t.check_id,
  t.check_conduct,
  t.check_safe,
  (t.check_tsc and t.check_id and t.check_conduct and t.check_safe) as verified,
  t.verified_at,
  coalesce((
    select array_agg(a.day || '|' || a.band order by a.day, a.band)
      from public.availability a
     where a.tutor_id = t.id and a.open
  ), '{}'::text[])                       as slots,
  t.created_at
from public.tutor_profiles t
join public.profiles p on p.id = t.profile_id
where t.suspended = false
  and p.suspended = false
  and not p.demo;

comment on view public.tutor_directory is
  'The public face of a tutor: name, county, subjects, rate, the four checks. Read-only, no email, demo rows excluded.';

revoke all on public.tutor_directory from public;
grant select on public.tutor_directory to anon, authenticated;

commit;

-- ---------- checking it worked ----------
-- How many real tutors a learner can see right now:
--   select count(*) from public.tutor_directory;
--
-- Who they are (this is exactly what the directory page shows):
--   select name, county, subjects, rate_kes, verified from public.tutor_directory;
--
-- A tutor who is missing has one of four reasons — read them in order:
--   select p.name, p.role, p.suspended, p.demo, (t.id is not null) as has_tutor_row
--     from public.profiles p left join public.tutor_profiles t on t.profile_id = p.id
--    where p.email = 'the-tutor@example.com';
--   role must be 'tutor', demo must be false, suspended false, and the
--   tutor_profiles row is what the admin's "Make tutor" button creates.
