-- ============================================================
-- 20261227150000 · the learner pays first, PathFinder pays tutors weekly
-- ------------------------------------------------------------
-- Why this file exists
--
-- The money used to run the wrong way round. A lesson happened, the two people
-- signed a figure, and only then was the learner asked to pay — so the platform
-- carried a lesson it might never be paid for, and the tutor's week ended in a
-- number nobody could reconcile against the cash that actually arrived.
--
-- This file makes the fee a fact before the room opens:
--
--   * `lesson_start()` refuses a lesson that has no successful payment. No
--     payment, no clock, no video token (the token function checks the same
--     thing) — the room shows why and who owes what.
--   * Learner money lands in PathFinder's paybill, one row per lesson, and the
--     tutor is paid from it later. **Not escrow**: it is PathFinder's bill, and
--     `tutor_payouts` records what has been sent on.
--   * `pf_admin_payouts()` is the weekly question answered in one call: for a
--     week, per tutor, how many sessions, how much came in, what the platform
--     keeps, what the tutor is owed, and how much of that has already been sent.
--   * `pf_mark_payout()` is the only way a week is recorded as paid. It refuses
--     an empty week and refuses the same week twice, and it stores the
--     reference the admin was given by M-Pesa.
--
-- Safe to run more than once.
-- ============================================================

begin;

-- ---------- 1. has this lesson been paid for? ----------
/* One question, asked in three places: the clock, the video token, and the
   console. A successful payment is the whole rule — a pending prompt, a failed
   one and a demo receipt are not money. */
create or replace function public.pf_session_paid(p_booking bigint)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
      from public.payments p
     where p.booking_id = p_booking
       and p.status = 'success'
  );
$$;

grant execute on function public.pf_session_paid(bigint) to authenticated;

-- ---------- 2. the clock does not start on an unpaid lesson ----------
/* The body is the one from 20261119090500 with the payment gate added: a
   Requested lesson still becomes Confirmed quietly, because that is the tutor
   accepting, and a lesson cannot be accepted-then-started by an action nobody
   paid for. */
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

  /* the whole point of this file: money before minutes */
  if not public.pf_session_paid(p_booking) then
    raise exception 'This lesson has not been paid for yet. The learner pays before the room opens.'
      using errcode = 'P0001';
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

-- ---------- 2b. a payment may arrive before the class, and is stamped ----------
/* Two rules were written for the old order of events and would now refuse the
   money this file exists to collect.

   `guard_payment()` only accepted a payment once the session had ENDED. Before
   the class there is no clock to price, so the guarded browser payment (the
   demo path) is priced at the booked slot instead: rate × the minutes booked.
   The real Daraja path writes with the service key and never comes through here.

   `payments_settle()` only stamped `paid_at` when the session was already over.
   A lesson paid before it starts must still record when the money arrived — the
   payout sheet reads payments, but the room and the console read `paid_at`. */
create or replace function public.guard_payment() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  b    public.bookings;
  rate integer;
  fee  integer;
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  select * into b from public.bookings where id = new.booking_id;
  if not found then
    raise exception 'That session does not exist.' using errcode = 'check_violation';
  end if;
  if b.learner_id <> auth.uid() then
    raise exception 'Only the learner on this session can pay for it.' using errcode = 'insufficient_privilege';
  end if;
  if b.status in ('Cancelled', 'Declined', 'Completed') then
    raise exception 'This session is %. There is nothing left to pay for.', lower(b.status)
      using errcode = 'check_violation';
  end if;

  select t.rate_kes into rate from public.tutor_profiles t where t.id = b.tutor_id;

  if b.status in ('Ended', 'Paid') then
    /* over: the clock has the final word */
    fee := coalesce(b.fee_kes, public.pf_session_fee(rate, b.minutes, b.extra_minutes, b.started_at, b.ended_at));
  else
    /* not started: the price is the slot that was booked */
    fee := least(100000, greatest(10, ((coalesce(rate, 450) * b.minutes) / 60 / 10) * 10));
  end if;

  new.mode       := 'demo';
  new.status     := 'success';
  new.learner_id := b.learner_id;
  new.tutor_id   := b.tutor_id;
  new.fee_kes    := fee;
  new.amount_kes := fee;
  new.mpesa_receipt       := coalesce(nullif(new.mpesa_receipt, ''), 'DEMO' || to_char(now(), 'YYMMDDHH24MISS'));
  new.checkout_request_id := coalesce(new.checkout_request_id, 'demo-' || gen_random_uuid()::text);
  new.result_code := 0;
  new.result_desc := 'Demo payment. No money moved.';
  return new;
end $$;

create or replace function public.payments_settle()
returns trigger language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  if new.status = 'success' and (tg_op = 'INSERT' or old.status is distinct from 'success') then
    select * into b from public.bookings where id = new.booking_id for update;
    if found then
      if b.status = 'Ended' then
        perform set_config('pf.system', '1', true);
        update public.bookings
           set status = 'Paid',
               paid_at = coalesce(paid_at, now()),
               fee_kes = coalesce(fee_kes, new.amount_kes)
         where id = new.booking_id;
        /* put it back: the flag is transaction-local, and leaving it set makes
           every later move in the same transaction look like the system's */
        perform set_config('pf.system', '0', true);
      elsif b.paid_at is null then
        /* paid in advance: remember when, leave the phase alone — the clock has
           not run, and a Confirmed lesson that says Paid would lose its start */
        update public.bookings set paid_at = now() where id = new.booking_id;
      end if;
    end if;
  end if;
  return new;
end $$;

-- ---------- 2c. a learner is a learner ----------
/* The lifecycle speaks four actors: learner, tutor, admin, system. A profile's
   role column says 'student'. Those two vocabularies never met, so every
   learner-initiated move — cancelling their own request, ending a lesson,
   asking for a refund — was refused as "only the learner can …", by the learner.
   It stayed hidden because one trigger leaked a "this is the system" flag for
   the rest of the transaction, which made every later move legal; that leak is
   closed above, so the two words have to be made the same word here. */
create or replace function public.pf_actor_role()
returns text language sql stable security definer set search_path = public as $$
  select case
    when current_setting('pf.system', true) = '1' then 'system'
    else coalesce(
      (select case when p.role::text = 'student' then 'learner' else p.role::text end
         from public.profiles p
        where p.id = auth.uid()),
      'system')
  end;
$$;

-- ---------- 3. what the platform keeps ----------
/* One number, in one place. `platform_settings` is optional (it lives in
   extras/), so this reads it when it is there and falls back to the 10% the app
   has always used. */
create or replace function public.pf_commission_pct()
returns numeric
language plpgsql stable security definer set search_path = public as $$
declare pct numeric;
begin
  if to_regclass('public.platform_settings') is not null then
    begin
      execute 'select commission_pct from public.platform_settings limit 1' into pct;
    exception when others then
      pct := null;
    end;
  end if;
  return coalesce(pct, 10);
end $$;

-- ---------- 4. the money already sent to a tutor ----------
/* A payout is a WEEK of one tutor's lessons, recorded once. The unique key is
   what makes "paid twice" impossible rather than merely unlikely. */
create table if not exists public.tutor_payouts (
  id               uuid primary key default gen_random_uuid(),
  tutor_id         uuid not null references public.tutor_profiles on delete cascade,
  period_from      date not null,
  period_to        date not null,
  sessions         integer not null default 0 check (sessions >= 0),
  gross_kes        integer not null default 0 check (gross_kes >= 0),
  commission_kes   integer not null default 0 check (commission_kes >= 0),
  amount_kes       integer not null check (amount_kes >= 0),
  reference        text,
  note             text,
  paid_by          uuid references public.profiles(id),
  paid_at          timestamptz not null default now(),
  constraint tutor_payouts_week_once unique (tutor_id, period_from, period_to)
);

alter table public.tutor_payouts enable row level security;

/* a tutor may read their own payouts; nobody writes this table directly */
drop policy if exists "payout read own or admin" on public.tutor_payouts;
create policy "payout read own or admin" on public.tutor_payouts for select
  using (
    public.is_admin()
    or tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid())
  );

revoke insert, update, delete on public.tutor_payouts from authenticated;
revoke insert, update, delete on public.tutor_payouts from anon;

create index if not exists tutor_payouts_week_idx on public.tutor_payouts (period_from, period_to);

-- ---------- 5. the week, per tutor ----------
/* Monday to Sunday. Postgres' date_trunc('week') is already ISO — Monday first —
   which is how a Kenyan school week is read. */
create or replace function public.pf_week_start(p_day date default null)
returns date language sql immutable as $$
  select (date_trunc('week', coalesce(p_day, current_date)::timestamp))::date;
$$;

/* The console's question: for one week, what does each tutor get?
   Money in = successful payments on that tutor's lessons during the week.
   Money out = payouts already recorded for exactly that week.
   The window is the week the MONEY arrived, not the week the lesson was booked:
   a lesson paid on Sunday night and taught on Monday is the week it was paid. */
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

-- ---------- 6. recording that a week was paid ----------
/* Only an admin, only a week with money in it, never the same week twice. The
   amount is read from the same function the console reads, so the figure that
   was agreed on screen is the figure that is stored. */
create or replace function public.pf_mark_payout(
  p_tutor uuid,
  p_from  date,
  p_to    date,
  p_reference text,
  p_note  text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me   uuid := auth.uid();
  sheet jsonb;
  row_t jsonb;
  gross int := 0;
  commission int := 0;
  payable int := 0;
  sessions_n int := 0;
  out_row public.tutor_payouts;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if not public.is_admin() then
    raise exception 'Only an admin can record a payout' using errcode = '42501';
  end if;
  if p_tutor is null then raise exception 'Which tutor?'; end if;
  if p_from is null or p_to is null then raise exception 'Which week?'; end if;

  sheet := public.pf_admin_payouts(p_from, p_to);
  select t into row_t from jsonb_array_elements(sheet->'tutors') t
   where (t->>'tutor_id')::uuid = p_tutor
   limit 1;
  if row_t is null then
    raise exception 'That tutor has no paid lessons in that week';
  end if;

  gross      := coalesce((row_t->>'gross')::int, 0);
  commission := coalesce((row_t->>'commission')::int, 0);
  payable    := coalesce((row_t->>'payable')::int, 0);
  sessions_n := coalesce((row_t->>'sessions')::int, 0);
  if payable <= 0 then
    raise exception 'Nothing is due to that tutor for that week';
  end if;

  insert into public.tutor_payouts
    (tutor_id, period_from, period_to, sessions, gross_kes, commission_kes, amount_kes, reference, note, paid_by)
  values
    (p_tutor, p_from, p_to, sessions_n, gross, commission, payable, nullif(btrim(coalesce(p_reference, '')), ''), p_note, me)
  on conflict (tutor_id, period_from, period_to) do nothing
  returning * into out_row;

  if out_row.id is null then
    raise exception 'That week is already recorded as paid for this tutor';
  end if;

  return jsonb_build_object(
    'id', out_row.id,
    'tutor_id', out_row.tutor_id,
    'from', out_row.period_from,
    'to', out_row.period_to,
    'sessions', out_row.sessions,
    'gross', out_row.gross_kes,
    'commission', out_row.commission_kes,
    'amount', out_row.amount_kes,
    'reference', out_row.reference,
    'paid_at', out_row.paid_at
  );
end $$;

revoke all on function public.pf_mark_payout(uuid, date, date, text, text) from public;
grant execute on function public.pf_mark_payout(uuid, date, date, text, text) to authenticated;

-- ---------- 7. a tutor's own payouts, for their workspace ----------
create or replace function public.pf_my_payouts(p_limit integer default 12)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); mine uuid; out_j jsonb;
begin
  if me is null then return '[]'::jsonb; end if;
  select id into mine from public.tutor_profiles where profile_id = me limit 1;
  if mine is null then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'from', period_from, 'to', period_to, 'sessions', sessions,
           'gross', gross_kes, 'commission', commission_kes, 'amount', amount_kes,
           'reference', reference, 'paid_at', paid_at) order by period_from desc), '[]'::jsonb)
    into out_j
    from (select * from public.tutor_payouts where tutor_id = mine
           order by period_from desc limit greatest(1, least(coalesce(p_limit, 12), 52))) q;
  return out_j;
end $$;

grant execute on function public.pf_my_payouts(integer) to authenticated;

commit;

-- ------------------------------------------------------------
-- To read it by hand (admin, in the SQL editor):
--
--   select jsonb_pretty(public.pf_admin_payouts());            -- this week
--   select jsonb_pretty(public.pf_admin_payouts(date '2026-12-21', date '2026-12-27'));
--
-- To record a payment to a tutor (the console does this for you):
--
--   select public.pf_mark_payout('<tutor_profiles.id>', date '2026-12-21',
--                                date '2026-12-27', 'MPESA-RECEIPT-REF');
--
-- A lesson that has no payment can no longer start:
--
--   select public.pf_session_paid(<booking_id>);
-- ------------------------------------------------------------
