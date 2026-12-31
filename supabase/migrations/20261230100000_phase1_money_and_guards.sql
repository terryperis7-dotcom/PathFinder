/* Phase 1 — money and the guards around it.
 *
 * S1  a learner can no longer write a `payments` row from the browser
 * S2  a demo row is no longer money: only mode = 'mpesa' settles, unlocks or pays
 * S3  a booking cannot be created already paid, started or priced
 * S4  the clock, the length and the subject are the server's, not the page's
 * S6  (database half) a hash of the paying number, so STK pushes can be limited
 *     per number without storing the number
 *
 * S5 and the rest of S6 live in the edge function (supabase/functions/pay).
 *
 * Nothing here reads or writes a row: it is policies, grants and function bodies.
 * Idempotent, like every file in this directory.
 */

-- ===========================================================================
-- S1 · the browser may not write a payment
-- ===========================================================================
/* What was wrong: the policy `payment demo insert` let any signed-in learner
   insert a row, and `guard_payment()` then stamped it `status = 'success'` with a
   `DEMO…` receipt. A learner who never paid a shilling could open a lesson and
   put money on a tutor's payout sheet. The demo receipt was meant to make that
   harmless; it made it worse, because nothing downstream asked about `mode`.

   Now: no policy, no INSERT grant. Only the payment function writes payments,
   with the service role, after Safaricom has answered. The simulator survives
   where it belongs — a build with no backend at all, where there is no database
   to write to. */
drop policy if exists "payment demo insert" on public.payments;
revoke insert, update, delete on public.payments from authenticated;
revoke all on public.payments from anon;
grant select on public.payments to authenticated;

/* The second lock on the same door. If a grant or a policy is ever added back by
   accident, a browser insert still cannot become a payment: the row is refused
   before it is written. The payment function has no `sub` claim, so `auth.uid()`
   is null there and its own rows pass. */
create or replace function public.guard_payment() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    raise exception 'A payment is recorded by the payment server, never by this page.'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;

drop trigger if exists payments_guard on public.payments;
create trigger payments_guard before insert on public.payments
  for each row execute function public.guard_payment();

comment on function public.guard_payment() is
  'S1: refuses a browser insert into payments. The edge function writes with the service role.';

-- ===========================================================================
-- S2 · a demo row is not money
-- ===========================================================================
/* Three readers decided what a payment means, and none of them asked how it was
   taken: `payments_settle()` moved a booking to Paid, `pf_session_paid()` opened
   the lesson room, and `pf_admin_payouts()` counted the amount as owed to the
   tutor. A demo row is a rehearsal; it is now invisible to all three.

   The column already exists (`mode` in ('mpesa','demo')). This is the filter that
   was always meant to go with it. */

create or replace function public.payments_settle()
returns trigger language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  /* only money settles a session */
  if new.status = 'success' and new.mode = 'mpesa'
     and (tg_op = 'INSERT' or old.status is distinct from 'success') then
    select * into b from public.bookings where id = new.booking_id for update;
    if found and b.status = 'Ended' then
      perform set_config('pf.system', '1', true);
      update public.bookings
         set status = 'Paid',
             paid_at = coalesce(paid_at, now()),
             fee_kes = coalesce(fee_kes, new.amount_kes)
       where id = new.booking_id;
      perform set_config('pf.system', '0', true);
    end if;
  end if;
  return new;
end $$;

create or replace function public.pf_session_paid(p_booking bigint)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
      from public.payments p
     where p.booking_id = p_booking
       and p.status = 'success'
       and p.mode = 'mpesa'
  );
$$;

grant execute on function public.pf_session_paid(bigint) to authenticated;

create or replace function public.pf_admin_payouts(p_from date default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  from_day date;
  to_day   date;
  pct      numeric := 10;
  tutors   jsonb;
  totals   jsonb;
begin
  if not public.is_admin() then
    raise exception 'Only an admin can read the payout sheet' using errcode = '42501';
  end if;

  from_day := coalesce(p_from, public.pf_week_start(null));
  to_day   := coalesce(p_to, from_day + 6);
  if to_day < from_day then
    raise exception 'The week ends before it starts';
  end if;
  pct := public.pf_commission_pct();

  with paid as (
    select p.tutor_id,
           count(*)                      as sessions,
           coalesce(sum(greatest(coalesce(b.minutes, 60) + coalesce(b.extra_minutes, 0), 0)), 0) as minutes,
           coalesce(sum(p.amount_kes), 0) as gross
      from public.payments p
      left join public.bookings b on b.id = p.booking_id
     where p.status = 'success'
       and p.mode = 'mpesa'
       and p.booking_id is not null
       and p.tutor_id is not null
       and p.created_at >= from_day
       and p.created_at < (to_day + 1)
     group by p.tutor_id
  ), sent as (
    select tp.tutor_id, coalesce(sum(tp.amount_kes), 0) as already
      from public.tutor_payouts tp
     where tp.period_from = from_day
       and tp.period_to = to_day
     group by tp.tutor_id
  ), rows as (
    select pa.tutor_id,
           coalesce(pr.name, 'Tutor') as tutor_name,
           coalesce(pr.county, '')    as county,
           pa.sessions,
           pa.minutes,
           pa.gross,
           round(pa.gross * pct / 100.0)::int as commission,
           (pa.gross - round(pa.gross * pct / 100.0)::int) as payable,
           coalesce(se.already, 0) as sent,
           greatest(0, (pa.gross - round(pa.gross * pct / 100.0)::int) - coalesce(se.already, 0)) as due,
           coalesce((
             select jsonb_agg(jsonb_build_object(
                      'booking_id', p.booking_id,
                      'when', p.created_at,
                      'learner', coalesce(lp.name, 'Learner'),
                      'subject', coalesce(b.subject, 'Session'),
                      'minutes', coalesce(b.minutes, 60) + coalesce(b.extra_minutes, 0),
                      'amount', p.amount_kes,
                      'receipt', p.mpesa_receipt,
                      'mode', p.mode)
                    order by p.created_at)
               from public.payments p
               left join public.bookings b on b.id = p.booking_id
               left join public.profiles lp on lp.id = p.learner_id
              where p.status = 'success'
                and p.mode = 'mpesa'
                and p.tutor_id = pa.tutor_id
                and p.booking_id is not null
                and p.created_at >= from_day
                and p.created_at < (to_day + 1)
           ), '[]'::jsonb) as lines
      from paid pa
      left join public.tutor_profiles t on t.id = pa.tutor_id
      left join public.profiles pr on pr.id = t.profile_id
      left join sent se on se.tutor_id = pa.tutor_id
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.payable desc), '[]'::jsonb) into tutors from rows;

  select jsonb_build_object(
           'tutors', count(*),
           'sessions', coalesce(sum((t->>'sessions')::int), 0),
           'gross', coalesce(sum((t->>'gross')::int), 0),
           'commission', coalesce(sum((t->>'commission')::int), 0),
           'payable', coalesce(sum((t->>'payable')::int), 0),
           'sent', coalesce(sum((t->>'sent')::int), 0),
           'due', coalesce(sum((t->>'due')::int), 0)
         )
    into totals
    from jsonb_array_elements(tutors) t;

  return jsonb_build_object(
    'from', from_day,
    'to', to_day,
    'commission_pct', pct,
    'totals', totals,
    'tutors', tutors
  );
end $$;

revoke all on function public.pf_admin_payouts(date, date) from public;
grant execute on function public.pf_admin_payouts(date, date) to authenticated;

/* A demo row must not announce money either. The bell said "Payment received ·
   KES 500 · receipt DEMO…" for a rehearsal; it now says nothing. */
create or replace function public.notify_payment() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.mode = 'mpesa'
     and new.status in ('success','failed')
     and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    insert into public.notifications (profile_id, kind, sender, title, body)
    values (
      new.learner_id, 'system', 'M-Pesa',
      case new.status when 'success' then 'Payment received' else 'Payment did not go through' end,
      case new.status
        when 'success' then 'KES ' || new.amount_kes || ' · receipt ' || coalesce(new.mpesa_receipt, 'pending')
        else coalesce(new.result_desc, 'Safaricom did not complete the request.') || ' Nothing was charged.'
      end
    );
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Ask the live database which demo rows are already sitting there.
-- Run this in the SQL editor and keep the answer: these rows are real data, and
-- phase 1 changes what they mean without deleting them.
--
--   select p.id, p.booking_id, p.learner_id, p.tutor_id, p.amount_kes,
--          p.status, p.mpesa_receipt, p.created_at,
--          b.status as booking_status
--     from public.payments p
--     left join public.bookings b on b.id = p.booking_id
--    where p.mode = 'demo'
--    order by p.created_at desc;
--
-- The counts, in one line:
--
--   select count(*) as demo_rows,
--          count(*) filter (where status = 'success') as demo_success,
--          count(distinct booking_id) filter (where status = 'success') as sessions_unlocked,
--          coalesce(sum(amount_kes) filter (where status = 'success'), 0) as demo_kes
--     from public.payments where mode = 'demo';
--
-- Nothing above is run by this file. It is here so the question can be answered
-- before the new rules start ignoring those rows.
-- ---------------------------------------------------------------------------

-- ===========================================================================
-- S3 · a booking cannot be created already paid
-- ===========================================================================
/* What was wrong: the INSERT branch of `bookings_lifecycle()` accepted whatever
   the page sent — `status = 'Paid'`, a `paid_at` of its own, a `fee_kes` it made
   up. A learner could open a session that was already settled, or a £0 one.
   For everyone but an admin the row is now born as a request and nothing else. */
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
    if auth.uid() is not null and not public.is_admin() then
      /* the only shape a page may create: a request, nothing else */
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

-- ===========================================================================
-- S4 · the clock, the length and the subject belong to the server
-- ===========================================================================
/* What was wrong: `guard_booking()` froze who is on the session and its dates,
   but left `minutes`, `extra_minutes`, `started_at`, `ended_at` and `subject`
   writable by both participants — and those five decide the fee. A learner could
   send `minutes = 15` after an hour of teaching, or move `ended_at`.

   Now they are only writable from inside a server function, which sets `pf.system`
   (the payment path) or `pf.quiet` (the lesson room: start, extend, finish). A
   browser cannot set either, so a page cannot move the clock. */
create or replace function public.guard_booking() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.learner_id    := old.learner_id;
    new.tutor_id      := old.tutor_id;
    new.created_at    := old.created_at;
    new.fee_kes       := old.fee_kes;
    new.paid_at       := old.paid_at;
    new.completed_at  := old.completed_at;
    new.cancelled_at  := old.cancelled_at;
    /* the fee is computed from these five, so a page may not touch them */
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
  end if;
  return new;
end $$;

comment on function public.guard_booking() is
  'S4: minutes, extra_minutes, started_at, ended_at, subject and fee are the server''s. Only pf.system (payment), pf.quiet (lesson start/finish) and pf.clock (lesson extend) writes pass.';

/* `lesson_extend()` was the one clock function that did not announce itself: it
   moved `extra_minutes` with nothing set, so the new guard froze it and an
   extension silently did nothing. The body is the one from schema.sql with the
   flag added around the single write. */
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

  perform set_config('pf.clock', '1', true);
  update public.bookings
     set extra_minutes = coalesce(extra_minutes, 0) + add
   where id = p_booking
  returning * into b;
  perform set_config('pf.clock', '0', true);

  return jsonb_build_object(
    'extra_minutes', b.extra_minutes,
    'minutes', b.minutes,
    'ends_at', case when b.started_at is null then null
                    else b.started_at + make_interval(mins => b.minutes + b.extra_minutes) end
  );
end $$;

-- ===========================================================================
-- S6 · money's half: a hash of the paying number
-- ===========================================================================
/* A rate limit per number needs to recognise the number without storing it. The
   masked form ("2547•••678") is not enough — two different lines share it. The
   payment function writes sha-256(normalised number) here; the number itself
   still never leaves Safaricom's callback or the learner's keyboard. */
alter table public.payments add column if not exists msisdn_hash text;

create index if not exists payments_msisdn_hash_idx
  on public.payments (msisdn_hash, created_at desc)
  where msisdn_hash is not null;

create index if not exists payments_learner_recent_idx
  on public.payments (learner_id, created_at desc);
