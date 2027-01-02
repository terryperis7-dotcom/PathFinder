-- ============================================================
-- 20270103090000 · files in a conversation, and a thread before a session exists
-- ------------------------------------------------------------
-- Why this file exists
--
-- Two things the pilot promised and could not do:
--
--   1. A file sent in a chat was a name, a type and a size on the screen of the
--      phone that picked it, and nothing arrived at the other end. The paperclip
--      said "Sent". The bytes have to live somewhere the other person can read
--      them: a private Storage bucket, and a row that names the object.
--
--   2. A conversation could only exist between two people who already had a
--      booking (`messages.booking_id bigint not null`). A learner who wanted to
--      ask a tutor a question before requesting a session had nowhere to type,
--      and a tutor could not answer one. Messaging is a conversation between two
--      accounts; the booking is the session inside it, not the door to it.
--
-- What this file adds
--
--   * the `chat-files` bucket (private, 10 MB, the same allow-list the paperclip
--     uses) and its two Storage policies: you may write an object only when a
--     `chat_files` row you sent already names that exact path, and read one only
--     when you are on the thread it belongs to;
--   * `chat_files` — one row per file: the object path (built here, never by the
--     browser), the name the sender saw, the mime type, the size, and whether
--     the bytes have arrived yet (`uploaded_at`). A message that points at a
--     file whose bytes never arrived says so, rather than showing a dead card;
--   * `send_message_file()` — the only writer of a file message on a booking,
--     and `lesson_chat_file()` for the room's own chat: both prove the sender is
--     on the thread, run the same `pf_file_ok()` allow-list and the same
--     `pf_text_flags()` filter as a text message, and file a blocked attempt in
--     `safety_log`;
--   * `message_file_sent()` — called by the sender once the upload finished, so
--     the other side sees the file only when it can actually be read;
--   * `direct_threads` / `direct_messages` — a conversation keyed on the pair
--     (learner, tutor) with no booking yet, plus `start_thread()` and
--     `send_direct_message()` on the same moderation path;
--   * `session_messages` and `lesson_state()` replaced so every chat row carries
--     its file, and `direct_inbox` / `direct_thread_messages` views so the
--     messages page reads a direct thread exactly like a session thread.
--
-- Nothing is deleted. Safe to run more than once.
-- ============================================================

begin;

/* ---------- 1. the bucket ---------- */
/* Private: there is no public URL for a lesson's files, and every read goes
   through a short-lived signed URL the Storage API mints for a signed-in
   account. The limits here are the second lock; pf_file_ok() is the first. */
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'chat-files', 'chat-files', false, 10485760,
  array[
    'application/pdf', 'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/plain', 'image/png', 'image/jpeg', 'application/zip',
    'application/x-zip-compressed'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

/* ---------- 2. files ---------- */
create table if not exists public.chat_files (
  id          bigserial primary key,
  booking_id  bigint references public.bookings on delete cascade,
  thread_id   bigint,
  sender_id   uuid not null default auth.uid() references public.profiles on delete cascade,
  object_path text not null unique,
  name_public text not null check (char_length(name_public) between 1 and 120),
  mime        text not null,
  bytes       bigint not null check (bytes > 0 and bytes <= 10485760),
  uploaded_at timestamptz,
  created_at  timestamptz not null default now(),
  constraint chat_files_one_owner check (
    (booking_id is not null)::int + (thread_id is not null)::int = 1
  )
);
create index if not exists chat_files_booking_idx on public.chat_files (booking_id);
create index if not exists chat_files_thread_idx on public.chat_files (thread_id);

/* ---------- 3. a discussion with no booking yet ---------- */
create table if not exists public.direct_threads (
  id         bigserial primary key,
  learner_id uuid not null references public.profiles on delete cascade,
  tutor_id   uuid not null references public.tutor_profiles on delete cascade,
  created_at timestamptz not null default now(),
  unique (learner_id, tutor_id)
);

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'chat_files_thread_fk') then
    alter table public.chat_files
      add constraint chat_files_thread_fk
      foreign key (thread_id) references public.direct_threads on delete cascade;
  end if;
end $$;

create table if not exists public.direct_messages (
  id         bigserial primary key,
  thread_id  bigint not null references public.direct_threads on delete cascade,
  sender_id  uuid not null default auth.uid() references public.profiles on delete cascade,
  body       text not null default '' check (char_length(body) <= 2000),
  file_id    bigint references public.chat_files on delete set null,
  blocked    boolean not null default false,
  reason     text,
  created_at timestamptz not null default now()
);
create index if not exists direct_messages_thread_idx on public.direct_messages (thread_id, created_at);

-- the session streams carry a pointer to the file, nullable so text rows are unchanged
alter table public.messages add column if not exists file_id bigint references public.chat_files on delete set null;
alter table public.lesson_messages add column if not exists file_id bigint references public.chat_files on delete set null;

/* ---------- 4. row level security ---------- */
alter table public.chat_files      enable row level security;
alter table public.direct_threads  enable row level security;
alter table public.direct_messages enable row level security;

drop policy if exists "chat file read" on public.chat_files;
create policy "chat file read" on public.chat_files for select
  using (
    public.is_admin()
    or (booking_id in (
          select b.id from public.bookings b
           where b.learner_id = auth.uid()
              or b.tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid())
        ))
    or (thread_id in (
          select t.id from public.direct_threads t
           where t.learner_id = auth.uid()
              or t.tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid())
        ))
  );

drop policy if exists "direct thread read" on public.direct_threads;
create policy "direct thread read" on public.direct_threads for select
  using (
    learner_id = auth.uid()
    or tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid())
    or public.is_admin()
  );

drop policy if exists "direct message read" on public.direct_messages;
create policy "direct message read" on public.direct_messages for select
  using (
    public.is_admin()
    or (thread_id in (
          select t.id from public.direct_threads t
           where t.learner_id = auth.uid()
              or t.tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid())
        )
        and (not blocked or sender_id = auth.uid()))
  );

revoke insert, update, delete on public.chat_files      from anon, authenticated;
revoke insert, update, delete on public.direct_threads  from anon, authenticated;
revoke insert, update, delete on public.direct_messages from anon, authenticated;

/* ---------- 5. Storage: the object policies ----------
   The path is the authority. A row in chat_files is written first by
   send_message_file(), and the upload accepts only the exact path that row
   names, from the account that will send it. A read accepts an object only when
   a chat_files row for it exists and belongs to a thread the caller is on. */
drop policy if exists "chat files upload" on storage.objects;
create policy "chat files upload" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'chat-files'
    and exists (
      select 1 from public.chat_files f
       where f.object_path = storage.objects.name
         and f.sender_id = auth.uid()
    )
  );

drop policy if exists "chat files read" on storage.objects;
create policy "chat files read" on storage.objects for select to authenticated
  using (
    bucket_id = 'chat-files'
    and exists (
      select 1 from public.chat_files f
       where f.object_path = storage.objects.name
         and (
           public.is_admin()
           or (f.booking_id in (
                 select b.id from public.bookings b
                  where b.learner_id = auth.uid()
                     or b.tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid())
               ))
           or (f.thread_id in (
                 select t.id from public.direct_threads t
                  where t.learner_id = auth.uid()
                     or t.tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid())
               ))
         )
    )
  );

drop policy if exists "chat files remove own" on storage.objects;
create policy "chat files remove own" on storage.objects for delete to authenticated
  using (
    bucket_id = 'chat-files'
    and exists (
      select 1 from public.chat_files f
       where f.object_path = storage.objects.name
         and f.sender_id = auth.uid()
    )
  );

/* ---------- 6. the file allow-list, in one place ---------- */
/* The browser's PF_DOC_KINDS is a courtesy; this is the rule. Extension and mime
   must agree, because a .pdf that arrives as text/html is a web page, not a PDF. */
create or replace function public.pf_file_ok(p_name text, p_mime text, p_bytes bigint)
returns text
language plpgsql immutable set search_path = public as $$
declare
  ext text := lower(coalesce(substring(coalesce(p_name, '') from '\.([A-Za-z0-9]+)$'), ''));
  m   text := lower(coalesce(p_mime, ''));
begin
  if p_name is null or btrim(p_name) = '' or char_length(p_name) > 120 then
    return 'Give the file a name of 120 characters or fewer';
  end if;
  if p_bytes is null or p_bytes <= 0 then
    return 'That file is empty';
  end if;
  if p_bytes > 10485760 then
    return 'Keep attachments under 10 MB';
  end if;
  if ext = 'pdf'  and m = 'application/pdf' then return null; end if;
  if ext = 'doc'  and m = 'application/msword' then return null; end if;
  if ext = 'docx' and m = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' then return null; end if;
  if ext = 'ppt'  and m = 'application/vnd.ms-powerpoint' then return null; end if;
  if ext = 'pptx' and m = 'application/vnd.openxmlformats-officedocument.presentationml.presentation' then return null; end if;
  if ext = 'xls'  and m = 'application/vnd.ms-excel' then return null; end if;
  if ext = 'xlsx' and m = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' then return null; end if;
  if ext = 'txt'  and m like 'text/%' then return null; end if;
  if ext = 'png'  and m = 'image/png' then return null; end if;
  if ext in ('jpg', 'jpeg') and m in ('image/jpeg', 'image/jpg') then return null; end if;
  if ext = 'zip'  and m in ('application/zip', 'application/x-zip-compressed') then return null; end if;
  return 'That file type is not allowed — send a PDF, Word, Slides, Sheet, text file, image or zip';
end $$;

/* ---------- 7. who is on a conversation ---------- */
/* One question, asked by three functions: is this caller allowed to write into
   this booking, or into this direct thread, and who is the tutor on it. */
create or replace function public.pf_on_booking(p_booking bigint)
returns uuid
language sql stable security definer set search_path = public as $$
  select b.tutor_id from public.bookings b
   where b.id = p_booking
     and (b.learner_id = auth.uid()
          or b.tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid()))
   limit 1
$$;

create or replace function public.pf_on_thread(p_thread bigint)
returns uuid
language sql stable security definer set search_path = public as $$
  select t.tutor_id from public.direct_threads t
   where t.id = p_thread
     and (t.learner_id = auth.uid()
          or t.tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid()))
   limit 1
$$;

/* ---------- 8. the only writer of a file message ---------- */
/* Registers the file and the message that carries it in one call, and returns
   the exact object path the browser may now upload to. The path is built here
   from the row's own id, so nothing a browser sends can name a path outside
   chat-files/<id>/, and the Storage insert policy accepts only this path. */
create or replace function public.send_message_file(
  p_booking bigint,
  p_thread  bigint,
  p_name    text,
  p_mime    text,
  p_bytes   bigint,
  p_caption text default ''
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me       uuid := auth.uid();
  why      text;
  flags    text[] := array[]::text[];
  fid      bigint;
  path     text;
  msg_id   bigint;
  recent   int;
  tut      uuid;
  caption  text := btrim(coalesce(p_caption, ''));
  safe     text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if (p_booking is null) = (p_thread is null) then
    raise exception 'A file belongs to exactly one conversation' using errcode = '22023';
  end if;

  if p_booking is not null then
    tut := public.pf_on_booking(p_booking);
  else
    tut := public.pf_on_thread(p_thread);
  end if;
  if tut is null then
    raise exception 'That conversation is not yours' using errcode = '42501';
  end if;

  why := public.pf_file_ok(p_name, p_mime, p_bytes);
  if why is not null then raise exception '%', why using errcode = '22023'; end if;
  if char_length(caption) > 2000 then
    raise exception 'Messages are limited to 2000 characters';
  end if;

  select count(*) into recent
    from public.chat_files
   where sender_id = me and created_at > now() - interval '1 minute';
  if recent >= 6 then
    raise exception 'Slow down — six files a minute' using errcode = '53400';
  end if;

  if caption <> '' then flags := public.pf_text_flags(caption); end if;

  insert into public.chat_files (booking_id, thread_id, sender_id, object_path, name_public, mime, bytes)
  values (p_booking, p_thread, me, 'reserving/' || gen_random_uuid()::text, left(btrim(p_name), 120), lower(p_mime), p_bytes)
  returning id into fid;

  safe := left(regexp_replace(btrim(p_name), '[^A-Za-z0-9._-]', '_', 'g'), 80);
  path := 'chat-files/' || fid::text || '/' || safe;
  update public.chat_files set object_path = path where id = fid;

  if p_booking is not null then
    insert into public.messages (booking_id, sender_id, body, blocked, reason, file_id)
    values (p_booking, me, caption,
            coalesce(array_length(flags, 1), 0) > 0,
            nullif(array_to_string(flags, ', '), ''), fid)
    returning id into msg_id;
  else
    insert into public.direct_messages (thread_id, sender_id, body, file_id, blocked, reason)
    values (p_thread, me, caption, fid,
            coalesce(array_length(flags, 1), 0) > 0,
            nullif(array_to_string(flags, ', '), ''))
    returning id into msg_id;
  end if;

  if coalesce(array_length(flags, 1), 0) > 0 then
    insert into public.safety_log (profile_id, tutor_id, excerpt, reasons)
    values (me, tut, left(caption, 160), flags);
  end if;

  return jsonb_build_object(
    'id', msg_id,
    'file_id', fid,
    'path', path,
    'name', left(btrim(p_name), 120),
    'mime', lower(p_mime),
    'bytes', p_bytes,
    'blocked', coalesce(array_length(flags, 1), 0) > 0,
    'reason', nullif(array_to_string(flags, ', '), '')
  );
end $$;

revoke all on function public.send_message_file(bigint, bigint, text, text, bigint, text) from public;
grant execute on function public.send_message_file(bigint, bigint, text, text, bigint, text) to authenticated;

/* The sender calls this once the bytes are in the bucket. Until then the file
   row exists but `uploaded_at` is null, and the other side is told the file is
   still arriving instead of being handed a card that opens nothing. */
create or replace function public.message_file_sent(p_file bigint)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  n  int;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  update public.chat_files
     set uploaded_at = now()
   where id = p_file and sender_id = me and uploaded_at is null;
  get diagnostics n = row_count;
  return n > 0;
end $$;

revoke all on function public.message_file_sent(bigint) from public;
grant execute on function public.message_file_sent(bigint) to authenticated;

/* ---------- 8b. which object may be signed for this caller ----------
   Supabase signs a Storage URL from the Storage API, not from SQL, so this is
   the question SQL can answer: is the caller on the thread this file belongs
   to, and if so what is the one object path to sign. The path comes from the
   row, never from the browser. */
create or replace function public.chat_file_path(p_file bigint)
returns text
language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  f  public.chat_files;
  ok boolean := false;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into f from public.chat_files where id = p_file;
  if f.id is null or f.uploaded_at is null then
    raise exception 'That file does not exist' using errcode = 'P0002';
  end if;

  if f.booking_id is not null then
    select exists (
      select 1 from public.bookings b
       where b.id = f.booking_id
         and (b.learner_id = me
              or b.tutor_id in (select id from public.tutor_profiles where profile_id = me))
    ) into ok;
  else
    select exists (
      select 1 from public.direct_threads t
       where t.id = f.thread_id
         and (t.learner_id = me
              or t.tutor_id in (select id from public.tutor_profiles where profile_id = me))
    ) into ok;
  end if;
  if not ok then raise exception 'That file is not yours to read' using errcode = '42501'; end if;

  return f.object_path;
end $$;

revoke all on function public.chat_file_path(bigint) from public;
grant execute on function public.chat_file_path(bigint) to authenticated;

/* ---------- 9. the room's own chat carries files too ---------- */
create or replace function public.lesson_chat_file(
  p_booking bigint,
  p_name    text,
  p_mime    text,
  p_bytes   bigint,
  p_caption text default ''
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me      uuid := auth.uid();
  r       text;
  why     text;
  flags   text[] := array[]::text[];
  fid     bigint;
  path    text;
  name    text;
  caption text := btrim(coalesce(p_caption, ''));
  safe    text;
  out_row jsonb;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  r := public.lesson_role(p_booking);
  if r is null then raise exception 'That lesson is not yours' using errcode = '42501'; end if;

  why := public.pf_file_ok(p_name, p_mime, p_bytes);
  if why is not null then raise exception '%', why using errcode = '22023'; end if;
  if char_length(caption) > 500 then
    raise exception 'Messages are limited to 500 characters';
  end if;

  if caption <> '' then
    flags := public.pf_text_flags(caption);
    if coalesce(array_length(flags, 1), 0) > 0 then
      insert into public.safety_log (profile_id, excerpt, reasons)
      values (me, left(caption, 160), flags);
      raise exception 'That message was not sent: it looks like it shares %', array_to_string(flags, ', ');
    end if;
  end if;

  insert into public.chat_files (booking_id, sender_id, object_path, name_public, mime, bytes)
  values (p_booking, me, 'reserving/' || gen_random_uuid()::text, left(btrim(p_name), 120), lower(p_mime), p_bytes)
  returning id into fid;

  safe := left(regexp_replace(btrim(p_name), '[^A-Za-z0-9._-]', '_', 'g'), 80);
  path := 'chat-files/' || fid::text || '/' || safe;
  update public.chat_files set object_path = path where id = fid;

  select p.name into name from public.profiles p where p.id = me;

  insert into public.lesson_messages (booking_id, sent_by, author_name, body, file_id)
  values (p_booking, me, coalesce(nullif(btrim(name), ''), 'Someone'),
          coalesce(nullif(caption, ''), left(btrim(p_name), 120)), fid)
  returning jsonb_build_object(
    'id', id, 'name', author_name, 'body', body, 'from_id', sent_by, 'at', created_at,
    'file_id', fid, 'file_name', left(btrim(p_name), 120), 'file_mime', lower(p_mime),
    'file_bytes', p_bytes, 'file_path', path, 'file_ready', false)
  into out_row;

  return out_row;
end $$;

revoke all on function public.lesson_chat_file(bigint, text, text, bigint, text) from public;
grant execute on function public.lesson_chat_file(bigint, text, text, bigint, text) to authenticated;

/* ---------- 10. the views ---------- */
/* session_messages: unchanged columns, plus the file a row carries. The view is
   what the messages page reads, so the file has to be on it or the card cannot
   be drawn. `file_ready` is true only when the bytes arrived. */
create or replace view public.session_messages
with (security_invoker = false) as
select
  m.id, m.booking_id, m.sender_id,
  p.name                             as sender_name,
  (b.learner_id = m.sender_id)       as from_learner,
  m.body, m.created_at,
  p.avatar_url                       as sender_avatar,
  m.file_id,
  f.name_public                      as file_name,
  f.mime                             as file_mime,
  f.bytes                            as file_bytes,
  f.object_path                      as file_path,
  (f.uploaded_at is not null)        as file_ready
from public.messages m
join public.bookings b        on b.id = m.booking_id
join public.tutor_profiles t  on t.id = b.tutor_id
join public.profiles p        on p.id = m.sender_id
left join public.chat_files f on f.id = m.file_id
where not m.blocked
  and (
    b.learner_id = auth.uid()
    or t.profile_id = auth.uid()
    or public.is_admin()
  );

revoke all on public.session_messages from public;
grant select on public.session_messages to authenticated;

/* A direct thread as the person on it sees it: who the other side is, what is
   the last thing said, and how many are waiting. One row per thread, filtered
   to the caller inside the view. */
create or replace view public.direct_inbox
with (security_invoker = false) as
select
  t.id                              as thread_id,
  t.learner_id,
  t.tutor_id,
  lp.name                           as learner_name,
  lp.avatar_url                     as learner_avatar,
  tp.name                           as tutor_name,
  tp.avatar_url                     as tutor_avatar,
  tp.id                             as tutor_profile_id,
  t.created_at,
  (select count(*) from public.direct_messages m
    where m.thread_id = t.id and not m.blocked)           as message_count,
  (select max(m.created_at) from public.direct_messages m
    where m.thread_id = t.id and not m.blocked)           as last_at
from public.direct_threads t
join public.profiles lp      on lp.id = t.learner_id
join public.tutor_profiles tt on tt.id = t.tutor_id
join public.profiles tp      on tp.id = tt.profile_id
where t.learner_id = auth.uid()
   or tt.profile_id = auth.uid()
   or public.is_admin();

revoke all on public.direct_inbox from public;
grant select on public.direct_inbox to authenticated;

create or replace view public.direct_thread_messages
with (security_invoker = false) as
select
  m.id, m.thread_id, m.sender_id,
  p.name                             as sender_name,
  (t.learner_id = m.sender_id)       as from_learner,
  m.body, m.created_at,
  p.avatar_url                       as sender_avatar,
  m.file_id,
  f.name_public                      as file_name,
  f.mime                             as file_mime,
  f.bytes                            as file_bytes,
  f.object_path                      as file_path,
  (f.uploaded_at is not null)        as file_ready
from public.direct_messages m
join public.direct_threads t  on t.id = m.thread_id
join public.profiles p        on p.id = m.sender_id
left join public.chat_files f on f.id = m.file_id
where not m.blocked
  and (
    t.learner_id = auth.uid()
    or t.tutor_id in (select id from public.tutor_profiles where profile_id = auth.uid())
    or public.is_admin()
  );

revoke all on public.direct_thread_messages from public;
grant select on public.direct_thread_messages to authenticated;

/* ---------- 11. lesson_state carries the file on a room chat row ---------- */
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
               'from_id', m.sent_by, 'at', m.created_at,
               'file_id', m.file_id,
               'file_name', f.name_public,
               'file_mime', f.mime,
               'file_bytes', f.bytes,
               'file_path', f.object_path,
               'file_ready', (f.uploaded_at is not null)) order by m.created_at)
        from (select * from public.lesson_messages
               where booking_id = p_booking
               order by created_at desc limit 200) m
        left join public.chat_files f on f.id = m.file_id), '[]'::jsonb),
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

grant execute on function public.lesson_state(bigint) to authenticated;

/* ---------- 12. a conversation before any session exists ---------- */
/* Opening a thread with a tutor is idempotent: the pair is the key, so a second
   call returns the thread that already exists. A tutor may only be messaged if
   they are in the public directory (verified, not suspended, not demo) — the
   same rule the learner's tutor list already applies. */
create or replace function public.start_thread(p_tutor uuid)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  me   uuid := auth.uid();
  id_  bigint;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if not exists (select 1 from public.tutor_directory d where d.tutor_id = p_tutor) then
    raise exception 'That tutor is not in the directory' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.tutor_profiles t where t.id = p_tutor and t.profile_id = me) then
    raise exception 'You cannot message yourself' using errcode = '22023';
  end if;

  insert into public.direct_threads (learner_id, tutor_id)
  values (me, p_tutor)
  on conflict (learner_id, tutor_id) do update set learner_id = excluded.learner_id
  returning id into id_;
  return id_;
end $$;

revoke all on function public.start_thread(uuid) from public;
grant execute on function public.start_thread(uuid) to authenticated;

/* A direct message: same filter, same rate, same audit trail as a session one. */
create or replace function public.send_direct_message(p_thread bigint, p_body text)
returns public.direct_messages
language plpgsql security definer set search_path = public as $$
declare
  me      uuid := auth.uid();
  tut     uuid;
  flags   text[];
  recent  int := 0;
  row_out public.direct_messages;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if p_body is null or btrim(p_body) = '' then raise exception 'An empty message is not a message'; end if;
  if char_length(p_body) > 2000 then raise exception 'Messages are limited to 2000 characters'; end if;

  tut := public.pf_on_thread(p_thread);
  if tut is null then
    raise exception 'That conversation is not yours' using errcode = '42501';
  end if;

  select count(*) into recent
    from public.direct_messages
   where sender_id = me and created_at > now() - interval '1 minute';
  if recent >= 6 then
    raise exception 'Slow down — six messages a minute' using errcode = '53400';
  end if;

  flags := public.pf_text_flags(p_body);

  insert into public.direct_messages (thread_id, sender_id, body, blocked, reason)
  values (p_thread, me, p_body,
          coalesce(array_length(flags, 1), 0) > 0,
          nullif(array_to_string(flags, ', '), ''))
  returning * into row_out;

  if coalesce(array_length(flags, 1), 0) > 0 then
    insert into public.safety_log (profile_id, tutor_id, excerpt, reasons)
    values (me, tut, left(p_body, 160), flags);
  end if;

  return row_out;
end $$;

revoke all on function public.send_direct_message(bigint, text) from public;
grant execute on function public.send_direct_message(bigint, text) to authenticated;

commit;
