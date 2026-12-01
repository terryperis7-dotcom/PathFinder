-- Is this database up to date? Paste the whole file into the SQL editor.
-- Every row should read "ok". Anything that says "MISSING" or "OPEN" is a thing
-- to fix, and the `fix` column says how.

with checks as (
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
    'payments · a browser cannot insert or update a payment',
    case when to_regclass('public.payments') is null then false
         else not has_table_privilege('authenticated', 'public.payments', 'INSERT')
          and not has_table_privilege('authenticated', 'public.payments', 'UPDATE')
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
