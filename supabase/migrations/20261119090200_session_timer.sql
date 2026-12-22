-- Session timer
--
-- Adds four columns to public.bookings, so a confirmed session can be started,
-- run for an agreed number of minutes and ended by either participant:
--
--   minutes        the length the tutor agreed when confirming (15–240)
--   extra_minutes  minutes added mid-session with an extension round
--   started_at     when someone pressed Start session
--   ended_at       when the session was ended — the fee is worked out from the
--                  minutes between those two timestamps
--
-- Why the database and not the browser: the amount sent to M-Pesa is derived
-- from rate_kes × minutes used. If the page owned either number, a learner could
-- open a session for one minute and a tutor could bill for four.
--
-- Safe to run more than once. No existing row changes: minutes defaults to 60,
-- and started_at / ended_at stay null until a session really runs.

alter table public.bookings add column if not exists minutes integer not null default 60;
alter table public.bookings add column if not exists extra_minutes integer not null default 0;
alter table public.bookings add column if not exists started_at timestamptz;
alter table public.bookings add column if not exists ended_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'bookings_extra_range') then
    alter table public.bookings
      add constraint bookings_extra_range check (extra_minutes between 0 and 240);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'bookings_minutes_range') then
    alter table public.bookings
      add constraint bookings_minutes_range check (minutes between 15 and 240);
  end if;
end $$;

-- A session cannot end before it started, and a tutor has to be involved.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'bookings_timer_order') then
    alter table public.bookings
      add constraint bookings_timer_order
      check (ended_at is null or started_at is null or ended_at >= started_at);
  end if;
end $$;

comment on column public.bookings.minutes is 'Agreed session length in minutes. The price is rate_kes × minutes used / 60.';
comment on column public.bookings.extra_minutes is 'Minutes added by an extension during the session.';
comment on column public.bookings.started_at is 'Set when either participant presses Start session in the room.';
comment on column public.bookings.ended_at is 'Set when the session ends. The fee follows the minutes between started_at and ended_at.';

notify pgrst, 'reload schema';
