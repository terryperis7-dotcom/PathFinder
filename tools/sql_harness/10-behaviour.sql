/* Behaviour, not installation: one lesson's whole life, on a real database.
   The JS suite mocks all of this; this file proves the SQL itself does what the
   app believes it does. Run: tools/sql_harness/run.sh */

\set ON_ERROR_STOP on

create temp table results (
  n     serial,
  step  text,
  want  text,
  got   text,
  ok    boolean
);

do $$
declare
  learner  uuid := '11111111-1111-4111-8111-111111111111';
  tutor    uuid := '22222222-2222-4222-8222-222222222222';
  stranger uuid := '33333333-3333-4333-8333-333333333333';
  admin    uuid := '44444444-4444-4444-8444-444444444444';
  tprof    uuid;
  bid      bigint;
  early_bid bigint;
  b        public.bookings;
  st       public.lesson_settlements;
  fee      integer;
  amt      integer;
  n        integer;
  r        text;
  j        jsonb;
begin
  -- ---------- people ----------
  insert into auth.users (id, email) values
    (learner, 'learner@harness.test'),
    (tutor,   'tutor@harness.test'),
    (stranger,'stranger@harness.test'),
    (admin,   'admin@harness.test');

  /* handle_new_user() already made a profile per auth user — that is the signup
     trigger doing its job, so this only fills in the rest */
  update public.profiles set name = 'Wanjiku M.', county = 'Nairobi' where id = learner;
  update public.profiles set name = 'Brian O.',   county = 'Nairobi', role = 'tutor' where id = tutor;
  update public.profiles set name = 'Stranger',   county = 'Nairobi' where id = stranger;
  update public.profiles set name = 'Terry P.',   county = 'Nairobi', role = 'admin' where id = admin;

  insert into public.tutor_profiles (profile_id, subjects, mode, rate_kes, area) values
    (tutor, array['Mathematics','Physics'], 'both', 600, 'Nairobi')
  returning id into tprof;

  -- ---------- the learner books ----------
  perform set_config('request.jwt.claim.sub', learner::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  insert into public.bookings (learner_id, tutor_id, subject, slot_day, slot_time, mode, minutes)
  values (learner, tprof, 'Mathematics', 'Mon', '4:00–5:00 PM', 'online', 60)
  returning id into bid;

  select * into b from public.bookings where id = bid;
  insert into results (step, want, got, ok) values
    ('a new booking starts Requested', 'Requested', b.status, b.status = 'Requested');

  select count(*) into n from public.session_events where booking_id = bid;
  insert into results (step, want, got, ok) values
    ('the request is recorded once', '1', n::text, n = 1);

  -- ---------- the tutor confirms and starts ----------
  perform set_config('request.jwt.claim.sub', tutor::text, true);
  update public.bookings set status = 'Confirmed' where id = bid;
  perform public.lesson_start(bid);

  select * into b from public.bookings where id = bid;
  insert into results (step, want, got, ok) values
    ('lesson_start moves it to Running', 'Running', b.status, b.status = 'Running'),
    ('lesson_start stamps started_at', 'set', coalesce(b.started_at::text, 'null'), b.started_at is not null);

  -- a live lesson can be extended, and the extension is capped
  perform public.lesson_extend(bid, 15);
  select * into b from public.bookings where id = bid;
  insert into results (step, want, got, ok) values
    ('lesson_extend adds the minutes', '15', coalesce(b.extra_minutes, 0)::text, coalesce(b.extra_minutes, 0) = 15);

  -- ---------- the wrong person cannot touch it ----------
  perform set_config('request.jwt.claim.sub', stranger::text, true);
  r := public.lesson_role(bid);
  insert into results (step, want, got, ok) values
    ('a stranger gets no role on the room', 'null', coalesce(r, 'null'), r is null);
  begin
    perform public.lesson_start(bid);
    insert into results (step, want, got, ok) values
      ('a stranger cannot start it', 'refused', 'allowed', false);
  exception when others then
    insert into results (step, want, got, ok) values
      ('a stranger cannot start it', 'refused', 'refused', true);
  end;

  -- ---------- the tutor ends it; the price comes from the clock ----------
  /* the clock is the price, so move the start back an hour first: finishing a
     lesson that began 30 seconds ago is correctly worth KES 10, not KES 600 */
  perform set_config('request.jwt.claim.sub', '', true);
  update public.bookings set started_at = now() - interval '60 minutes' where id = bid;
  perform set_config('request.jwt.claim.sub', tutor::text, true);
  perform public.lesson_finish(bid);
  select * into b from public.bookings where id = bid;

  fee := public.pf_session_fee(600, 60, 15, b.started_at, b.ended_at);
  insert into results (step, want, got, ok) values
    ('lesson_finish moves it to Ended', 'Ended', b.status, b.status = 'Ended'),
    ('the fee is the rate × the minutes used', '600', coalesce(b.fee_kes, fee)::text, coalesce(b.fee_kes, fee) = 600);

  -- ---------- both sides sign the settlement ----------
  perform public.lesson_settle_open(bid);
  select * into st from public.lesson_settlements where booking_id = bid;
  amt := st.amount_kes;
  insert into results (step, want, got, ok) values
    ('opening a settlement prices it from the clock', '600', amt::text, amt = 600),
    ('neither side has signed yet', 'null', coalesce(st.agreed_at::text, 'null'), st.agreed_at is null);

  perform public.lesson_sign(bid, '{"d":"M 10 10 L 40 40 L 80 20"}'::jsonb, 'Brian O.');
  select * into st from public.lesson_settlements where booking_id = bid;
  insert into results (step, want, got, ok) values
    ('the tutor signature is stored', 'set', coalesce(st.tutor_signed_at::text, 'null'), st.tutor_signed_at is not null),
    ('one signature is not an agreement', 'null', coalesce(st.agreed_at::text, 'null'), st.agreed_at is null);

  perform set_config('request.jwt.claim.sub', learner::text, true);
  perform public.lesson_sign(bid, '{"d":"M 5 60 L 90 12 L 120 48"}'::jsonb, 'Wanjiku M.');
  select * into st from public.lesson_settlements where booking_id = bid;
  insert into results (step, want, got, ok) values
    ('two signatures agree the figure', 'set', coalesce(st.agreed_at::text, 'null'), st.agreed_at is not null);

  -- ---------- the money lands, once ----------
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.payments (booking_id, learner_id, tutor_id, amount_kes, msisdn_masked, status, mode, mpesa_receipt)
  values (bid, learner, tprof, amt, '2547•••678', 'success', 'mpesa', 'QK71ABC2XZ');

  select * into b from public.bookings where id = bid;
  insert into results (step, want, got, ok) values
    ('a successful payment marks the lesson Paid', 'Paid', b.status, b.status = 'Paid'),
    ('the paid amount is the settled amount, not the request', amt::text, coalesce(b.fee_kes, 0)::text, coalesce(b.fee_kes, 0) = amt);

  select count(*) into n from public.payments where booking_id = bid;
  insert into results (step, want, got, ok) values
    ('one booking, one payment row', '1', n::text, n = 1);

  -- a second success for the same lesson must be impossible
  begin
    insert into public.payments (booking_id, learner_id, tutor_id, amount_kes, msisdn_masked, status, mode, mpesa_receipt)
    values (bid, learner, tprof, amt, '2547•••678', 'success', 'mpesa', 'QK71ABC2XZ2');
    insert into results (step, want, got, ok) values
      ('a lesson cannot be paid twice', 'refused', 'allowed', false);
  exception when others then
    insert into results (step, want, got, ok) values
      ('a lesson cannot be paid twice', 'refused', 'refused', true);
  end;

  -- ---------- one admin can make another, within limits ----------
  perform set_config('request.jwt.claim.sub', admin::text, true);
  perform public.pf_set_role(stranger, 'admin');
  insert into results (step, want, got, ok) values (
    'an admin can make another account an admin', 'admin',
    (select role::text from public.profiles where id = stranger),
    (select role::text from public.profiles where id = stranger) = 'admin'
  );
  insert into results (step, want, got, ok) values (
    'the change is written into the trail', '1',
    (select count(*)::text from public.events
      where name = 'role_change' and props->>'profile' = stranger::text),
    (select count(*) from public.events
      where name = 'role_change' and props->>'profile' = stranger::text) = 1
  );

  begin
    perform public.pf_set_role(admin, 'student');
    insert into results (step, want, got, ok) values ('nobody can demote themselves', 'refused', 'allowed', false);
  exception when others then
    insert into results (step, want, got, ok) values ('nobody can demote themselves', 'refused', 'refused', true);
  end;

  perform set_config('request.jwt.claim.sub', learner::text, true);
  begin
    perform public.pf_set_role(tutor, 'admin');
    insert into results (step, want, got, ok) values ('a learner cannot promote anybody', 'refused', 'allowed', false);
  exception when others then
    insert into results (step, want, got, ok) values ('a learner cannot promote anybody', 'refused', 'refused', true);
  end;

  /* the last active admin: suspend the second one, then try to demote them */
  perform set_config('request.jwt.claim.sub', '', true);
  update public.profiles set suspended = true where id = stranger;
  perform set_config('request.jwt.claim.sub', admin::text, true);
  begin
    perform public.pf_set_role(stranger, 'student');
    insert into results (step, want, got, ok) values ('the last active admin cannot be removed', 'refused', 'allowed', false);
  exception when others then
    insert into results (step, want, got, ok) values ('the last active admin cannot be removed', 'refused', 'refused', true);
  end;

  -- ---------- refunds: the learner asks, an admin decides ----------
  /* one booking taken all the way to Ended by the two participants */
  perform set_config('request.jwt.claim.sub', learner::text, true);
  insert into public.bookings (learner_id, tutor_id, subject, slot_day, slot_time, mode, minutes)
  values (learner, (select id from public.tutor_profiles where profile_id = tutor limit 1),
          'Mathematics', 'Sat', '9:00–11:00 AM', 'Online', 60)
  returning id into bid;
  update public.bookings set status = 'Confirmed', minutes = 60 where id = bid;
  update public.bookings set status = 'Running' where id = bid;
  update public.bookings set status = 'Ended' where id = bid;

  /* a refund cannot be asked for before the session has ended */
  perform set_config('request.jwt.claim.sub', learner::text, true);
  insert into public.bookings (learner_id, tutor_id, subject, slot_day, slot_time, mode, minutes)
  values (learner, (select id from public.tutor_profiles where profile_id = tutor limit 1),
          'Physics', 'Sun', '9:00–11:00 AM', 'Online', 60)
  returning id into early_bid;
  begin
    perform public.pf_request_refund(early_bid, 'the tutor never joined at all');
    insert into results (step, want, got, ok) values ('a refund before the session ends is refused', 'refused', 'allowed', false);
  exception when others then
    insert into results (step, want, got, ok) values ('a refund before the session ends is refused', 'refused', 'refused', true);
  end;

  /* the learner asks on their own booking */
  perform set_config('request.jwt.claim.sub', learner::text, true);
  b := public.pf_request_refund(bid, 'the tutor joined 25 minutes late and left early');
  insert into results (step, want, got, ok) values
    ('the learner can ask for a refund once it has ended', 'Refund requested', b.status::text,
     b.status::text = 'Refund requested');
  insert into results (step, want, got, ok) values
    ('the request starts a 72-hour clock', '72',
     round(extract(epoch from (b.refund_due_at - b.refund_asked_at)) / 3600)::text,
     round(extract(epoch from (b.refund_due_at - b.refund_asked_at)) / 3600) = 72);
  insert into results (step, want, got, ok) values
    ('the reason is kept on the row', 'y', case when b.refund_reason like '%25 minutes late%' then 'y' else 'n' end,
     b.refund_reason like '%25 minutes late%');

  /* a tutor cannot decide their own case */
  perform set_config('request.jwt.claim.sub', tutor::text, true);
  begin
    perform public.pf_resolve_refund(bid, 'pay_tutor', 'I taught it');
    insert into results (step, want, got, ok) values ('a tutor cannot decide a refund', 'refused', 'allowed', false);
  exception when others then
    insert into results (step, want, got, ok) values ('a tutor cannot decide a refund', 'refused', 'refused', true);
  end;

  /* an admin refunds it */
  perform set_config('request.jwt.claim.sub', admin::text, true);
  b := public.pf_resolve_refund(bid, 'refund', 'Confirmed with the learner.');
  insert into results (step, want, got, ok) values
    ('an admin can approve the refund', 'Refunded', b.status::text, b.status::text = 'Refunded');
  insert into results (step, want, got, ok) values
    ('the decision is stamped', 'y', case when b.refund_decided_at is not null then 'y' else 'n' end,
     b.refund_decided_at is not null);
  insert into results (step, want, got, ok) values
    ('the decision is in the trail', '1',
     (select count(*)::text from public.events where name = 'refund_decided' and props->>'booking' = bid::text),
     (select count(*) from public.events where name = 'refund_decided' and props->>'booking' = bid::text) = 1);

  /* and it cannot be decided twice */
  begin
    perform public.pf_resolve_refund(bid, 'refund', 'again');
    insert into results (step, want, got, ok) values ('a decided refund cannot be decided again', 'refused', 'allowed', false);
  exception when others then
    insert into results (step, want, got, ok) values ('a decided refund cannot be decided again', 'refused', 'refused', true);
  end;

  /* the other decision: the tutor taught it, so it settles as Paid */
  /* the same session, paid first and then disputed */
  perform set_config('request.jwt.claim.sub', learner::text, true);
  update public.bookings set status = 'Confirmed' where id = early_bid;
  update public.bookings set status = 'Running' where id = early_bid;
  update public.bookings set status = 'Ended' where id = early_bid;
  update public.bookings set status = 'Paid' where id = early_bid;
  b := public.pf_request_refund(early_bid, 'I do not think that was a full hour');
  perform set_config('request.jwt.claim.sub', admin::text, true);
  b := public.pf_resolve_refund(early_bid, 'pay_tutor', 'The tutor sent the recording.');
  insert into results (step, want, got, ok) values
    ('an admin can back the tutor instead', 'Paid', b.status::text, b.status::text = 'Paid');
  insert into results (step, want, got, ok) values
    ('a refunded session is not reopened by ordering', 'Refunded',
     (select status::text from public.bookings where id = bid),
     (select status::text from public.bookings where id = bid) = 'Refunded');

  -- ---------- the room is closed to a bystander ----------
  perform set_config('request.jwt.claim.sub', stranger::text, true);
  j := public.lesson_brief(bid);
  insert into results (step, want, got, ok) values
    ('a stranger gets no room brief', 'null', coalesce(j::text, 'null'), j is null);
end $$;

\pset border 2
select case when ok then 'ok  ' else 'FAIL' end as result, step, want, got
  from results order by n;

do $$
declare bad integer;
begin
  select count(*) into bad from results where not ok;
  if bad > 0 then raise exception '% behaviour check(s) failed', bad; end if;
  raise notice 'all % behaviour checks passed', (select count(*) from results);
end $$;
