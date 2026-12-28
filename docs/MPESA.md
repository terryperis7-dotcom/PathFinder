# Taking M-Pesa payments (Daraja)

PathFinder has no server. Payments therefore go through four **Supabase Edge
Functions**, which hold the Daraja secrets and are the only things that can write
to the `payments` table. The browser asks for a prompt; Safaricom calls back; the
page reads the answer. It never decides an amount, and it cannot mark anything
paid.

```
learner taps "Pay with M-Pesa"
        │
        ▼
mpesa-stk  ──► Daraja  ──► prompt on the phone
   │                              │
   │  writes payments (pending)   │ learner enters PIN
   ▼                              ▼
mpesa-status ◄── page polls   mpesa-callback ──► payments (success · receipt)
                                                      │
                                                      ▼
                                        notification in the learner's bell
```

Read this file top to bottom the first time. Nothing here is a secret; the
secrets are in section 4 and never enter the repository.

---

## 0. What you need

| Thing                                      | Where it comes from                                                                                |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| A Daraja app (Consumer Key + Secret)       | [developer.safaricom.co.ke](https://developer.safaricom.co.ke)                                     |
| A shortcode and its STK passkey            | Sandbox: published test values. Production: your paybill/till and the passkey Safaricom emails you |
| A Supabase project with the schema applied | `supabase/schema.sql` (see `supabase/README.md`)                                                   |
| The Supabase CLI, or the dashboard         | `npm i -g supabase` — only for deploying; the app itself still has no build step                   |

Start on **sandbox**. It costs nothing, needs no go-live approval, and puts a real
prompt on a real phone with test money.

---

## 1. Create the Daraja app (sandbox)

1. Sign up at [developer.safaricom.co.ke](https://developer.safaricom.co.ke) and
   confirm the email.
2. **My Apps → Add a new app**. Name it `PathFinder`, tick **Lipa na M-Pesa
   Sandbox**, and create it.
3. Open the app: you get a **Consumer Key** and a **Consumer Secret**. These are
   two of the seven values you will set as secrets.
4. The sandbox STK values are published in Safaricom's docs and do not change:

| Field                              | Sandbox value                                                                |
| ---------------------------------- | ---------------------------------------------------------------------------- |
| Shortcode (BusinessShortCode)      | `174379`                                                                     |
| Passkey                            | `bfb279f9aa9bdbcf158e97dd71a467cd2e0c893059b10f78e6b72ada1ed2c919`           |
| Test MSISDN (a phone you can hold) | `254708374149`                                                               |
| Base URL                           | `https://sandbox.safaricom.co.ke` (the functions pick this from `MPESA_ENV`) |

> The sandbox shortcode cannot receive real money and the sandbox passkey is
> public on purpose. Nothing here is a secret except the key and secret from step 3.

## 2. Apply the schema

If you have not already:

```
supabase/schema.sql     -- creates public.payments, its policies and the receipt trigger
supabase/seed.sql
```

`payments` arrives with insert, update and delete **revoked** from `authenticated`
and `anon`. That is deliberate: if you ever find a way to write that table from a
browser, it is a bug, not a feature.

## 3. Deploy the four functions

```bash
supabase login                       # opens a browser once
supabase link --project-ref <your-project-ref>
```

The function folders are in this repo already:

```
supabase/functions/
├── _shared/            daraja.ts · rules.ts · supa.ts · http.ts · daraja_test.ts
├── mpesa-stk/          asks Safaricom for the prompt
├── mpesa-callback/     Safaricom's answer (public URL, token-guarded)
├── mpesa-status/       "has it gone through yet?" + fallback query
└── mpesa-config/       is this deployment able to take money?
```

Deploy them:

```bash
# the three the page calls — they require the learner's own JWT
supabase functions deploy mpesa-stk
supabase functions deploy mpesa-status
supabase functions deploy mpesa-config

# Safaricom cannot present a Supabase JWT, so this one must skip platform JWT checks.
# It is guarded by ?t=<MPESA_CALLBACK_TOKEN> plus the CheckoutRequestID instead.
supabase functions deploy mpesa-callback --no-verify-jwt
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are injected
into every function by Supabase. Do not set them by hand.

## 4. Set the secrets

Seven values. Generate the callback token first — it is the only one you invent:

```bash
openssl rand -hex 24
```

### Option A — dashboard (no CLI needed)

**Project → Edge Functions → Secrets → Add a secret**, once per row:

| Name                     | Value                                                   | Notes                                                        |
| ------------------------ | ------------------------------------------------------- | ------------------------------------------------------------ |
| `MPESA_ENV`              | `sandbox`                                               | switch to `production` only in section 7                     |
| `MPESA_CONSUMER_KEY`     | from step 1                                             |                                                              |
| `MPESA_CONSUMER_SECRET`  | from step 1                                             |                                                              |
| `MPESA_SHORTCODE`        | `174379` in sandbox                                     | your paybill/till in production                              |
| `MPESA_PASSKEY`          | sandbox value above                                     | in production, from Safaricom's email                        |
| `MPESA_CALLBACK_URL`     | `https://<ref>.supabase.co/functions/v1/mpesa-callback` | **optional** — left out, it is derived from `SUPABASE_URL`. If set: https, public host, no port, **no** query string |
| `MPESA_CALLBACK_TOKEN`   | the 48-character string you just generated              |                                                              |
| `MPESA_TRANSACTION_TYPE` | `PayBill` (default) or `TillNumber`                     | optional; `TillNumber` sends `CustomerBuyGoodsOnline`        |

Your project ref is in the URL: `https://supabase.com/dashboard/project/<ref>`.

### Option A½ — a file you fill in, then one command

`supabase/.env.mpesa.example` is a copy of the table above with the sandbox
values already correct and the three blanks marked. Copy it, fill them, and:

```bash
cp supabase/.env.mpesa.example supabase/.env.mpesa   # .gitignore already ignores it
$EDITOR supabase/.env.mpesa                          # fill the three << FILL IN >>
supabase secrets set --env-file supabase/.env.mpesa
```

Delete the file once the secrets are set, if you like — Supabase keeps them.

### Option B — CLI

```bash
supabase secrets set \
  MPESA_ENV=sandbox \
  MPESA_CONSUMER_KEY=xxxxxxxx \
  MPESA_CONSUMER_SECRET=xxxxxxxx \
  MPESA_SHORTCODE=174379 \
  MPESA_PASSKEY=bfb279f9aa9bdbcf158e97dd71a467cd2e0c893059b10f78e6b72ada1ed2c919 \
  MPESA_CALLBACK_URL=https://<ref>.supabase.co/functions/v1/mpesa-callback \
  MPESA_CALLBACK_TOKEN=$(openssl rand -hex 24)
```

Secrets apply to **new invocations only**; nothing needs redeploying.

Check what is set (names only, never values):

```bash
supabase secrets list
```

### The rules about these secrets

- The **Consumer Secret, passkey, service-role key and callback token never** go
  into `assets/js/`. Not in `supabase-config.js`, not in a comment, not in a test.
- `assets/js/supabase-config.js` holds only the project URL and the **publishable**
  key, which are meant to ship to a browser.
- If a secret leaks: regenerate the Daraja app secret, `supabase secrets set` the
  new one, and rotate `MPESA_CALLBACK_TOKEN` (the old callback URL stops working,
  which is the point).

## 5. Prove the wiring without paying anything

Ask the functions whether they are ready:

```bash
curl -s https://<ref>.supabase.co/functions/v1/mpesa-config \
  -H "Authorization: Bearer <a learner's access token>" -H "apikey: <publishable key>"
```

```json
{ "configured": true, "mode": "sandbox", "shortcode_tail": "4379", "missing": [], "currency": "KES" }
```

If `configured` is `false`, `missing` names the secret that is absent — for
example `["MPESA_PASSKEY"]`. That is the whole point of this endpoint: the page can
say "not configured on this deployment" instead of showing a button that fails.

In the app: sign in as a learner, take a session to **Confirmed** (admin approves a
request), open **Scheduled sessions** → the card shows **Pay with M-Pesa**. If it
says "not configured yet", go back to section 4.

## 6. The sandbox test, end to end

1. Admin → Requests → approve a request, so a session is `Confirmed`.
2. Learner → Scheduled sessions → **Pay with M-Pesa** → enter **`0708 374 149`**
   (the sandbox test MSISDN) → **Send the prompt**.
3. Safaricom's sandbox decides what happens on the handset: it may show the
   prompt (enter any PIN), or complete the request on its own. Either way the
   callback comes back — the receipt, not the screen, is the proof.
4. The card moves **Waiting → Paid**, with a receipt number.
5. Check the record:

```sql
select id, booking_id, amount_kes, msisdn_masked, status, mpesa_receipt, result_code, result_desc
from public.payments order by created_at desc limit 5;
```

The learner's bell also has a "Payment received" note, written by the
`payment_notify` trigger, not by the browser.

Watch the callback arrive:

```bash
supabase functions logs mpesa-callback --tail
```

**If the card stays on "Waiting":** the callback did not reach you. The most common
cause is `MPESA_CALLBACK_URL` not being a full public HTTPS URL, or the callback
not deployed with `--no-verify-jwt`. The page does not sit there forever — after
about eight seconds `mpesa-status` queries Daraja directly and settles the row.

## 6b. `Bad Request - Invalid CallBackURL`

Safaricom refuses the whole STK push when the address it is told to call breaks one
of its rules, and its answer is exactly that one line — no URL, no rule. The usual
cause is that `MPESA_CALLBACK_URL` was never set, so the function sent an empty
`CallBackURL`.

It is checked before the request now, in `callbackAddress()` (`_shared/daraja.ts`):

| Rule | What the page says instead |
| --- | --- |
| nothing configured | *"This project has no callback address for M-Pesa. Set MPESA_CALLBACK_URL to https://<your-project>.supabase.co/functions/v1/mpesa-callback…"* |
| not `https` | *"M-Pesa will only call an https address…"* |
| an explicit port | *"M-Pesa will not call a port…"* |
| `localhost`, a bare IP, `.local`, no dot | *"M-Pesa cannot reach … from outside your machine."* |
| a query string | *"M-Pesa rejects a callback address with a query string…"* |
| longer than 255 characters | *"That callback address is N characters; M-Pesa accepts up to 255."* |

So the secret is optional: with `SUPABASE_URL` present the function builds
`<project>/functions/v1/mpesa-callback` itself. The callback token now rides in the
**path** (`…/mpesa-callback/<token>`) rather than `?t=…`, because a query string is
one of the things Daraja refuses; `mpesa-callback` accepts both, so a project already
using `?t=` keeps working.

If Safaricom still answers with a callback complaint, the thrown sentence names the
address that was sent, so it can be compared with the project's URL character by
character.

**The console shows it too.** `mpesa-config` returns
`callback: { ok, url, why }`, and the admin's **Deployment → M-Pesa** card prints the
address Safaricom will POST to. When it is unusable the card reads *"callback refused"*
in red with the rule that was broken, says nothing is charged meanwhile, and names
`MPESA_CALLBACK_URL` — instead of the console cheerfully reporting "sandbox, prompts
are on" while every prompt is guaranteed to fail.

## 6c. There is no attempt limit

Three prompts in ten minutes used to be the limit. It was removed: a learner whose
prompt timed out, or who mistyped their number twice, was locked out of paying for
their own lesson. Nothing can be paid twice — `payments_paid_once` is a unique index
on `booking_id` for successful rows, and `mpesa-stk` refuses an already-paid session
before it talks to Safaricom.

## 7. Going live

1. Apply for **Go Live** on the Daraja portal with your paybill/till, the business
   short name and the callback URL. Approval is a Safaricom process, not a code
   change.
2. You will receive the **production passkey** by email.
3. Update the secrets:

```bash
supabase secrets set MPESA_ENV=production MPESA_SHORTCODE=<paybill> MPESA_PASSKEY=<production passkey>
```

4. Send one real KES 1 session through with your own phone before telling anyone
   else it works.
5. Tell the truth in the copy: the money goes to **PathFinder's paybill**. It is
   not split to tutors automatically, and it is not escrow — see section 9.

## 8. What each function refuses, and why

| Response | Code              | Meaning                                                                                           |
| -------- | ----------------- | ------------------------------------------------------------------------------------------------- |
| 501      | `not_configured`  | secrets missing; `missing[]` names them                                                           |
| 401      | `unauthenticated` | no or expired Supabase JWT                                                                        |
| 400      | `bad_phone`       | not a Safaricom number after normalising                                                          |
| 409      | `not_payable`     | not your session, still running, not Confirmed/Completed, already paid, or the tutor is suspended |
| 500      | `callback_url`    | the address Safaricom is told to call is unusable; the sentence says which rule it broke           |
| 502      | `daraja_error`    | Safaricom refused; the message is Safaricom's own, and a callback refusal names the URL            |

Amounts are never taken from the request. `mpesa-stk` reads
`tutor_profiles.rate_kes` — a column with a 350–600 check constraint — and the
session's own timestamps, and works the price out on the server:

```
amount = rate_kes × minutes used / 60,  rounded to the nearest 10 KES
```

where the minutes come from `bookings.started_at` and `bookings.ended_at`, the
billing ceiling is `minutes + extra_minutes + 15`, and a session that never ran is
billed at its agreed length. A callback that reports a different amount than the
row is recorded as **failed** with the mismatch in `result_desc`, not accepted.

Because the clock decides the price, payment opens **after** the session ends:
`canPay` refuses a booking whose `started_at` is set and `ended_at` is not
(`"The session is still running — end it first"`). The browser shows the same
figure from `pfSessFee()` and never sends it.

## 8a. Without Daraja secrets: the simulator

A deployment with no `MPESA_*` secrets still needs to show what paying is like, so
it shows exactly that and says so. `pfPayMode()` in `assets/js/mpesa.js` answers
`live`, `demo` or `asking`, and the card is drawn from that answer:

- **live** — `mpesa-stk` is called, Safaricom sends the prompt, `mpesa-status` is
  polled, and the receipt on the card is the one Safaricom returned.
- **demo** — the same three beats (ask, wait, answer) on a timer. The receipt is
  `DEMO…`, the card and the success screen say **DEMO**, `payments.mode` is
  `demo`, and no request leaves the page. The session still moves `Ended → Paid`,
  because the flow being demonstrated is the real one.

The demo is not a fake success in the ledger: a demo row is labelled in the admin
console, counted separately from money, and `guard_payment()` in
`supabase/schema.sql` pins a browser-written payment to `mode = 'demo'`, takes the
amount from the session (`pf_session_fee`), generates the receipt itself, and
refuses anything that is not an `Ended` session of the person paying.

When the secrets are added, the same button charges for real: nothing in the page
has to change, because the page never decided the amount in the first place.

## 8b. The ledger

`admin/payments.html` is a read-only ledger: every attempt, its mode, its masked
phone, its receipt, the learner, the tutor, the minutes billed and the amount,
with totals that keep real money and demo receipts apart. It reads
`public.payments` with the admin's own token (RLS allows an admin to `select` every
row) and merges anything this device recorded. Filters: mode, status, free text
(learner, tutor, receipt, masked phone). CSV export is the same rows.

There is no refund, waive or edit control, on purpose: a button in this console
cannot move money back, so a refund is a reversal in the M-Pesa portal and a note
in the report queue.

## 9. What is not built (say this out loud)

- **No refunds and no reversals.** A refund is done in the M-Pesa portal against
  the receipt number, by a human. `payments` is the record to reconcile against.
- **No split settlement to tutors.** The whole amount lands in one paybill. Paying
  tutors is a separate disbursement (B2C) that is not implemented, and PathFinder
  takes **no commission** in this build.
- **No escrow.** "Paid" means the money reached the paybill, not that the lesson
  happened. Disputes are a human decision in the admin queue.
- **No subscription or deposit flow.** One session, one payment.
- **Safaricom does not sign callbacks.** The protection is the unguessable
  `?t=` token, the `CheckoutRequestID` match and the amount check — not a
  cryptographic signature. An IP allowlist for Safaricom's callback ranges would
  be an improvement; it is not implemented because the ranges are not published as
  a stable contract.

## 10. Costs

Daraja itself is free to call. M-Pesa **transaction charges** apply to the paybill
per Safaricom's published tariff, and are usually paid by the customer at the
prompt. Do not build a price into the UI that silently adds them; the app quotes
the tutor's rate and nothing else.

## 11. Troubleshooting

| Symptom                                      | Likely cause                                                                         | Fix                                                                                                                     |
| -------------------------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `configured: false`                          | a secret is missing                                                                  | section 4; `missing[]` says which                                                                                       |
| 502 with `Invalid Access Token`              | Consumer Key/Secret wrong, or the app is not a Lipa na M-Pesa app                    | re-copy from the Daraja portal                                                                                          |
| 502 with `Bad Request - Invalid Amount`      | amount 0 or non-integer                                                              | check `tutor_profiles.rate_kes` for that tutor                                                                          |
| 502 with `Invalid Shortcode` / passkey error | shortcode and passkey are from different environments                                | sandbox pair with sandbox, production with production                                                                   |
| Prompt arrives but nothing updates           | callback URL wrong or JWT-verified                                                   | redeploy `mpesa-callback --no-verify-jwt`, check the URL has no query string in the secret                              |
| `401 Bad callback token` in the logs         | `MPESA_CALLBACK_TOKEN` changed after the URL was registered                          | Daraja only uses the URL in `MPESA_CALLBACK_URL`, so no re-registration is needed — but redeploy after changing secrets |
| Works in sandbox, 502 in production          | still on `MPESA_ENV=sandbox` with production credentials, or go-live not approved    | section 7                                                                                                               |
| Duplicate receipt rows                       | impossible by design: `checkout_request_id` is unique and the callback is idempotent | if you see it, it is a bug — report it                                                                                  |

## 12. Testing the money rules without Safaricom

```bash
npm run test:functions     # deno test — 22 checks, no network
npm run test:mpesa         # the page's side — 33 checks, jsdom
npm run test:sql           # payments policies, revokes and the trigger
```

`test:functions` covers the Nairobi timestamp (UTC+3, no DST), the base64 STK
password, seven ways of writing a Kenyan phone number, the callback reader
(including a callback with no metadata at all), result-code mapping, the amount
clamp, and the exact JSON body that goes to Safaricom — asserted against a stub
`fetch`, so a renamed field fails the build instead of failing in production.
