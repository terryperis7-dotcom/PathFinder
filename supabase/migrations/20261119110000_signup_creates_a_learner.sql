-- ============================================================
-- 20261119110000 · sign-up creates a learner, and only a learner
-- ------------------------------------------------------------
-- Why this file exists
--
-- The sign-up page used to offer three cards — Student, Tutor, Admin — and pass
-- the choice through to auth.users' raw_user_meta_data. handle_new_user() then
-- trusted it. Two consequences, both bad:
--
--   * a learner could put themselves in the tutor directory by picking a card;
--   * anyone who could reach /signup.html could make themselves an
--     administrator of a platform that holds learner records.
--
-- The client no longer offers the choice. This file makes the database say the
-- same thing, because the browser is not the place to enforce a role: a person
-- can post whatever metadata they like to the auth endpoint.
--
-- What changes
--
--   * handle_new_user() inserts 'student' and ignores the metadata entirely.
--   * pf_set_role() was already admin-only and already accepts 'tutor'; it is
--     re-created here so that a database that predates it gets it too, and so
--     that the one path that can grant the tutor role is in this file as well.
--   * v_self_serve_roles is created so verify.sql can report on it.
--
-- What does not change: no table is dropped, no row is touched, no existing
-- tutor or admin loses their role. Only new accounts are affected.
--
-- Safe to run more than once.
-- ============================================================

begin;

-- ---------- 1 · new accounts are learners ----------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name, email, role, county, stage)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data->>'name'), ''), split_part(new.email, '@', 1)),
    new.email,
    /* the role a browser asks for is ignored here, on purpose. Tutor and admin
       are granted by an admin, after review, never by the person signing up. */
    'student'::public.app_role,
    nullif(new.raw_user_meta_data->>'county', ''),
    coalesce(nullif(new.raw_user_meta_data->>'stage', ''), 'KCSE Form 3–4')
  )
  /* a retried webhook must not fail the insert */
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- 2 · the one door to a role: an admin ----------
create or replace function public.pf_set_role(p_profile uuid, p_role text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  me     uuid := auth.uid();
  was    text;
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
  if p_role is null or p_role not in ('student', 'tutor', 'admin') then
    raise exception 'Unknown role: %', coalesce(p_role, 'null') using errcode = '22023';
  end if;

  select role::text into was from public.profiles where id = p_profile for update;
  if was is null then
    raise exception 'No such account' using errcode = '22023';
  end if;
  if was = p_role then
    return p_role;
  end if;

  /* the last admin who can still sign in cannot be demoted out of existence:
     a suspended admin does not count as cover */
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

  /* the role alone is not a listing: give them the row the directory reads, so
     "Make tutor" produces an unverified profile the reviewer can fill in. The
     four checks stay false — the role is not the badge. */
  if p_role = 'tutor' then
    insert into public.tutor_profiles (profile_id, rate_kes)
    values (p_profile, 450)
    on conflict (profile_id) do nothing;
  end if;


  /* the trail: who changed what, and from what. profile_id is the admin who did
     it; the account that changed is in the props. */
  insert into public.events (profile_id, name, props)
  values (
    me,
    'role_change',
    jsonb_build_object('profile', p_profile, 'from', was, 'to', p_role)
  );

  return p_role;
end $$;

revoke all on function public.pf_set_role(uuid, text) from public;
grant execute on function public.pf_set_role(uuid, text) to authenticated;

-- ---------- 3 · something for verify.sql to read ----------
create or replace view public.v_self_serve_roles as
select 'handle_new_user forces student'::text as what,
       (position('''student''' in pg_get_functiondef('public.handle_new_user()'::regprocedure)) > 0
        and position('raw_user_meta_data->>''role''' in pg_get_functiondef('public.handle_new_user()'::regprocedure)) = 0) as ok;

revoke all on public.v_self_serve_roles from public;
grant select on public.v_self_serve_roles to authenticated;

commit;

-- ---------- checking it worked ----------
-- 1. This should report ok = true:
--      select * from public.v_self_serve_roles;
--
-- 2. Create a throwaway account through the app's sign-up with ?role=admin in the
--    URL, then read the role back — it must be student:
--      select email, role from public.profiles order by created_at desc limit 3;
--
-- 3. The tutor role is granted like this, as a signed-in admin:
--      select public.pf_set_role('<profile-uuid>'::uuid, 'tutor');
