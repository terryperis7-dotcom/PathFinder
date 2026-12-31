-- No demo receipts.
--
-- The payment simulator used to write rows of its own into public.payments
-- (mode = 'demo', receipt 'DEMO…'). They were never money, and the admin console
-- added them up under "demo receipts". The page no longer writes them; this
-- removes the ones already there and closes the door, so the ledger is a list of
-- payments and nothing else.
--
-- Safe to run twice. Sessions, bookings and real M-Pesa rows are not touched.

begin;

delete from public.payments
 where mode = 'demo'
    or mpesa_receipt ilike 'DEMO%';

alter table public.payments drop constraint if exists payments_mode_check;
alter table public.payments add constraint payments_mode_check check (mode = 'mpesa');

commit;
