-- ============================================================
-- 20270102090000 · the tutor sets the agenda before the call
-- ------------------------------------------------------------
-- Why this file exists
--
-- The lobby and the room's Agenda column were filled from a fixed list per
-- subject (LESSON_AGENDA in ui.js) and the room itself always printed the same
-- four lines. A tutor cannot say "today we do question 4 and the mole
-- calculation", and a learner cannot see what the tutor actually planned.
--
-- This file gives the lesson one agenda row:
--
--   * `lesson_agendas` — at most eight trimmed lines of 120 characters, keyed
--     on the booking, so it ends with the lesson;
--   * `lesson_agenda_save()` — the only writer, and the tutor's alone: the
--     role comes from lesson_role(), never from the browser;
--   * `lesson_brief()` and `lesson_state()` replaced to carry it, so the lobby,
--     the room and a late joiner all read the same list.
--
-- The table has RLS and one select policy for the two people on the lesson;
-- direct writes are revoked and granted to nobody. Safe to run more than once.
-- ============================================================

begin;

/* ---------- 1. the table ---------- */
/* What the tutor means to get through. It belongs to the lesson, it is set
   before the call starts, and only the tutor may write it (the function below
   is the door; the table itself is read-only to everyone). */
create table if not exists public.lesson_agendas (
  booking_id  bigint primary key references public.bookings on delete cascade,
  items       jsonb not null default '[]'::jsonb,
  updated_by  uuid references public.profiles on delete set null,
  updated_at  timestamptz not null default now(),
  constraint lesson_agendas_is_list check (jsonb_typeof(items) = 'array'),
  constraint lesson_agendas_size check (jsonb_array_length(items) <= 8)
);

alter table public.lesson_agendas enable row level security;

drop policy if exists "lesson agenda read" on public.lesson_agendas;
create policy "lesson agenda read" on public.lesson_agendas for select
  using (public.lesson_role(booking_id) is not null);

revoke insert, update, delete on public.lesson_agendas from anon, authenticated;
grant select on public.lesson_agendas to authenticated;

/* ---------- 2. the one door that writes it: the tutor's ---------- */
-- The agenda: one row per lesson, written by the tutor and by nobody else.
-- Lines are trimmed, emptied ones dropped, capped at eight of 120 characters, so
-- the lobby and the board column can print it without measuring anything first.
create or replace function public.lesson_agenda_save(p_booking bigint, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me      uuid := auth.uid();
  r       text;
  clean   jsonb;
  out_row jsonb;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  r := public.lesson_role(p_booking);
  if r is null then raise exception 'That lesson is not yours' using errcode = '42501'; end if;
  if r <> 'tutor' then
    raise exception 'Only the tutor sets the agenda' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'The agenda must be a list of lines';
  end if;
  if jsonb_array_length(p_items) > 8 then
    raise exception 'An agenda has at most eight lines';
  end if;

  select coalesce(jsonb_agg(left(btrim(t.x), 120) order by t.i), '[]'::jsonb)
    into clean
    from jsonb_array_elements_text(p_items) with ordinality as t(x, i)
   where btrim(t.x) <> '';

  insert into public.lesson_agendas (booking_id, items, updated_by, updated_at)
  values (p_booking, clean, me, now())
  on conflict (booking_id) do update
    set items = excluded.items, updated_by = excluded.updated_by, updated_at = now()
  returning jsonb_build_object('items', items, 'updated_at', updated_at) into out_row;

  return out_row;
end $$;

grant execute on function public.lesson_agenda_save(bigint, jsonb) to authenticated;

/* ---------- 3. the brief and the room state carry it ---------- */
create or replace function public.lesson_brief(p_booking bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me    uuid := auth.uid();
  b     public.bookings;
  r     text;
  tname text;
  lname text;
  rate  int;
  fee   int;
  st    public.lesson_settlements;
begin
  if me is null then return null; end if;

  select * into b from public.bookings where id = p_booking;
  if not found then return null; end if;

  select p.name, t.rate_kes into tname, rate
    from public.tutor_profiles t
    join public.profiles p on p.id = t.profile_id
   where t.id = b.tutor_id;
  rate := public.pf_booking_rate(b.rate_kes, b.tutor_id);
  select p.name into lname from public.profiles p where p.id = b.learner_id;

  r := public.lesson_role(p_booking);
  if r is null then return null; end if;

  select * into st from public.lesson_settlements where booking_id = p_booking;

  fee := coalesce(b.fee_kes, public.pf_session_fee(coalesce(rate, 450), b.minutes, b.extra_minutes, b.started_at, coalesce(b.ended_at, now())));

  return jsonb_build_object(
    'booking_id',   b.id,
    'role',         r,
    'state',        b.status,
    'subject',      b.subject,
    'slot_label',   nullif(concat_ws(' · ', b.slot_day, b.slot_time), ''),
    'mode_label',   case coalesce(b.mode, 'online') when 'inperson' then 'In person' else 'Online' end,
    'minutes',      b.minutes,
    'extra_minutes', coalesce(b.extra_minutes, 0),
    'duration_label', b.minutes || ' min',
    'started_at',   b.started_at,
    'ended_at',     b.ended_at,
    'server_now',   now(),
    'rate_kes',     coalesce(rate, 0),
    'fee_kes',      fee,
    'tutor_name',   tname,
    'learner_name', lname,
    'my_id',        me,
    'my_name',      case when r = 'tutor' then tname else lname end,
    'people_total', 2,
    'fee_label',    'KSh ' || to_char(fee, 'FM999,999'),
    'paid',         b.paid_at is not null,
    'agenda',       coalesce((select items from public.lesson_agendas where booking_id = p_booking), '[]'::jsonb),
    'settlement',   case when st.booking_id is null then null
                    else jsonb_build_object(
                      'amount_kes', st.amount_kes,
                      'minutes_billed', st.minutes_billed,
                      'rate_kes', st.rate_kes,
                      'tutor_signed_at', st.tutor_signed_at,
                      'learner_signed_at', st.learner_signed_at,
                      'tutor_name', st.tutor_name,
                      'learner_name', st.learner_name,
                      'agreed_at', st.agreed_at) end
  );
end $$;

-- The room as it stands: what a late joiner missed.
create or replace function public.lesson_state(p_booking bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  r  text;
  b  public.bookings;
  st public.lesson_settlements;
begin
  r := public.lesson_role(p_booking);
  if r is null then return null; end if;
  select * into b from public.bookings where id = p_booking;
  select * into st from public.lesson_settlements where booking_id = p_booking;

  return jsonb_build_object(
    'chat', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id, 'name', m.author_name, 'body', m.body,
               'from_id', m.sent_by, 'at', m.created_at) order by m.created_at)
        from (select * from public.lesson_messages
               where booking_id = p_booking
               order by created_at desc limit 200) m), '[]'::jsonb),
    'notes', coalesce((select body from public.lesson_notes where booking_id = p_booking), ''),
    'agenda', coalesce((select items from public.lesson_agendas where booking_id = p_booking), '[]'::jsonb),
    'strokes', coalesce((select strokes from public.lesson_boards where booking_id = p_booking), '[]'::jsonb),
    'hands', coalesce((
      select jsonb_agg(jsonb_build_object('person_id', h.person_id, 'raised', h.raised))
        from public.lesson_hands h
       where h.booking_id = p_booking and h.raised), '[]'::jsonb),
    /* the clock, so a rejoin lands on the same second as everyone else */
    'timer', jsonb_build_object(
      'state', b.status,
      'minutes', b.minutes,
      'extra_minutes', coalesce(b.extra_minutes, 0),
      'started_at', b.started_at,
      'ended_at', b.ended_at,
      'server_now', now()),
    'settlement', case when st.booking_id is null then null
                   else jsonb_build_object(
                     'amount_kes', st.amount_kes,
                     'minutes_billed', st.minutes_billed,
                     'rate_kes', st.rate_kes,
                     'tutor_signed_at', st.tutor_signed_at,
                     'learner_signed_at', st.learner_signed_at,
                     'tutor_name', st.tutor_name,
                     'learner_name', st.learner_name,
                     'agreed_at', st.agreed_at) end
  );
end $$;

grant execute on function public.lesson_brief(bigint) to authenticated;
grant execute on function public.lesson_state(bigint) to authenticated;

commit;
