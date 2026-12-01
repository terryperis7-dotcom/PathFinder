# Audit: what is verified, what is measured, and what is still missing

PathFinder has no backend of its own — it is static files plus, optionally, Supabase.
That makes one question the only one that matters before this is given to a learner:
**does the app claim anything it cannot back?** This document is the answer, with
the evidence.

Everything below was produced by the scripts in `tools/` and `tests/` and by driving
the real pages in Chromium. Anything that could not be checked is listed as such at
the end, rather than being dressed up.

---

## 1. How it is checked

| Command | What it proves | Needs |
| --- | --- | --- |
| `npm test` | 168 unit checks (data integrity, scoring, CBC/8-4-4 stage model, KJSEA bands, pathway fit, recommendations, safety filter, escaping) + a static audit of all 37 pages + a static audit of the SQL | nothing |
| `npm run test:render` | boots every page in jsdom with the scripts inlined, failing on any runtime error or empty container; then the admin, UI, roles, onboarding, password, signals and M-Pesa suites | `jsdom` |
| `npm run test:clicks` | presses every reachable control on all 29 signed-in pages, closing modals as it goes | `jsdom` |
| `npm run test:functions` | the M-Pesa edge functions' money rules and Daraja request shapes, against a stub `fetch` | Deno |
| `python3 tools/check_html.py` | doctype/meta/dead links/duplicate ids/undefined icons/script order/service-worker coverage | nothing |
| `python3 tools/check_sql.py` | RLS on every table, a policy for every table, no world-readable personal table, a hard-to-miss check on the moderation and payment rules | nothing |

---

## 2. Current results

```
168 unit checks            ·  all passed
37 pages, static audit     ·  all checks passed
30 tables · 54 policies    ·  all SQL checks passed  (30 RLS switches)
render                     ·  ALL 37 PAGES CLEAN
click sweep                ·  29/29 pages, 267 controls exercised
admin 219 · UI 464 · roles 82 · onboarding 56 · password 34 · signals 22
M-Pesa                     ·  33 page checks + 22 function checks
```

The click sweep asserts nothing about outcomes — the unit, role and admin suites do
that. It exists to prove that pressing anything, anywhere, does not throw.

## 3. What was measured on a phone-sized device

Measured in headless Chromium with CDP `Performance.getMetrics` (the rAF deltas that
look impressive in a synthetic test are ~0 ms and mean nothing).

**Cold load of `student/dashboard.html`:** 23 scripts + 2 stylesheets = 25 files,
**484 KB uncompressed, 128 KB gzipped**, plus the HTML. The three largest are
`app.css` (169 KB), `data.js` (56 KB) and `shell.js` (34 KB). Everything after the
first visit is served from the service-worker cache.

**Long tasks at load, at 4× CPU throttle:**

| Page | Blocking tasks |
| --- | --- |
| dashboard, messages, welcome, landing | 0 |
| institutions | 2 (81 ms + 74 ms) |
| tracker | 1 (73 ms) |

**Typing in the institutions search** was the one real complaint, and it was a
correct one: the grid rebuilt all 86 cards on every keystroke, 316–435 ms at 4× CPU.
It is now debounced (170 ms) and frame-throttled: **1–12 ms per keystroke**, full
render 99–114 ms.

**Soak:** six navigation cycles through messages → every thread → institutions →
typing → tutors held the heap at **3.8–6.9 MB**, flat, with listener counts flat — a
"leak" that looked alarming in a single reading was not one.

**Scrolling** the full 86-card institutions list: 236 frames, 16.7 ms average, worst
33 ms, one frame over 32 ms.

## 4. What the database actually enforces

The schema is not trusted because it looks right; it was **executed** against a real
PostgreSQL 17 with a Supabase-shaped shim (`auth.users`, `auth.uid()`, `anon`,
`authenticated`) and then driven as three different users.

**Moderation** — every chat message goes through `public.send_message()`:

```
clean message             → blocked = false
"call me on 0712 345 678" → blocked = true, reason "phone number", safety_log +1
another learner's booking → ERROR: That conversation is not yours
seventh message a minute  → ERROR: Slow down — six messages a minute
direct insert as learner  → ERROR: permission denied for table messages
```

**Payments** — `public.payments` is written only by the edge functions:

```
learner inserts a payment      → permission denied for table payments
learner marks one paid         → permission denied for table payments
the service role writes one    → row accepted; the trigger writes
                                 "Payment received · receipt …" to the learner
                                 and "A session was paid for" to the tutor
```

**Rights, checked by table rather than by intention:** a learner reads their own
events and no error reports; an admin reads both; a forged event for another account
is refused by policy.

**Migrations** were applied to a database rolled back to its previous shape, then
applied a second time (no-op), and the schema behaved identically afterwards.

## 5. The safety filter is not the whole story

`safetyCheck()` in the browser and `pf_text_flags()` in the database catch the same
four things: phone numbers, `@handles` (which include emails), social app names, and
a fixed English profanity list. They do **not** catch Swahili or Sheng abuse, coded
arrangements ("meet me at the stage"), or anything not on the list. The human queue
is the control for those, and the interface says so.

## 6. Payments, honestly

- The amount is taken from `tutor_profiles.rate_kes` in the database, never from the
  request. A callback reporting a different amount is recorded as a failure.
- The callback is a public URL, guarded by an unguessable `?t=` token, a
  `CheckoutRequestID` match and the amount check. Safaricom does not sign callbacks,
  so this is not cryptographic proof, and it is not described as such anywhere.
- No refunds, no reversals, no split payout to tutors, no escrow, no commission.
  Refunds happen in the M-Pesa portal.
- **No real prompt has been sent from this repository.** There are no Daraja secrets
  in it by design; `docs/MPESA.md` §6 is the sandbox test.

## 7. Not verified, and cannot be from here

| Thing | Why |
| --- | --- |
| A real M-Pesa prompt and callback | needs Daraja credentials and a phone |
| A deployed Supabase project's live RLS | needs a hosted project; the schema was tested locally instead |
| iOS Safari specifics | no iOS device in this environment |
| Screen-reader traversal | the markup was written for it, but no assistive-technology pass has been run |
| Load beyond a single learner | there is no server to load |

## 8. Known gaps, stated in the product

These are not secrets kept in a document — the interface says each one:

- **No file upload.** The paperclip records a name, a type and a size; the bytes stay
  on the device. Real storage needs a bucket, a signed-URL policy and a server-side
  size/type check.
- **Email confirmation is off.** Deliberate. The password-recovery link is the only
  mail the build sends, and sign-up signs straight in.
- **Tutor verification is a workflow, not a guarantee.** No check is marked verified
  until a reviewer recorded it.
- **Cut-offs are indicative.** Every score screen links out to KUCCPS rather than
  presenting a number as an admission decision.
- **The nine tutors in the directory are sample data.** They have no database row, so
  bookings with them stay on the device.
- **No DPO registered with the ODPC.** Required before production; not something code
  can do.
