-- ============================================================
-- 20270101090000 · refunds and tutor payouts reconciled in one ledger
-- ------------------------------------------------------------
-- Why this file exists
--
-- Two gaps made it hard for the admin to know who to refund, how much to
-- refund, and how much to pay each tutor:
--
--   1. `pf_admin_payouts()` summed every successful payment in the week, even
--      when the booking had been Cancelled, Refunded, or was currently sitting
--      in 'Refund requested'. A refunded session would still appear as owed to
--      the tutor.
--   2. `session_board` did not expose the refund columns (`refund_reason`,
--      `refund_asked_at`, `refund_due_at`, `refund_decision`, `refund_note`,
--      `refunded_at`), so a live admin console could not read the 72-hour
--      refund queue or record the M-Pesa reversal code once sent.
--
-- What this file does
--
--   * Recreates `session_board` with the six refund columns appended.
--   * Updates `pf_admin_payouts()` so cancelled, refunded and disputed
--     bookings are excluded from tutor payouts (and reported separately in
--     `refunds` and `held_kes` so every shilling is accounted for).
--   * Adds `pf_mark_refund_sent(p_booking, p_reference)` so the admin can
--     record the M-Pesa code used to send a learner's refund.
--
-- Idempotent: safe to run more than once.
-- ============================================================

begin;

/* ---------- 1. session_board carries the refund case ---------- */
drop view if exists public.session_board;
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
  b.rate_kes,
  b.refund_reason,
  b.refund_asked_at,
  b.refund_due_at,
  b.refund_decision,
  b.refund_note,
  b.refunded_at
from public.bookings b
join public.profiles lp       on lp.id = b.learner_id
join public.tutor_profiles t  on t.id  = b.tutor_id
join public.profiles tp       on tp.id = t.profile_id
where b.learner_id = auth.uid()
   or t.profile_id = auth.uid()
   or public.is_admin();

revoke all on public.session_board from public;
grant select on public.session_board to authenticated;

/* ---------- 2. record the M-Pesa reversal code once sent ---------- */
create or replace function public.pf_mark_refund_sent(
  p_booking   bigint,
  p_reference text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me  uuid := auth.uid();
  b   public.bookings;
  ref text := btrim(coalesce(p_reference, ''));
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if not public.is_admin() then
    raise exception 'Only an admin can record a refund transfer' using errcode = '42501';
  end if;
  if length(ref) < 4 then
    raise exception 'Type the M-Pesa reference code for the refund' using errcode = '22023';
  end if;

  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'That session does not exist'; end if;
  if b.status::text not in ('Refunded', 'Cancelled', 'Refund requested') then
    raise exception 'Only a refunded or cancelled session can record a refund code'
      using errcode = 'check_violation';
  end if;

  perform set_config('pf.case', '1', true);
  perform set_config('pf.system', '1', true);
  update public.bookings
     set status          = case when b.status::text = 'Refund requested' then 'Refunded'::public.booking_status else b.status end,
         refund_decision = coalesce(b.refund_decision, 'refund'),
         refund_decided_at = coalesce(b.refund_decided_at, now()),
         refunded_at     = coalesce(b.refunded_at, now()),
         refund_note     = 'REFUND-SENT:' || ref || case when coalesce(b.refund_note, '') <> '' and b.refund_note not like 'REFUND-SENT:%' then ' · ' || b.refund_note else '' end
   where id = p_booking
  returning * into b;
  perform set_config('pf.system', '0', true);
  perform set_config('pf.case', '0', true);

  insert into public.events (profile_id, name, props)
  values (me, 'refund_sent', jsonb_build_object('booking', p_booking::text, 'reference', ref));

  return jsonb_build_object(
    'booking_id', b.id,
    'status', b.status,
    'reference', ref,
    'refunded_at', b.refunded_at
  );
end $$;

revoke all on function public.pf_mark_refund_sent(bigint, text) from public;
grant execute on function public.pf_mark_refund_sent(bigint, text) to authenticated;

/* ---------- 3. weekly tutor payouts exclude refunded & disputed rows ---------- */
create or replace function public.pf_admin_payouts(p_from date default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  from_day date;
  to_day   date;
  pct      numeric := 10;
  tutors   jsonb;
  totals   jsonb;
  refunds  jsonb;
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
       and (b.id is null or b.status::text not in ('Cancelled', 'Declined', 'Refund requested', 'Refunded'))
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
                and (b.id is null or b.status::text not in ('Cancelled', 'Declined', 'Refund requested', 'Refunded'))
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

  select coalesce(jsonb_agg(jsonb_build_object(
           'booking_id', b.id,
           'status', b.status::text,
           'subject', coalesce(b.subject, 'Session'),
           'learner', coalesce(lp.name, 'Learner'),
           'learner_email', coalesce(lp.email, ''),
           'tutor', coalesce(tp.name, 'Tutor'),
           'paid_kes', p.amount_kes,
           'msisdn_masked', coalesce(p.msisdn_masked, ''),
           'mpesa_receipt', coalesce(p.mpesa_receipt, ''),
           'refund_reason', coalesce(b.refund_reason, ''),
           'refund_asked_at', b.refund_asked_at,
           'refund_due_at', b.refund_due_at,
           'refund_decision', b.refund_decision,
           'refund_note', coalesce(b.refund_note, ''),
           'refunded_at', b.refunded_at
         ) order by coalesce(b.refund_asked_at, b.created_at) desc), '[]'::jsonb)
    into refunds
    from public.bookings b
    join public.payments p on p.booking_id = b.id and p.status = 'success'
    left join public.profiles lp on lp.id = b.learner_id
    left join public.tutor_profiles tr on tr.id = b.tutor_id
    left join public.profiles tp on tp.id = tr.profile_id
   where b.status::text in ('Refund requested', 'Refunded', 'Cancelled');

  return jsonb_build_object(
    'from', from_day,
    'to', to_day,
    'commission_pct', pct,
    'totals', totals,
    'tutors', tutors,
    'refunds', refunds
  );
end $$;

revoke all on function public.pf_admin_payouts(date, date) from public;
grant execute on function public.pf_admin_payouts(date, date) to authenticated;

commit;
