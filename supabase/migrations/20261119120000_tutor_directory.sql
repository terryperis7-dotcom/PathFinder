-- Tutor directory: the columns the app reads, verified tutors only, signed-in only.
-- Drop first: earlier files define this view with a different column order,
-- which "create or replace view" cannot change.
begin;

drop view if exists public.tutor_directory;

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

revoke all on public.tutor_directory from public, anon, authenticated;
grant select on public.tutor_directory to authenticated;

commit;

notify pgrst, 'reload schema';