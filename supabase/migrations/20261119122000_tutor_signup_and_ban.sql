-- ============================================================
-- 20261119122000 · tutors sign up for themselves, and a ban deletes
-- ------------------------------------------------------------
-- Why this file exists
--
-- Two product decisions, made together, and they change who may do what.
--
--   1. A tutor account is created by the person who teaches, not by an admin.
--      Sign-up now has two doors: "I am a learner" and "I teach". The second
--      one writes role = 'tutor' and, in the same transaction, the unverified
--      tutor_profiles row the directory reads — so a tutor who signs up is
--      visible to learners immediately (as "waiting on verification"), which is
--      exactly what was missing: a tutor could sign in and see nothing wrong,
--      and no learner could see them.
--
--   2. The console may no longer change anybody's role to tutor or student.
--      It can still make somebody an admin and take that away again, because
--      that is the one role the product needs a second pair of hands for. Every
--      other role is the account holder's own choice at sign-up.
--
--   3. "Ban" now means delete: the profile, their sessions, their messages and
--      their evidence go with it. The audit trail survives, because the trail
--      row is written by the admin who did it and records the name and email of
--      the account that was removed.
--
-- It also makes the safety onboarding a fact about the account instead of a
-- fact about the browser: `profiles.onboarded_at`. Before this, a tutor
-- signing in on a second device was asked to read the safety documents and sign
-- again, every time.
--
-- Safe to run more than once.
-- ============================================================

begin;

-- ---------- 1. sign-up: a learner, or a tutor ----------
alter table public.profiles add column if not exists onboarded_at timestamptz;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  want text := lower(coalesce(new.raw_user_meta_data->>'role', 'student'));
  /* the two doors. An admin can never be created by a browser — that has not
     changed and must not. */
  as_role public.app_role := case when want = 'tutor' then 'tutor'::public.app_role else 'student'::public.app_role end;
  subs text[];
begin
  subs := coalesce((
    select array_agg(left(trim(value), 40) order by value)
      from jsonb_array_elements_text(coalesce(new.raw_user_meta_data->'subjects', '[]'::jsonb)) as value
     where trim(value) <> ''
  ), '{}'::text[]);
  subs := subs[1:12];

  insert into public.profiles (id, name, email, role, county, stage)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data->>'name'), ''), split_part(new.email, '@', 1)),
    new.email,
    as_role,
    nullif(new.raw_user_meta_data->>'county', ''),
    /* a tutor has no KCSE stage; a learner keeps the one they chose */
    case when as_role = 'tutor' then null
         else coalesce(nullif(new.raw_user_meta_data->>'stage', ''), 'KCSE Form 3–4') end
  )
  on conflict (id) do nothing;

  /* the row the directory reads. It is unverified — the role is not a badge —
     but it exists, which is what makes a tutor findable on the day they join. */
  if as_role = 'tutor' then
    insert into public.tutor_profiles (profile_id, subjects, area, rate_kes)
    values (
      new.id,
      subs,
      nullif(new.raw_user_meta_data->>'county', ''),
      450
    )
    on conflict (profile_id) do nothing;
  end if;

  return new;
end $$;

-- ---------- 2. only admins change roles, and only the admin role ----------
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
  if p_role is null or p_role not in ('student', 'admin') then
    /* tutor is not a promotion the console can hand out: it is what a person
       chose when they signed up to teach */
    raise exception 'The console can only grant or remove administrator access. A tutor account is created by signing up as a tutor.'
      using errcode = '42501';
  end if;

  select role::text into was from public.profiles where id = p_profile for update;
  if was is null then
    raise exception 'No such account' using errcode = '22023';
  end if;
  if was = 'tutor' and p_role = 'student' then
    raise exception 'A tutor account stays a tutor account. Remove the tutor record instead if they must not be listed.'
      using errcode = '23514';
  end if;
  if was = p_role then
    return p_role;
  end if;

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

  insert into public.events (profile_id, name, props)
  values (me, 'role_change', jsonb_build_object('profile', p_profile, 'from', was, 'to', p_role));

  return p_role;
end $$;

revoke all on function public.pf_set_role(uuid, text) from public;
grant execute on function public.pf_set_role(uuid, text) to authenticated;

-- ---------- 3. a ban is a deletion ----------
/* Deleting the auth user is the only way to be sure the door is shut: a profile
   row can be re-created by a trigger, and a suspended person can still call the
   API. This removes the account and everything that hangs off it — sessions,
   messages, reports, tutor record — in one transaction, and leaves the audit
   trail behind with the name and email, because that row belongs to the admin. */
create or replace function public.pf_ban_user(p_profile uuid, p_reason text default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  me     uuid := auth.uid();
  who    record;
  admins integer;
begin
  if me is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if not public.is_admin() then
    raise exception 'Only an admin can delete an account' using errcode = '42501';
  end if;
  if p_profile is null then
    raise exception 'Which account?' using errcode = '22023';
  end if;
  if p_profile = me then
    raise exception 'You cannot delete your own account' using errcode = '42501';
  end if;

  select id, name, email, role into who from public.profiles where id = p_profile;
  if who.id is null then
    raise exception 'No such account' using errcode = '22023';
  end if;

  if who.role = 'admin' then
    select count(*) into admins from public.profiles
     where role = 'admin' and not coalesce(suspended, false);
    if admins <= 1 then
      raise exception 'That is the last admin — promote somebody else first' using errcode = '23514';
    end if;
  end if;

  /* the record of the decision, written before the row it is about disappears */
  insert into public.events (profile_id, name, props)
  values (
    me,
    'account_deleted',
    jsonb_build_object(
      'profile', p_profile,
      'name', who.name,
      'email', who.email,
      'role', who.role::text,
      'reason', coalesce(nullif(trim(p_reason), ''), 'no reason given')
    )
  );

  delete from auth.users where id = p_profile;

  return 'deleted';
end $$;

revoke all on function public.pf_ban_user(uuid, text) from public;
grant execute on function public.pf_ban_user(uuid, text) to authenticated;

-- ---------- 4. the safety onboarding belongs to the account ----------
create or replace function public.pf_onboarded()
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  update public.profiles
     set onboarded_at = coalesce(onboarded_at, now())
   where id = auth.uid()
  returning onboarded_at into at;
  return at;
end $$;

revoke all on function public.pf_onboarded() from public;
grant execute on function public.pf_onboarded() to authenticated;

commit;

-- ---------- checking it worked ----------
-- A tutor who signs up now appears in the directory straight away (unverified):
--   select name, subjects, rate_kes, verified from public.tutor_directory
--    order by created_at desc limit 5;
--
-- Nobody's role can be changed to tutor from the console:
--   select public.pf_set_role('<some-uuid>', 'tutor');   -- must refuse
--
-- Who has finished the safety onboarding:
--   select name, onboarded_at from public.profiles order by created_at desc;
