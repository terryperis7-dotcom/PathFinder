# Security and privacy

PathFinder handles two sensitive things: **KCSE results** and **messages between
minors and adults**. Both are treated as data that should not leave the device
unless the deployment explicitly opts in.

## Data flows

| Mode               | What is stored                                                                                                  | Where                                                                 | Leaves the device?                              |
| ------------------ | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------- |
| **Demo (default)** | account (name, email, role, county, salt, PBKDF2 hash), profile, grades, assessments, shortlist, bookings, chat | `localStorage` under `pf-accounts-v1`, `pf-session-v1`, `pf-state-v1` | **No.** Zero network calls                      |
| **Supabase**       | the same rows                                                                                                   | your Supabase project, RLS-protected                                  | Yes, over HTTPS to `https://*.supabase.co` only |

No analytics, no third-party script, no CDN, no advertising pixel, no cookie.

## Local credentials

`hashPw()` in `assets/js/core.js`:

```
PBKDF2-SHA256(password, per-account 10-char salt, 60 000 iterations) → hex
```

- Plain passwords are never stored, logged or put in a toast.
- Each account gets an independent random salt.
- The hash is compared as a string; a mismatch throws `Wrong password.` and the
  session is not created.
- Demo mode is deliberately _not_ claimed to be production auth: it protects
  against shoulder-surfing and casual inspection, not a determined attacker with
  the device. Real accounts belong on Supabase Auth.

## Supabase mode

- `supabase-config.js` holds the publishable (anon) key only. It is meant to be
  public; what it can reach is decided by row level security. The `service_role`
  key must never appear in this repo.
- Every table has RLS on. `supabase/schema.sql` is the source of truth.
- **Profiles are created by a trigger** (`handle_new_user`) from the sign-up
  metadata. The browser cannot insert a profile, and a sign-up that asks for
  `admin` gets `student`. Admins are made by hand in the SQL editor.
- **Column guards.** RLS decides which rows you touch; `BEFORE UPDATE` triggers
  decide which columns. A user cannot change their own `role`, `email` or
  `suspended`; a tutor cannot set their own verification checks or lift a
  suspension; a learner cannot approve their own booking or re-route it; a
  learner cannot publish their own review.
- `is_admin()` is `security definer` with a pinned `search_path`, and reads
  `profiles.role` on the server. Editing `localStorage` can change what the
  screen shows, never what the database returns.
- Messages can only be posted by the two parties on a booking.
- The admin console reads every profile through the admin RLS policy and writes
  an `admin_actions` row for each decision. Removing an account suspends it
  instead: deleting an auth user needs the service key, which never ships to a
  browser.
- Offline writes wait in `S.syncQueue` and replay in order. A row the server
  rejects for good is dropped so it cannot jam the queue.

## Content Security Policy

`_headers` (Vercel/Netlify format):

```
default-src 'self'; img-src 'self' data:;
style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
font-src 'self' https://fonts.gstatic.com;
script-src 'self'; connect-src 'self' https://*.supabase.co;
frame-ancestors 'self'; base-uri 'self'; form-action 'self'
```

- `script-src 'self'` — **no inline JavaScript anywhere**. `tools/check_html.py`
  fails CI if an inline `<script>` or `onclick=` appears.
- `style-src 'unsafe-inline'` is required because some layout values are computed
  inline (progress widths, avatar colours); no user-supplied CSS is ever injected.
- `frame-ancestors 'self'` blocks clickjacking embeds.
- Also set: `X-Content-Type-Options: nosniff`, `Referrer-Policy:
strict-origin-when-cross-origin`, `Permissions-Policy` (geolocation, camera and
  microphone denied), `Strict-Transport-Security` on HTTPS deployments.

## Output escaping

Every interpolation of user-controlled text goes through `esc()` (`core.js`),
which escapes `& < > " '`. That covers names, counties, school names, chat
messages and tutor bios. Attribute values are always quoted. URLs coming from
data files are validated as `https:` at seed time and in the tests.

`genAvatar()` never injects the raw name: it takes the **initials only**, upper-
cased and length-capped, and derives the gradient from a numeric hash — so a
crafted name cannot break out of the SVG.

## Chat moderation

Two layers, and the second one is the control:

| Layer    | Where                                                                       | What it decides                                                                                                                                                                                                               |
| -------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| courtesy | `assets/js/safety.js` — `safetyCheck()`                                     | stops the send in the composer and explains why                                                                                                                                                                               |
| control  | `public.pf_text_flags()` + `public.send_message()` in `supabase/schema.sql` | proves the sender is on the booking, allows six messages a minute, stores `blocked`/`reason`, appends to `safety_log`, and is the **only** way a row reaches `messages` (`insert` is revoked from `authenticated` and `anon`) |

Both cover the same four reasons, and only these four:

- `phone number` — nine digits anywhere in the text, or a `07`/`01`/`+254` sequence
  written with spaces, dashes or brackets;
- `social handle (@…)` — anything shaped like `@name`, which catches emails too;
- `social app name` — Instagram, WhatsApp, Snapchat, TikTok, Facebook, Telegram,
  Twitter (or `x.com`) and Discord, as whole words;
- `offensive language` — a fixed English list plus the phrase "hate you".

Not covered, and not claimed: Swahili or Sheng abuse, coded arrangements
("meet me at the stage"), and any pattern not in the list. That is what the human
queue is for. A message about money or meeting offline is **not** detected by the
filter — it reaches the admin queue only if somebody reports it.

Blocked text is not silently dropped: the student sees "Message not sent — phone
numbers and social handles are not allowed here." Reports go to the admin
**Safety** queue with the tutor, the reason and the timestamp.

## Data-protection posture (Kenya DPA 2019)

- **Lawful basis:** consent at sign-up, with a plain-language notice in `legal/privacy.html`.
- **Data minimisation:** name, email, county, grades, role. No ID number, no birth
  date, no photograph, no location, no device fingerprint. A payment adds exactly
  two things and no more: the amount, and a **masked** M-Pesa number
  (`2547•••678`). The full number is used once — to ask Safaricom for the prompt —
  and is never stored, logged or put in the database.
- **Minors:** under-18s are the primary users, so there is no public profile, no
  discovery, no direct messaging between students, and tutors are role-gated.
- **Right to erasure:** _Profile → Delete my data_ clears the three local keys and,
  in Supabase mode, the caller's rows via RLS.
- **Portability:** _Profile → Export my data_ downloads a JSON snapshot.
- **Retention:** demo data lives until the user clears it; Supabase deployments
  should schedule deletion of inactive learner rows after one admission cycle.
- **Breach path:** `admin/dpa.html` records the register — DPO contact, 72-hour
  notification to the ODPC, and the affected-table list.

## Known limitations (publish these)

1. Demo mode is device-local; clearing the browser erases the account. Password
   help exists in demo mode (`forgot.html`), but it proves only that the person
   holds this browser — the page says so, and demo accounts are refused.
2. There is no rate limiting on the static files themselves — put Supabase (or a
   WAF) in front of any public deployment. The server does rate-limit chat: six
   messages a minute per sender, enforced in `public.send_message()`.
3. The safety filter is a blocklist: it stops the obvious attempts, not a
   determined user. Human moderation of the admin queue is still required. With
   Supabase configured it now runs **twice** — in the browser and again in the
   database, where the row is marked `blocked` and `safety_log` records it;
   without a backend the browser copy is the only one, and says as much.
4. Tutor verification is a workflow, not a cryptographic guarantee; the admin
   queue is the control.
5. Third-party links (HELB, KUCCPS, foundations) open in a new tab and are the
   responsibility of those sites.

## Money

Payments are the one place where a mistake costs a real person real shillings, so
the shape of the trust is worth spelling out:

| Decision                  | Where it is made                                    | Why there                                                                                    |
| ------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| May this session be paid? | `mpesa-stk` (service role, after `auth.getUser`)    | the browser could otherwise pay for someone else's session                                   |
| **How much?**             | `tutor_profiles.rate_kes` in the database           | an amount in a request body is a suggestion, not a price                                     |
| Did it succeed?           | `mpesa-callback`, then `mpesa-status` as a fallback | the page only reads the row                                                                  |
| Can it be faked?          | no                                                  | `insert`, `update` and `delete` are **revoked** on `payments` for `authenticated` and `anon` |

The callback is a public URL — Safaricom cannot present a Supabase JWT — so it is
guarded by an unguessable `?t=` token, by matching the `CheckoutRequestID` this
project created, and by comparing the amount Safaricom reports with the amount
stored. A mismatch is recorded as a failure. It is idempotent: a retried callback
cannot create a second receipt.

**Not protected, and not claimed:** Safaricom does not sign callbacks, so this is
not cryptographic proof; there is no IP allowlist for their callback ranges; and
refunds/reversals happen in the M-Pesa portal, by a human, with no app involvement.

## What is collected about the app itself

Two tables, both admin-read only, neither carrying anything a learner typed:

- `client_errors` — page, message, stack, user agent. Five per visit, deduplicated.
  An anonymous phone may file one, because it is the phone that broke. No IP is
  stored beyond what the host logs.
- `events` — ten named funnel steps, once each per visit, twenty a visit. Props are
  short labels and rounded numbers.

Both are no-ops until `sb.enabled()`: a demo run sends nothing at all.

## Reporting

Security issues: open a private security advisory on the repository rather than a
public issue. Expect an acknowledgement within 72 hours.

## Notifications

- Notes live in `pf-state-v1` on the device, scoped by audience
  (`student` / `tutor` / `admin` / `all`). They are read back per role, so a
  learner session cannot render an admin or tutor note.
- Notification bodies never carry contact details. A blocked-message note names
  the _reason_ (phone number, social handle, offensive language), not the text.
- Seeded rows are marked `DEMO` and the panel says where notes are kept. The
  announcement composer states that delivery is device-local — nothing here
  claims an email or SMS was sent, and no mail credentials are used.
- Opening a note only routes to an in-app view through `go()`; `link` values are
  view names, never URLs, so a note cannot become an open redirect.

## Admin accountability

- Every consequential admin action appends to `S.adminLog` (client) and
  `public.admin_actions` (database). The table is append-only: admins can insert
  and select, never update or delete, so a decision cannot be quietly rewritten.
- Report outcomes are stored with the text the learner was shown, and the report
  row keeps `resolution`, `resolved_at` and `resolved_by`.
- Verifying a tutor is a separate, logged act from submitting evidence: a tutor
  may file a reference, only an admin can flip the badge, and both appear in the
  trail.
- Reviews are private to the learner and the tutor they concern until published;
  `reviews.published` defaults to false, and only the author may update the row.
