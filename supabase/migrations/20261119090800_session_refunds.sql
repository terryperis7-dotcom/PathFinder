-- ============================================================
-- Refunds, and the end of a session
-- ------------------------------------------------------------
-- The learner pays to open the call, sits the session, and then says one of
-- two things: this was a lesson, or this was not. The two answers are both
-- rows here, and the second one starts a clock:
--
--   Ended / Paid --(learner)--> 'Refund requested' --(admin)--> 'Refunded'
--                                                  \--(admin)--> 'Paid'
--
-- Nothing in the browser moves money. A request is a row, a decision is a row,
-- and the reversal itself is done by the payment provider on the server — this
-- file only makes the states, the deadline and the guards real.
--
-- Runs on its own, in the SQL editor, after 20261119090700_admin_roles.sql.
-- Idempotent: safe to paste twice.
-- ============================================================

-- ---------- 1. the two new states ----------
do $$ begin
  alter type public.booking_status add value if not exists 'Refund requested';
exception when duplicate_object then null; end $$;
do $$ begin
  alter type public.booking_status add value if not exists 'Refunded';
exception when duplicate_object then null; end $$;

-- ---------- 2. what a refund request records ----------
alter table public.bookings add column if not exists refund_reason   text;
alter table public.bookings add column if not exists refund_asked_at timestamptz;
alter table public.bookings add column if not exists refund_due_at   timestamptz;
alter table public.bookings add column if not exists refund_decision text;
alter table public.bookings add column if not exists refund_note     text;
alter table public.bookings add column if not exists refund_decided_at timestamptz;
alter table public.bookings add column if not exists refunded_at     timestamptz;
alter table public.bookings add column if not exists signed_at       timestamptz;

-- a decision is one of two things, or nothing at all
alter table public.bookings drop constraint if exists bookings_refund_decision_chk;
alter table public.bookings add constraint bookings_refund_decision_chk
  check (refund_decision is null or refund_decision in ('refund', 'pay_tutor'));

-- ---------- 3. the moves ----------
-- Same table as PF_MOVES in assets/js/session.js and canTransition() in the
-- edge rules, so a request that the browser offers and the database refuses
-- cannot exist.
create or replace function public.pf_transition_ok(from_s text, to_s text)
returns boolean language sql immutable as $$
  select case coalesce(from_s, '')
    when 'Requested'        then to_s in ('Confirmed', 'Declined', 'Cancelled')
    when 'Confirmed'        then to_s in ('Running', 'Ended', 'Cancelled')
    when 'Running'          then to_s in ('Ended', 'Cancelled')
    when 'Ended'            then to_s in ('Paid', 'Completed', 'Refund requested')
    when 'Paid'             then to_s in ('Completed', 'Refund requested')
    when 'Refund requested' then to_s in ('Refunded', 'Paid', 'Completed')
    when 'Refunded'         then false
    when 'Completed'        then false
    else false
  end;
$$;

create or replace function public.pf_transition_actor(from_s text, to_s text)
returns text language sql immutable as $$
  select case
    when from_s = 'Requested' and to_s in ('Confirmed', 'Declined') then 'tutor'
    when from_s = 'Requested' and to_s = 'Cancelled'                then 'learner'
    when from_s = 'Ended'     and to_s = 'Paid'                     then 'system'
    when to_s = 'Refund requested'                                  then 'learner'
    when from_s = 'Refund requested'                                then 'admin'
    when to_s = 'Completed'                                         then 'tutor'
    else 'both'
  end;
$$;

-- ---------- 4. asking, from the learner's side ----------
-- the booking key is a bigserial, not a uuid: the RPCs take the same number
-- the browser holds, so a page never has to translate one into the other.
create or replace function public.pf_request_refund(p_booking bigint, p_reason text)
returns public.bookings language plpgsql security definer set search_path = public as $$
declare
  b       public.bookings;
  me      uuid := auth.uid();
  phase   text;
  why     text := btrim(coalesce(p_reason, ''));
begin
  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'That session does not exist'; end if;
  if b.learner_id <> me then
    raise exception 'Only the learner on this session can ask for a refund'
      using errcode = 'insufficient_privilege';
  end if;
  phase := b.status::text;
  if phase not in ('Ended', 'Paid') then
    raise exception 'A refund can only be asked for once the session has ended'
      using errcode = 'check_violation';
  end if;
  if length(why) < 10 then
    raise exception 'Say what happened — one line is enough' using errcode = 'check_violation';
  end if;

  update public.bookings
     set status          = 'Refund requested',
         refund_reason   = why,
         refund_asked_at = now(),
         refund_due_at   = now() + interval '72 hours',
         refund_decision = null
   where id = p_booking
  returning * into b;

  insert into public.events (name, props)
  values ('refund_requested', jsonb_build_object('booking', p_booking::text, 'reason', why, 'by', me));
  return b;
end $$;

-- ---------- 5. deciding, from the admin's side ----------
-- 'refund'    → the learner is made whole. The reversal itself is issued by the
--               payment provider; this records the decision and the deadline it
--               was made inside.
-- 'pay_tutor' → the tutor taught it; the session is settled as Paid.
create or replace function public.pf_resolve_refund(p_booking bigint, p_decision text, p_note text default null)
returns public.bookings language plpgsql security definer set search_path = public as $$
declare
  b        public.bookings;
  me       uuid := auth.uid();
  decision text := lower(btrim(coalesce(p_decision, '')));
  admin_ok boolean;
begin
  select exists (
    select 1 from public.profiles p where p.id = me and p.role = 'admin' and not p.suspended
  ) into admin_ok;
  if not admin_ok then
    raise exception 'Only an admin can decide a refund' using errcode = 'insufficient_privilege';
  end if;
  if decision not in ('refund', 'pay_tutor') then
    raise exception 'A decision is "refund" or "pay_tutor"' using errcode = 'check_violation';
  end if;

  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'That session does not exist'; end if;
  if b.status::text <> 'Refund requested' then
    raise exception 'That session is not waiting on a refund decision'
      using errcode = 'check_violation';
  end if;
  if b.refund_decided_at is not null then
    raise exception 'This refund has already been decided' using errcode = 'check_violation';
  end if;

  if decision = 'refund' then
    update public.bookings
       set status          = 'Refunded',
           refund_decision = 'refund',
           refund_note     = p_note,
           refunded_at     = now()
     where id = p_booking
    returning * into b;
  else
    update public.bookings
       set status          = 'Paid',
           paid_at         = coalesce(paid_at, now()),
           refund_decision = 'pay_tutor',
           refund_note     = p_note
     where id = p_booking
    returning * into b;
  end if;

  insert into public.events (name, props)
  values ('refund_decided',
          jsonb_build_object('booking', p_booking::text, 'decision', decision, 'by', me, 'note', p_note));
  return b;
end $$;

-- ---------- 6. the decision stamp, whoever writes the row ----------
create or replace function public.pf_stamp_refund()
returns trigger language plpgsql as $$
begin
  if new.status::text = 'Refund requested' and old.status::text is distinct from 'Refund requested' then
    new.refund_asked_at := coalesce(new.refund_asked_at, now());
    new.refund_due_at   := coalesce(new.refund_due_at, now() + interval '72 hours');
    new.refund_decided_at := null;
  end if;
  if new.status::text in ('Refunded', 'Paid') and old.status::text = 'Refund requested' then
    new.refund_decided_at := coalesce(new.refund_decided_at, now());
  end if;
  if new.status::text = 'Refunded' then
    new.refunded_at := coalesce(new.refunded_at, now());
  end if;
  return new;
end $$;
drop trigger if exists bookings_refund_stamp on public.bookings;
create trigger bookings_refund_stamp before update on public.bookings
  for each row execute function public.pf_stamp_refund();

-- ---------- 6b. the status list ----------
-- The check constraint was written before these two words existed, so a row
-- that reaches them would be refused for the wrong reason. Replaced, not
-- added, so there is still exactly one list.
alter table public.bookings drop constraint if exists bookings_status_check;
alter table public.bookings add constraint bookings_status_check check (
  status::text in ('Requested', 'Confirmed', 'Running', 'Ended', 'Paid', 'Completed',
                   'Declined', 'Cancelled', 'Refund requested', 'Refunded')
);

-- ---------- 7. who can read what ----------
-- The new states change nothing about access: a learner reads their own
-- sessions, a tutor reads the ones they teach, an admin reads everything. The
-- two RPCs above are security definer, so they can write the decision without
-- widening the table for anybody else.
do $$ begin
  if not exists (
    select 1 from pg_policies
     where schemaname = 'public' and tablename = 'bookings' and policyname = 'booking read'
  ) then
    create policy "booking read" on public.bookings for select
      using (learner_id = auth.uid()
             or tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid())
             or public.is_admin());
  end if;
end $$;
