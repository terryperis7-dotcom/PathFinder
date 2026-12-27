create or replace function public.is_owner() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and lower(p.email) = 'terryperis7@gmail.com' and p.role = 'admin');
$$;

create or replace function public.guard_profile() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if lower(old.email) = 'terryperis7@gmail.com' then
    new.role := old.role; new.suspended := old.suspended; new.email := old.email;
  end if;
  if not public.is_admin() then
    new.role := old.role; new.email := old.email; new.demo := old.demo; new.suspended := old.suspended;
  elsif not public.is_owner() then
    new.email := old.email;
    if old.role = 'admin' or new.role = 'admin' then new.role := old.role; end if;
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
  if (was = 'admin' or p_role = 'admin') and not public.is_owner() then
    raise exception 'Only the owner can grant or remove administrator access' using errcode = '42501';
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
  if who.role = 'admin' and not public.is_owner() then
    raise exception 'Only the owner can delete an administrator' using errcode = '42501';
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

drop policy if exists "message read" on public.messages;
create policy "message read" on public.messages for select using (
  public.is_admin()
  or (booking_id in (select id from public.bookings b
        where b.learner_id = auth.uid()
           or b.tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid()))
      and (not blocked or sender_id = auth.uid())));

create or replace view public.v_self_serve_roles as
select 'sign-up never grants admin'::text as what,
       (position('''admin''' in pg_get_functiondef('public.handle_new_user()'::regprocedure)) = 0) as ok;

revoke all on public.v_self_serve_roles from public;
grant select on public.v_self_serve_roles to authenticated;

notify pgrst, 'reload schema';
