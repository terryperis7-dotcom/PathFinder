# The live lesson room

One page, `lesson/index.html`, does three things in order: it checks the camera,
it runs the lesson, and it closes the lesson. A lesson is a **booking** — the
existing `bookings` row is the lesson, the room is named after it, and the
board, the chat, the notes and the raised hands hang off it.

```
student/tutor sessions ──"Join lesson"──▶  lesson/index.html?b=1042
                                              │
                    lesson_brief()  ──────────┤  who am I in this lesson?
                    agora-token     ──────────┤  appId, uid, token  (nothing else)
                    lesson_state()  ──────────┤  the board, chat, notes so far
                                              │
                    Agora RTC (video)  ◀──────┤  channel: lesson-1042
                    Supabase Realtime  ◀──────┘  broadcast + presence
```

There is no server of our own. Vercel serves static files, Supabase holds the
rows and the realtime channel, and one edge function mints the video token.

---

## 1. Roles come from the database

The page never decides who you are, and the URL never does either.

| Question              | Answer                                                                    |
| --------------------- | ------------------------------------------------------------------------- |
| Which lesson is this? | `?b=<booking id>` — and the booking must exist                            |
| Am I the tutor?       | only if `tutor_profiles.profile_id = auth.uid()` for that booking's tutor |
| Am I the learner?     | only if `bookings.learner_id = auth.uid()`                                |
| Anyone else?          | `lesson_role()` returns null, `lesson_brief()` returns null, no token     |

`lesson_role(p_booking)` is the one place that decides. Every other function
asks it, every read policy uses it, and the edge function makes the same
decision again before it signs anything. A learner who edits the URL, the
`localStorage`, or the page's JavaScript gets a lesson they are not on — which
is to say, nothing.

What each role gets:

| Control                 | Tutor | Learner |
| ----------------------- | ----- | ------- |
| Draw on the board       | yes   | yes     |
| Clear the board         | yes   | no      |
| End the lesson          | yes   | no      |
| Chat, notes, raise hand | yes   | yes     |
| See every raised hand   | yes   | —       |

The buttons are hidden for a learner, and `lesson_board_clear()` and the
`Running → Ended` move are refused on the server regardless of the button.

---

## 2. The three calls

**`POST /rest/v1/rpc/lesson_brief`** `{ p_booking }` → the lobby's whole picture:
`role`, `state`, `subject`, `slot_label`, `mode_label`, `tutor_name`,
`learner_name`, `my_id`, `my_name`, `fee_label`, `duration_label`. Null for
anyone not on the lesson. This is where `role` comes from.

**`POST /functions/v1/agora-token`** `{ booking_id }` → **`{ appId, uid, token }`**
and nothing else.

- the access token is checked against the auth server (a forged JWT cannot pass)
- the booking is read with the service key, the role decided in the function
- `Requested` lessons have no room yet (`409 not_confirmed`); `Ended`, `Paid`,
  `Completed`, `Cancelled` and `Declined` stay closed (`409 ended`)
- the uid is derived from `auth.uid()` (FNV-1a, 31-bit), so a rejoin is the same
  person and cannot borrow someone else's number
- the token is a publisher token for `lesson-<id>`, valid one hour, renewed
  before it expires

**`POST /rest/v1/rpc/lesson_state`** `{ p_booking }` → `{ chat, notes, strokes, hands }`.
The last 200 messages, the notes, the board, and who has a hand up. This is what
makes a late joiner see what they missed.

Writes are all functions too, so the browser never inserts a row:
`lesson_chat`, `lesson_notes_save`, `lesson_hand`, `lesson_board_save`,
`lesson_board_clear`.

---

## 3. Secrets and environment

| Name                           | Where                          | Secret?                              |
| ------------------------------ | ------------------------------ | ------------------------------------ |
| `AGORA_APP_ID`                 | edge function env              | no — it ships to every client anyway |
| `AGORA_APP_CERTIFICATE`        | edge function env **only**     | **yes**                              |
| Supabase URL + publishable key | `assets/js/supabase-config.js` | no — RLS is what protects the data   |

```bash
# once, from the repo root (both values are in the Agora project console)
supabase secrets set AGORA_APP_ID=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx \
                     AGORA_APP_CERTIFICATE=yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy
supabase functions deploy agora-token
```

**Setting the secrets is half of it.** The function is what reads them, and the
function has to be deployed after (or again after) they are set — a secret with
no deployment is a value nothing asks for. Two checks, in order:

```bash
supabase functions list                      # agora-token, updated just now
curl -i -X POST "https://<project>.supabase.co/functions/v1/agora-token" \
  -H "Authorization: Bearer <a real user's access token>" \
  -H "Content-Type: application/json" -d '{"booking_id":1042}'
# 200 { "appId": "...", "uid": 1234567, "token": "007eJx..." }   ← live
# 501 { "code": "not_configured", "missing": [...] }              ← a secret is missing
# 401 { "code": "unauthenticated" }                               ← expected without a session
```

`not_configured` returns `missing` naming the exact variable, so a typo in
`AGORA_APP_ID` reads as a typo and not as "video is broken". The page shows that
sentence on the state card with a Rejoin button instead of failing silently.

**And the page must be served over https.** Camera and microphone are refused
on `file://` and on a plain-http origin that is not `localhost`; the room still
opens and says so, but no track is ever captured. Vercel gives https for free —
the one thing to avoid is opening `lesson/index.html` from a folder.

What must never happen, and does not:

- no App Certificate in `assets/js`, in `supabase-config.js`, in any table, in
  any HTML, in `seed.sql`, or in git. There is a test that greps the tree for a
  32-character certificate next to `agora` and fails.
- no `service_role` key in the browser. The edge function holds it.
- if the secrets are missing, the function answers `501 not_configured` with a
  sentence, and the page shows that sentence on a card with a Rejoin button —
  it does not fail silently.

The App ID is deliberately public: every Agora client in the world knows its
own App ID. The certificate is what signs a token, and only the function has it.

---

## 4. The SQL, and what it enforces

Migration: `supabase/migrations/20261119090400_lesson_room.sql` (also in
`schema.sql`, so a fresh database gets it). Four tables, all keyed on
`booking_id`:

| Table             | Holds                                                       |
| ----------------- | ----------------------------------------------------------- |
| `lesson_messages` | the room's chat, with the author's name frozen at send time |
| `lesson_notes`    | one shared note per lesson                                  |
| `lesson_boards`   | the strokes, as JSON (`[]` … 400 strokes, < 400 kB)         |
| `lesson_hands`    | one row per raised hand, so it survives a reconnect         |

Row level security:

- **read**: only the two people on the booking (`lesson_role(booking_id) is not null`)
- **write**: nobody. `revoke insert, update, delete … from anon, authenticated`,
  and the five functions are the only door — each one checks the role, the size
  and the rate first.
- `lesson_chat` runs the same `pf_text_flags()` filter as the inbox: a message
  sharing a phone number or a social handle is **refused** (not silently sent),
  filed in `safety_log`, and the sender is told why. Thirty messages a minute is
  the ceiling.

Verification rows were added to `supabase/verify.sql` (five of them): the tables
exist with RLS on, `lesson_role`/`lesson_brief` are security definer, a browser
cannot insert a room row, both board functions exist, and the read policies are
in place. Paste the file and every row should read `ok`.

---

## 5. How the room behaves

**The pre-join card.** One card, the way a meeting app draws it: the camera
preview on the left with the mic and camera switches and the level meter under
it, and on the right the lesson, who it is with, two pills — **You are the
tutor** / **You are the learner**, and **0 of 2 in the room** — then **Your
name**, one **Join session** button, 3G Lite and a sentence saying what joining
turns on. There is no "join as the learner / join as the tutor" chooser: a
person's role was decided at sign-up and the room reads it from the brief. The
demo call (no account on the device) lands on this same card, as the learner
unless the link says `?as=tutor`; there is nothing to choose, and nothing to get
wrong. The room count counts people, not seats filled — before anyone joins it
reads 0 of 2, not 1 of 2.
The two round buttons on the preview used to render their pressed state and
nothing else — they had no handler, which is the bug people reported as "the
mute and camera buttons do nothing". There is now one pair of functions
(`lessonToggleMic()` / `lessonToggleCam()`) and one source of truth (`LSN.micOn`,
`LSN.camOn`), so the lobby buttons, the in-room buttons, the icons and the
labels cannot disagree. Each button is a real switch: `aria-pressed`, an
action label that swaps ("Mute microphone" / "Unmute microphone"), a hint when
the device has no such track, and a keyboard path to both.

**The room, read top to bottom.** The header is one row: the way back, the
lesson's name with a **TSC Verified** chip that only appears when a check has
actually been recorded, a breadcrumb built from the booking (`Online · Waves and
sound`), and on the right a segmented control — **Video call · Everyone · Full
whiteboard · Screen share**, an invite button, a connection pill that speaks in
bearer and quality (`4G · Clear`, `Weak signal`, `Offline`), and the clock with a
red dot that pulses only while the lesson is running. The pill is a button: it
opens the connection sheet (room state, cameras present, quality, what is
stored — nothing), with **Use 3G Lite** as the only action that helps on a weak
line.

**The call comes first.** The room opens on **Video call** — faces, with your own
camera as a tile — and the board is something you ask for: **Board + video**
gives the board with faces beside it, **Full whiteboard** gives the board with a
224 px corner of faces. Opening the chat panel likewise brings back the column it
needs instead of silently rearranging the room. The chosen layout is remembered
per device, and a fresh device starts on the call.

The stage carries the board on the left and, in the rail, the person you are
talking to. The overlay on that video is arranged the way the design puts it:
`4G · Clear` at the top-left, a full-screen button top-right, your own camera as
a small picture-in-picture in the corner, and along the bottom the person's name
in large type with a check that appears only when their registration is actually
on file, their **TSC number** under it, **Speaking now** beside the number, and
on the right a subject chip with a **Full whiteboard** button. "Speaking now" is
driven by real audio levels — the local microphone's own level, and Agora's
volume indicator for the other side — so if neither reports, the words stay
hidden rather than pretending somebody is talking. In board mode the video
shrinks to a 224 px pip and the overlay drops to the name alone, because four
lines of labels on a small tile is a caption over a face.

The bar is where the design puts it: a **safeguard block** at the left — `Logged
under Kenya Children Act 2022 · Guardian summary shared with <the guardian on
record>` — with a button that explains the five rules the room is held to, then
a rule, then Mute · Video · Share screen · Whiteboard · Raise hand · Chat & notes,
and a red **End call** at the right that warns a tutor once (ending closes the
room for the learner too). On a phone the block wraps above the controls instead
of squeezing them.

The right rail's tabs are **Live notes · Chat · People**, and the chat tab
carries a count of the messages in it. The notes pane opens on a card titled with
the note's own first line, how much is in it, and a **Synced** chip; it carries
the subject's **key formula** with a worked value and one examiner tip, and gives
two actions: **Add note** (a timestamped bullet in the box, ready to type) and
**Save to revision** (this lesson's note, kept on this device under
`pf-lesson-revision-v1` — the toast says exactly that and claims nothing more).

| Layout  | What fills the room                                             |
| ------- | --------------------------------------------------------------- |
| split   | the board, with the video and the notes rail in a 340 px column |
| gallery | the video fills the stage; the notes rail stays on the right    |
| board   | the board alone, with the video as a corner pip                 |

The chat drawer is a column, so asking for it from the board returns to split
rather than opening nowhere. On a phone the three tabs still own the panel, the
four-segment switcher is hidden (it would collide with the lesson's name), and
the layouts degrade to "the board" and "the faces".

**The invite link.** The link button in the header copies the lesson's own
address (`?b=<booking id>`) to the clipboard, with a fallback for browsers that
refuse clipboard access. It says "copied" and nothing more: the pilot does not
send messages on a person's behalf, so the copy is the whole feature.

**Media, bought in stages.** `createMicrophoneAndCameraTracks()` first. If that
fails: microphone alone, then camera alone, then no tracks at all — the room
still opens, and you can watch the board and type. Every failure has a sentence:

| Situation         | What the person sees                                                   |
| ----------------- | ---------------------------------------------------------------------- |
| permission denied | "The browser blocked the camera… Allow access in the address bar"      |
| no camera         | "No camera or microphone was found on this device."                    |
| camera busy       | "The camera is already in use by another app…"                         |
| token refused     | a card with the reason and **Rejoin**                                  |
| lesson ended      | the summary, with the fee to sign if one is still unsigned             |
| room full         | "This room is full. Ask the tutor to make space…"                      |
| disconnected      | the header pill turns amber ("Reconnecting"), the chat resyncs         |
| page not https    | "Camera and microphone need a secure page…" — and the room still opens |

**Quality.** 480p by default. 3G Lite (remembered per device) drops the local
camera to 240p, turns on dual-stream, and asks to receive the small stream, so a
phone on mobile data is not starved of a stream it cannot decode.

**Realtime.** One Supabase channel per lesson (`lesson:<id>`), broadcast for
strokes, chat, notes, hands and "ended", presence for the people list. Broadcast
is the fast path, not the record: every message, hand and note is also written to
the database, which is how a late joiner gets the board.

**Reconnecting** cannot duplicate anything. Every event carries an id, strokes
are keyed by stroke id, and messages are keyset-deduped — a reconnect that
replays a burst renders once.

**Saving** the board: a stroke is broadcast while it is drawn, saved when the
finger lifts (bounded at 400 strokes / 400 kB), and written again every half
minute by the tutor, so a closed tab costs thirty seconds of drawing rather than
the whole lesson.

**The clock.** Every session is a timed call, and the clock starts when the
first person joins — `lesson_start()` turns a request into a running lesson
quietly, so a learner whose tutor never pressed Confirm still gets a room and a
timer. The countdown on screen is the server's window (`started_at + minutes +
extensions`), not a stopwatch, corrected once by the offset between the phone's
clock and the server's so two phones show the same seconds. It turns amber in
the last five minutes.

**At 00:00 nothing is cut.** Both people see the same bar: **Extend 15 min** and
**Finish and settle**. Either may extend (`lesson_extend()`, up to four hours in
total); the other side's bar disappears and the countdown comes back. If neither
picks within ten minutes the settlement opens on its own, because a room left
open is a bill left open.

**Two ways to sign.** The pad takes a finger or a mouse. A learner on a borrowed
machine, a keyboard or a screen reader can instead tick **"I cannot sign on this
device"**, which sends `{v:1, d:"", ticked:true}`: `lesson_sign()` accepts an
empty path when `ticked` is set, stores `ticked: true` next to the signature, and
the card then reads "Agreed without a signature" rather than pretending ink
exists. The fee is pinned by the agreement, not by the drawing.

**The settlement.** Finishing calls `lesson_finish()`, which either person may
do. It stops the clock, prices the lesson with `pf_session_fee()` from the
booking's own timestamps, writes one session event and one notification, and
opens the settlement — the video keeps running, so the two of them sign and say
goodbye instead of being cut off mid-sentence.

The sheet shows the figure, the rate, the minutes billed and any extra time, then
two signature cards: the tutor's and the learner's. Your own side has a pad —
a finger or the mouse, a path in a 600 × 200 box, at most 20 kB — and a
**Agree and sign** button. The other side shows "Waiting for Brian to sign".
When the second signature lands, `lesson_sign()` sets `agreed_at` and pins
`bookings.fee_kes` to the agreed amount.

| Who signed | What the sheet says                                    |
| ---------- | ------------------------------------------------------ |
| nobody     | "Sign on your side with a finger or the mouse."        |
| one of two | "You have signed. Waiting for Wanjiku."                |
| both       | "The fee is agreed" — the learner gets **Pay KSh 340** |

**Signing is not paying.** Nothing here takes money. The learner's button opens
My sessions at `#pay`, where the M-Pesa flow (or the demo flow) charges the
agreed figure — `amountForSession()` now prefers the pinned `fee_kes` over its
own arithmetic, so a browser that thinks the lesson ran longer cannot inflate
the bill. The receipt then appears on both sessions pages, as before.

**One copy of the truth in the browser.** The room talks to the database, while
the rest of the site reads its sessions from `localStorage`. So the room writes
down what happened: the start, the end, and — only once both have signed — the
agreed fee, as `agreedFee`/`agreedMinutes` on the booking. Without that, a
learner's sessions page would still believe the lesson never started and would
price a whole slot.

**Leaving** stops and closes every track, leaves the channel, drops the realtime
subscription and clears both timers — once. The button is guarded, so a second
press does nothing. A tutor's Leave says "End lesson": it saves the board,
broadcasts `ended`, and moves the booking `Running → Ended` so the fee the rest
of the app already knows how to compute is computed.

---

## 5a. How a video call actually works here

A "video call" on this site is four separate things that only look like one:

1. **A token.** Before any video exists, the page asks the `agora-token` edge
   function for a short-lived token for the channel `lesson-<booking id>`. The
   function checks `lesson_role()` first, so the token is only minted for the
   two people on that booking. The App ID is public; the certificate that signs
   the token never leaves Supabase.
2. **Media, local first.** `getUserMedia` opens the camera and microphone and
   shows them back to you in the lobby preview before any network is involved.
   Permission, a missing device and a busy device are three different sentences,
   and none of them stop the room from opening.
3. **The channel.** Agora carries the audio and video (not our servers, and not
   Supabase): each person publishes a track and subscribes to the other's. The
   SDK's own ICE/TURN negotiation handles the hard networks; we only set the
   quality (480p, or 240p with dual-stream on 3G Lite).
4. **Everything that is not video.** The board strokes, chat, notes, raised
   hands and "ended" go over a Supabase Realtime channel plus the database, so a
   late joiner gets the whole board and every message. Video is never recorded
   or stored; the rows are the record.

**Audio: no echo, one speaker per person.** The microphone is created with
`AEC`, `ANS` and `AGC` set explicitly rather than left to defaults, because an
echo is the loudest bug a call can have. Your own microphone is never played
back to you. Remote audio is played once per person and remembered in
`Media.audioHeard`, so a re-subscribe after a reconnect cannot double a voice
into an echo. When a remote uplink falls over, `setStreamFallbackOption(uid, 2)`
keeps the voice and turns the picture into a still frame rather than dropping
the person.

**Group lessons.** A tutor can bring more than one learner into the same room:
**People → Invite a student** writes the seat on the booking (`guests[]`), the
lobby and the header count follow it (`0 of 3 in the room`), and the lesson link
is the invitation. The learner never sees the invite control. Remote cameras
already arrive as a list, so a group room is the same stage with more tiles: the
first face fills the frame and the rest sit in a grid under it.

What the demo call (no account, `?b=` with no session) does differently: it
skips step 1 and step 3 entirely. The camera and the clock are real and local,
the board and chat work, and the card says so ("your camera and microphone are
real and stay on this device; nobody else can join this one") — because a token
cannot be minted for a person the database has never met, and a room with one
person in it would be a lie dressed as a meeting.

### What Agora costs per lesson

Agora bills **per user per minute**, on the resolution each person is sent, and
video is converted into "Standard minutes" at 4× for HD. That makes a one-hour
lesson twice the price of an hour of your time:

| Lesson                            | User-minutes | Standard minutes | List price         |
| --------------------------------- | ------------ | ---------------- | ------------------ |
| 60 min, 1 learner + 1 tutor, 480p | 120          | 480              | **$0.48 ≈ KES 62** |
| 30 min, 1 + 1, 480p               | 60           | 240              | $0.24 ≈ KES 31     |
| 60 min, audio only                | 120          | 120              | $0.12 ≈ KES 15     |
| 60 min, 4 in the room, 480p       | 240          | 960              | $0.96 ≈ KES 124    |

The free package on a new account is **10,000 Standard minutes a month**, which
is roughly **20 hour-long two-person lessons**; that is enough to run a pilot and
not enough to run a term. Above it, list price is $3.99 per 1,000 HD minutes
(audio $0.99) until a prepaid package or a contract changes it.

Two consequences worth remembering when the price list is set:

- **Video, not M-Pesa, is the biggest variable cost in a lesson.** A KES 500
  hourly lesson costs about KES 62 of video against a KES 50 commission — so the
  commission alone does not cover a one-to-one hour. Either the price floor is
  higher than KES 500, or the cheap products are the ones that make money:
  group lessons (the same minute, sold four times) and audio-plus-board.
- **Dropping the camera is a real product option, not a compromise.** Audio plus
  the board costs a quarter of the video, and for a maths lesson with a
  whiteboard it is what most learners actually need.

## 6. Files

```
lesson/index.html               the three screens, one page (its own shell)
assets/css/lesson.css           the lesson design system (see docs/DESIGN.md §…)
assets/js/lesson/core.js        state + guarded helpers (setText never throws)
assets/js/lesson/api.js         brief, token, state, the writes
assets/js/lesson/media.js       Agora: staged media, tiles, quality, cleanup
assets/js/lesson/board.js       the canvas: normalised strokes, pen, eraser, repaint
assets/js/lesson/settle.js      the countdown, the extension, the signatures, the fee
assets/js/lesson/room.js        Supabase Realtime: broadcast + presence, dedupe
assets/js/lesson/ui.js          every paint (all of them guarded)
assets/js/lesson/app.js         boot, join, controls, renew, leave, teardown
assets/vendor/agora-rtc-sdk-ng.min.js   v4.24.10, vendored (no CDN at runtime)
assets/vendor/supabase-js.min.js        v2.109.0, vendored for Realtime
supabase/functions/agora-token/index.ts the only place a token is minted
supabase/functions/_shared/agora.ts     the testable half of that function
supabase/functions/_shared/agora_test.ts
supabase/migrations/20261119090400_lesson_room.sql
tests/lesson.test.js            113 checks, the page driven in jsdom
```

Both vendor bundles are precached by `sw.js`, so a lesson link opens offline —
the video obviously needs the network, but the board, the notes and the chat
come from cache.

---

## 7. Two devices, one checklist

Do this with two real devices on different networks: a laptop on wifi as the
tutor, a phone on mobile data as the learner. Everything below has been the
source of a bug at least once.

**Before either opens a link**

1. `supabase secrets list` shows `AGORA_APP_ID` and `AGORA_APP_CERTIFICATE`.
2. `supabase functions deploy agora-token` says deployed, and
   `curl -s -X POST $SUPABASE_URL/functions/v1/agora-token -d '{}'` answers
   `401` (not `501`, not a 500).
3. `verify.sql` in the SQL editor reads `ok` for all five lesson rows.
4. The lesson's booking is `Confirmed` (a `Requested` lesson has no room).

**Tutor, laptop**

1. Sign in, My sessions, the booked lesson shows **Join lesson**.
2. The lobby shows the learner's name, "1 of 2 in the room", the preview and the
   level meter moving when you speak. Camera and microphone read as ready.
3. Join → the room opens, the clock starts, the header says Connected.
4. Draw a line. Press Clear.

**Learner, phone on mobile data**

1. Same lesson link. Lobby: preview, checks, 3G Lite visible.
2. Turn 3G Lite on, then Join.
3. The tutor's video plays; your own camera is the small corner view.
4. The board already has the tutor's line on it.
5. Type in Chat — it appears on the laptop within a second, with your name.
6. Switch to Notes, type — the laptop's Notes tab updates.
7. Press Hand. The tutor sees "hand raised" and the tile shows ✋.
8. Leave. The laptop keeps running.

**The demo build, with nobody signed in**

The rest of the site runs on this device until somebody signs in, and the call
page is no longer the exception: with no account it offers the **demo call**
instead of a sign-in wall.

1. Open `lesson/index.html?b=<id>` with no account. The card says _Join this
   lesson without signing in_ and offers **Join as the learner** or **Join as
   the tutor**, with _Sign in instead_ underneath.
2. Choose a side: the lobby opens with your own camera, the agenda, and a banner
   that says what this is.
3. Join: the full call. The board, the notes, the chat, the hand, the clock and
   the settlement all work; the clock starts on joining, exactly as it does in a
   real room; extend adds its fifteen minutes; finishing opens a settlement and
   the fee is the published rate pro rata.

What a demo call **cannot** do, and says so on the screen:

- **nobody else can be in it.** A room is a channel on the server, and the
  server only mints a token for a signed-in person. The lobby reads "1 of 1 in
  the room", the header says "demo call · only you", the board hint says _in a
  real call you both see the same board_, and the composer says _Message (demo —
  only you)_.
- **nothing is recorded, sent or charged.** The notes stay on the device, the
  chat stays on the screen, the fee is a local calculation, and the settlement is
  signed once (there is no second person to sign it) and is marked as a demo.

**The awkward paths, deliberately**

| Try this                                                             | Expect                                                                                                      |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Learner presses Clear on the board (or calls it)                     | nothing happens; the server refuses `Only the tutor can clear the board`                                    |
| Learner opens the tutor's link on a device signed in as someone else | "This lesson is not yours" — and no token was minted                                                        |
| Airplane mode on the phone mid-lesson                                | video stalls, the pill turns amber, the chat reconnects by itself                                           |
| Turn the camera off, then on                                         | the tile comes back, the board is untouched                                                                 |
| Rejoin after leaving                                                 | the board and the chat are still there, nothing doubled                                                     |
| Tutor ends the lesson                                                | the learner's screen says the tutor ended it; the session moves to Ended and the fee appears on My sessions |
| Open the link over `http://` (not https)                             | "Camera and microphone need a secure page" — the room still opens                                           |
| Open the link with the Agora secrets removed                         | "The room is not switched on for this site yet…" with Rejoin                                                |

---

## 8. What is deliberately not here

- **No custom WebSocket server.** Vercel cannot hold one open; Supabase Realtime
  is the transport.
- **No recording.** Nothing is captured to storage; a lesson leaves rows, not
  video.
- **No group rooms.** A booking is two people. The channel name is the booking
  id, so a third person cannot be added without a booking.
- **No server-side board rendering.** The canvas is the source of truth for
  what is drawn; the saved strokes are the record for the next visit.
- **No "the tutor is typing" indicator, no breakout rooms, no polls.** Each is
  a row and a channel away, and none of them was asked for.

## The clock, and how wide the call is

Two things were wrong with the first live layout, both fixed in `assets/css/lesson.css`
(the section headed *the clock you cannot miss*):

- **The time was a small chip at the end of a crowded toolbar row.** It is now also a
  large pill over the picture — `#stageClock`, mirrored from the same
  `settlePaintClock()` reading as `#lessonClock`, with a bar that empties as the hour is
  used. Amber under five minutes, red and pulsing when the time is up. In **full
  whiteboard** it moves to the bottom-right so it never sits on the pen and swatches.
- **The picture ran edge to edge.** On a screen wider than 1024 px the stage is capped at
  1180 px and centred, the picture keeps 16:9 inside its column, and the chat panel no
  longer overlaps it. On a phone the picture fills the room instead of leaving half the
  screen empty below a 16:9 tile.

The demo call shows all of this with no server, which is the point of the demo.
