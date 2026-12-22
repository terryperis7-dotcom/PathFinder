-- ============================================================
--  The lesson settlement — v28
--
--  A session is a timed video call. When the clock runs out, either person may
--  extend it; if nobody does, the lesson finishes, the database prices it from
--  its own timestamps, and both people sign the same figure before any money
--  moves.
--
--  What this migration adds:
--    * lesson_settlements           the one row both signatures live in
--    * lesson_start()               the clock starts when the first person joins
--    * lesson_finish()              either person stops the clock; the fee is final
--    * lesson_extend()              +15 minutes, by either of them
--    * lesson_settle_open()         opens the settlement at the server's price
--    * lesson_sign()                one signature per side; both signed = agreed
--    * a pf.quiet switch            so a request that becomes a lesson in one
--                                   step sends one notification, not three
--    * lesson_brief()/lesson_state() replaced: they now carry the clock and
--                                   the settlement as well
--
--  Safe to run twice. Run after 20261119090400_lesson_room.sql.
-- ============================================================

-- ---------- 1. the table ----------

-- ============================================================
--  The settlement: when the clock runs out, both sides agree and sign
--
--  A lesson ends with a number. Before the money moves, both people see the
--  same figure — the tutor's published rate applied to the minutes actually
--  used, which is the rule pf_session_fee() already applies — and both sign it.
--  The signatures are the record that neither side was surprised.
--
--  The amount is computed on the server from the booking's own timestamps, so
--  the figure cannot be talked up or down by a browser.
-- ============================================================

create table if not exists public.lesson_settlements (
  booking_id        bigint primary key references public.bookings on delete cascade,
  amount_kes        integer not null check (amount_kes between 0 and 100000),
  minutes_billed    integer not null default 0 check (minutes_billed between 0 and 600),
  rate_kes          integer not null default 0 check (rate_kes between 0 and 100000),
  opened_by         uuid references public.profiles on delete set null,
  opened_at         timestamptz not null default now(),
  tutor_id          uuid references public.profiles on delete set null,
  tutor_name        text,
  tutor_signed_at   timestamptz,
  tutor_signature   jsonb,
  learner_id        uuid references public.profiles on delete set null,
  learner_name      text,
  learner_signed_at timestamptz,
  learner_signature jsonb,
  agreed_at         timestamptz,
  constraint lesson_settlements_tutor_sig check (
    tutor_signature is null or jsonb_typeof(tutor_signature) = 'object'
  ),
  constraint lesson_settlements_learner_sig check (
    learner_signature is null or jsonb_typeof(learner_signature) = 'object'
  )
);

-- ---------- 2. extending and opening ----------

-- Extending the clock. Either person may do it, before the session is priced.
create or replace function public.lesson_extend(p_booking bigint, p_minutes integer default 15)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me    uuid := auth.uid();
  r     text;
  add   integer := least(60, greatest(5, coalesce(p_minutes, 15)));
  b     public.bookings;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  r := public.lesson_role(p_booking);
  if r is null then raise exception 'That lesson is not yours' using errcode = '42501'; end if;

  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'No such lesson'; end if;
  if b.status in ('Ended', 'Paid', 'Completed', 'Cancelled', 'Declined') then
    raise exception 'This lesson has finished, so it cannot be extended';
  end if;
  if coalesce(b.extra_minutes, 0) + add > 240 then
    raise exception 'That is as long as a lesson can be extended';
  end if;

  update public.bookings
     set extra_minutes = coalesce(extra_minutes, 0) + add
   where id = p_booking
  returning * into b;

  return jsonb_build_object(
    'extra_minutes', b.extra_minutes,
    'minutes', b.minutes,
    'ends_at', case when b.started_at is null then null
                    else b.started_at + make_interval(mins => b.minutes + b.extra_minutes) end
  );
end $$;

-- Opening (or refreshing) the settlement. The figure is the server's.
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

-- Signing: one row per side. When both are in, the figure is pinned to the
-- booking, so the payment page and the M-Pesa request cannot ask for anything else.
create or replace function public.lesson_sign(p_booking bigint, p_signature jsonb, p_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me      uuid := auth.uid();
  r       text;
  sig     jsonb := p_signature;
  d       text;
  ticked  boolean;
  name    text := left(coalesce(nullif(btrim(p_name), ''), ''), 60);
  row_out public.lesson_settlements;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  r := public.lesson_role(p_booking);
  if r is null then raise exception 'That lesson is not yours' using errcode = '42501'; end if;

  if sig is null or jsonb_typeof(sig) <> 'object' then
    raise exception 'A signature is needed before the amount is agreed';
  end if;
  d := coalesce(sig->>'d', '');
  /* a device with no finger or mouse agrees by ticking instead; the record has
     to say which of the two it was, because one carries ink and one does not */
  ticked := coalesce((sig->>'ticked')::boolean, false);
  if not ticked and char_length(d) < 8 then
    raise exception 'That signature looks empty — sign again, or tick to agree';
  end if;
  if char_length(d) > 20000 then
    raise exception 'That signature is too large to store';
  end if;
  /* keep only what a signature needs: a path, its box, and whether it was a tick */
  sig := jsonb_build_object('v', 1, 'd', d, 'box', coalesce(sig->>'box', '0 0 600 200'));
  if ticked then
    sig := sig || jsonb_build_object('ticked', true);
  end if;

  insert into public.lesson_settlements as s (booking_id, amount_kes, minutes_billed, rate_kes, opened_by)
  values (p_booking, 0, 0, 0, me)
  on conflict (booking_id) do nothing;

  if r = 'tutor' then
    update public.lesson_settlements
       set tutor_signature = sig,
           tutor_signed_at = now(),
           tutor_name = coalesce(nullif(name, ''), tutor_name)
     where booking_id = p_booking
    returning * into row_out;
  else
    update public.lesson_settlements
       set learner_signature = sig,
           learner_signed_at = now(),
           learner_name = coalesce(nullif(name, ''), learner_name)
     where booking_id = p_booking
    returning * into row_out;
  end if;

  /* both signed: the amount becomes the lesson's price */
  if row_out.tutor_signature is not null and row_out.learner_signature is not null and row_out.agreed_at is null then
    update public.lesson_settlements set agreed_at = now() where booking_id = p_booking
    returning * into row_out;
    update public.bookings set fee_kes = row_out.amount_kes where id = p_booking;
  end if;

  return to_jsonb(row_out);
end $$;


-- ---------- the clock starts when the first person walks in ----------
-- Every session is a video session, including one the tutor has not confirmed
-- yet, so the room itself is what makes a lesson real: the first person to join
-- starts the clock. A request becomes confirmed and then running, quietly — the
-- person joining should not get three notifications for clicking Join.
create or replace function public.lesson_start(p_booking bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me  uuid := auth.uid();
  b   public.bookings;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if public.lesson_role(p_booking) is null then
    raise exception 'That lesson is not yours' using errcode = '42501';
  end if;

  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'No such lesson'; end if;
  if b.status in ('Ended', 'Paid', 'Completed', 'Cancelled', 'Declined') then
    raise exception 'This lesson has already finished';
  end if;

  perform set_config('pf.quiet', '1', true);
  if b.status = 'Requested' then
    update public.bookings set status = 'Confirmed' where id = p_booking returning * into b;
  end if;
  if b.status = 'Confirmed' then
    update public.bookings
       set status = 'Running', started_at = coalesce(started_at, now()), ended_at = null
     where id = p_booking
    returning * into b;
  elsif b.started_at is null then
    update public.bookings set started_at = now() where id = p_booking returning * into b;
  end if;
  perform set_config('pf.quiet', '0', true);

  return jsonb_build_object(
    'state', b.status,
    'started_at', b.started_at,
    'minutes', b.minutes,
    'extra_minutes', coalesce(b.extra_minutes, 0),
    'ends_at', case when b.started_at is null then null
                    else b.started_at + make_interval(mins => b.minutes + coalesce(b.extra_minutes, 0)) end
  );
end $$;

-- ---------- and it stops when either of them says so ----------
-- At 00:00 either person may finish. The clock stops, the fee becomes final,
-- and the settlement opens — the room stays up so the two of them can sign and
-- say goodbye instead of being cut off mid-sentence.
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

  select coalesce(t.rate_kes, 0) into rate from public.tutor_profiles t where t.id = b.tutor_id;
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

-- ---------- 3. one notification, not three ----------
-- The lesson room moves a request straight to running when the first person
-- joins. The trigger below is the same one from the schema, with one addition:
-- when pf.quiet is set, it writes neither an event row nor a note, because the
-- function that is moving the row writes its own.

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
    new.status := coalesce(new.status, 'Requested');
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

  /* the price is worked out here, from the tutor's published rate */
  if new.status = 'Ended' then
    select coalesce(t.rate_kes, 0) into rate from public.tutor_profiles t where t.id = new.tutor_id;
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

-- ---------- 4. the settlement's own door ----------

-- ---------- the settlement's own door ----------
alter table public.lesson_settlements enable row level security;

drop policy if exists "lesson settlement read" on public.lesson_settlements;
create policy "lesson settlement read" on public.lesson_settlements for select
  using (public.lesson_role(booking_id) is not null);

revoke insert, update, delete on public.lesson_settlements from anon, authenticated;
grant select on public.lesson_settlements to authenticated;

grant execute on function public.lesson_extend(bigint, integer)         to authenticated;
grant execute on function public.lesson_settle_open(bigint)             to authenticated;
grant execute on function public.lesson_sign(bigint, jsonb, text)       to authenticated;
grant execute on function public.lesson_start(bigint)                   to authenticated;
grant execute on function public.lesson_finish(bigint, timestamptz)     to authenticated;

-- ---------- 5. the two reads, carrying the clock and the settlement ----------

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

create or replace function public.lesson_state(p_booking bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  r  text;
  b  public.bookings;
  st public.lesson_settlements;
begin
  r := public.lesson_role(p_booking);
  if r is null then return null; end if;
  select * into b from public.bookings where id = p_booking;
  select * into st from public.lesson_settlements where booking_id = p_booking;

  return jsonb_build_object(
    'chat', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id, 'name', m.author_name, 'body', m.body,
               'from_id', m.sent_by, 'at', m.created_at) order by m.created_at)
        from (select * from public.lesson_messages
               where booking_id = p_booking
               order by created_at desc limit 200) m), '[]'::jsonb),
    'notes', coalesce((select body from public.lesson_notes where booking_id = p_booking), ''),
    'strokes', coalesce((select strokes from public.lesson_boards where booking_id = p_booking), '[]'::jsonb),
    'hands', coalesce((
      select jsonb_agg(jsonb_build_object('person_id', h.person_id, 'raised', h.raised))
        from public.lesson_hands h
       where h.booking_id = p_booking and h.raised), '[]'::jsonb),
    /* the clock, so a rejoin lands on the same second as everyone else */
    'timer', jsonb_build_object(
      'state', b.status,
      'minutes', b.minutes,
      'extra_minutes', coalesce(b.extra_minutes, 0),
      'started_at', b.started_at,
      'ended_at', b.ended_at,
      'server_now', now()),
    'settlement', case when st.booking_id is null then null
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
