# v37 — the round trip: a session written once, and read back

The gap left open by v36 was written down in one line: *bookings, chat messages
and notifications are written to the database but never read back.* This closes
it for sessions and chat, which is what a learner and a tutor actually use — and
while proving it, three more real defects fell out.

**Also fixed here:** one session was becoming many rows in the database, a real
chat could never open, and a demo build was answering real learners in a tutor's
voice.

---

## 1 · One session was many rows

`push("booking", b)` sent the booking as an **upsert with no `id`**. PostgREST had
nothing to merge on, so every move — confirm, start, end, pay — inserted a **new
row**. A session that ran its course left five or six copies in `bookings`, and
`session_board` would have shown all of them.

Now the first write is an `INSERT` whose id comes back and becomes the booking's
id everywhere (`b.serverId`), and every later move is a `PATCH bookings?id=eq.N`:

| before | now |
| --- | --- |
| `POST /bookings` with `resolution=merge-duplicates` and no id → a copy per tap | `POST` once, then `PATCH /bookings?id=eq.<row>` |
| the client's id was a timestamp the server had never seen, so the lesson link, the chat key and every `data-attribute` pointed at nothing | the row id *is* the booking id, so links and keys resolve |
| a failed write was lost | queued with its filter and retried as a patch |

`push("booking", …)` is still the one call every page makes; the difference is
what it does underneath.

## 2 · Reading a session back — `session_board`

New view, `supabase/migrations/20261119121500_session_board.sql`:

```
id, learner_id, tutor_id, tutor_profile_id, subject, slot_day, slot_time, mode,
note, status, minutes, extra_minutes, started_at, ended_at, created_at,
fee_kes, paid_at, learner_name, tutor_name
```

The names are there because `profiles` is private — the two people in a session
cannot look each other up, which is the same wall the tutor directory hit. The
filter is **inside the view**: `learner_id = auth.uid() or tutor's profile_id =
auth.uid() or is_admin()`. A security-definer view is not a way to read somebody
else's sessions, and the harness proves it with a fifth account that is a plain
learner.

On the client, `pfApplyBoard()` merges what comes back into the list the pages
already render:

* a row with a `serverId` **is** the local row — status, agreed minutes, the price
  the trigger derived, the timestamps and both names are updated in place;
* a request this device made and has not managed to send is **left alone**, never
  duplicated;
* a row that is not a session (no subject, no status, no learner) is ignored;
* `mine` is decided by `learner_id`, so a tutor looking at a learner's request does
  not see it as their own.

A live page keeps itself in step: `pfLiveWatchStart()` reads once on open, again
whenever the tab comes back to the foreground, and every 30 seconds while it is
visible. One cheap GET; a tutor does not wait minutes for a request to appear.

## 3 · The chat — `session_messages`

Same file, same shape: `session_messages` carries the body, the sender's side and
the sender's name, filtered to the participants. **Blocked messages never appear
in it** — the moderation record stays in `messages` for the safety team, and the
harness greps for the phone number that the filter caught to prove it is not in
the view.

Three things had to change for a real conversation to be possible:

1. **`openChat()` gave up on real tutors.** It looked the tutor up in `PF_TUTORS`,
   the sample list, found nothing, and returned. It now asks `findTutor()` and falls
   back to the name on the booking, so a live thread opens.
2. **The thread only held what this device typed.** `pfChatReload()` now fetches
   the thread, dedupes a message you typed here against the row that came back
   (adopting its id rather than drawing it twice), maps each row to the right side,
   and repaints.
3. **A demo build was answering in a tutor's voice.** `pfChatAutoReply()` sent a
   canned "Asante! See you then." 1.6 seconds after a real learner typed. That is
   demonstration behaviour; it is now behind the demo account, and a test asserts a
   live tutor's thread gets no reply it did not write.

## 4 · Agora — the secrets you saved

The client already called `/functions/v1/agora-token` and the function already
minted the token; the gate was that it only recognised one spelling of each
secret. `agoraSecrets()` now accepts any of:

| App ID | Certificate |
| --- | --- |
| `AGORA_APP_ID` | the App Certificate (standard name) |
| `AGORA_APPID` | `AGORA_CERTIFICATE` |
| `AGORA_ID` | `AGORA_PRIMARY_CERTIFICATE`, `AGORA_APP_CERT`, `AGORA_CERT` |

so whichever names the dashboard used, the function finds them. The certificate
never leaves the function; the browser is told, in words, either what is missing
or that **the function has not been deployed yet** (`supabase functions deploy
agora-token`). A test in `tests/lesson.test.js` still enforces that no shipped
browser file contains the certificate's variable name at all.

## 5 · Small errors found while proving the round trip

* **The sidebar counted a demo tutor's badges for a real tutor** — `0/4` next to
  the page's `4/4`. `renderShell()` searched `PF_TUTORS`; it now reads the real
  record, and the count and the "TSC tutor" label repaint the moment the row
  lands.
* **Admin and inbox pages printed "Tutor" or "—" for every real tutor.** A new
  helper, `pfTutorName(id, fallback)`, reads the directory; every name lookup in
  the console and the inbox uses it.
* **"Your rate" on the workspace and "My profile" disagreed** — 800 on one, 450 on
  the other, because the form preferred a leftover global. The row wins now.

---

## What to run

```
supabase/migrations/20261119121500_session_board.sql
```

or re-run `supabase/schema.sql` (both views are in it), then:

```sql
notify pgrst, 'reload schema';

-- the sessions you are in, with both names:
select id, subject, status, learner_name, tutor_name, created_at
  from public.session_board order by created_at desc;
```

And if the lesson room says it is not switched on, deploy the function:

```bash
supabase functions deploy agora-token
```

The two secrets (the App ID and the App Certificate, under any accepted
name) must be set under **Project settings → Edge functions → Secrets**.

---

## Verified

| Suite | Checks |
| --- | --- |
| 14 JS suites (admin, ui, lesson, app, roles, theme, session, onboarding, mpesa, communication, auth, verification, signals, **live**) | **1,808** — all green |
| SQL behaviour harness, two clean passes on a real Postgres | **55** (was 46) |
| `check_sql.py` / `check_html.py` / `render_check.js` | 36 tables · 61 policies · 36 RLS · 42 files · 41 pages |
| `click_check.js` / `phone_audit.py` / `theme_mirror.py` | 350 controls on 31 pages · every page fits a phone · 97 night rules |
| `deno test supabase/functions/_shared/` | needs Deno on the machine; the two new alias tests are in `agora_test.ts` |

**In a real browser against the running site** (Supabase stubbed, two separate
sessions):

* the learner pressed *Request session* → **one** `POST /bookings`, and the
  booking adopted **id 41**;
* the tutor, in a different browser context, opened the workspace → *"Sam Learner
  · Chemistry · Mon 4:00–6:00 PM · 'Organic chemistry.'"* with **Accept**;
* the tutor pressed Accept → **`PATCH /bookings`**, not a second insert.

The new suite, `tests/live.test.js`, is 37 checks on exactly that round trip:
insert-once/patch-after, the board merged into the page, an unsent request left
alone, the tutor seeing a learner's request as *not theirs*, a junk row ignored,
the chat merged and deduped, no invented reply on a live build, and the watcher
firing for a live page and never for a demo one.
