#!/usr/bin/env python3
"""Static audit of the Supabase schema. No database needed.

Checks that the SQL we ship is safe to run and hard to get wrong:

  * every table has Row Level Security enabled
  * every table has at least one policy (a table with RLS and no policy is dead)
  * every policy, index, trigger and foreign key points at a table that exists
  * personal tables never use `using (true)` — only reference data may be world-readable
  * seed.sql only writes to tables the schema creates
  * `$$` blocks are balanced

Run:  python3 tools/check_sql.py      (part of `npm test`)
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCHEMA = ROOT / "supabase" / "schema.sql"
SEED = ROOT / "supabase" / "seed.sql"

# Tables that are public reference data: world-readable by design.
REFERENCE = {"institutions", "scholarships", "counties", "clusters", "funding_bands", "pathways", "availability"}
AUTH_TABLES = {"auth.users"}

problems = []


def bad(msg):
    problems.append(msg)


def strip_comments(sql):
    return re.sub(r"--[^\n]*", "", sql)


def check_file(path):
    if not path.exists():
        bad(f"missing {path.relative_to(ROOT)}")
        return ""
    sql = path.read_text(encoding="utf-8")
    if sql.count("$$") % 2:
        bad(f"{path.name}: unbalanced $$ block ({sql.count('$$')} markers)")
    return strip_comments(sql)


schema = check_file(SCHEMA)
seed = check_file(SEED)

tables = set(re.findall(r"create table if not exists public\.(\w+)", schema))
if not tables:
    bad("schema.sql creates no tables")

# --- RLS enabled
rls = set(re.findall(r"alter table public\.(\w+)\s+enable row level security", schema))
for t in sorted(tables - rls):
    bad(f"table public.{t} exists without `enable row level security`")

# --- at least one policy per table
policies = re.findall(r"create policy\s+\"([^\"]+)\"\s+on public\.(\w+)", schema)
covered = {t for _, t in policies}
for t in sorted(tables - covered):
    bad(f"table public.{t} has RLS but no policy")

# --- policies only reference real tables
for name, t in policies:
    if t not in tables:
        bad(f'policy "{name}" targets unknown table public.{t}')

# --- world-readable only for reference data
for name, t in policies:
    body = re.search(r'create policy\s+"' + re.escape(name) + r'".*?;', schema, re.S)
    if body and re.search(r"using\s*\(\s*true\s*\)", body.group(0)) and t not in REFERENCE:
        bad(f'policy "{name}" on public.{t} is world-readable; only reference data may be')

# --- indexes on real tables
for t in set(re.findall(r"create index if not exists \w+\s+on public\.(\w+)", schema)):
    if t not in tables:
        bad(f"index targets unknown table public.{t}")

# --- foreign keys point at real tables
for t in set(re.findall(r"references public\.(\w+)", schema)):
    if t not in tables:
        bad(f"foreign key references unknown table public.{t}")

# --- triggers exist and are attached to real tables
for fn in set(re.findall(r"execute function public\.(\w+)\(\)", schema)):
    if f"function public.{fn}()" not in schema:
        bad(f"trigger calls missing function public.{fn}()")
for t in set(re.findall(r"create trigger[\s\S]{0,120}?\son public\.(\w+)", schema)):
    if t not in tables:
        bad(f"trigger attached to unknown table public.{t}")

# --- seed writes only to known tables
for t in set(re.findall(r"insert into public\.(\w+)", seed)):
    if t not in tables:
        bad(f"seed.sql writes to public.{t}, which schema.sql never creates")
for t in set(re.findall(r"truncate table public\.(\w+)", seed)):
    if t not in tables:
        bad(f"seed.sql truncates public.{t}, which schema.sql never creates")
if seed and "on conflict" not in seed and "truncate table" not in seed:
    bad("seed.sql is not idempotent (neither `truncate` nor `on conflict`)")
# a seed that writes to a table without clearing it will duplicate rows on re-run
for t in set(re.findall(r"insert into public\.(\w+)", seed)):
    if f"truncate table public.{t}" not in seed and "on conflict" not in seed:
        bad(f"seed.sql inserts into public.{t} without truncate or on conflict")

# --- hardening: the things a schema can promise once, in writing
if "create or replace function public.send_message(" not in schema:
    bad("send_message() is missing: chat messages would have no server-side filter")
if "create or replace function public.pf_text_flags(" not in schema:
    bad("pf_text_flags() is missing: the server filter has nothing to call")
if not re.search(r"revoke\s+insert\s+on\s+public\.messages\s+from\s+authenticated", schema):
    bad("public.messages still accepts direct inserts from authenticated users")
if not re.search(r"revoke\s+insert\s+on\s+public\.messages\s+from\s+anon", schema):
    bad("public.messages still accepts direct inserts from anonymous visitors")
if re.search(r'create policy\s+"message create"', schema):
    bad('the old "message create" insert policy is back; messages must go through send_message()')
if not re.search(r"grant\s+execute\s+on\s+function\s+public\.send_message", schema):
    bad("send_message() is not granted to authenticated users")
if "create policy \"safety log append\"" not in schema:
    bad("safety_log has no append policy: a blocked message could not be recorded")

# a personal table may never be writable with `with check (true)`
for name, t in policies:
    body = re.search(r'create policy\s+"' + re.escape(name) + r'".*?;', schema, re.S)
    if body and re.search(r"with\s+check\s*\(\s*true\s*\)", body.group(0)) and t not in REFERENCE:
        bad(f'policy "{name}" on public.{t} accepts any row (with check (true))')

# --- money: the browser must never be able to write it
if "create table if not exists public.payments" not in schema:
    bad("public.payments is missing: a payment would have nowhere to land")
if not re.search(r"revoke\s+(all|insert,\s*update,\s*delete)\s+on\s+public\.payments\s+from\s+anon", schema):
    bad("public.payments still lets anon write rows; a signed-out visitor may never pay")
if not re.search(r"revoke\s+(insert,\s*)?update,\s*delete\s+on\s+public\.payments\s+from\s+authenticated", schema):
    bad("public.payments still lets a signed-in browser update or delete a payment")
# Phase 1 (S1): a signed-in browser may not insert a payment at all. It used to be
# allowed for the demo simulator, and a learner could insert a row that became a
# success with a DEMO receipt — a lesson unlocked for free and money owed to a
# tutor nobody paid. The simulator now exists only in a build with no backend, so
# there is no client insert to allow and no policy to pin.
if re.search(r"grant[^;]*\binsert\b[^;]*on\s+public\.payments\s+to\s+(authenticated|anon)", schema):
    bad("a signed-in browser may insert into public.payments: a payment would be a page's word")
for m in re.finditer(r'create policy\s+"([^"]+)"\s+on\s+public\.payments\s+for\s+insert(.*?);', schema, re.S):
    bad(f'insert policy "{m.group(1)}" on public.payments exists: the payment function is the only writer')
if "payments_guard" not in schema:
    bad("payments_guard is missing: the second lock on the payment door is gone")
if not re.search(r"checkout_request_id\s+text\s+unique", schema):
    bad("payments.checkout_request_id must be unique, or a callback could match two rows")
if not re.search(r"msisdn_masked", schema):
    bad("payments must keep a masked MSISDN, not a full phone number")
if "create or replace function public.notify_payment(" not in schema:
    bad("notify_payment() is missing: a learner would not be told the money arrived")


# --- JSON literals: a brace outside a string is a row constructor, not JSON
# to_jsonb({"I":0.55}::jsonb)  ✗  42601 syntax error at or near "{"
# to_jsonb('{"I":0.55}'::jsonb) ✓  the literal must be a quoted SQL string
def unquoted_json(sql):
    s = re.sub(r"\$\$.*?\$\$", " ", sql, flags=re.S)
    s = re.sub(r"'(?:[^']|'')*'", " ", s)
    return re.findall(r'[\[{]\s*"', s)


sql_files = [SCHEMA, SEED, ROOT / "supabase" / "verify.sql"] + sorted(
    (ROOT / "supabase" / "migrations").glob("*.sql")
)
for path in sql_files:
    if not path.exists():
        continue
    hits = unquoted_json(strip_comments(path.read_text(encoding="utf-8")))
    if hits:
        bad(
            f"{path.name}: {len(hits)} JSON literal(s) not wrapped in single quotes "
            "— to_jsonb('{\"k\":1}'::jsonb), not to_jsonb({\"k\":1}::jsonb)"
        )

# --- empty array literals: `array[]` alone is 42P18 "cannot determine type"
for path in sql_files:
    if not path.exists():
        continue
    bare = re.findall(r"array\s*\[\s*\]\s*(?!::)", strip_comments(path.read_text(encoding="utf-8")), re.I)
    if bare:
        bad(f"{path.name}: {len(bare)} bare `array[]` literal(s) — write `array[]::text[]`")

# --- statuses: a word the enum does not have fails at install *and* at runtime
# booking_status is capitalised ('Running'), payment_status is lowercase
# ('success'), so the case of the literal says which type it belongs to.
schema_src = strip_comments(SCHEMA.read_text(encoding="utf-8")) if SCHEMA.exists() else ""
enum_src = re.search(r"create type public\.booking_status as enum\s*\((.*?)\)\s*;", schema_src, re.S)
booking_values = set(re.findall(r"'([A-Za-z][A-Za-z ]*)'", enum_src.group(1))) if enum_src else set()
if len(booking_values) < 10:
    bad(
        "schema.sql declares booking_status with "
        f"{len(booking_values)} values; the app writes ten "
        "(Requested, Confirmed, Running, Ended, Paid, Completed, Declined, Cancelled, Refund requested, Refunded)"
    )

# only literals on the right of `status =` / inside `status in (…)` count
ASSIGN = re.compile(r"status\s*(?:::\s*text)?\s*(?:=|<>|!=)\s*'([A-Za-z_][A-Za-z_ ]*)'")
IN_SET = re.compile(r"status\s*(?:::\s*text)?\s+in\s*\(([^()]*)\)", re.I)
for path in sorted((ROOT / "supabase" / "migrations").glob("*.sql")):
    sql = strip_comments(path.read_text(encoding="utf-8"))
    found = [(m.group(1), sql[: m.start()].count("\n") + 1) for m in ASSIGN.finditer(sql)]
    for m in IN_SET.finditer(sql):
        found += [
            (lit, sql[: m.start()].count("\n") + 1)
            for lit in re.findall(r"'([A-Za-z_][A-Za-z_ ]*)'", m.group(1))
        ]
    for lit, line_no in found:
        if not lit[:1].isupper():
            continue  # lowercase belongs to payment_status
        if lit not in booking_values:
            bad(
                f"{path.name}:{line_no} moves a booking to '{lit}', which "
                "booking_status does not have — add it with `alter type … add value`"
            )
    for lit in re.findall(r"add value if not exists '([A-Za-z][A-Za-z ]*)'", sql):
        if lit not in booking_values:
            bad(f"{path.name}: adds booking_status '{lit}', which schema.sql does not declare")

# --- report
if problems:
    print(f"\n{len(problems)} SQL problem(s):")
    for p in problems:
        print("  ✗ " + p)
    sys.exit(1)

print(f"checked {len(tables)} tables, {len(policies)} policies, {len(rls)} RLS switches — all SQL checks passed")
