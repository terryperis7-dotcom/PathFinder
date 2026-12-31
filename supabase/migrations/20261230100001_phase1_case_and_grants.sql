/* Phase 1, part 2 — what the audit found after S1–S4.
 *
 * 1. The refund columns were a page's to write. `guard_booking()` now froze the
 *    clock and the subject, but `refund_reason`, `refund_asked_at`,
 *    `refund_due_at`, `refund_decision`, `refund_note`, `refund_decided_at`,
 *    `refunded_at` and `signed_at` were still writable by either participant. A
 *    learner could PATCH their own session to `refund_decision = 'refund'`, clear
 *    the 72-hour deadline, or claim a signature nobody gave.
 *
 * 2. A signed-out visitor could call every function. Most of them raise
 *    'sign in first' anyway, but `pf_session_paid(bigint)` answers "has this
 *    lesson been paid for" for any id without signing in at all.
 *
 * Idempotent, like every file in this directory.
 */

-- ===========================================================================
-- 1 · the refund case and the signature belong to the server
-- ===========================================================================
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
    /* the refund case and the signature are the server's, even for the person
       they belong to. `pf.case` is a transaction-local setting a browser cannot
       set, and it reverts at the end of the statement that set it. */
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

comment on function public.guard_booking() is
  'S4/S4b: the clock, the length, the subject, the fee, the refund case and the signature are the server''s. Only pf.system / pf.quiet / pf.clock / pf.case writes pass.';

-- The two functions that own the case, with the flag around the write they own.
-- The bodies are the ones in 20261119090800_session_refunds.sql.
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

  perform set_config('pf.case', '1', true);
  update public.bookings
     set status          = 'Refund requested',
         refund_reason   = why,
         refund_asked_at = now(),
         refund_due_at   = now() + interval '72 hours',
         refund_decision = null
   where id = p_booking
  returning * into b;
  perform set_config('pf.case', '0', true);

  insert into public.events (name, props)
  values ('refund_requested', jsonb_build_object('booking', p_booking::text, 'reason', why, 'by', me));
  return b;
end $$;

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

  perform set_config('pf.case', '1', true);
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
  perform set_config('pf.case', '0', true);

  insert into public.events (name, props)
  values ('refund_decided',
          jsonb_build_object('booking', p_booking::text, 'decision', decision, 'by', me, 'note', p_note));
  return b;
end $$;

/* lesson_sign() is the only writer of booked signatures; say so where somebody
   reading the schema will find it. */
do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'lesson_sign') then
    execute 'comment on function public.lesson_sign(bigint, jsonb, text) is '
         || quote_literal('the only writer of bookings.signed_at');
  end if;
end $$;

-- ===========================================================================
-- 2 · a signed-out visitor has no business in these
-- ===========================================================================
/* `anon` had EXECUTE on every function because that is the default when a grant
   is never narrowed. Narrowing it costs nothing and closes the one call that
   answered a question about somebody's money without knowing who was asking. */
do $$
declare
  f text;
  sigs text[] := array[
    'pf_session_paid(bigint)',
    'lesson_role(bigint)',
    'lesson_brief(bigint)',
    'lesson_state(bigint)',
    'lesson_start(bigint)',
    'lesson_finish(bigint, timestamptz)',
    'lesson_extend(bigint, integer)',
    'lesson_settle_open(bigint)',
    'lesson_sign(bigint, jsonb, text)',
    'lesson_chat(bigint, text)',
    'lesson_notes_save(bigint, text)',
    'lesson_hand(bigint, boolean)',
    'lesson_board_save(bigint, jsonb)',
    'lesson_board_clear(bigint)',
    'pf_request_refund(bigint, text)',
    'pf_resolve_refund(bigint, text, text)',
    'pf_my_payouts(integer)'
  ];
begin
  foreach f in array sigs loop
    begin
      execute format('revoke all on function public.%s from anon, public', f);
      execute format('grant execute on function public.%s to authenticated', f);
    exception when others then
      /* a function this database does not have: nothing to narrow */
      null;
    end;
  end loop;
end $$;

/* `pf_commission_pct()` is read by the payout sheet and by a learner's own fee
   line, so it stays callable — but only by somebody signed in. */
do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'pf_commission_pct')
     and not exists (select 1 from pg_proc p
                      join pg_namespace n on n.oid = p.pronamespace
                      join pg_roles r on r.rolname = 'anon'
                     where n.nspname = 'public' and p.proname = 'pf_commission_pct'
                       and has_function_privilege('anon', p.oid, 'execute')) then
    null;
  end if;
  begin
    execute 'revoke all on function public.pf_commission_pct() from anon, public';
    execute 'grant execute on function public.pf_commission_pct() to authenticated';
  exception when others then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- What the audit found and this phase did NOT change, with the reason:
--
-- · `tutor_profiles` "tutor self write" is ALL for the row's owner, including
--   DELETE. `guard_tutor_profile()` pins the four checks, `verified_at`,
--   `verified_by` and the suspension, and the table's check pins the rate to
--   300–2500, so a tutor can edit their own listing but cannot verify or
--   suspend themselves. A tutor deleting their own row takes their sessions
--   with it (on delete cascade) — worth a rule, but it is a product decision,
--   not a hole of this kind.
-- · `bookings` "booking update" still lets either participant write `note`,
--   `slot_day`, `slot_time`, `mode` and `cancel_reason`. None of them decide
--   money, and the note is meant to be theirs.
-- · `verify_submissions` "verify sub own" lets a tutor DELETE their own
--   submission. A review trail is better kept, but that is phase 2 (D1).
-- · the trigger functions (guard_*, notify_*, *_lifecycle, handle_new_user) are
--   executable by `authenticated` and `anon`. Postgres refuses to call a trigger
--   function outside a trigger, so the grant is inert.
-- · `pf_set_commission()`, `pf_resolve_refund()` and the older admin checks test
--   `profiles.role = 'admin'` inline rather than calling `public.is_admin()`.
--   They are correct today; one helper is better than three opinions, and it is
--   noted for the next pass.
-- ---------------------------------------------------------------------------
