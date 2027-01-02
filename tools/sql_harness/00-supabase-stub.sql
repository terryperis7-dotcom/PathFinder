/* Emulates the parts of Supabase that our SQL leans on, so the schema, the seed
   and every migration can be run for real against Postgres 17 before they are
   pasted into a hosted project. Not part of what the user runs. */
create extension if not exists pgcrypto;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin noinherit bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname = 'supabase_admin') then create role supabase_admin nologin; end if;
end $$;

create schema if not exists auth;

create table if not exists auth.users (
  id                   uuid primary key default gen_random_uuid(),
  email                text unique,
  phone                text,
  email_confirmed_at   timestamptz,
  raw_user_meta_data   jsonb not null default '{}'::jsonb,
  raw_app_meta_data    jsonb not null default '{}'::jsonb,
  created_at           timestamptz not null default now()
);

/* auth.uid() reads the claim Supabase puts in the request; the harness sets it
   with  select set_config('request.jwt.claim.sub', '<uuid>', false)  */
create or replace function auth.uid() returns uuid
language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

create or replace function auth.jwt() returns jsonb
language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;

create or replace function auth.role() returns text
language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon')
$$;

grant usage on schema public, auth to anon, authenticated, service_role;

/* ---------- Storage, as much of it as the schema leans on ----------
   Supabase keeps objects in `storage.objects` and mints signed URLs from the
   Storage API, not from SQL. A function that returns a signed URL cannot work
   on a hosted project either — it can only describe the object and let the
   browser ask Storage for the URL. So the harness carries the same table and
   the same helper the hosting API would call: a definition-only stand-in, so a
   migration can be applied and read here, and nothing pretends to sign. */
create schema if not exists storage;

create table if not exists storage.buckets (
  id                 text primary key,
  name               text not null,
  public             boolean not null default false,
  file_size_limit    bigint,
  allowed_mime_types text[]
);

create table if not exists storage.objects (
  id         uuid primary key default gen_random_uuid(),
  bucket_id  text not null references storage.buckets (id) on delete cascade,
  name       text not null,
  owner      uuid,
  created_at timestamptz not null default now(),
  unique (bucket_id, name)
);
alter table storage.objects enable row level security;
