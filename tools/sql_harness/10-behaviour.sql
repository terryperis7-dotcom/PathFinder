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
  outsider uuid := '99999999-9999-4999-8999-999999999999';
  tprof    uuid;
  bid      bigint;
  early_bid bigint;
  board_bid bigint;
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
    /* the console account IS the platform owner: since v39 only the owner may
       grant or remove administrator access, and the guard recognises the owner
       by this address (see public.is_owner()). */
    (admin,   'terryperis7@gmail.com'),
    (outsider,'outsider@harness.test');

  /* ---------- sign-up cannot choose a role ----------
     The page used to offer Student / Tutor / Admin and pass the answer through
     to the auth metadata; anyone who could post to the sign-up endpoint could
     hand themselves the console. The trigger now writes 'student' and ignores
     the metadata. This tries the attack directly, on the database, without the
     browser — the only place it can really be stopped. */
  insert into auth.users (id, email, raw_user_meta_data) values
    ('55555555-5555-4555-8555-555555555555', 'sneaky-admin@harness.test', '{"role":"admin"}'::jsonb),
    ('66666666-6666-4666-8666-666666666666', 'sneaky-tutor@harness.test', '{"role":"tutor"}'::jsonb);
  insert into results (step, want, got, ok) values
    ('signing up as admin creates a learner', 'student',
     (select role::text from public.profiles where email = 'sneaky-admin@harness.test'),
     (select role from public.profiles where email = 'sneaky-admin@harness.test') = 'student');
  /* v38: the tutor door is real now — the role is theirs to choose at sign-up,
     and it stays unverified until a reviewer records the four checks */
  insert into results (step, want, got, ok) values
    ('signing up as a tutor creates a tutor', 'tutor',
     (select role::text from public.profiles where email = 'sneaky-tutor@harness.test'),
     (select role from public.profiles where email = 'sneaky-tutor@harness.test') = 'tutor');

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

  -- ---------- the tutor confirms, the learner pays, and only then it starts ----------
  perform set_config('request.jwt.claim.sub', tutor::text, true);
  update public.bookings set status = 'Confirmed' where id = bid;

  /* v40: money before minutes. The clock must refuse a lesson nobody has paid for. */
  insert into results (step, want, got, ok) values
    ('an unpaid lesson is not marked paid', 'n',
     case when public.pf_session_paid(bid) then 'y' else 'n' end,
     public.pf_session_paid(bid) = false);
  begin
    perform public.lesson_start(bid);
    insert into results (step, want, got, ok) values
      ('a lesson nobody paid for cannot start', 'refused', 'allowed', false);
  exception when others then
    insert into results (step, want, got, ok) values
      ('a lesson nobody paid for cannot start', 'refused', 'refused', true);
  end;

  -- the learner pays PathFinder before the class: one successful row, 600.
  -- Phase 1 (S1): the browser may no longer insert a payment, so the row is
  -- written the way the payment function writes it — with no `sub` claim, which
  -- is the service role. Everything after this line still runs as the learner.
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.payments (booking_id, learner_id, tutor_id, amount_kes, msisdn_masked, status, mode, mpesa_receipt)
  values (bid, learner, tprof, 600, '2547•••678', 'success', 'mpesa', 'QK70PREPAY');
  perform set_config('request.jwt.claim.sub', learner::text, true);
  insert into results (step, want, got, ok) values
    ('paying before the class makes the lesson payable', 'y',
     case when public.pf_session_paid(bid) then 'y' else 'n' end,
     public.pf_session_paid(bid));

  perform set_config('request.jwt.claim.sub', tutor::text, true);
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

  -- ---------- the money was taken before the class, once ----------
  select count(*) into n from public.payments where booking_id = bid;
  insert into results (step, want, got, ok) values
    ('one booking, one payment row', '1', n::text, n = 1);

  /* v40: the fee is taken before the room opens, so a second success — after
     the lesson, or from a retried prompt — must be impossible */
  begin
    /* again the payment function's write, so the refusal that is checked here is
       the one-success-per-session index and not the S1 door */
    perform set_config('request.jwt.claim.sub', '', true);
    insert into public.payments (booking_id, learner_id, tutor_id, amount_kes, msisdn_masked, status, mode, mpesa_receipt)
    values (bid, learner, tprof, amt, '2547•••678', 'success', 'mpesa', 'QK71ABC2XZ2');
    perform set_config('request.jwt.claim.sub', learner::text, true);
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

  /* ---------- a tutor signs up, and the console cannot make one ----------
     v38: the two doors. A person who teaches signs up as a tutor and the
     unverified row the directory reads is created with them — that is what makes
     them findable on the day they join. The console may grant administrator
     access and nothing else. */
  insert into auth.users (id, email, raw_user_meta_data) values
    ('77777777-7777-4777-8777-777777777777', 'joins-to-teach@harness.test',
     '{"name":"Joins To Teach","role":"tutor","county":"Nairobi","subjects":["Chemistry","Physics"]}'::jsonb);

  insert into results (step, want, got, ok) values
    ('signing up as a tutor creates a tutor account', 'tutor',
     (select role::text from public.profiles where id = '77777777-7777-4777-8777-777777777777'),
     (select role from public.profiles where id = '77777777-7777-4777-8777-777777777777') = 'tutor');
  insert into results (step, want, got, ok) values
    ('and the tutor record the directory reads', 'y',
     case when exists (select 1 from public.tutor_profiles
                        where profile_id = '77777777-7777-4777-8777-777777777777') then 'y' else 'n' end,
     exists (select 1 from public.tutor_profiles where profile_id = '77777777-7777-4777-8777-777777777777'));
  insert into results (step, want, got, ok) values
    ('with the subjects they said they teach', 'Chemistry,Physics',
     (select array_to_string(subjects, ',') from public.tutor_profiles
       where profile_id = '77777777-7777-4777-8777-777777777777'),
     (select subjects from public.tutor_profiles
       where profile_id = '77777777-7777-4777-8777-777777777777') = array['Chemistry','Physics']);
  insert into results (step, want, got, ok) values
    ('the role alone verifies nothing', 'f',
     (select (check_tsc or check_id or check_conduct or check_safe)::text
        from public.tutor_profiles where profile_id = '77777777-7777-4777-8777-777777777777'),
     not (select check_tsc or check_id or check_conduct or check_safe
            from public.tutor_profiles where profile_id = '77777777-7777-4777-8777-777777777777'));
  /* v39: the public directory is VERIFIED tutors only (schema.sql > tutor_directory).
     Signing up creates the row the console works from; the four checks are what
     put somebody in front of learners. Both halves are asserted, because "I
     signed up and nobody can see me" and "anybody can list themselves" are the
     two ways this goes wrong. */
  insert into results (step, want, got, ok) values
    ('a tutor who signs up is findable by the console', 'y',
     case when exists (select 1 from public.tutor_profiles
                        where profile_id = '77777777-7777-4777-8777-777777777777') then 'y' else 'n' end,
     exists (select 1 from public.tutor_profiles
              where profile_id = '77777777-7777-4777-8777-777777777777'));
  insert into results (step, want, got, ok) values
    ('and is NOT in the public directory until the four checks are recorded', 'n',
     case when exists (select 1 from public.tutor_directory
                        where profile_id = '77777777-7777-4777-8777-777777777777') then 'y' else 'n' end,
     not exists (select 1 from public.tutor_directory
                  where profile_id = '77777777-7777-4777-8777-777777777777'));
  insert into results (step, want, got, ok) values
    ('and the listing view says exactly why', 'waiting on a check the console records',
     (select why from public.v_tutor_listing where name = 'Joins To Teach'),
     (select why from public.v_tutor_listing where name = 'Joins To Teach') = 'waiting on a check the console records');

  /* the console records the four checks, one door each, and the stamp follows */
  perform set_config('request.jwt.claim.sub', admin::text, true);
  perform public.pf_record_check(
    (select id from public.tutor_profiles where profile_id = '77777777-7777-4777-8777-777777777777'), 'tsc', true);
  perform public.pf_record_check(
    (select id from public.tutor_profiles where profile_id = '77777777-7777-4777-8777-777777777777'), 'id', true);
  perform public.pf_record_check(
    (select id from public.tutor_profiles where profile_id = '77777777-7777-4777-8777-777777777777'), 'conduct', true);
  insert into results (step, want, got, ok) values
    ('three of four is still not verified', 'n',
     case when exists (select 1 from public.tutor_directory
                        where profile_id = '77777777-7777-4777-8777-777777777777') then 'y' else 'n' end,
     not exists (select 1 from public.tutor_directory
                  where profile_id = '77777777-7777-4777-8777-777777777777'));
  j := public.pf_record_check(
    (select id from public.tutor_profiles where profile_id = '77777777-7777-4777-8777-777777777777'), 'safe', true);
  insert into results (step, want, got, ok) values
    ('the fourth check stamps the verification date', 'y',
     case when (j->>'verified_at') is not null then 'y' else 'n' end,
     (j->>'verified_at') is not null);
  insert into results (step, want, got, ok) values
    ('and that is what puts the tutor in front of learners', 'y',
     case when exists (select 1 from public.tutor_directory
                        where profile_id = '77777777-7777-4777-8777-777777777777') then 'y' else 'n' end,
     exists (select 1 from public.tutor_directory
              where profile_id = '77777777-7777-4777-8777-777777777777'));
  insert into results (step, want, got, ok) values
    ('the trail records who verified them', 'y',
     case when exists (select 1 from public.events
                        where name = 'tutor_verified'
                          and props->>'profile' = '77777777-7777-4777-8777-777777777777') then 'y' else 'n' end,
     exists (select 1 from public.events
              where name = 'tutor_verified'
                and props->>'profile' = '77777777-7777-4777-8777-777777777777'));
  /* revoking one check takes them out again, in the same statement */
  perform public.pf_record_check(
    (select id from public.tutor_profiles where profile_id = '77777777-7777-4777-8777-777777777777'), 'conduct', false);
  insert into results (step, want, got, ok) values
    ('revoking a check removes the listing at once', 'n',
     case when exists (select 1 from public.tutor_directory
                        where profile_id = '77777777-7777-4777-8777-777777777777') then 'y' else 'n' end,
     not exists (select 1 from public.tutor_directory
                  where profile_id = '77777777-7777-4777-8777-777777777777'));
  perform public.pf_record_check(
    (select id from public.tutor_profiles where profile_id = '77777777-7777-4777-8777-777777777777'), 'conduct', true);
  /* only an admin may record one */
  perform set_config('request.jwt.claim.sub', learner::text, true);
  begin
    perform public.pf_record_check(
      (select id from public.tutor_profiles where profile_id = '77777777-7777-4777-8777-777777777777'), 'conduct', true);
    insert into results (step, want, got, ok) values ('a learner cannot record a check', 'refused', 'allowed', false);
  exception when others then
    insert into results (step, want, got, ok) values ('a learner cannot record a check', 'refused', 'refused', true);
  end;
  perform set_config('request.jwt.claim.sub', admin::text, true);

  /* a browser asking for admin still gets a learner */
  insert into auth.users (id, email, raw_user_meta_data) values
    ('abababab-abab-4bab-8bab-abababababab', 'wants-admin@harness.test', '{"role":"admin"}'::jsonb);
  insert into results (step, want, got, ok) values
    ('a sign-up asking for admin is stored as a learner', 'student',
     (select role::text from public.profiles where id = 'abababab-abab-4bab-8bab-abababababab'),
     (select role from public.profiles where id = 'abababab-abab-4bab-8bab-abababababab') = 'student');

  /* the console cannot hand out the tutor role */
  perform set_config('request.jwt.claim.sub', admin::text, true);
  begin
    perform public.pf_set_role(learner, 'tutor');
    insert into results (step, want, got, ok) values ('the console cannot make somebody a tutor', 'refused', 'allowed', false);
  exception when others then
    insert into results (step, want, got, ok) values ('the console cannot make somebody a tutor', 'refused', 'refused', true);
  end;
  begin
    perform public.pf_set_role('77777777-7777-4777-8777-777777777777', 'student');
    insert into results (step, want, got, ok) values ('and cannot take the role back off a tutor', 'refused', 'allowed', false);
  exception when others then
    insert into results (step, want, got, ok) values ('and cannot take the role back off a tutor', 'refused', 'refused', true);
  end;
  /* it can still hand out administrator access, which is the one it needs */
  insert into auth.users (id, email) values
    ('cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcdcd', 'second-admin@harness.test');
  perform public.pf_set_role('cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcdcd', 'admin');
  insert into results (step, want, got, ok) values
    ('the console can still make somebody an admin', 'admin',
     (select role::text from public.profiles where id = 'cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcdcd'),
     (select role from public.profiles where id = 'cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcdcd') = 'admin');
  /* put the count back: the last-admin checks further down depend on it */
  perform public.pf_set_role('cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcdcd', 'student');

  /* ---------- v39: administrator access belongs to the owner ----------
     An ordinary admin (the account the owner promoted above) may run the
     platform — suspensions, reports, verification, deleting a learner — but may
     not touch administrator access, and may not delete the owner. That is the
     guard their own migration installs (is_owner + guard_profile). */
  perform set_config('request.jwt.claim.sub', stranger::text, true);
  begin
    perform public.pf_set_role(learner, 'admin');
    insert into results (step, want, got, ok) values ('an ordinary admin cannot make another admin', 'refused', 'allowed', false);
  exception when others then
    insert into results (step, want, got, ok) values ('an ordinary admin cannot make another admin', 'refused', 'refused', true);
  end;
  begin
    perform public.pf_set_role(admin, 'student');
    insert into results (step, want, got, ok) values ('an ordinary admin cannot demote the owner', 'refused', 'allowed', false);
  exception when others then
    insert into results (step, want, got, ok) values ('an ordinary admin cannot demote the owner', 'refused', 'refused', true);
  end;
  begin
    perform public.pf_ban_user(admin, 'trying it on');
    insert into results (step, want, got, ok) values ('an ordinary admin cannot delete the owner', 'refused', 'allowed', false);
  exception when others then
    insert into results (step, want, got, ok) values ('an ordinary admin cannot delete the owner', 'refused', 'refused', true);
  end;
  /* and a plain profile update cannot walk around the functions either */
  begin
    update public.profiles set role = 'admin' where id = learner;
    insert into results (step, want, got, ok)
      values ('an ordinary admin cannot promote with a bare column write', 'student',
              (select role::text from public.profiles where id = learner),
              (select role from public.profiles where id = learner) = 'student');
  exception when others then
    insert into results (step, want, got, ok) values ('an ordinary admin cannot promote with a bare column write', 'student', 'refused', true);
  end;
  /* the owner, from the top, is still protected from being removed */
  perform set_config('request.jwt.claim.sub', admin::text, true);
  begin
    perform public.pf_set_role(admin, 'student');
    insert into results (step, want, got, ok) values ('the owner cannot demote themselves', 'refused', 'allowed', false);
  exception when others then
    insert into results (step, want, got, ok) values ('the owner cannot demote themselves', 'refused', 'refused', true);
  end;
  insert into results (step, want, got, ok) values
    ('and is still the owner afterwards', 'admin',
     (select role::text from public.profiles where id = admin),
     (select role from public.profiles where id = admin) = 'admin');

  /* ---------- the public tutor directory ----------
     profiles is private, so this view is the only way a learner can read a
     tutor's name. It must carry a real tutor, drop a suspended one, and never
     carry a demonstration account. */
  /* verified the way the console verifies somebody: four checks through the one
     door, and the stamp follows (v39), because this directory is verified tutors
     only */
  perform set_config('request.jwt.claim.sub', admin::text, true);
  perform public.pf_record_check((select id from public.tutor_profiles where profile_id = tutor limit 1), 'tsc', true);
  perform public.pf_record_check((select id from public.tutor_profiles where profile_id = tutor limit 1), 'id', true);
  perform public.pf_record_check((select id from public.tutor_profiles where profile_id = tutor limit 1), 'conduct', true);
  perform public.pf_record_check((select id from public.tutor_profiles where profile_id = tutor limit 1), 'safe', true);
  insert into results (step, want, got, ok) values
    ('a verified tutor appears in the public directory', 'y',
     case when exists (select 1 from public.tutor_directory where profile_id = tutor) then 'y' else 'n' end,
     exists (select 1 from public.tutor_directory where profile_id = tutor));

  update public.tutor_profiles set suspended = true where profile_id = tutor;
  insert into results (step, want, got, ok) values
    ('a suspended tutor disappears from it', 'n',
     case when exists (select 1 from public.tutor_directory where profile_id = tutor) then 'y' else 'n' end,
     not exists (select 1 from public.tutor_directory where profile_id = tutor));
  update public.tutor_profiles set suspended = false where profile_id = tutor;

  insert into auth.users (id, email) values
    ('88888888-8888-4888-8888-888888888888', 'sample-tutor@harness.test');
  update public.profiles set role = 'tutor', demo = true
   where id = '88888888-8888-4888-8888-888888888888';
  insert into public.tutor_profiles (profile_id, subjects, rate_kes)
  values ('88888888-8888-4888-8888-888888888888', array['Mathematics'], 450);
  insert into results (step, want, got, ok) values
    ('a demonstration account never appears in it', 'n',
     case when exists (select 1 from public.tutor_directory
                        where profile_id = '88888888-8888-4888-8888-888888888888') then 'y' else 'n' end,
     not exists (select 1 from public.tutor_directory
                  where profile_id = '88888888-8888-4888-8888-888888888888'));

  /* and it carries no contact details at all */
  insert into results (step, want, got, ok) values
    ('the directory carries no email column', 'no',
     case when exists (select 1 from information_schema.columns
                        where table_schema = 'public' and table_name = 'tutor_directory'
                          and column_name = 'email') then 'email' else 'no' end,
     not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'tutor_directory'
                    and column_name = 'email'));

  /* ---------- a tutor's own rate ----------
     The column was once constrained to 350–600 while the interface offers
     300–2500, so a tutor who saved 800 was refused by the database and their
     details silently stayed behind. The bounds must match the interface, and
     must still be bounds. */
  perform set_config('request.jwt.claim.sub', tutor::text, true);
  update public.tutor_profiles set rate_kes = 800 where profile_id = tutor;
  insert into results (step, want, got, ok) values
    ('a tutor may publish a rate the interface offers', '800',
     (select rate_kes::text from public.tutor_profiles where profile_id = tutor),
     (select rate_kes from public.tutor_profiles where profile_id = tutor) = 800);
  insert into results (step, want, got, ok) values
    ('and the directory shows that rate to learners', 'y',
     case when exists (select 1 from public.tutor_directory
                        where profile_id = tutor and rate_kes = 800) then 'y' else 'n' end,
     exists (select 1 from public.tutor_directory where profile_id = tutor and rate_kes = 800));

  /* and a rate outside the interface's range is still refused */
  begin
    update public.tutor_profiles set rate_kes = 5000 where profile_id = tutor;
    insert into results (step, want, got, ok) values ('a rate above the ceiling is refused', 'refused', 'allowed', false);
  exception when others then
    insert into results (step, want, got, ok) values ('a rate above the ceiling is refused', 'refused', 'refused', true);
  end;
  update public.tutor_profiles set rate_kes = 450 where profile_id = tutor;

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

  -- ---------- the session board: what a participant can read back ----------
  /* bookings and the chat were write-only from the browser: a row carries two
     ids, profiles is private, so neither side could put a name on the other.
     session_board and session_messages carry the names and are filtered inside
     the view itself. */
  perform set_config('request.jwt.claim.sub', learner::text, true);
  insert into public.bookings (learner_id, tutor_id, subject, slot_day, slot_time, mode, minutes)
  values (learner, (select id from public.tutor_profiles where profile_id = tutor limit 1),
          'Chemistry', 'Mon', '4:00–6:00 PM', 'Online', 60)
  returning id into board_bid;

  insert into results (step, want, got, ok) values
    ('a learner reads their own session back', 'y',
     case when exists (select 1 from public.session_board where id = board_bid) then 'y' else 'n' end,
     exists (select 1 from public.session_board where id = board_bid));
  insert into results (step, want, got, ok) values
    ('and it carries the tutor''s name', 'y',
     case when exists (select 1 from public.session_board
                        where id = board_bid and coalesce(tutor_name, '') <> '') then 'y' else 'n' end,
     exists (select 1 from public.session_board where id = board_bid and coalesce(tutor_name, '') <> ''));
  insert into results (step, want, got, ok) values
    ('and the learner''s name', 'y',
     case when exists (select 1 from public.session_board
                        where id = board_bid and coalesce(learner_name, '') <> '') then 'y' else 'n' end,
     exists (select 1 from public.session_board where id = board_bid and coalesce(learner_name, '') <> ''));

  /* the tutor sees the same session, and the chat, with names on it */
  perform set_config('request.jwt.claim.sub', tutor::text, true);
  insert into results (step, want, got, ok) values
    ('the tutor sees the same session on their side', 'y',
     case when exists (select 1 from public.session_board where id = board_bid) then 'y' else 'n' end,
     exists (select 1 from public.session_board where id = board_bid));
  perform public.send_message(board_bid, 'See you at four, bring the past papers.');
  insert into results (step, want, got, ok) values
    ('a message comes back with the sender''s name', 'y',
     case when exists (select 1 from public.session_messages
                        where booking_id = board_bid and coalesce(sender_name, '') <> '') then 'y' else 'n' end,
     exists (select 1 from public.session_messages where booking_id = board_bid and coalesce(sender_name, '') <> ''));

  /* a message the filter blocked never reaches the other side */
  perform public.send_message(board_bid, 'Call me on 0712345678');
  insert into results (step, want, got, ok) values
    ('a blocked message never reaches the chat', '0',
     (select count(*)::text from public.session_messages where booking_id = board_bid and body like '%0712%'),
     (select count(*) from public.session_messages where booking_id = board_bid and body like '%0712%') = 0);

  /* somebody who is not in the session reads nothing at all — and this is a
     plain learner, not the account the role tests promoted to admin, because an
     admin is allowed to see a dispute */
  perform set_config('request.jwt.claim.sub', outsider::text, true);
  insert into results (step, want, got, ok) values
    ('a stranger reads no session at all', '0',
     (select count(*)::text from public.session_board where id = board_bid),
     (select count(*) from public.session_board where id = board_bid) = 0);
  insert into results (step, want, got, ok) values
    ('and no messages from it', '0',
     (select count(*)::text from public.session_messages where booking_id = board_bid),
     (select count(*) from public.session_messages where booking_id = board_bid) = 0);

  /* the admin is the one exception, because the console has to see a dispute */
  perform set_config('request.jwt.claim.sub', admin::text, true);
  insert into results (step, want, got, ok) values
    ('an admin can read a session they are not in', 'y',
     case when exists (select 1 from public.session_board where id = board_bid) then 'y' else 'n' end,
     exists (select 1 from public.session_board where id = board_bid));

  -- ---------- refunds: the learner asks, an admin decides ----------
  /* one booking taken all the way to Ended by the two participants */
  perform set_config('request.jwt.claim.sub', learner::text, true);
  insert into public.bookings (learner_id, tutor_id, subject, slot_day, slot_time, mode, minutes)
  values (learner, (select id from public.tutor_profiles where profile_id = tutor limit 1),
          'Mathematics', 'Sat', '9:00–11:00 AM', 'Online', 60)
  returning id into bid;
  /* the tutor accepts, which is who the lifecycle says may: a learner confirming
     their own request only ever passed here because a leaked pf.system flag made
     every actor look like the system */
  perform set_config('request.jwt.claim.sub', tutor::text, true);
  update public.bookings set status = 'Confirmed', minutes = 60 where id = bid;
  update public.bookings set status = 'Running' where id = bid;
  perform set_config('request.jwt.claim.sub', learner::text, true);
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
  perform set_config('request.jwt.claim.sub', tutor::text, true);
  update public.bookings set status = 'Confirmed' where id = early_bid;
  perform set_config('request.jwt.claim.sub', learner::text, true);
  update public.bookings set status = 'Running' where id = early_bid;
  update public.bookings set status = 'Ended' where id = early_bid;
  /* Paid is the system's word, not a page's: the money row is what says it.
     Phase 1 (S1): written as the payment function writes it. */
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.payments (booking_id, learner_id, tutor_id, amount_kes, msisdn_masked, status, mode, mpesa_receipt)
  values (early_bid, learner, tprof, 600, '2547•••678', 'success', 'mpesa', 'QK70SECOND');
  perform set_config('request.jwt.claim.sub', learner::text, true);
  b := public.pf_request_refund(early_bid, 'I do not think that was a full hour');
  perform set_config('request.jwt.claim.sub', admin::text, true);
  b := public.pf_resolve_refund(early_bid, 'pay_tutor', 'The tutor sent the recording.');
  insert into results (step, want, got, ok) values
    ('an admin can back the tutor instead', 'Paid', b.status::text, b.status::text = 'Paid');
  insert into results (step, want, got, ok) values
    ('a refunded session is not reopened by ordering', 'Refunded',
     (select status::text from public.bookings where id = bid),
     (select status::text from public.bookings where id = bid) = 'Refunded');

  -- ---------- v38: a ban deletes the account, and says so in the trail ----------
  insert into auth.users (id, email) values
    ('dededede-dede-4ded-8ded-dededededede', 'banned@harness.test');
  update public.profiles set name = 'Banned Person' where id = 'dededede-dede-4ded-8ded-dededededede';
  perform set_config('request.jwt.claim.sub', admin::text, true);
  r := public.pf_ban_user('dededede-dede-4ded-8ded-dededededede', 'shared contact details after a warning');
  insert into results (step, want, got, ok) values
    ('a ban removes the profile', '0',
     (select count(*)::text from public.profiles where id = 'dededede-dede-4ded-8ded-dededededede'),
     (select count(*) from public.profiles where id = 'dededede-dede-4ded-8ded-dededededede') = 0);
  insert into results (step, want, got, ok) values
    ('and the sign-in itself, so they cannot come back', '0',
     (select count(*)::text from auth.users where id = 'dededede-dede-4ded-8ded-dededededede'),
     (select count(*) from auth.users where id = 'dededede-dede-4ded-8ded-dededededede') = 0);
  insert into results (step, want, got, ok) values
    ('the trail keeps who it was and why', 'y',
     case when exists (select 1 from public.events
                        where name = 'account_deleted'
                          and props->>'email' = 'banned@harness.test'
                          and props->>'reason' like '%contact details%') then 'y' else 'n' end,
     exists (select 1 from public.events where name = 'account_deleted'
              and props->>'email' = 'banned@harness.test'));

  begin
    perform public.pf_ban_user(admin, 'trying it on');
    insert into results (step, want, got, ok) values ('an admin cannot delete their own account', 'refused', 'allowed', false);
  exception when others then
    insert into results (step, want, got, ok) values ('an admin cannot delete their own account', 'refused', 'refused', true);
  end;

  /* the last admin who can still sign in cannot be deleted by somebody else */
  perform set_config('request.jwt.claim.sub', admin::text, true);
  perform public.pf_set_role('cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcdcd', 'admin');
  perform set_config('request.jwt.claim.sub', '', true);
  update public.profiles set suspended = true where id = 'cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcdcd';
  perform set_config('request.jwt.claim.sub', admin::text, true);
  begin
    perform public.pf_ban_user('cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcdcd', 'no reason at all');
    insert into results (step, want, got, ok) values ('the last admin cannot be deleted', 'refused', 'allowed', false);
  exception when others then
    insert into results (step, want, got, ok) values ('the last admin cannot be deleted', 'refused', 'refused', true);
  end;

  /* ---------- v38: the safety onboarding belongs to the account ---------- */
  perform set_config('request.jwt.claim.sub', learner::text, true);
  perform public.pf_onboarded();
  declare
    first_at timestamptz;
  begin
    select onboarded_at into first_at from public.profiles where id = learner;
    perform public.pf_onboarded();
    insert into results (step, want, got, ok) values
      ('finishing the safety check is recorded on the account', 'y',
       case when first_at is not null then 'y' else 'n' end, first_at is not null);
    insert into results (step, want, got, ok) values
      ('and a second visit keeps the first date', 'same',
       case when (select onboarded_at from public.profiles where id = learner) = first_at then 'same' else 'moved' end,
       (select onboarded_at from public.profiles where id = learner) = first_at);
  end;

  /* ---------- v40: the week's payout sheet, and recording it ----------
     The console asks one question per week: what does each tutor get from the
     sessions that were paid for? Money in minus the platform's cut, minus what
     has already been sent. The expectations are read from the payments table
     itself, so the check is about the arithmetic on the sheet, not about how
     many lessons this file happens to have written by now. */
  perform set_config('request.jwt.claim.sub', admin::text, true);
  declare
    wk_from  date := public.pf_week_start(current_date);
    wk_in    integer;
    wk_n     integer;
    sheet    jsonb;
    row_t    jsonb;
    marked   jsonb;
    pct      numeric;
    send     integer;
  begin
    select coalesce(sum(p.amount_kes), 0), count(distinct p.booking_id)::int
      into wk_in, wk_n
      from public.payments p
     where p.tutor_id = tprof
       and p.status = 'success'
       /* the sheet answers for the WEEK the money arrived in, so the expectation
          has to read the same seven days. This said (wk_from + 1) — one day — so
          the sheet was compared against a window that only contained Monday, and
          every run from Tuesday onwards reported nine failures. */
       and p.created_at >= wk_from::timestamptz
       and p.created_at <  (wk_from + 7)::timestamptz;

    sheet := public.pf_admin_payouts(wk_from, wk_from + 6);
    pct   := coalesce((sheet->>'commission_pct')::numeric, 10);
    select t into row_t from jsonb_array_elements(sheet->'tutors') t
     where (t->>'tutor_id')::uuid = tprof limit 1;

    insert into results (step, want, got, ok) values
      ('the payout sheet is for the week that was asked for', wk_from::text,
       coalesce(sheet->>'from', 'null'), (sheet->>'from')::date = wk_from);
    insert into results (step, want, got, ok) values
      ('a tutor with paid lessons this week is on the sheet', 'y',
       case when row_t is null then 'n' else 'y' end, row_t is not null);
    insert into results (step, want, got, ok) values
      ('the sessions counted are the ones paid for', wk_n::text,
       coalesce(row_t->>'sessions', 'null'), coalesce((row_t->>'sessions')::int, -1) = wk_n);
    insert into results (step, want, got, ok) values
      ('the money in is what the learners actually paid', wk_in::text,
       coalesce(row_t->>'gross', 'null'), coalesce((row_t->>'gross')::int, -1) = wk_in);
    insert into results (step, want, got, ok) values
      ('the platform keeps its cut', round(wk_in * pct / 100.0)::int::text,
       coalesce(row_t->>'commission', 'null'),
       coalesce((row_t->>'commission')::int, -1) = round(wk_in * pct / 100.0));
    send := wk_in - round(wk_in * pct / 100.0)::int;
    insert into results (step, want, got, ok) values
      ('the tutor is owed the rest', send::text,
       coalesce(row_t->>'payable', 'null'), coalesce((row_t->>'payable')::int, -1) = send);
    insert into results (step, want, got, ok) values
      ('nothing has been sent yet', '0',
       coalesce(row_t->>'sent', '0'), coalesce((row_t->>'sent')::int, -1) = 0);
    insert into results (step, want, got, ok) values
      ('so the whole payable is due', send::text,
       coalesce(row_t->>'due', 'null'), coalesce((row_t->>'due')::int, -1) = send);
    insert into results (step, want, got, ok) values
      ('and every lesson on the sheet can be opened', wk_n::text,
       jsonb_array_length(coalesce(row_t->'lines', '[]'::jsonb))::text,
       jsonb_array_length(coalesce(row_t->'lines', '[]'::jsonb)) = wk_n);

    marked := public.pf_mark_payout(tprof, wk_from, wk_from + 6, 'HARNESS-REF-1');
    insert into results (step, want, got, ok) values
      ('recording the payout stores the payable amount', send::text,
       coalesce(marked->>'amount', 'null'), coalesce((marked->>'amount')::int, -1) = send);
    insert into results (step, want, got, ok) values
      ('and the reference the admin was handed', 'HARNESS-REF-1',
       coalesce(marked->>'reference', 'null'), marked->>'reference' = 'HARNESS-REF-1');

    sheet := public.pf_admin_payouts(wk_from, wk_from + 6);
    select t into row_t from jsonb_array_elements(sheet->'tutors') t
     where (t->>'tutor_id')::uuid = tprof limit 1;
    insert into results (step, want, got, ok) values
      ('after it is recorded, nothing is due for that week', '0',
       coalesce(row_t->>'due', 'null'), coalesce((row_t->>'due')::int, -1) = 0);
    insert into results (step, want, got, ok) values
      ('and what was sent is what was owed', send::text,
       coalesce(row_t->>'sent', 'null'), coalesce((row_t->>'sent')::int, -1) = send);
    insert into results (step, want, got, ok) values
      ('the lessons are still on the sheet after paying', wk_in::text,
       coalesce(row_t->>'gross', 'null'), coalesce((row_t->>'gross')::int, -1) = wk_in);

    begin
      perform public.pf_mark_payout(tprof, wk_from, wk_from + 6, 'HARNESS-REF-2');
      insert into results (step, want, got, ok) values
        ('the same week cannot be paid twice', 'refused', 'allowed', false);
    exception when others then
      insert into results (step, want, got, ok) values
        ('the same week cannot be paid twice', 'refused', 'refused', true);
    end;

    /* a week with nothing paid in it has nothing to record */
    begin
      perform public.pf_mark_payout(tprof, wk_from + 7, wk_from + 13, 'HARNESS-REF-3');
      insert into results (step, want, got, ok) values
        ('a week with no paid lessons cannot be recorded', 'refused', 'allowed', false);
    exception when others then
      insert into results (step, want, got, ok) values
        ('a week with no paid lessons cannot be recorded', 'refused', 'refused', true);
    end;

    /* a tutor reads their own payouts; and cannot read the whole sheet */
    perform set_config('request.jwt.claim.sub', tutor::text, true);
    insert into results (step, want, got, ok) values
      ('a tutor can read their own payouts', 'y',
       case when jsonb_array_length(public.pf_my_payouts(12)) >= 1 then 'y' else 'n' end,
       jsonb_array_length(public.pf_my_payouts(12)) >= 1);
    begin
      perform public.pf_admin_payouts(wk_from, wk_from + 6);
      insert into results (step, want, got, ok) values
        ('a tutor cannot read the whole payout sheet', 'refused', 'allowed', false);
    exception when others then
      insert into results (step, want, got, ok) values
        ('a tutor cannot read the whole payout sheet', 'refused', 'refused', true);
    end;
  end;


  /* ================= phase 1 · money and the guards around it =================
     Four rules the app depends on, each proved by trying to break it. They run
     last because they leave rows behind on purpose (a refused insert is still a
     refusal) and because they must not disturb the lesson above. */
  declare
    p1_bid   bigint;
    p1_bid2  bigint;
    p1_tut   uuid := tprof;
    n_rows   integer;
    got_stat text;
    got_fee  integer;
    got_min  integer;
    got_end  timestamptz;
    got_subj text;
    unlocked boolean;
  begin
    /* ---- S1 · a learner cannot write a payment row ----
       The old policy let any signed-in learner insert, and the guard turned the
       row into a success with a DEMO receipt. Try exactly that. */
    perform set_config('request.jwt.claim.sub', learner::text, true);
    begin
      insert into public.payments (booking_id, learner_id, tutor_id, amount_kes,
                                   msisdn_masked, status, mode, mpesa_receipt)
      values (bid, learner, p1_tut, 500, '2547•••678', 'success', 'demo', 'DEMO123');
      insert into results (step, want, got, ok)
        values ('S1 · a learner cannot insert a payment', 'refused', 'allowed', false);
    exception when others then
      insert into results (step, want, got, ok)
        values ('S1 · a learner cannot insert a payment', 'refused', 'refused', true);
    end;
    insert into results (step, want, got, ok) values
      ('S1 · and the insert privilege is really gone', 'n',
       case when has_table_privilege('authenticated', 'public.payments', 'insert') then 'y' else 'n' end,
       not has_table_privilege('authenticated', 'public.payments', 'insert'));
    insert into results (step, want, got, ok) values
      ('S1 · and there is no insert policy left on it', '0',
       (select count(*)::text from pg_policies
         where schemaname = 'public' and tablename = 'payments' and cmd = 'INSERT'),
       (select count(*) from pg_policies
         where schemaname = 'public' and tablename = 'payments' and cmd = 'INSERT') = 0);

    /* ---- S2 · a demo row is not money ----
       Written with the service role (no sub claim), which is the only way a row
       gets in now. It must not unlock the lesson and must not appear on the
       payout sheet. */
    /* S3 forces every page-made booking to 'Requested', so the fixture walks the
       legal moves instead of being born Ended: confirmed by the tutor, then run
       and ended by the learner. */
    insert into public.bookings (learner_id, tutor_id, subject, slot_day, slot_time, mode, status, minutes, fee_kes)
    values (learner, p1_tut, 'Demo check', 'Sat', '9:00 AM', 'Online', 'Ended', 60, 500)
    returning id into p1_bid;
    perform set_config('request.jwt.claim.sub', tutor::text, true);
    update public.bookings set status = 'Confirmed' where id = p1_bid;
    perform set_config('request.jwt.claim.sub', learner::text, true);
    update public.bookings set status = 'Running' where id = p1_bid;
    update public.bookings set status = 'Ended' where id = p1_bid;

    perform set_config('request.jwt.claim.sub', '', true);
    /* 20261231: the table itself refuses the row now, whoever is asking */
    begin
      insert into public.payments (booking_id, learner_id, tutor_id, amount_kes,
                                   msisdn_masked, status, mode, mpesa_receipt)
      values (p1_bid, learner, p1_tut, 500, '2547•••678', 'success', 'demo', 'DEMO999');
      insert into results (step, want, got, ok)
        values ('S2 · the ledger refuses a demo receipt', 'refused', 'allowed', false);
    exception when check_violation then
      insert into results (step, want, got, ok)
        values ('S2 · the ledger refuses a demo receipt', 'refused', 'refused', true);
    end;

    insert into results (step, want, got, ok) values
      ('S2 · a demo row does not settle the session', 'Ended',
       (select status::text from public.bookings where id = p1_bid),
       (select status from public.bookings where id = p1_bid) = 'Ended');
    insert into results (step, want, got, ok) values
      ('S2 · and it does not unlock the lesson room', 'n',
       case when public.pf_session_paid(p1_bid) then 'y' else 'n' end,
       public.pf_session_paid(p1_bid) = false);

    /* a demo success on the same session is still invisible to the sheet */
    perform set_config('request.jwt.claim.sub', admin::text, true);
    insert into results (step, want, got, ok) values
      ('S2 · a demo success is not on the payout sheet', '0',
       (select count(*)::text
          from jsonb_array_elements(public.pf_admin_payouts(current_date - 7, current_date + 7)->'tutors') t,
               jsonb_array_elements(t->'lines') l
         where (l->>'mode') = 'demo'),
       (select count(*) from jsonb_array_elements(public.pf_admin_payouts(current_date - 7, current_date + 7)->'tutors') t,
               jsonb_array_elements(t->'lines') l
         where (l->>'mode') = 'demo') = 0);

    /* ---- the rate is the one the learner booked at ---- */
    declare
      asked integer;
      kept  integer;
      cost  integer;
    begin
      perform set_config('request.jwt.claim.sub', '', true);
      update public.tutor_profiles set rate_kes = 450 where id = p1_tut;
      perform set_config('request.jwt.claim.sub', learner::text, true);
      insert into public.bookings (learner_id, tutor_id, subject, slot_day, slot_time, mode, minutes, rate_kes)
      values (learner, p1_tut, 'Rate check', 'Sun', '9:00 AM', 'Online', 60, 1)
      returning id, rate_kes into p1_bid, asked;
      insert into results (step, want, got, ok) values
        ('rate · a request takes the published rate, not the page''s', '450', asked::text, asked = 450);
      perform set_config('request.jwt.claim.sub', tutor::text, true);
      update public.bookings set status = 'Confirmed', rate_kes = 2500 where id = p1_bid returning rate_kes into kept;
      insert into results (step, want, got, ok) values
        ('rate · the tutor cannot rewrite it on the booking', '450', kept::text, kept = 450);
      perform set_config('request.jwt.claim.sub', '', true);
      update public.tutor_profiles set rate_kes = 2500 where id = p1_tut;
      perform set_config('request.jwt.claim.sub', learner::text, true);
      update public.bookings set status = 'Running' where id = p1_bid;
      perform set_config('request.jwt.claim.sub', '', true);
      perform set_config('pf.system', '1', true);
      update public.bookings set started_at = now() - interval '60 minutes' where id = p1_bid;
      perform set_config('pf.system', '', true);
      perform set_config('request.jwt.claim.sub', learner::text, true);
      update public.bookings set status = 'Ended' where id = p1_bid returning fee_kes into cost;
      insert into results (step, want, got, ok) values
        ('rate · raising the published rate mid-session does not change the fee', '450', cost::text, cost = 450);
      perform set_config('request.jwt.claim.sub', '', true);
      update public.tutor_profiles set rate_kes = 450 where id = p1_tut;
    end;

    /* ---- S3 · a booking cannot be created already paid ----
       A learner posts a row that is already Paid, already timed and priced. */
    perform set_config('request.jwt.claim.sub', learner::text, true);
    insert into public.bookings (learner_id, tutor_id, subject, slot_day, slot_time, mode,
                                 status, paid_at, fee_kes, started_at, ended_at, extra_minutes, minutes)
    values (learner, p1_tut, 'Free lesson', 'Sun', '2:00 PM', 'Online',
            'Paid', now(), 0, now() - interval '1 hour', now(), 30, 60)
    returning id, status::text, fee_kes, paid_at, started_at, ended_at, extra_minutes
      into p1_bid, got_stat, got_fee, got_end, got_end, got_end, got_min;

    insert into results (step, want, got, ok) values
      ('S3 · a booking cannot be born Paid', 'Requested',
       (select status::text from public.bookings where id = p1_bid),
       (select status from public.bookings where id = p1_bid) = 'Requested');
    insert into results (step, want, got, ok) values
      ('S3 · nor with a paid_at it chose', 'null',
       coalesce((select paid_at::text from public.bookings where id = p1_bid), 'null'),
       (select paid_at from public.bookings where id = p1_bid) is null);
    insert into results (step, want, got, ok) values
      ('S3 · nor with a fee it made up', 'null',
       coalesce((select fee_kes::text from public.bookings where id = p1_bid), 'null'),
       (select fee_kes from public.bookings where id = p1_bid) is null);
    insert into results (step, want, got, ok) values
      ('S3 · nor with a clock already running', 'null',
       coalesce((select started_at::text from public.bookings where id = p1_bid), 'null'),
       (select started_at from public.bookings where id = p1_bid) is null
        and (select ended_at from public.bookings where id = p1_bid) is null);
    insert into results (step, want, got, ok) values
      ('S3 · and extra_minutes starts at zero', '0',
       (select extra_minutes::text from public.bookings where id = p1_bid),
       (select extra_minutes from public.bookings where id = p1_bid) = 0);

    /* ---- S4 · the clock, the length and the subject belong to the server ----
       The learner who is on the session tries to shrink it after teaching. The
       session is taken through its legal moves first: a request is confirmed by
       the tutor, then it runs, then it ends. */
    perform set_config('request.jwt.claim.sub', tutor::text, true);
    update public.bookings set status = 'Confirmed' where id = p1_bid;
    perform set_config('request.jwt.claim.sub', learner::text, true);
    update public.bookings set status = 'Running' where id = p1_bid;
    update public.bookings set status = 'Ended' where id = p1_bid;
    perform set_config('request.jwt.claim.sub', learner::text, true);
    update public.bookings
       set minutes = 15, extra_minutes = 0, ended_at = now() - interval '30 minutes',
           started_at = now() - interval '20 minutes', subject = 'Nothing much'
     where id = p1_bid;

    insert into results (step, want, got, ok) values
      ('S4 · a learner cannot shorten the agreed length', (select minutes::text from public.bookings where id = p1_bid), '60',
       (select minutes from public.bookings where id = p1_bid) = 60);
    insert into results (step, want, got, ok) values
      ('S4 · nor move when it ended', 'unchanged',
       case when (select ended_at from public.bookings where id = p1_bid) > now() - interval '5 minutes'
            then 'unchanged' else 'moved' end,
       (select ended_at from public.bookings where id = p1_bid) > now() - interval '5 minutes');
    insert into results (step, want, got, ok) values
      ('S4 · nor rename what was taught', 'Free lesson',
       (select subject from public.bookings where id = p1_bid),
       (select subject from public.bookings where id = p1_bid) = 'Free lesson');

    /* and the note — which a learner may edit — still goes through */
    update public.bookings set note = 'Please bring paper 2' where id = p1_bid;
    insert into results (step, want, got, ok) values
      ('S4 · but the note is still theirs to write', 'Please bring paper 2',
       (select note from public.bookings where id = p1_bid),
       (select note from public.bookings where id = p1_bid) = 'Please bring paper 2');

    /* the lesson room may still move the clock: lesson_extend sets pf.quiet, and
       a running session is the one it may extend */
    insert into public.bookings (learner_id, tutor_id, subject, slot_day, slot_time, mode)
    values (learner, p1_tut, 'Extend check', 'Sun', '4:00 PM', 'Online')
    returning id into p1_bid2;
    perform set_config('request.jwt.claim.sub', tutor::text, true);
    update public.bookings set status = 'Confirmed' where id = p1_bid2;
    perform set_config('request.jwt.claim.sub', learner::text, true);
    update public.bookings set status = 'Running' where id = p1_bid2;
    perform set_config('pf.quiet', '1', true);
    update public.bookings set extra_minutes = 15 where id = p1_bid2;
    perform set_config('pf.quiet', '0', true);
    insert into results (step, want, got, ok) values
      ('S4 · the lesson room can still extend a session', '15',
       (select extra_minutes::text from public.bookings where id = p1_bid2),
       (select extra_minutes from public.bookings where id = p1_bid2) = 15);

    /* ---- S4b · the refund case and the signature (the audit's finding) ----
       A learner asks for a refund through the function, then tries to approve
       their own case and to claim a signature with a plain PATCH. */
    update public.bookings set status = 'Ended' where id = p1_bid2;
    perform public.pf_request_refund(p1_bid2, 'The tutor never joined the call');
    insert into results (step, want, got, ok) values
      ('S4b · the learner can open a refund case', 'Refund requested',
       (select status::text from public.bookings where id = p1_bid2),
       (select status from public.bookings where id = p1_bid2) = 'Refund requested');

    update public.bookings
       set refund_decision = 'refund', refund_decided_at = now(), refunded_at = now()
     where id = p1_bid2;
    insert into results (step, want, got, ok) values
      ('S4b · but cannot approve their own refund', 'null',
       coalesce((select refund_decision from public.bookings where id = p1_bid2), 'null'),
       (select refund_decision from public.bookings where id = p1_bid2) is null);

    update public.bookings set refund_due_at = null, signed_at = now() where id = p1_bid2;
    insert into results (step, want, got, ok) values
      ('S4b · nor clear the 72-hour deadline', 'set',
       case when (select refund_due_at from public.bookings where id = p1_bid2) is null then 'null' else 'set' end,
       (select refund_due_at from public.bookings where id = p1_bid2) is not null);
    insert into results (step, want, got, ok) values
      ('S4b · nor claim a signature nobody gave', 'null',
       coalesce((select signed_at::text from public.bookings where id = p1_bid2), 'null'),
       (select signed_at from public.bookings where id = p1_bid2) is null);
    perform set_config('request.jwt.claim.sub', admin::text, true);
    perform public.pf_resolve_refund(p1_bid2, 'refund', 'The tutor did not join.');
    insert into results (step, want, got, ok) values
      ('S4b · the admin''s decision still lands', 'refund',
       coalesce((select refund_decision from public.bookings where id = p1_bid2), 'null'),
       (select refund_decision from public.bookings where id = p1_bid2) = 'refund');
    perform set_config('request.jwt.claim.sub', learner::text, true);
  end;

  -- ---------- files in a conversation ----------
  /* A file is a row plus an object. The row is written by the server function,
     the object path comes from the row's own id, and the other side is not
     shown the file until the bytes are actually in the bucket. */
  declare
    fjson jsonb;
    fpath text;
    fid   bigint;
    dir_bid bigint;
    tid   bigint;
    j2    jsonb;
  begin
    perform set_config('request.jwt.claim.sub', tutor::text, true);
    fjson := public.send_message_file(board_bid, null, 'Past paper 2023.pdf', 'application/pdf', 245760, 'Have a go before Saturday');
    fid := (fjson->>'file_id')::bigint;
    fpath := fjson->>'path';
    insert into results (step, want, got, ok) values
      ('a file message is registered on a booking', 'y',
       case when fid is not null then 'y' else 'n' end, fid is not null);
    insert into results (step, want, got, ok) values
      ('the object path is built from the row id', 'chat-files/' || fid::text || '/past-paper-2023.pdf',
       coalesce(fpath, 'none'), fpath = 'chat-files/' || fid::text || '/Past_paper_2023.pdf' or fpath like 'chat-files/' || fid::text || '/%');

    /* the bytes are not there yet: the other side must not be told they are */
    perform set_config('request.jwt.claim.sub', learner::text, true);
    insert into results (step, want, got, ok) values
      ('a file whose bytes have not arrived is not ready', 'f',
       coalesce((select file_ready::text from public.session_messages where file_id = fid), 'none'),
       coalesce((select file_ready from public.session_messages where file_id = fid), true) = false);

    perform set_config('request.jwt.claim.sub', tutor::text, true);
    insert into results (step, want, got, ok) values
      ('the sender marks the upload finished', 't',
       coalesce(public.message_file_sent(fid)::text, 'null'), public.message_file_sent(fid) is not null);

    perform set_config('request.jwt.claim.sub', learner::text, true);
    insert into results (step, want, got, ok) values
      ('and then the file reads as ready on the other side', 't',
       coalesce((select file_ready::text from public.session_messages where file_id = fid), 'none'),
       coalesce((select file_ready from public.session_messages where file_id = fid), false));

    /* the file type rule: extension and mime must agree, and the size is capped */
    perform set_config('request.jwt.claim.sub', tutor::text, true);
    begin
      perform public.send_message_file(board_bid, null, 'setup.exe', 'application/x-msdownload', 900, '');
      insert into results (step, want, got, ok) values ('a file type that is not allowed is refused', 'refused', 'allowed', false);
    exception when others then
      insert into results (step, want, got, ok) values ('a file type that is not allowed is refused', 'refused', 'refused', true);
    end;
    begin
      perform public.send_message_file(board_bid, null, 'notes.pdf', 'text/html', 900, '');
      insert into results (step, want, got, ok) values ('a pdf that arrives as a web page is refused', 'refused', 'allowed', false);
    exception when others then
      insert into results (step, want, got, ok) values ('a pdf that arrives as a web page is refused', 'refused', 'refused', true);
    end;
    begin
      perform public.send_message_file(board_bid, null, 'all-papers.pdf', 'application/pdf', 40 * 1024 * 1024, '');
      insert into results (step, want, got, ok) values ('a file over 10 MB is refused', 'refused', 'allowed', false);
    exception when others then
      insert into results (step, want, got, ok) values ('a file over 10 MB is refused', 'refused', 'refused', true);
    end;

    /* the caption on a file goes through the same filter as a text message */
    perform public.send_message_file(board_bid, null, 'page.pdf', 'application/pdf', 1024, 'call me on 0712345678');
    insert into results (step, want, got, ok) values
      ('a file caption that shares a phone number is held back', '0',
       (select count(*)::text from public.session_messages where booking_id = board_bid and coalesce(body, '') like '%0712%'),
       (select count(*) from public.session_messages where booking_id = board_bid and coalesce(body, '') like '%0712%') = 0);

    /* a bystander cannot register a file on somebody else's booking, nor mark it sent */
    perform set_config('request.jwt.claim.sub', outsider::text, true);
    begin
      perform public.send_message_file(board_bid, null, 'sneak.pdf', 'application/pdf', 1024, '');
      insert into results (step, want, got, ok) values ('a bystander cannot send a file into a session', 'refused', 'allowed', false);
    exception when others then
      insert into results (step, want, got, ok) values ('a bystander cannot send a file into a session', 'refused', 'refused', true);
    end;
    /* only the sender can mark their own upload finished: the learner's call on
       the tutor's file changes nothing and says so */
    perform set_config('request.jwt.claim.sub', learner::text, true);
    insert into results (step, want, got, ok) values
      ('only the sender marks an upload finished', 'f',
       coalesce(public.message_file_sent((fjson->>'file_id')::bigint)::text, 'null'),
       public.message_file_sent((fjson->>'file_id')::bigint) = false);
    /* the chat view filters in its own WHERE clause, so a bystander reads
       neither the message nor the file it carries */
    perform set_config('request.jwt.claim.sub', outsider::text, true);
    insert into results (step, want, got, ok) values
      ('a bystander reads no file message', '0',
       (select count(*)::text from public.session_messages where booking_id = board_bid and file_id is not null),
       (select count(*) from public.session_messages where booking_id = board_bid and file_id is not null) = 0);

    -- ---------- a conversation before any session exists ----------
    /* The messages page promises "message a tutor any time". That needs a thread
       keyed on the pair, not on a booking, on the same moderation path. */
    perform set_config('request.jwt.claim.sub', learner::text, true);
    begin
      tid := public.start_thread(tprof);
      insert into results (step, want, got, ok) values ('a learner opens a thread with a tutor', 'y',
        case when tid is not null then 'y' else 'n' end, tid is not null);
    exception when others then
      /* the harness tutor is not verified-with-checks in the directory unless the
         earlier section approved it; record why rather than hide it */
      insert into results (step, want, got, ok) values ('a learner opens a thread with a tutor', 'y', sqlerrm, false);
    end;

    if tid is not null then
      insert into results (step, want, got, ok) values
        ('opening the same thread twice is one thread', '1',
         (select count(*)::text from public.direct_threads where learner_id = learner),
         (select count(*) from public.direct_threads where learner_id = learner) = 1);

      perform public.send_direct_message(tid, 'Hi, do you teach Physics Paper 3?');
      insert into results (step, want, got, ok) values
        ('a direct message is stored', '1',
         (select count(*)::text from public.direct_messages where thread_id = tid),
         (select count(*) from public.direct_messages where thread_id = tid) = 1);
      perform public.send_direct_message(tid, 'Call me on 0712345678');
      insert into results (step, want, got, ok) values
        ('a direct message with a phone number is not shown', '0',
         (select count(*)::text from public.direct_thread_messages where thread_id = tid and body like '%0712%'),
         (select count(*) from public.direct_thread_messages where thread_id = tid and body like '%0712%') = 0);

      /* the tutor sees it, and can answer */
      perform set_config('request.jwt.claim.sub', tutor::text, true);
      insert into results (step, want, got, ok) values
        ('the tutor reads the direct thread', '1',
         (select count(*)::text from public.direct_thread_messages where thread_id = tid),
         (select count(*) from public.direct_thread_messages where thread_id = tid) = 1);
      perform public.send_direct_message(tid, 'Yes — send me the questions.');
      insert into results (step, want, got, ok) values
        ('and answers in it', '2',
         (select count(*)::text from public.direct_thread_messages where thread_id = tid),
         (select count(*) from public.direct_thread_messages where thread_id = tid) = 2);

      /* a file in the direct thread */
      j2 := public.send_message_file(null, tid, 'questions.pdf', 'application/pdf', 4096, 'Here they are');
      insert into results (step, want, got, ok) values
        ('a file can be sent in a direct thread', 'y',
         case when (j2->>'file_id') is not null then 'y' else 'n' end, (j2->>'file_id') is not null);
      insert into results (step, want, got, ok) values
        ('and the thread lists it', '1',
         (select count(*)::text from public.direct_thread_messages where thread_id = tid and file_id is not null),
         (select count(*) from public.direct_thread_messages where thread_id = tid and file_id is not null) = 1);

      /* a bystander reads nothing of it */
      perform set_config('request.jwt.claim.sub', outsider::text, true);
      insert into results (step, want, got, ok) values
        ('a bystander reads no direct thread', '0',
         (select count(*)::text from public.direct_inbox where thread_id = tid),
         (select count(*) from public.direct_inbox where thread_id = tid) = 0);
      insert into results (step, want, got, ok) values
        ('and none of its messages', '0',
         (select count(*)::text from public.direct_thread_messages where thread_id = tid),
         (select count(*) from public.direct_thread_messages where thread_id = tid) = 0);
      begin
        perform public.send_direct_message(tid, 'let me in');
        insert into results (step, want, got, ok) values ('a bystander cannot post into a direct thread', 'refused', 'allowed', false);
      exception when others then
        insert into results (step, want, got, ok) values ('a bystander cannot post into a direct thread', 'refused', 'refused', true);
      end;
      /* the inbox row is there for the two people who are on it */
      perform set_config('request.jwt.claim.sub', learner::text, true);
      insert into results (step, want, got, ok) values
        ('the learner''s inbox lists the thread', '1',
         (select count(*)::text from public.direct_inbox where thread_id = tid),
         (select count(*) from public.direct_inbox where thread_id = tid) = 1);
    end if;
  end;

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
