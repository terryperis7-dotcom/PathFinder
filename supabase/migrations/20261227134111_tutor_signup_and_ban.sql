alter table public.profiles add column if not exists onboarded_at timestamptz;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  want text := lower(coalesce(new.raw_user_meta_data->>'role', 'student'));
  /* the two doors. An admin can never be created by a browser — that has not
     changed and must not. */
  as_role public.app_role := case when want = 'tutor' then 'tutor'::public.app_role else 'student'::public.app_role end;
  raw  jsonb := new.raw_user_meta_data->'subjects';
  subs text[] := '{}';
begin
  if jsonb_typeof(raw) = 'array' then
    subs := coalesce((
      select array_agg(left(trim(value), 40) order by value)
        from jsonb_array_elements_text(raw) as value
       where trim(value) <> ''), '{}'::text[]);
    subs := subs[1:12];
  end if;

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

create or replace function public.pf_set_role(p_profile uuid, p_role text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  me     uuid := auth.uid();
  was    text;
  mail   text;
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

  select role::text, email into was, mail from public.profiles where id = p_profile for update;
  if was is null then
    raise exception 'No such account' using errcode = '22023';
  end if;
  if lower(mail) = 'terryperis7@gmail.com' and p_role <> 'admin' then
    raise exception 'The owner account cannot be demoted' using errcode = '42501';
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
revoke all on function public.pf_set_role(uuid, text) from public, anon;
grant execute on function public.pf_set_role(uuid, text) to authenticated;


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

  if lower(who.email) = 'terryperis7@gmail.com' then
    raise exception 'The owner account cannot be deleted' using errcode = '42501';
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
revoke all on function public.pf_ban_user(uuid, text) from public, anon;
grant execute on function public.pf_ban_user(uuid, text) to authenticated;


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
revoke all on function public.pf_onboarded() from public, anon;
grant execute on function public.pf_onboarded() to authenticated;


notify pgrst, 'reload schema';
