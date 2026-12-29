# M-Pesa — one function, four secrets, done

Everything about taking money through Daraja is in one place:

```
supabase/functions/pay/index.ts        ← one function
https://<project>.supabase.co/functions/v1/pay   ← one address
```

That single URL does four jobs, because four functions meant four deploys, four
URLs, a callback named one thing while the code said another, and — when a shared
folder did not travel with a deploy — a bare `502` with an empty log.

| Request | Job |
|---|---|
| `GET /pay` | is payment switched on here? Which callback address is in use? |
| `GET /pay?checkout=ws_CO_…` | has this one gone through yet? |
| `POST /pay` `{booking_id, phone}` | put an M-Pesa prompt on that phone |
| `POST /pay` `{phone, test:true}` | the same, for KES 1, with no session attached |
| `POST /pay` `{Body:{stkCallback}}` | Safaricom calling back — recognised by the shape of the body, never by the caller |

---

## 1. The four secrets

Supabase → **Project Settings → Edge Functions → Secrets**. Names are exact.

| Secret | Value |
|---|---|
| `MPESA_CONSUMER_KEY` | Daraja app consumer key |
| `MPESA_CONSUMER_SECRET` | Daraja app consumer secret |
| `MPESA_SHORTCODE` | digits — `174379` on sandbox, your paybill in production |
| `MPESA_PASSKEY` | the Lipa na M-Pesa passkey for that shortcode |

Optional, and usually best left alone:

| Secret | If you set it | If you do not |
|---|---|---|
| `MPESA_ENV` | `production` for real money | `sandbox` |
| `MPESA_CALLBACK_URL` | **don't.** It is derived, and a wrong one is a fault you create | `…/functions/v1/pay`, built from `SUPABASE_URL` |
| `MPESA_CALLBACK_TOKEN` | a random string; the callback then demands `?t=` or the token in the path | no token check — the checkout id and the amount still are |
| `MPESA_TRANSACTION_TYPE` | `TillNumber` for a buy-goods till | paybill |

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are set by the
platform. The service key bypasses every row rule; it lives inside the function
and nowhere else.

**If `MPESA_CALLBACK_URL` is set it must be exactly** — `https`, no port, no query
string, nothing after it:

```
https://wldyjursbrdfdhtcrorc.supabase.co/functions/v1/pay
```

---

## 2. Deploy

```
supabase functions deploy pay
```

`supabase/config.toml` sets `verify_jwt = false` for it, and **that only takes
effect when you deploy**. It has to be false: Safaricom cannot present a Supabase
JWT. The function proves identity itself on every path a person uses, so nothing
is loosened — a request without a valid token gets `401 {code:"unauthenticated"}`.

> Pasting `index.ts` into the dashboard's editor loses `../_shared/` and the
> function dies at boot — a bare 502 with no log of its own. If you must use the
> editor, paste `supabase/functions/_bundled/pay.ts` (`npm run build:functions`),
> which has the shared code already inside it.

---

## 3. Prove it, in this order

**a.** `https://wldyjursbrdfdhtcrorc.supabase.co/functions/v1/pay`

```json
{ "function": "pay", "configured": true, "mode": "sandbox",
  "callback": { "ok": true, "url": "https://…/functions/v1/pay", "why": null },
  "shortcode_tail": "4379", "missing": [], "currency": "KES" }
```

- `configured:false` + `missing:["MPESA_PASSKEY"]` → that secret is absent.
- `callback.ok:false` → `callback.why` names the address and the rule it broke.
- a bare `502` or `{"code":"BOOT_ERROR"}` → it did not load; see the note above.

**b.** Send KES 1 from the console's *Test the M-Pesa connection* card.

**c.** Approve the prompt.

**d.** `select id, status, mpesa_receipt, result_desc from payments order by id desc limit 3;`

`status = success` with a receipt means the callback arrived. `pending` after five
minutes means it did not: open `…/v1/pay` again and read `callback.url` — that is
the address Safaricom was given.

---

## 4. Sandbox, in ten minutes

1. developer.safaricom.co.ke → your sandbox app → copy the **consumer key** and
   **consumer secret**.
2. Lipa na M-Pesa Online → copy the **passkey** for the sandbox shortcode.
3. `MPESA_SHORTCODE` = `174379`. Leave `MPESA_ENV` unset.
4. **Sandbox does not ring a phone.** Approve the prompt in the portal's
   *Simulate* panel; Safaricom then calls `pay` exactly as in production.
   `254708374149` is Daraja's documented test number.
5. A successful sandbox payment still writes a real `payments` row and still
   stamps `bookings.paid_at` — same code path as production. Use a session you do
   not mind marking paid.

---

## 5. What happens to the money, and to the session

- The browser sends a session id and a phone number. **Nothing else.** The price
  is computed on the server from the tutor's stored rate and the session's own
  timestamps (`_shared/rules.ts`).
- The attempt is written to `payments` as `pending` → `sent` → `success`/`failed`,
  with Safaricom's own words in `result_desc`.
- The callback does not touch the booking. `payments_settle()` — a database
  trigger — stamps `paid_at`, sets `Paid` when the lesson has ended, and takes
  `fee_kes` from the amount if it is missing. One writer, so a payment and a
  session can never disagree.
- A payment that already succeeded is never charged again: the read skips it, the
  write is guarded by `.neq("status","success")`, and the database has a
  one-success-per-session index.
- There is no attempt limit. Cancelled prompts, wrong numbers, timeouts — all may
  be retried as often as the learner needs.

---

## 6. Starting over

Everything of the old five-function design is gone from this repository. To clear
the live project too:

**Function to keep:** `pay`. Delete `mpesa-stk`, `mpesa-config`, `mpesa-status`,
`mpesa-callback`, `pay-callback`, `payment-callback` in the dashboard.

**Records, if you want a clean slate** (sandbox only — this destroys receipts):

```sql
delete from public.payments;
update public.bookings set paid_at = null, fee_kes = null where paid_at is not null;
```

**Secrets:** keep the four required ones; delete `MPESA_CALLBACK_URL`.

Then §3 again, from the top.
