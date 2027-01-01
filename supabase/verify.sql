-- Is this database up to date? Paste the whole file into the SQL editor.
-- Every row should read "ok". Anything that says "MISSING" or "OPEN" is a thing
-- to fix, and the `fix` column says how.

with checks as (
  select
    /* the phases moved from an enum to text + a check constraint, so this asks
       the constraint rather than a type that a fresh database no longer uses */
    'statuses · a booking can be Running, Ended, Paid, Cancelled' as what,
    coalesce((
      select pg_get_constraintdef(c.oid) like '%Running%'
         and pg_get_constraintdef(c.oid) like '%Ended%'
         and pg_get_constraintdef(c.oid) like '%Paid%'
         and pg_get_constraintdef(c.oid) like '%Cancelled%'
        from pg_constraint c
       where c.conrelid = 'public.bookings'::regclass
         and c.conname = 'bookings_status_check'
    ), false) as ok,
    'run supabase/migrations/20261119090250_booking_status_values.sql' as fix
  union all
  select
    'moderation · messages go through send_message()' as what,
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'send_message'
    ) as ok,
    'run supabase/migrations/20261119090000_moderation_and_telemetry.sql' as fix
  union all
  select
    'moderation · the safety filter exists on the server',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'pf_text_flags'
    ),
    'same migration'
  union all
  select
    'moderation · a browser cannot insert a message',
    case when to_regclass('public.messages') is null then false
         else not has_table_privilege('authenticated', 'public.messages', 'INSERT') end,
    'same migration (it revokes the grant)'
  union all
  select
    'moderation · the old "message create" policy is gone',
    not exists (select 1 from pg_policies where tablename = 'messages' and policyname = 'message create'),
    'same migration (it drops the policy)'
  union all
  select
    'moderation · client_errors table with RLS',
    exists (select 1 from pg_tables where schemaname = 'public' and tablename = 'client_errors')
    and exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                where n.nspname = 'public' and c.relname = 'client_errors' and c.relrowsecurity),
    'same migration'
  union all
  select
    'moderation · events table with RLS',
    exists (select 1 from pg_tables where schemaname = 'public' and tablename = 'events')
    and exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                where n.nspname = 'public' and c.relname = 'events' and c.relrowsecurity),
    'same migration'
  union all
  select
    'payments · payments table with RLS',
    exists (select 1 from pg_tables where schemaname = 'public' and tablename = 'payments')
    and exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                where n.nspname = 'public' and c.relname = 'payments' and c.relrowsecurity),
    'run supabase/migrations/20261119090100_mpesa_payments.sql'
  union all
  select
    'payments · a browser cannot update or delete a payment',
    case when to_regclass('public.payments') is null then false
         else not has_table_privilege('authenticated', 'public.payments', 'UPDATE')
          and not has_table_privilege('authenticated', 'public.payments', 'DELETE')
          and not has_table_privilege('anon', 'public.payments', 'INSERT') end,
    'same migration (it revokes the grants)'
  union all
  select
    'payments · the receipt trigger exists',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'notify_payment'
    )
    and exists (select 1 from pg_trigger where tgname = 'payment_notify'),
    'same migration'
  union all
  select
    'payments · checkout_request_id is unique (no double receipts)',
    exists (
      select 1 from pg_indexes where schemaname = 'public' and tablename = 'payments'
      and indexdef ilike '%unique%' and indexdef ilike '%checkout_request_id%'
    ),
    'same migration'
  union all
  select
    'payments · a phone number is stored masked',
    exists (select 1 from information_schema.columns
            where table_schema = 'public' and table_name = 'payments' and column_name = 'msisdn_masked'),
    'same migration'
  union all
  select
    'timer · bookings carry the agreed length and the clock',
    (select count(*) from information_schema.columns
      where table_schema = 'public' and table_name = 'bookings'
        and column_name in ('minutes', 'extra_minutes', 'started_at', 'ended_at')) = 4,
    'run supabase/migrations/20261119090200_session_timer.sql'
  union all
  select
    'timer · a session cannot end before it started',
    exists (select 1 from pg_constraint where conname = 'bookings_timer_order'),
    'same migration'
  union all
  select
    'lifecycle · status is text with a check, not an enum',
    (select count(*) from information_schema.columns
      where table_schema = 'public' and table_name = 'bookings'
        and column_name = 'status' and data_type = 'text') = 1
    and exists (select 1 from pg_constraint where conname = 'bookings_status_check'),
    'run supabase/migrations/20261119090300_session_lifecycle.sql'
  union all
  select
    'lifecycle · the phase timestamps are on the booking',
    (select count(*) from information_schema.columns
      where table_schema = 'public' and table_name = 'bookings'
        and column_name in ('paid_at', 'completed_at', 'cancelled_at', 'cancel_reason', 'fee_kes')) = 5,
    'same migration'
  union all
  select
    'lifecycle · session_events exists, with RLS',
    exists (select 1 from pg_tables where schemaname = 'public' and tablename = 'session_events')
    and exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                where n.nspname = 'public' and c.relname = 'session_events' and c.relrowsecurity),
    'same migration'
  union all
  select
    'lifecycle · one trigger moves a session and records it',
    exists (select 1 from pg_trigger where tgname = 'bookings_lifecycle' and not tgisinternal),
    'same migration'
  union all
  select
    'lifecycle · the move table is on the server',
    exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('pf_transition_ok', 'pf_transition_actor', 'pf_actor_role')
            group by n.nspname having count(*) = 3),
    'same migration'
  union all
  select
    'lifecycle · one function prices a session',
    exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'pf_session_fee'),
    'same migration'
  union all
  select
    'payments · a row records how it was paid',
    exists (select 1 from information_schema.columns
            where table_schema = 'public' and table_name = 'payments' and column_name = 'mode')
    and exists (select 1 from pg_constraint where conname = 'payments_mode_check'),
    'same migration'
  union all
  /* phase 1 (S1): turned around on purpose. The old row asked whether the demo
     insert policy existed; that policy was the hole — a learner could insert a
     success row with a DEMO receipt. The question is now whether the browser can
     write a payment at all, and the answer must be no. */
  select
    'payments · the browser cannot write a payment at all',
    not has_table_privilege('authenticated', 'public.payments', 'insert')
    and not exists (select 1 from pg_policies
                    where tablename = 'payments' and cmd = 'INSERT')
    and exists (select 1 from pg_trigger where tgname = 'payments_guard' and not tgisinternal),
    'same migration'
  union all
  select
    'payments · a demo row is not money (settle, unlock, payout)',
    pg_get_functiondef('public.pf_session_paid(bigint)'::regprocedure) like '%mode = ''mpesa''%'
    and pg_get_functiondef('public.payments_settle()'::regprocedure) like '%mode = ''mpesa''%'
    and pg_get_functiondef('public.pf_admin_payouts(date,date)'::regprocedure) like '%mode = ''mpesa''%',
    'same migration'
  union all
  select
    'bookings · the refund case and the signature are the server''s',
    position('pf.case' in pg_get_functiondef('public.guard_booking()'::regprocedure)) > 0,
    'phase 1'
  union all
  select
    'functions · a signed-out visitor cannot ask whether a lesson was paid',
    not exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = 'pf_session_paid'
         and has_function_privilege('anon', p.oid, 'execute')),
    'phase 1'
  union all
  select
    'subscriptions · the subject and the clock are the server''s',
    position('pf.system' in pg_get_functiondef('public.guard_booking()'::regprocedure)) > 0
    and position('new.subject := old.subject' in pg_get_functiondef('public.guard_booking()'::regprocedure)) > 0,
    'same migration'
  union all
  select
    'payments · a success settles its session once',
    exists (select 1 from pg_trigger where tgname = 'payments_settle' and not tgisinternal)
    and exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'payments_paid_once'),
    'same migration'
  union all
  select
    'payments · the receipt is announced once, on insert as well as update',
    exists (select 1 from pg_trigger where tgname = 'payment_notify' and not tgisinternal
              and (tgtype & 4) = 4 and (tgtype & 16) = 16),
    'same migration'
  union all
  select
    'lesson · the four room tables exist with RLS on',
    (select count(*) from pg_tables where schemaname = 'public'
       and tablename in ('lesson_messages','lesson_notes','lesson_boards','lesson_hands')) = 4
    and (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public'
            and c.relname in ('lesson_messages','lesson_notes','lesson_boards','lesson_hands')
            and c.relrowsecurity) = 4,
    'run supabase/migrations/20261119090400_lesson_room.sql'
  union all
  select
    'lesson · role comes from the database, and a stranger gets nothing',
    exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'lesson_role' and p.prosecdef)
    and exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and p.proname = 'lesson_brief' and p.prosecdef),
    'same migration'
  union all
  select
    'lesson · a browser cannot insert a room row directly',
    case when to_regclass('public.lesson_messages') is null then false
         else not has_table_privilege('authenticated', 'public.lesson_messages', 'INSERT')
              and not has_table_privilege('authenticated', 'public.lesson_boards', 'INSERT')
              and not has_table_privilege('authenticated', 'public.lesson_notes', 'INSERT')
              and not has_table_privilege('authenticated', 'public.lesson_hands', 'INSERT') end,
    'same migration (it revokes the grants)'
  union all
  select
    'lesson · clearing the board is tutor-only on the server',
    exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'lesson_board_clear')
    and exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and p.proname = 'lesson_board_save'),
    'same migration'
  union all
  select
    'lesson · the room reads are granted, and only for the two people on it',
    has_function_privilege('authenticated', 'public.lesson_state(bigint)', 'execute')
    and has_function_privilege('authenticated', 'public.lesson_chat(bigint,text)', 'execute')
    and exists (select 1 from pg_policies where tablename = 'lesson_messages' and policyname = 'lesson messages read'),
    'same migration'
  union all
  select
    'lesson · the settlement table exists, is guarded, and only the two of them can read it',
    case when to_regclass('public.lesson_settlements') is null then false
         else (select c.relrowsecurity from pg_class c
                join pg_namespace n on n.oid = c.relnamespace
               where n.nspname = 'public' and c.relname = 'lesson_settlements')
              and exists (select 1 from pg_policies
                          where tablename = 'lesson_settlements' and policyname = 'lesson settlement read')
              and not has_table_privilege('authenticated', 'public.lesson_settlements', 'INSERT')
    end,
    'run supabase/migrations/20261119090500_lesson_settlement.sql'
  union all
  select
    'lesson · extending, finishing and signing are functions, not table writes',
    has_function_privilege('authenticated', 'public.lesson_extend(bigint,integer)', 'execute')
    and has_function_privilege('authenticated', 'public.lesson_start(bigint)', 'execute')
    and has_function_privilege('authenticated', 'public.lesson_finish(bigint,timestamptz)', 'execute')
    and has_function_privilege('authenticated', 'public.lesson_settle_open(bigint)', 'execute')
    and has_function_privilege('authenticated', 'public.lesson_sign(bigint,jsonb,text)', 'execute'),
    'same migration'
  union all
  select
    'lesson · the settlement is priced by the database, never by the browser',
    exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'lesson_settle_open' and p.prosecdef)
    and exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and p.proname = 'lesson_sign' and p.prosecdef),
    'same migration'
  union all
  /* the role rules: signing up makes a learner, and only an admin can change that */
  select
    'roles · signing up can only create a learner',
    exists (select 1 from public.v_self_serve_roles x where x.ok),
    'run supabase/migrations/20261119110000_signup_creates_a_learner.sql'
  union all
  select
    'roles · only an admin can change a role (pf_set_role)',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'pf_set_role' and p.prosecdef
    ),
    'run supabase/migrations/20261119110000_signup_creates_a_learner.sql'
  union all
  select
    'tutors · a tutor can sign up and gets a directory row',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'handle_new_user'
        and pg_get_functiondef(p.oid) like '%tutor_profiles%'
    ),
    'run supabase/migrations/20261227134111_tutor_signup_and_ban.sql'
  union all
  select
    'roles · a ban deletes the account',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'pf_ban_user' and p.prosecdef
    ),
    'same migration'
  union all
  select
    'roles · only the owner account changes administrator access',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'is_owner'
    ),
    'run supabase/migrations/20261227134236_restore_owner_guard_and_message_rule.sql'
  union all
  select
    'verification · the fourth check stamps verified_at',
    exists (
      select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
      where c.relname = 'tutor_profiles' and t.tgname = 'tutor_profiles_stamp'
    ),
    'run supabase/migrations/20261227140000_verification_is_recorded.sql'
  union all
  select
    'verification · recording a check has one guarded door',
    exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'pf_record_check'
    ),
    'same migration'
  union all
  /* v40: the money comes in before the class and goes out once a week */
  select
    'payments · a lesson is paid for before the room opens',
    exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'pf_session_paid')
    and coalesce((select pg_get_functiondef(p.oid) ilike '%has not been paid for yet%'
                    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                   where n.nspname = 'public' and p.proname = 'lesson_start'), false),
    'run supabase/migrations/20261227150000_pay_before_the_lesson.sql'
  union all
  select
    'payouts · the week is a table a browser cannot write',
    case when to_regclass('public.tutor_payouts') is null then false
         else (select c.relrowsecurity from pg_class c
                join pg_namespace n on n.oid = c.relnamespace
               where n.nspname = 'public' and c.relname = 'tutor_payouts')
              and not has_table_privilege('authenticated', 'public.tutor_payouts', 'INSERT')
              and exists (select 1 from pg_constraint where conname = 'tutor_payouts_week_once')
    end,
    'same migration'
  union all
  select
    'payouts · the admin has the sheet and the one door that records it',
    has_function_privilege('authenticated', 'public.pf_admin_payouts(date,date)', 'execute')
    and has_function_privilege('authenticated', 'public.pf_mark_payout(uuid,date,date,text,text)', 'execute')
    and has_function_privilege('authenticated', 'public.pf_my_payouts(integer)', 'execute'),
    'same migration'
  union all
  select
    'bookings · the rate is locked when a session is requested',
    exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'bookings' and column_name = 'rate_kes')
    and to_regprocedure('public.pf_booking_rate(integer, uuid)') is not null,
    'run supabase/migrations/20261231100000_rate_locked_at_booking.sql'
  union all
  select
    'payments · the ledger refuses demo receipts',
    exists (select 1 from pg_constraint
             where conname = 'payments_mode_check'
               and pg_get_constraintdef(oid) not ilike '%demo%'),
    'run supabase/migrations/20261231090000_no_demo_receipts.sql'
  union all
  select
    'profiles · a picture belongs to the account, not the browser',
    exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'profiles' and column_name = 'avatar_url')
    and exists (select 1 from pg_constraint where conname = 'profiles_avatar_url_shape'),
    'run supabase/migrations/20261230100002_profile_avatars.sql'
  union all
  select
    'lessons · the tutor sets the agenda, and only the tutor',
    case when to_regclass('public.lesson_agendas') is null then false
         else (select c.relrowsecurity from pg_class c
                join pg_namespace n on n.oid = c.relnamespace
               where n.nspname = 'public' and c.relname = 'lesson_agendas')
              and not has_table_privilege('authenticated', 'public.lesson_agendas', 'INSERT')
              and has_function_privilege('authenticated', 'public.lesson_agenda_save(bigint, jsonb)', 'execute')
    end,
    'run supabase/migrations/20270102090000_lesson_agenda.sql'
  union all
  select
    'verification · the directory lists verified tutors only',
    case when to_regclass('public.tutor_directory') is null then false
         else coalesce((
           select pg_get_viewdef('public.tutor_directory'::regclass) ilike '%verified_at is not null%'
         ), false) end,
    'run supabase/migrations/20261119120000_tutor_directory.sql'
)
select
  case when ok then 'ok' else 'MISSING' end as result,
  what,
  case when ok then '' else fix end as do_this
from checks
order by ok, what;

-- What is in the payment table right now (empty until someone pays):
-- select status, count(*) from public.payments group by status;
--
-- Which tables have no policy at all (there should be none):
-- select t.tablename from pg_tables t
--  where t.schemaname = 'public'
--    and not exists (select 1 from pg_policies p where p.tablename = t.tablename);
