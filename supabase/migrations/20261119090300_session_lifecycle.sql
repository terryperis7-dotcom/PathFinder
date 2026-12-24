-- The session lifecycle
--
-- One vocabulary for the whole system. Before this, a booking carried a
-- four-value enum and the timer lived beside it, so a page had to work out for
-- itself whether "Confirmed with a started clock" meant running. Now the status
-- *is* the phase, the database refuses moves that make no sense, and every move
-- writes a line to session_events and a notification for the other person.
--
--   Requested → Confirmed → Running → Ended → Paid → Completed
--                    ↘ Declined        ↘ Cancelled (before Running)
--
-- Rules enforced here, not in a browser:
--   • only the tutor confirms or declines; either side starts, ends or cancels
--   • a session cannot end before it started (bookings_timer_order, kept)
--   • payment moves Ended → Paid, and only the payments trigger may do that
--   • once a session is Paid, only → Completed remains
--
-- Safe to run twice. Existing rows keep their status; nothing is deleted.

-- ---------- 1. status: enum → text with a check ----------
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'bookings'
                and column_name = 'status' and data_type = 'USER-DEFINED') then
    alter table public.bookings alter column status drop default;
    alter table public.bookings alter column status type text using status::text;
    alter table public.bookings alter column status set default 'Requested';
  end if;
end $$;

alter table public.bookings add column if not exists paid_at       timestamptz;
alter table public.bookings add column if not exists completed_at  timestamptz;
alter table public.bookings add column if not exists cancelled_at  timestamptz;
alter table public.bookings add column if not exists cancel_reason text;
alter table public.bookings add column if not exists fee_kes       integer;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'bookings_status_check') then
    alter table public.bookings
      /* status::text, not status: comparing an enum to an unknown literal makes
         Postgres resolve the literal to the enum at DDL time, which fails on any
         value the type does not have yet (22P02). Text comparison cannot. */
      add constraint bookings_status_check check (
        status::text in ('Requested', 'Confirmed', 'Running', 'Ended', 'Paid', 'Completed', 'Declined', 'Cancelled')
      );
  end if;
end $$;

-- The first row of the trail: when it was asked for. In a BEFORE trigger the
-- booking does not exist yet, so the foreign key would fail — hence AFTER.
create or replace function public.bookings_created()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.session_events (booking_id, actor_id, actor_role, from_status, to_status, note)
  values (new.id, new.learner_id, 'learner', null, new.status, 'requested');
  return new;
end $$;
drop trigger if exists bookings_created on public.bookings;
create trigger bookings_created after insert on public.bookings
  for each row execute function public.bookings_created();

-- ---------- 2. the trail ----------
create table if not exists public.session_events (
  id         bigserial primary key,
  booking_id bigint not null references public.bookings on delete cascade,
  actor_id   uuid references public.profiles on delete set null,
  actor_role text,
  from_status text,
  to_status  text not null,
  minutes    integer,
  fee_kes    integer,
  note       text,
  created_at timestamptz not null default now()
);
create index if not exists session_events_booking_idx on public.session_events (booking_id, created_at desc);

alter table public.session_events enable row level security;
drop policy if exists "session event read" on public.session_events;
create policy "session event read" on public.session_events for select
  using (
    booking_id in (
      select b.id from public.bookings b
       where b.learner_id = auth.uid()
          or b.tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid())
    )
    or public.is_admin()
  );
-- nothing writes here from a browser: the trigger below does

-- ---------- 3. which moves are legal ----------
create or replace function public.pf_transition_ok(from_s text, to_s text)
returns boolean language sql immutable as $$
  select case coalesce(from_s, '')
    when 'Requested' then to_s in ('Confirmed', 'Declined', 'Cancelled')
    when 'Confirmed' then to_s in ('Running', 'Ended', 'Cancelled')
    when 'Running'   then to_s in ('Ended', 'Cancelled')
    when 'Ended'     then to_s in ('Paid', 'Completed')
    when 'Paid'      then to_s in ('Completed')
    else false
  end;
$$;

-- Who may make each move. Same table as canTransition() in rules.ts.
create or replace function public.pf_transition_actor(from_s text, to_s text)
returns text language sql immutable as $$
  select case
    when from_s = 'Requested' and to_s in ('Confirmed', 'Declined') then 'tutor'
    when from_s = 'Requested' and to_s = 'Cancelled'                   then 'learner'
    when from_s = 'Ended'     and to_s = 'Paid'                        then 'system'
    when to_s = 'Completed'                                            then 'tutor'
    else 'both'
  end;
$$;

-- The price of a session, in one place. Mirrors amountForSession() in
-- supabase/functions/_shared/rules.ts: an hourly rate, minutes actually used,
-- rounded to 10 KES with a 10 KES floor, capped at the agreed length plus any
-- extension plus a 15 minute grace. A session that never started owes its slot.
create or replace function public.pf_session_fee(
  p_rate      integer,
  p_agreed    integer,
  p_extra     integer,
  p_started   timestamptz,
  p_ended     timestamptz
) returns integer language plpgsql immutable as $$
declare
  rate   integer := coalesce(p_rate, 0);
  agreed integer := least(240, greatest(15, coalesce(nullif(p_agreed, 0), 60)));
  extra  integer := least(240, greatest(0, coalesce(p_extra, 0)));
  used   integer := 0;
  billed integer;
begin
  if rate < 10 then return 0; end if;
  if p_started is not null and p_ended is not null and p_ended > p_started then
    used := round(extract(epoch from (p_ended - p_started)) / 60)::int;
  end if;
  if p_started is not null then
    billed := least(greatest(used, 1), agreed + extra + 15);
  else
    billed := agreed;
  end if;
  return greatest(10, least(100000, round((rate::numeric * billed) / 60 / 10) * 10))::int;
end $$;

-- 'system' covers the payments trigger and service_role; pf.system is set by
-- payments_settle below, for the length of one transaction.
create or replace function public.pf_actor_role()
returns text language sql stable security definer set search_path = public as $$
  select case
    when current_setting('pf.system', true) = '1' then 'system'
    else coalesce((select role::text from public.profiles where id = auth.uid()), 'system')
  end;
$$;

-- ---------- 4. the guard: freeze, validate, price, record, notify ----------
-- The lifecycle trigger owns status; this guard only freezes what a browser
-- must never rewrite: who is on the session, when it began, what it costs.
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
  end if;
  return new;
end $$;
drop trigger if exists bookings_guard on public.bookings;
create trigger bookings_guard before update on public.bookings
  for each row execute function public.guard_booking();

-- The lifecycle guard: legal moves only, price derived, every move recorded in
-- session_events, and the other person told. This is the one place a session
-- changes phase; no page and no edge function writes status on its own.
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

  return new;
end $$;
drop trigger if exists bookings_lifecycle on public.bookings;
create trigger bookings_lifecycle before insert or update on public.bookings
  for each row execute function public.bookings_lifecycle();

-- ---------- 5. payments: how it was paid, and what it settles ----------
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'payments' and column_name = 'mode') then
    alter table public.payments add column mode text not null default 'mpesa';
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'payments_mode_check') then
    alter table public.payments
      add constraint payments_mode_check check (mode in ('mpesa', 'demo'));
  end if;
end $$;

alter table public.payments add column if not exists fee_kes integer;
comment on column public.payments.mode is 'mpesa = a real Daraja prompt. demo = the simulator in the browser, labelled DEMO everywhere and never sent to Safaricom.';

/** A successful payment settles its session: Ended → Paid, once. */
create or replace function public.payments_settle()
returns trigger language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  if new.status = 'success' and (tg_op = 'INSERT' or old.status is distinct from 'success') then
    select * into b from public.bookings where id = new.booking_id for update;
    if found and b.status = 'Ended' then
      perform set_config('pf.system', '1', true);
      update public.bookings
         set status = 'Paid',
             paid_at = coalesce(paid_at, now()),
             fee_kes = coalesce(fee_kes, new.amount_kes)
       where id = new.booking_id;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists payments_settle on public.payments;
create trigger payments_settle after insert or update on public.payments
  for each row execute function public.payments_settle();

-- The demo simulator writes its own row from the browser, so the row is pinned
-- to what a demo can be. The real Daraja path writes with the service key and
-- never passes through here. No amount is ever taken from the page: it is asked
-- of the session, by the same function the lifecycle trigger uses.
create or replace function public.guard_payment() returns trigger
language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  select * into b from public.bookings where id = new.booking_id;
  if not found then
    raise exception 'That session does not exist.' using errcode = 'check_violation';
  end if;
  if b.learner_id <> auth.uid() then
    raise exception 'Only the learner on this session can pay for it.' using errcode = 'insufficient_privilege';
  end if;
  if b.status is distinct from 'Ended' then
    raise exception 'This session is %. It can be paid for once it has ended.', lower(b.status)
      using errcode = 'check_violation';
  end if;
  new.mode       := 'demo';
  new.status     := 'success';
  new.learner_id := b.learner_id;
  new.tutor_id   := b.tutor_id;
  new.fee_kes    := coalesce(b.fee_kes, public.pf_session_fee(
                     (select t.rate_kes from public.tutor_profiles t where t.id = b.tutor_id),
                     b.minutes, b.extra_minutes, b.started_at, b.ended_at));
  new.amount_kes := new.fee_kes;
  new.mpesa_receipt       := coalesce(nullif(new.mpesa_receipt, ''), 'DEMO' || to_char(now(), 'YYMMDDHH24MISS'));
  new.checkout_request_id := coalesce(new.checkout_request_id, 'demo-' || gen_random_uuid()::text);
  new.result_code := 0;
  new.result_desc := 'Demo payment. No money moved.';
  return new;
end $$;
drop trigger if exists payments_guard on public.payments;
create trigger payments_guard before insert on public.payments
  for each row execute function public.guard_payment();

drop policy if exists "payment demo insert" on public.payments;
create policy "payment demo insert" on public.payments for insert to authenticated
  with check (mode = 'demo' and learner_id = auth.uid());
grant insert on public.payments to authenticated;

-- a session is paid for once
drop index if exists public.payments_paid_once;
create unique index if not exists payments_paid_once on public.payments (booking_id) where status = 'success';

-- ---------- 6. money is announced once, on the row that knows the receipt ----------
create or replace function public.notify_payment() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('success','failed') and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    insert into public.notifications (profile_id, kind, sender, title, body)
    values (
      new.learner_id, 'system', 'M-Pesa',
      case new.status when 'success' then 'Payment received' else 'Payment did not go through' end,
      case new.status
        when 'success' then 'KES ' || new.amount_kes || ' · receipt ' || coalesce(new.mpesa_receipt, 'pending')
        else coalesce(new.result_desc, 'Safaricom did not complete the request.') || ' Nothing was charged.'
      end
    );
    if new.status = 'success' and new.tutor_id is not null then
      insert into public.notifications (profile_id, kind, sender, title, body)
      select t.profile_id, 'system', 'M-Pesa', 'A session was paid for',
             'KES ' || new.amount_kes || ' for ' || coalesce(b.subject, 'a session') || ' · receipt ' || coalesce(new.mpesa_receipt, '')
        from public.tutor_profiles t
        join public.bookings b on b.id = new.booking_id
       where t.id = new.tutor_id;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists payment_notify on public.payments;
create trigger payment_notify after insert or update on public.payments
  for each row execute function public.notify_payment();

-- ---------- 7. what the admin ledger reads ----------
create index if not exists payments_created_idx  on public.payments (created_at desc);
create index if not exists payments_status_idx   on public.payments (status);
create index if not exists bookings_status_idx   on public.bookings (status);
create index if not exists session_events_actor_idx on public.session_events (actor_id, created_at desc);

notify pgrst, 'reload schema';
