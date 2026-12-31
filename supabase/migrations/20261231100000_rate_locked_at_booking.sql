-- The rate is locked when a session is requested.
--
-- A tutor could not type a fee into a session — the database always refused that —
-- but the price of a finished lesson was read from the rate the tutor publishes
-- *today*. Raising it a minute before pressing End raised the price of a lesson
-- the learner had already agreed to, and paid for.
--
-- From here on a booking carries the rate it was made at. The database stamps it
-- from the tutor's card when the request arrives, nobody can change it afterwards,
-- and everything that prices a lesson reads it: the lifecycle trigger, the lesson
-- room, the settlement and the M-Pesa function.
--
-- Safe to run twice. No row is deleted and no settled fee changes.

begin;

alter table public.bookings add column if not exists rate_kes integer;

/* the price a session was booked at. The learner agreed to the rate on the tutor's
   card that day; a rate published later belongs to the next booking. */
create or replace function public.pf_booking_rate(p_rate integer, p_tutor uuid) returns integer
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(p_rate, 0), (select t.rate_kes from public.tutor_profiles t where t.id = p_tutor), 0)
$$;
revoke all on function public.pf_booking_rate(integer, uuid) from public;
grant execute on function public.pf_booking_rate(integer, uuid) to authenticated;

create or replace function public.guard_booking() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.learner_id    := old.learner_id;
    new.tutor_id      := old.tutor_id;
    new.created_at    := old.created_at;
    new.fee_kes       := old.fee_kes;
    new.rate_kes      := old.rate_kes;
    new.paid_at       := old.paid_at;
    new.completed_at  := old.completed_at;
    new.cancelled_at  := old.cancelled_at;
    /* Phase 1 (S4): the fee is computed from these five, so a page may not touch
       them. Only a server function passes — pf.system (the payment path) or
       pf.quiet (the lesson room: start, extend, finish). */
    if coalesce(current_setting('pf.system', true), '') <> '1'
       and coalesce(current_setting('pf.quiet', true), '') <> '1'
       and coalesce(current_setting('pf.clock', true), '') <> '1' then
      new.minutes       := old.minutes;
      new.extra_minutes := old.extra_minutes;
      new.started_at    := old.started_at;
      new.ended_at      := old.ended_at;
      new.fee_kes       := old.fee_kes;
    end if;
    /* the subject is what the tutor agreed to teach */
    new.subject := old.subject;
    /* Phase 1 (S4b): the refund case and the signature belong to the server, even
       for the person they belong to. `pf.case` is transaction-local and a browser
       cannot set it. */
    if coalesce(current_setting('pf.case', true), '') <> '1' then
      new.refund_reason     := old.refund_reason;
      new.refund_asked_at   := old.refund_asked_at;
      new.refund_due_at     := old.refund_due_at;
      new.refund_decision   := old.refund_decision;
      new.refund_note       := old.refund_note;
      new.refund_decided_at := old.refund_decided_at;
      new.refunded_at       := old.refunded_at;
      new.signed_at         := old.signed_at;
    end if;
  end if;
  return new;
end $$;

create or replace function public.bookings_lifecycle()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  role_now text := public.pf_actor_role();
  allowed  text;
  who      text;
  to_id    uuid;
  tell     boolean := false;
  rate     integer;
begin
  if tg_op = 'INSERT' then
    /* Phase 1 (S3): a page creates a request and nothing else — no status it
       chose, no paid_at, no fee, no clock. An admin row keeps its own shape. */
    if auth.uid() is not null and not public.is_admin() then
      new.status        := 'Requested';
      new.minutes       := coalesce(new.minutes, 60);
      new.extra_minutes := 0;
      new.started_at    := null;
      new.ended_at      := null;
      new.paid_at       := null;
      new.completed_at  := null;
      new.cancelled_at  := null;
      new.fee_kes       := null;
    else
      new.status        := coalesce(new.status, 'Requested');
      new.extra_minutes := coalesce(new.extra_minutes, 0);
    end if;
    /* the rate is taken from the tutor's card now, whatever the page sent, and it
       stays: raising it tomorrow prices the next booking, never this one */
    if auth.uid() is not null and not public.is_admin() then new.rate_kes := null; end if;
    new.rate_kes := public.pf_booking_rate(new.rate_kes, new.tutor_id);
    return new;
  end if;
  if new.status is not distinct from old.status then return new; end if;

  if not public.pf_transition_ok(old.status, new.status) then
    raise exception 'A % session cannot become %', lower(old.status), lower(new.status)
      using errcode = 'check_violation';
  end if;
  allowed := public.pf_transition_actor(old.status, new.status);
  if role_now <> 'admin' and role_now <> 'system' and allowed <> 'both' and allowed <> role_now then
    raise exception 'Only the % can move this session to %', allowed, lower(new.status)
      using errcode = 'insufficient_privilege';
  end if;

  /* stamps, so no page has to remember to set them */
  if new.status = 'Running'   then new.started_at   := coalesce(new.started_at, now());   end if;
  if new.status = 'Ended'     then new.ended_at     := coalesce(new.ended_at, now());     end if;
  if new.status = 'Paid'      then new.paid_at      := coalesce(new.paid_at, now());      end if;
  if new.status = 'Completed' then new.completed_at := coalesce(new.completed_at, now()); end if;
  if new.status = 'Cancelled' then new.cancelled_at := coalesce(new.cancelled_at, now()); end if;

  /* the price is worked out here, from the rate the session was booked at */
  if new.status = 'Ended' then
    rate := public.pf_booking_rate(new.rate_kes, new.tutor_id);
    new.fee_kes := public.pf_session_fee(rate, new.minutes, new.extra_minutes, new.started_at, new.ended_at);
  end if;

  /* pf.quiet is set by the lesson room, which moves a request through two
     states in one go; it writes its own single event and its own one note. */
  if coalesce(current_setting('pf.quiet', true), '') <> '1' then
  insert into public.session_events (booking_id, actor_id, actor_role, from_status, to_status, fee_kes, note)
  values (new.id, auth.uid(), role_now, old.status, new.status, new.fee_kes, null);

  /* one row for the other person — money is announced by notify_payment() */
  if new.status <> 'Paid' then
    who := case new.status
             when 'Confirmed' then 'Session confirmed'
             when 'Running'   then 'Session started'
             when 'Ended'     then 'Session finished'
             when 'Completed' then 'Session completed'
             when 'Declined'  then 'Request declined'
             when 'Cancelled' then 'Session cancelled'
             else 'Session updated' end;
    if role_now = 'tutor' then
      to_id := new.learner_id; tell := true;
    elsif role_now = 'learner' then
      select t.profile_id into to_id from public.tutor_profiles t where t.id = new.tutor_id;
      tell := to_id is not null;
    end if;
    if tell then
      insert into public.notifications (profile_id, kind, sender, title, body, link)
      values (to_id, 'request', 'PathFinder', who,
              coalesce(new.subject, 'Session') || ' · ' || lower(new.status), 'sessions');
    end if;
  end if;
  end if;

  return new;
end $$;

create or replace function public.lesson_brief(p_booking bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me    uuid := auth.uid();
  b     public.bookings;
  r     text;
  tname text;
  lname text;
  rate  int;
  fee   int;
  st    public.lesson_settlements;
begin
  if me is null then return null; end if;

  select * into b from public.bookings where id = p_booking;
  if not found then return null; end if;

  select p.name, t.rate_kes into tname, rate
    from public.tutor_profiles t
    join public.profiles p on p.id = t.profile_id
   where t.id = b.tutor_id;
  rate := public.pf_booking_rate(b.rate_kes, b.tutor_id);
  select p.name into lname from public.profiles p where p.id = b.learner_id;

  r := public.lesson_role(p_booking);
  if r is null then return null; end if;

  select * into st from public.lesson_settlements where booking_id = p_booking;

  fee := coalesce(b.fee_kes, public.pf_session_fee(coalesce(rate, 450), b.minutes, b.extra_minutes, b.started_at, coalesce(b.ended_at, now())));

  return jsonb_build_object(
    'booking_id',   b.id,
    'role',         r,
    'state',        b.status,
    'subject',      b.subject,
    'slot_label',   nullif(concat_ws(' · ', b.slot_day, b.slot_time), ''),
    'mode_label',   case coalesce(b.mode, 'online') when 'inperson' then 'In person' else 'Online' end,
    'minutes',      b.minutes,
    'extra_minutes', coalesce(b.extra_minutes, 0),
    'duration_label', b.minutes || ' min',
    'started_at',   b.started_at,
    'ended_at',     b.ended_at,
    'server_now',   now(),
    'rate_kes',     coalesce(rate, 0),
    'fee_kes',      fee,
    'tutor_name',   tname,
    'learner_name', lname,
    'my_id',        me,
    'my_name',      case when r = 'tutor' then tname else lname end,
    'people_total', 2,
    'fee_label',    'KSh ' || to_char(fee, 'FM999,999'),
    'paid',         b.paid_at is not null,
    'settlement',   case when st.booking_id is null then null
                    else jsonb_build_object(
                      'amount_kes', st.amount_kes,
                      'minutes_billed', st.minutes_billed,
                      'rate_kes', st.rate_kes,
                      'tutor_signed_at', st.tutor_signed_at,
                      'learner_signed_at', st.learner_signed_at,
                      'tutor_name', st.tutor_name,
                      'learner_name', st.learner_name,
                      'agreed_at', st.agreed_at) end
  );
end $$;

create or replace function public.lesson_settle_open(p_booking bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me      uuid := auth.uid();
  r       text;
  b       public.bookings;
  rate    integer := 0;
  amount  integer := 0;
  used    integer := 0;
  tname   text;
  lname   text;
  tid     uuid;
  lid     uuid;
  row_out public.lesson_settlements;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  r := public.lesson_role(p_booking);
  if r is null then raise exception 'That lesson is not yours' using errcode = '42501'; end if;

  select * into b from public.bookings where id = p_booking;
  if not found then raise exception 'No such lesson'; end if;

  select t.rate_kes, t.profile_id, p.name into rate, tid, tname
    from public.tutor_profiles t join public.profiles p on p.id = t.profile_id
   where t.id = b.tutor_id;
  rate := public.pf_booking_rate(b.rate_kes, b.tutor_id);
  select p.name into lname from public.profiles p where p.id = b.learner_id;
  lid := b.learner_id;

  amount := public.pf_session_fee(rate, b.minutes, b.extra_minutes, b.started_at, coalesce(b.ended_at, now()));
  if b.started_at is not null then
    used := least(
      greatest(round(extract(epoch from (coalesce(b.ended_at, now()) - b.started_at)) / 60)::int, 1),
      b.minutes + coalesce(b.extra_minutes, 0) + 15
    );
  else
    used := b.minutes;
  end if;

  insert into public.lesson_settlements as s
    (booking_id, amount_kes, minutes_billed, rate_kes, opened_by, tutor_id, tutor_name, learner_id, learner_name)
  values (p_booking, amount, used, coalesce(rate, 0), me, tid, tname, lid, lname)
  on conflict (booking_id) do update
    set amount_kes     = case when s.agreed_at is null then excluded.amount_kes else s.amount_kes end,
        minutes_billed = case when s.agreed_at is null then excluded.minutes_billed else s.minutes_billed end,
        rate_kes       = case when s.agreed_at is null then excluded.rate_kes else s.rate_kes end,
        tutor_name     = coalesce(s.tutor_name, excluded.tutor_name),
        learner_name   = coalesce(s.learner_name, excluded.learner_name)
  returning * into row_out;

  return to_jsonb(row_out);
end $$;

create or replace function public.lesson_finish(p_booking bigint, p_started_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me      uuid := auth.uid();
  r       text;
  b       public.bookings;
  rate    integer := 0;
  fee     integer;
  other   uuid;
  title   text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  r := public.lesson_role(p_booking);
  if r is null then raise exception 'That lesson is not yours' using errcode = '42501'; end if;

  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'No such lesson'; end if;
  if b.status in ('Cancelled', 'Declined') then
    raise exception 'This lesson was called off, so there is nothing to settle';
  end if;

  if b.status in ('Ended', 'Paid', 'Completed') then
    /* already finished: opening the settlement again is a read, not a move */
    return public.lesson_settle_open(p_booking);
  end if;

  rate := public.pf_booking_rate(b.rate_kes, b.tutor_id);
  fee := public.pf_session_fee(rate, b.minutes, b.extra_minutes,
                               coalesce(b.started_at, p_started_at, now()), now());

  perform set_config('pf.quiet', '1', true);
  if b.status = 'Requested' then
    update public.bookings set status = 'Confirmed' where id = p_booking returning * into b;
  end if;
  if b.status = 'Confirmed' then
    update public.bookings
       set status = 'Running', started_at = coalesce(started_at, p_started_at, now())
     where id = p_booking
    returning * into b;
  end if;
  update public.bookings
     set status = 'Ended',
         started_at = coalesce(started_at, p_started_at, now()),
         ended_at = now(),
         fee_kes = fee
   where id = p_booking
  returning * into b;
  perform set_config('pf.quiet', '0', true);

  insert into public.session_events (booking_id, actor_id, actor_role, from_status, to_status, fee_kes, note)
  values (p_booking, me, r, 'Running', 'Ended', fee, 'Finished in the lesson room');

  if r = 'tutor' then
    other := b.learner_id;
  else
    select t.profile_id into other from public.tutor_profiles t where t.id = b.tutor_id;
  end if;
  title := 'Session finished';
  if other is not null then
    insert into public.notifications (profile_id, kind, sender, title, body, link)
    values (other, 'request', 'PathFinder', title,
            coalesce(b.subject, 'Session') || ' — agree the fee of KSh ' ||
            to_char(fee, 'FM999,999') || ' and pay from your sessions page', 'sessions');
  end if;

  return public.lesson_settle_open(p_booking);
end $$;

/* the page shows the rate the session was booked at, so the view carries it */
create or replace view public.session_board
with (security_invoker = false) as
select
  b.id, b.learner_id, b.tutor_id,
  t.profile_id                       as tutor_profile_id,
  b.subject, b.slot_day, b.slot_time, b.mode, b.note,
  b.status, b.minutes, b.extra_minutes,
  b.started_at, b.ended_at, b.created_at,
  b.fee_kes, b.paid_at,
  lp.name                            as learner_name,
  tp.name                            as tutor_name,
  lp.avatar_url                      as learner_avatar,
  tp.avatar_url                      as tutor_avatar,
  b.rate_kes
from public.bookings b
join public.profiles lp       on lp.id = b.learner_id
join public.tutor_profiles t  on t.id  = b.tutor_id
join public.profiles tp       on tp.id = t.profile_id
where b.learner_id = auth.uid()
   or t.profile_id = auth.uid()
   or public.is_admin();

revoke all on public.session_board from public;
grant select on public.session_board to authenticated;

/* sessions already on the books keep the rate their tutor publishes today */
update public.bookings b
   set rate_kes = t.rate_kes
  from public.tutor_profiles t
 where t.id = b.tutor_id
   and b.rate_kes is null;

commit;
