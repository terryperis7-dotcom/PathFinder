-- M-Pesa (Daraja) payments
--
-- Apply once to a database that was created from an older schema.sql. Idempotent.
--
--   * public.payment_status enum and public.payments
--   * insert / update / delete revoked: only the edge functions write payments
--   * public.notify_payment() and its trigger: the learner and tutor are told
--
-- The four functions in supabase/functions/ need deploying as well; the table
-- alone will not take money. See docs/MPESA.md.

-- ---------- M-Pesa (Daraja) ----------
-- Money is the one thing a browser must never be believed about, so this table is
-- written by the edge functions only: the amount is taken from the tutor's
-- published rate in this database, never from the request body, and the browser
-- has no insert, update or delete grant on it at all.
do $$ begin
  if not exists (select 1 from pg_type where typname = 'payment_status') then
    create type public.payment_status as enum ('pending','sent','success','failed','cancelled','timeout');
  end if;
end $$;

create table if not exists public.payments (
  id                  uuid primary key default gen_random_uuid(),
  booking_id          bigint not null references public.bookings on delete cascade,
  learner_id          uuid not null default auth.uid() references public.profiles on delete cascade,
  tutor_id            uuid references public.tutor_profiles on delete set null,
  amount_kes          integer not null check (amount_kes between 1 and 100000),
  -- the full MSISDN is used once, to ask Safaricom for a prompt; what is kept is
  -- a mask, so a stolen database backup cannot be used to ring a learner
  msisdn_masked       text not null check (char_length(msisdn_masked) between 9 and 20),
  status              public.payment_status not null default 'pending',
  merchant_request_id text,
  checkout_request_id text unique,
  mpesa_receipt       text,
  result_code         integer,
  result_desc         text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

/* A payment no longer has to belong to a session. Two reasons: a live test of
   the Daraja connection has no booking to hang off, and a deposit or a top-up
   will not either. Everything that settles a lesson still requires the booking,
   so a row with no booking can never mark anything paid. */
alter table public.payments alter column booking_id drop not null;
alter table public.payments add column if not exists note text;

alter table public.payments enable row level security;
drop policy if exists "payment read own" on public.payments;
create policy "payment read own" on public.payments for select
  using (
    learner_id = auth.uid()
    or tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid())
    or public.is_admin()
  );
-- No insert, no update, no delete policy: the edge functions hold the service key
-- and are the only writers. See supabase/functions/mpesa-*.
revoke insert, update, delete on public.payments from authenticated;
revoke insert, update, delete on public.payments from anon;
grant select on public.payments to authenticated;

create index if not exists payments_booking_idx on public.payments (booking_id, created_at desc);
create index if not exists payments_checkout_idx on public.payments (checkout_request_id);
create index if not exists payments_learner_idx on public.payments (learner_id, created_at desc);

drop trigger if exists payments_touch on public.payments;
create trigger payments_touch before update on public.payments
  for each row execute function public.touch_updated_at();

-- One message per state change, written by the database. A learner who pays gets
-- a receipt number in their bell; a tutor is told the session was paid for. The
-- wording never claims a session happened — only that money arrived.
create or replace function public.notify_payment() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status and new.status in ('success','failed') then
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
create trigger payment_notify after update on public.payments
  for each row execute function public.notify_payment();
