/* ============================================================
   OPTIONAL — the commission and the tutor's own rate, on the server.

   Today both live in the browser (assets/js/core.js → S.commission, S.rates).
   That is fine for one device and wrong for two: an admin's change does not
   reach a tutor on another phone. This file is the server half.

   It is SAFE TO RUN NOW and changes nothing by itself: the app does not read
   these yet. Wire it when you want the numbers to be shared — read
   platform_settings.commission_pct at boot, and read/write
   tutor_profiles.rate_kes through pf_set_my_rate().

   Run it after migrations/20261119090500_lesson_settlement.sql.
   ============================================================ */

-- ---------- 1. the platform's cut: one row, one number ----------
create table if not exists public.platform_settings (
  id             boolean primary key default true check (id),
  commission_pct numeric(5,2) not null default 10 check (commission_pct between 5 and 35),
  updated_at     timestamptz not null default now(),
  updated_by     uuid references public.profiles(id)
);
insert into public.platform_settings (id) values (true) on conflict (id) do nothing;

alter table public.platform_settings enable row level security;

/* everyone may read the cut; nobody writes it directly — the function below is
   the only door, and it refuses a caller who is not an admin */
drop policy if exists "settings are public to read" on public.platform_settings;
create policy "settings are public to read" on public.platform_settings
  for select to anon, authenticated using (true);

revoke insert, update, delete on public.platform_settings from anon, authenticated;

create or replace function public.pf_set_commission(p_pct numeric)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare v numeric;
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin') then
    raise exception 'only an admin can change the commission' using errcode = '42501';
  end if;
  if p_pct is null then
    raise exception 'a percentage is required' using errcode = '22023';
  end if;
  update public.platform_settings
     set commission_pct = greatest(5, least(35, round(p_pct, 2))),
         updated_at = now(),
         updated_by = auth.uid()
   where id
  returning commission_pct into v;
  return v;
end $$;

revoke all on function public.pf_set_commission(numeric) from public;
grant execute on function public.pf_set_commission(numeric) to authenticated;

-- ---------- 2. the tutor's own rate ----------
/* the shipped check was 350–600, which was a pilot rule; a tutor who sets their
   own price needs the wider band the app already allows (KES 300–2,500) */
alter table public.tutor_profiles drop constraint if exists tutor_profiles_rate_kes_check;
alter table public.tutor_profiles
  add constraint tutor_profiles_rate_kes_check check (rate_kes between 300 and 2500);

create or replace function public.pf_set_my_rate(p_kes integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare v integer;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if p_kes is null then
    raise exception 'a rate is required' using errcode = '22023';
  end if;
  update public.tutor_profiles
     set rate_kes = greatest(300, least(2500, round(p_kes)))
   where profile_id = auth.uid()
  returning rate_kes into v;
  if v is null then
    raise exception 'you do not have a tutor profile' using errcode = '42501';
  end if;
  return v;
end $$;

revoke all on function public.pf_set_my_rate(integer) from public;
grant execute on function public.pf_set_my_rate(integer) to authenticated;

/* ---------- 3. a quick look ---------- */
-- select * from public.platform_settings;
-- select p.email, t.rate_kes from public.tutor_profiles t join public.profiles p on p.id = t.profile_id;
