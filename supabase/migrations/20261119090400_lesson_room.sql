-- ============================================================
--  The live lesson room — v27
--
--  Safe to run on a database that already has the session lifecycle:
--  everything here is `if not exists` or `create or replace`, and the policies
--  are dropped before they are created, so re-running this file is a no-op.
--
--  What it adds: the four tables a lesson room needs (messages, notes, board,
--  raised hands), the functions that are the only way to write them, and the
--  read policies that keep a lesson to the two people on it.
--
--  Run after 20261119090300_session_lifecycle.sql.
-- ============================================================

-- ============================================================
--  The live lesson room
--
--  A lesson is a booking (bookings is the session table, and it is not being
--  renamed for this). The room hangs off it: the conversation, the notes, the
--  whiteboard and the raised hands are all keyed on booking_id, so they belong
--  to that lesson and are deleted with it.
--
--  Two rules run through everything here:
--    * the browser never decides who it is. lesson_role() reads the booking and
--      answers "tutor", "learner" or nothing, and every other function asks it.
--    * the browser never writes these tables directly. Reads are row-level
--      filtered; writes go through the functions below, which check identity,
--      size and rate first.
-- ============================================================

create table if not exists public.lesson_messages (
  id          uuid primary key default gen_random_uuid(),
  booking_id  bigint not null references public.bookings on delete cascade,
  sent_by     uuid not null references public.profiles on delete cascade,
  author_name text not null check (char_length(author_name) between 1 and 60),
  body        text not null check (char_length(btrim(body)) between 1 and 500),
  created_at  timestamptz not null default now()
);
create index if not exists lesson_messages_booking_idx on public.lesson_messages (booking_id, created_at);

create table if not exists public.lesson_notes (
  booking_id  bigint primary key references public.bookings on delete cascade,
  body        text not null default '' check (char_length(body) <= 4000),
  updated_by  uuid references public.profiles on delete set null,
  updated_at  timestamptz not null default now()
);

create table if not exists public.lesson_boards (
  booking_id  bigint primary key references public.bookings on delete cascade,
  strokes     jsonb not null default '[]'::jsonb,
  updated_by  uuid references public.profiles on delete set null,
  updated_at  timestamptz not null default now(),
  constraint lesson_boards_is_list check (jsonb_typeof(strokes) = 'array'),
  constraint lesson_boards_size check (pg_column_size(strokes) < 400000)
);

create table if not exists public.lesson_hands (
  booking_id  bigint not null references public.bookings on delete cascade,
  person_id   uuid not null references public.profiles on delete cascade,
  raised      boolean not null default true,
  raised_at   timestamptz not null default now(),
  primary key (booking_id, person_id)
);

-- ---------- who am I in this lesson ----------
-- The single source of truth for role. Returns null for anyone not connected to
-- the booking, which is what turns a stranger away from the room and from every
-- function below.
create or replace function public.lesson_role(p_booking bigint) returns text
language sql stable security definer set search_path = public as $$
  select case
    when b.learner_id = auth.uid() then 'learner'
    when exists (
      select 1 from public.tutor_profiles t
       where t.id = b.tutor_id and t.profile_id = auth.uid()
    ) then 'tutor'
    else null
  end
  from public.bookings b
  where b.id = p_booking
$$;

-- Everything the lobby needs to draw itself, or null when the lesson is not the
-- caller's. The browser uses the role from here for its buttons; it does not
-- guess, and it cannot send a role back.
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
begin
  if me is null then return null; end if;

  select * into b from public.bookings where id = p_booking;
  if not found then return null; end if;

  select p.name, t.rate_kes into tname, rate
    from public.tutor_profiles t
    join public.profiles p on p.id = t.profile_id
   where t.id = b.tutor_id;
  select p.name into lname from public.profiles p where p.id = b.learner_id;

  r := public.lesson_role(p_booking);
  if r is null then return null; end if;

  fee := b.fee_kes;
  if fee is null then
    fee := least(100000, greatest(10, ((coalesce(rate, 450) * b.minutes) / 60 / 10) * 10));
  end if;

  return jsonb_build_object(
    'booking_id',   b.id,
    'role',         r,
    'state',        b.status,
    'subject',      b.subject,
    'slot_label',   nullif(concat_ws(' · ', b.slot_day, b.slot_time), ''),
    'mode_label',   case coalesce(b.mode, 'online') when 'inperson' then 'In person' else 'Online' end,
    'minutes',      b.minutes,
    'duration_label', b.minutes || ' min',
    'tutor_name',   tname,
    'learner_name', lname,
    'my_id',        me,
    'my_name',      case when r = 'tutor' then tname else lname end,
    'people_total', 2,
    'fee_label',    'KSh ' || to_char(fee, 'FM999,999'),
    'paid',         b.paid_at is not null
  );
end $$;

-- The room as it stands: what a late joiner missed.
create or replace function public.lesson_state(p_booking bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r text;
begin
  r := public.lesson_role(p_booking);
  if r is null then return null; end if;
  return jsonb_build_object(
    'chat', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id, 'name', m.author_name, 'body', m.body,
               'from_id', m.sent_by, 'at', m.created_at) order by m.created_at)
        from (select * from public.lesson_messages
               where booking_id = p_booking
               order by created_at desc limit 200) m), '[]'::jsonb),
    'notes', coalesce((select body from public.lesson_notes where booking_id = p_booking), ''),
    'strokes', coalesce((select strokes from public.lesson_boards where booking_id = p_booking), '[]'::jsonb),
    'hands', coalesce((
      select jsonb_agg(jsonb_build_object('person_id', h.person_id, 'raised', h.raised))
        from public.lesson_hands h
       where h.booking_id = p_booking and h.raised), '[]'::jsonb)
  );
end $$;

-- ---------- writes ----------
-- A message in the room: same server-side filter as the inbox, same reason for
-- it. A live room is exactly where a phone number gets typed, so a message that
-- shares contact details is stopped and filed rather than quietly sent.
create or replace function public.lesson_chat(p_booking bigint, p_body text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me     uuid := auth.uid();
  r      text;
  name   text;
  flags  text[];
  recent int;
  out_row jsonb;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  r := public.lesson_role(p_booking);
  if r is null then raise exception 'That lesson is not yours' using errcode = '42501'; end if;
  if p_body is null or btrim(p_body) = '' then raise exception 'Write a message first'; end if;
  if char_length(p_body) > 500 then raise exception 'Messages are limited to 500 characters'; end if;

  flags := public.pf_text_flags(p_body);
  if coalesce(array_length(flags, 1), 0) > 0 then
    insert into public.safety_log (profile_id, excerpt, reasons)
    values (me, left(p_body, 160), flags);
    raise exception 'That message was not sent: it looks like it shares %', array_to_string(flags, ', ');
  end if;

  select count(*) into recent
    from public.lesson_messages
   where sent_by = me and created_at > now() - interval '1 minute';
  if recent >= 30 then
    raise exception 'Slow down — thirty messages a minute' using errcode = '53400';
  end if;

  select p.name into name from public.profiles p where p.id = me;

  insert into public.lesson_messages (booking_id, sent_by, author_name, body)
  values (p_booking, me, coalesce(nullif(btrim(name), ''), 'Someone'), btrim(p_body))
  returning jsonb_build_object(
    'id', id, 'name', author_name, 'body', body, 'from_id', sent_by, 'at', created_at)
  into out_row;

  return out_row;
end $$;

-- Shared notes, one row per lesson, last writer wins. Both people may write.
create or replace function public.lesson_notes_save(p_booking bigint, p_body text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me  uuid := auth.uid();
  r   text;
  out_row jsonb;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  r := public.lesson_role(p_booking);
  if r is null then raise exception 'That lesson is not yours' using errcode = '42501'; end if;
  if char_length(coalesce(p_body, '')) > 4000 then
    raise exception 'Notes are limited to 4000 characters';
  end if;

  insert into public.lesson_notes (booking_id, body, updated_by, updated_at)
  values (p_booking, coalesce(p_body, ''), me, now())
  on conflict (booking_id) do update
    set body = excluded.body, updated_by = excluded.updated_by, updated_at = now()
  returning jsonb_build_object('body', body, 'updated_at', updated_at) into out_row;

  return out_row;
end $$;

-- A raised hand is a row, not a broadcast: a tutor looking at the people list
-- after a reconnect still sees who is waiting.
create or replace function public.lesson_hand(p_booking bigint, p_raised boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  r  text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  r := public.lesson_role(p_booking);
  if r is null then raise exception 'That lesson is not yours' using errcode = '42501'; end if;

  insert into public.lesson_hands (booking_id, person_id, raised, raised_at)
  values (p_booking, me, coalesce(p_raised, true), now())
  on conflict (booking_id, person_id) do update
    set raised = excluded.raised, raised_at = now();

  return jsonb_build_object('person_id', me, 'raised', coalesce(p_raised, true));
end $$;

-- Saving the board. Bounded, so one lesson cannot fill the database with a
-- scribble, and validated, so the canvas cannot be handed something it will
-- choke on when it repaints.
create or replace function public.lesson_board_save(p_booking bigint, p_strokes jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  r  text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  r := public.lesson_role(p_booking);
  if r is null then raise exception 'That lesson is not yours' using errcode = '42501'; end if;
  if p_strokes is null or jsonb_typeof(p_strokes) <> 'array' then
    raise exception 'The board must be a list of strokes';
  end if;
  if jsonb_array_length(p_strokes) > 400 then
    raise exception 'The board is full — clear it before drawing more';
  end if;
  if pg_column_size(p_strokes) >= 400000 then
    raise exception 'The board is too large to save';
  end if;

  insert into public.lesson_boards (booking_id, strokes, updated_by, updated_at)
  values (p_booking, p_strokes, me, now())
  on conflict (booking_id) do update
    set strokes = excluded.strokes, updated_by = excluded.updated_by, updated_at = now();

  return jsonb_build_object('strokes', jsonb_array_length(p_strokes));
end $$;

-- Only the tutor clears the board. The button is hidden for a learner, and this
-- is what makes that a rule rather than a request.
create or replace function public.lesson_board_clear(p_booking bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  r  text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  r := public.lesson_role(p_booking);
  if r is null then raise exception 'That lesson is not yours' using errcode = '42501'; end if;
  if r <> 'tutor' then
    raise exception 'Only the tutor can clear the board' using errcode = '42501';
  end if;

  insert into public.lesson_boards (booking_id, strokes, updated_by, updated_at)
  values (p_booking, '[]'::jsonb, me, now())
  on conflict (booking_id) do update
    set strokes = '[]'::jsonb, updated_by = excluded.updated_by, updated_at = now();

  return jsonb_build_object('strokes', 0);
end $$;

-- ---------- row level security ----------
-- Read: only the two people on the lesson. Write: nobody, directly — the
-- functions above are the only door, and they are granted to signed-in users.
alter table public.lesson_messages enable row level security;
alter table public.lesson_notes    enable row level security;
alter table public.lesson_boards   enable row level security;
alter table public.lesson_hands    enable row level security;

drop policy if exists "lesson messages read" on public.lesson_messages;
create policy "lesson messages read" on public.lesson_messages for select
  using (public.lesson_role(booking_id) is not null);

drop policy if exists "lesson notes read" on public.lesson_notes;
create policy "lesson notes read" on public.lesson_notes for select
  using (public.lesson_role(booking_id) is not null);

drop policy if exists "lesson board read" on public.lesson_boards;
create policy "lesson board read" on public.lesson_boards for select
  using (public.lesson_role(booking_id) is not null);

drop policy if exists "lesson hands read" on public.lesson_hands;
create policy "lesson hands read" on public.lesson_hands for select
  using (public.lesson_role(booking_id) is not null);

revoke insert, update, delete on public.lesson_messages from anon, authenticated;
revoke insert, update, delete on public.lesson_notes    from anon, authenticated;
revoke insert, update, delete on public.lesson_boards   from anon, authenticated;
revoke insert, update, delete on public.lesson_hands    from anon, authenticated;

grant select on public.lesson_messages, public.lesson_notes, public.lesson_boards, public.lesson_hands to authenticated;

grant execute on function public.lesson_role(bigint)         to authenticated;
grant execute on function public.lesson_brief(bigint)        to authenticated;
grant execute on function public.lesson_state(bigint)        to authenticated;
grant execute on function public.lesson_chat(bigint, text)   to authenticated;
grant execute on function public.lesson_notes_save(bigint, text) to authenticated;
grant execute on function public.lesson_hand(bigint, boolean) to authenticated;
grant execute on function public.lesson_board_save(bigint, jsonb) to authenticated;
grant execute on function public.lesson_board_clear(bigint)  to authenticated;
