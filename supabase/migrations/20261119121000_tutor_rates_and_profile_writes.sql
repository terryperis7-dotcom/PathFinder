-- ============================================================
-- 20261119121000 · tutor rates a tutor can actually charge
-- ------------------------------------------------------------
-- Why this file exists
--
-- tutor_profiles.rate_kes was created with `check (rate_kes between 350 and 600)`,
-- but the app has always let a tutor set 300–2500 (PF_RATE_MIN / PF_RATE_MAX in
-- core.js, and the number inputs on "My profile" and the workspace rate card use
-- the same bounds). So a tutor who typed 800 pressed Save, the row update was
-- refused by the database, and the page said "Saved". Their subjects, bio and
-- price never reached a learner — which reads exactly like "a tutor is not being
-- saved".
--
-- What it does
--
--   * widens the constraint to the range the interface offers: 300–2500
--   * drops the old constraint by name, whatever it was called, then adds one
--     with a fixed name so this file is safe to run more than once
--
-- Nothing else changes: the four checks, verified_at and suspension stay under
-- guard_tutor_profile(), so widening the price range does not widen a badge.
--
-- Checking it worked:
--   select conname, pg_get_constraintdef(oid)
--     from pg_constraint
--    where conrelid = 'public.tutor_profiles'::regclass and contype = 'c';
-- ============================================================

begin;

do $$
declare
  c record;
begin
  for c in
    select conname
      from pg_constraint
     where conrelid = 'public.tutor_profiles'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%rate_kes%'
  loop
    execute format('alter table public.tutor_profiles drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.tutor_profiles
  add constraint tutor_profiles_rate_kes_check check (rate_kes between 300 and 2500);

comment on column public.tutor_profiles.rate_kes is
  'Hourly rate in KES, 300–2500 — the same bounds the tutor interface offers.';

commit;
