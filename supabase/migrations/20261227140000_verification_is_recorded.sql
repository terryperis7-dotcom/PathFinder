-- ============================================================
-- 20261227140000 · the fourth check is what verifies a tutor
-- ------------------------------------------------------------
-- Why this file exists
--
-- `tutor_directory` shows **verified tutors only** (the view in schema.sql /
-- 20261119120000_tutor_directory.sql requires all four checks to be true *and*
-- `t.verified_at is not null`). Nothing in the project ever wrote `verified_at`:
-- not the console, not a trigger, not a function. A tutor could sign up, be
-- listed nowhere, be checked by an admin, and still be listed nowhere — the
-- directory would be empty for ever and the only way out was a hand-written
-- UPDATE in the SQL editor.
--
-- This file makes the rule satisfiable and automatic:
--
--   * all four checks true  → `verified_at` is stamped (once; the first date is
--     kept), `verified_by` records the admin who made it so;
--   * any check revoked, or the tutor suspended → `verified_at` is cleared, so
--     the row leaves the public directory in the same statement that stopped it
--     being true.
--
-- It also gives the console one guarded door per check — `pf_record_check()` —
-- so recording a check is a named act with a trail, rather than a bare PATCH by
-- a browser that happens to hold an admin token. Only an admin may call it.
--
-- Nothing here decides *who* is a tutor or what a check means; it only makes the
-- directory agree with the checks the console records.
--
-- Safe to run more than once.
-- ============================================================

begin;

/* ---------- 0. the columns this file writes ----------
   A database built from schema.sql already has both. One built from the older
   migrations may not have `verified_by` — and a silent "record new has no field"
   error is a bad way to find that out. Adding them is a no-op when they exist. */
alter table public.tutor_profiles add column if not exists verified_at timestamptz;
alter table public.tutor_profiles add column if not exists verified_by uuid references public.profiles(id);

-- ---------- 1. the stamp follows the checks ----------
create or replace function public.stamp_tutor_verification() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  all_in boolean;
begin
  all_in := coalesce(new.check_tsc, false)
        and coalesce(new.check_id, false)
        and coalesce(new.check_conduct, false)
        and coalesce(new.check_safe, false)
        and not coalesce(new.suspended, false);

  if all_in then
    /* the first date is kept: revoking and re-recording a check must not make a
       tutor look newer than they are */
    if new.verified_at is null then
      new.verified_at := now();
      new.verified_by := auth.uid();
    end if;
  else
    new.verified_at := null;
    new.verified_by := null;
  end if;
  return new;
end $$;

/* BEFORE triggers run in name order: `tutor_profiles_guard` (the column lock for
   tutors writing about themselves) sorts before this one, so the guard decides
   what may be written and this decides what the checks imply. */
drop trigger if exists tutor_profiles_stamp on public.tutor_profiles;
create trigger tutor_profiles_stamp before insert or update on public.tutor_profiles
  for each row execute function public.stamp_tutor_verification();

-- anything already at four-of-four without a date gets one, so an existing
-- database is consistent the moment this file runs
update public.tutor_profiles
   set verified_at = coalesce(verified_at, now())
 where verified_at is null
   and check_tsc and check_id and check_conduct and check_safe
   and not coalesce(suspended, false);

-- ---------- 2. one door per check ----------
create or replace function public.pf_record_check(p_tutor uuid, p_check text, p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me   uuid := auth.uid();
  t    public.tutor_profiles;
  name text;
begin
  if me is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if not public.is_admin() then
    raise exception 'Only an admin can record a verification check' using errcode = '42501';
  end if;
  if p_check not in ('tsc', 'id', 'conduct', 'safe') then
    raise exception 'Unknown check: %', p_check using errcode = '22023';
  end if;

  select * into t from public.tutor_profiles where id = p_tutor for update;
  if t.id is null then
    raise exception 'No such tutor record' using errcode = '22023';
  end if;

  update public.tutor_profiles
     set check_tsc     = case when p_check = 'tsc'     then coalesce(p_on, false) else check_tsc     end,
         check_id      = case when p_check = 'id'      then coalesce(p_on, false) else check_id      end,
         check_conduct = case when p_check = 'conduct' then coalesce(p_on, false) else check_conduct end,
         check_safe    = case when p_check = 'safe'    then coalesce(p_on, false) else check_safe    end
   where id = p_tutor
  returning * into t;

  select p.name into name from public.profiles p where p.id = t.profile_id;

  insert into public.events (profile_id, name, props)
  values (
    me,
    case when coalesce(p_on, false) then 'check_recorded' else 'check_revoked' end,
    jsonb_build_object(
      'tutor', t.id,
      'profile', t.profile_id,
      'who', name,
      'check', p_check,
      'verified', t.verified_at is not null
    )
  );

  if t.verified_at is not null then
    insert into public.events (profile_id, name, props)
    values (me, 'tutor_verified', jsonb_build_object('tutor', t.id, 'profile', t.profile_id, 'who', name));
  end if;

  return jsonb_build_object(
    'tutor', t.id,
    'checks', jsonb_build_object(
      'tsc', t.check_tsc, 'id', t.check_id, 'conduct', t.check_conduct, 'safe', t.check_safe
    ),
    'verified_at', t.verified_at,
    'listed', t.verified_at is not null
  );
end $$;
revoke all on function public.pf_record_check(uuid, text, boolean) from public, anon;
grant execute on function public.pf_record_check(uuid, text, boolean) to authenticated;

-- ---------- 3. what is true right now ----------
create or replace view public.v_tutor_listing as
select p.name,
       p.role::text                    as role,
       (t.id is not null)              as has_tutor_row,
       t.check_tsc, t.check_id, t.check_conduct, t.check_safe,
       (coalesce(t.check_tsc, false) and coalesce(t.check_id, false)
        and coalesce(t.check_conduct, false) and coalesce(t.check_safe, false)) as four_of_four,
       t.verified_at,
       exists (select 1 from public.tutor_directory d where d.profile_id = p.id) as in_public_directory,
       case
         when p.role <> 'tutor' then 'not a tutor account'
         when p.demo then 'a demonstration account'
         when p.suspended then 'the profile is suspended'
         when coalesce(t.suspended, false) then 'the tutor record is suspended'
         when t.id is null then 'no tutor record yet'
         when not (coalesce(t.check_tsc, false) and coalesce(t.check_id, false)
                   and coalesce(t.check_conduct, false) and coalesce(t.check_safe, false))
              then 'waiting on a check the console records'
         when t.verified_at is null then 'four checks, no stamp — run this migration'
         else 'listed'
       end                             as why
from public.profiles p
left join public.tutor_profiles t on t.profile_id = p.id;

revoke all on public.v_tutor_listing from public, anon;
grant select on public.v_tutor_listing to authenticated;

commit;

/* a new column and a new view: let PostgREST see them without a restart */
notify pgrst, 'reload schema';

-- ---------- checking it worked ----------
-- Every account that teaches, and whether a learner can find them:
--   select name, role, four_of_four, verified_at, in_public_directory, why
--     from public.v_tutor_listing where role = 'tutor' order by name;
--
-- A learner's own view (what the directory page reads):
--   select name, county, subjects, rate_kes from public.tutor_directory;
