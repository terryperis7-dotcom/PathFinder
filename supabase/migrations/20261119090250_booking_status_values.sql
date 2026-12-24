/* ============================================================
   booking_status gained four words later than the rest.

   The base schema created the type with four values:
     'Requested' · 'Confirmed' · 'Declined' · 'Completed'
   The session lifecycle and the lesson settlement need eight:
     'Running'   the lesson is live
     'Ended'     the tutor ended it, the fee is fixed
     'Paid'      the money landed
     'Cancelled' called off before it started

   Without this, every attempt to move a booking to those states fails with
   22P02: invalid input value for enum booking_status — including the check
   constraint in the next migration, which is where it surfaces first.

   Safe to run more than once. Adds values only; changes no rows.
   ------------------------------------------------------------ */

alter type public.booking_status add value if not exists 'Running';
alter type public.booking_status add value if not exists 'Ended';
alter type public.booking_status add value if not exists 'Paid';
alter type public.booking_status add value if not exists 'Cancelled';

/* Adding an enum value cannot be used in the same transaction that adds it —
   keep this file on its own. The next migration compares status::text so that
   running the two together is still safe. */

do $$
declare v text;
begin
  /* e is the enum itself; string_agg has no enum overload */
  select string_agg(e::text, ' · ' order by n) into v
    from unnest(enum_range(null::public.booking_status)) with ordinality as t(e, n);
  raise notice 'booking_status now: %', v;
end $$;
