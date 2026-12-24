/* ============================================================
   ONE ADMIN CAN MAKE ANOTHER

   Until now a role was written once, at registration, and only a person with
   the SQL editor could ever change it. That works for one founder and not for
   a team: the second admin, the one who covers the holidays, has to exist.

   The power is bounded in the database, not only in the console:

     · only an admin may call it          (is_admin(), not a browser claim)
     · never your own account             (no self-promotion, no self-lockout)
     · never the last admin               (the console can always be entered)
     · every change is written to events  (who, what, when — `role_change`)

   The browser cannot do this by patching profiles: `profiles` is updated
   through this function (security definer), so the three guards above cannot
   be skipped by a crafted request.
   ============================================================ */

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
  values (
    me,
    'role_change',
    jsonb_build_object('profile', p_profile, 'from', was, 'to', p_role)
  );

  return p_role;
end $$;

revoke all on function public.pf_set_role(uuid, text) from public;
grant execute on function public.pf_set_role(uuid, text) to authenticated;

/* ---------- who runs the console right now ---------- */
-- select p.name, p.email, p.role from public.profiles p where p.role = 'admin' order by p.created_at;
--
-- the trail of changes:
-- select e.created_at, e.props->>'from' as was, e.props->>'to' as now, p.name as by_admin
--   from public.events e left join public.profiles p on p.id = e.profile_id
--  where e.name = 'role_change' order by e.created_at desc;
