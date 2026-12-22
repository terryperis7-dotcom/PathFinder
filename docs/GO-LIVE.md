# Go live: what runs where, and what is still missing

The site is **static files plus other people's servers**. There is no process of
ours to keep running, anywhere. That is why "does the server need to be up?"
has no answer — nothing is up, and nothing needs to be.

---

## 1. Every piece, and who keeps it alive

| Piece                           | Who runs it                             | Do we keep it running?                                      | What "deploy" means      |
| ------------------------------- | --------------------------------------- | ----------------------------------------------------------- | ------------------------ |
| HTML, CSS, JS, images           | **Vercel** (static hosting / CDN)       | No — there is no process, files are served from edge caches | upload once              |
| Postgres, auth, realtime socket | **Supabase** (hosted, always on)        | No — it is already running for every project                | run SQL once             |
| `agora-token`                   | **Supabase Edge Function** (serverless) | No — it boots when called, answers in ~100 ms, stops        | upload the function once |
| Video and audio                 | **Agora's global network**              | No                                                          | nothing to deploy        |

Vercel _can_ run serverless functions, but this build does not use any:
`vercel.json` is headers and clean URLs only. If somebody tells you "Vercel
doesn't run servers", they are right, and it is not a problem — the only server
this site needs is somebody else's.

The difference that matters:

- **deployed** = the code is there, waiting to be called (a one-time upload);
- **running** = a process is alive, burning memory, needing a restart if it dies.

Nothing in this stack is the second kind.

---

## 2. What actually works today

| Thing                                                                                                                                                                                                                                   | Status                | Evidence                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ---------------------------------------------------------- |
| The whole site, locally (`python3 -m http.server`)                                                                                                                                                                                      | **works**             | 40 pages render, 1,612 checks pass                         |
| The **demo call** (`/lesson/?b=1042`, no sign-in)                                                                                                                                                                                       | **works, local only** | real camera, mic, board, chat, timer; no channel, no token |
| Vercel deployment                                                                                                                                                                                                                       | **not live**          | `https://pathfinder-two-tau.vercel.app` answers **404**    |
| Base database (`profiles`, `bookings`, `tutor_profiles`)                                                                                                                                                                                | **exists**            | REST answers `200 []`                                      |
| Lesson-room migration (`lesson_messages`, `lesson_notes`, `lesson_boards`, `lesson_hands`, `lesson_role`, `lesson_brief`, `lesson_state`, `lesson_chat`, `lesson_notes_save`, `lesson_hand`, `lesson_board_save`, `lesson_board_clear`) | **never applied**     | every table and RPC answers `404`                          |
| `agora-token` edge function                                                                                                                                                                                                             | **not deployed**      | `POST /functions/v1/agora-token` → `{"code":"NOT_FOUND"}`  |
| `mpesa-config` and the rest of the `mpesa-*` functions                                                                                                                                                                                  | **not deployed**      | same `NOT_FOUND`                                           |
| Agora secrets (`AGORA_APP_ID`, `AGORA_APP_CERTIFICATE`)                                                                                                                                                                                 | **not set**           | the function that reads them does not exist yet            |

**So: the real two-person video call does not work yet.** Three things are
missing, and none of them is a server.

---

## 3. The order to fix it

```bash
# 1. the database (tables + the functions the room calls)
supabase db push                      # or paste the migration in the SQL editor
#    apply, in order:
#      supabase/schema.sql              (already applied — skip if it answers 200)
#      supabase/migrations/20261119090400_lesson_room.sql

# 2. the Agora secrets (both are in the Agora project console)
supabase secrets set AGORA_APP_ID=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx \
                     AGORA_APP_CERTIFICATE=yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy

# 3. the functions (a saved secret that nothing reads does nothing)
supabase functions deploy agora-token
supabase functions deploy mpesa-stk
supabase functions deploy mpesa-status
supabase functions deploy mpesa-config
supabase functions deploy mpesa-callback --no-verify-jwt

# 4. the site
vercel --prod
```

Then check, in this order — each line tells you which step failed:

```bash
# alive and refusing an anonymous caller (good)
curl -s -X POST "https://<project>.supabase.co/functions/v1/agora-token" \
  -H "Content-Type: application/json" -d '{"booking_id":1}'
# 401 {"code":"unauthenticated"}            → deployed, correct
# 404 {"code":"NOT_FOUND"}                  → step 3 not done
# 501 {"code":"not_configured","missing":[]}→ step 2 not done

# the room's own function exists
curl -s "https://<project>.supabase.co/rest/v1/rpc/lesson_brief" \
  -H "apikey: <publishable key>" -H "Content-Type: application/json" -d '{"p_booking":1}'
# anything but 404 PGRST202                   → step 1 done
```

**Secrets without a deployment are inert.** Setting `MPESA_*` and `AGORA_*` in
Supabase → Edge Functions → Secrets stores values; nothing calls them until the
function itself is deployed after (or again after) the secrets are set. That is the
single most common "but I saved the keys" failure, and it is why the probes above
matter more than the secrets page.

A real call needs **two real accounts** — one tutor with a confirmed booking, one
learner on that booking — on the deployed **https** URL. Camera and microphone
are refused on `file://` and on plain http that is not localhost. The demo call
is the one that needs neither an account nor a token, and it says so on screen.

---

## 4. What stays true after all of it

- The App Certificate never leaves Supabase. No key in `assets/js/`.
- Every join is re-authorised server-side; the URL cannot promote anybody.
- Video is never recorded or stored. The rows are the record.
- Nothing bills anybody until a learner presses Pay — the room and the money are
  separate lifecycles (see `docs/PAYMENTS.md`).
