# v39 · three things a real lesson found

Written after a live session between a tutor and a learner on 27 December. Every
item here came from something a person saw on the screen, not from a plan.

---

## 1 · A week of availability was in the order it was clicked

**What was seen.** The request sheet listed a tutor's windows as Sun, Fri, Tue,
Wed, Thu, Mon, Sat, Mon, Thu, Fri — the same windows, in an order no timetable
uses, with Monday somewhere in the middle and one window repeated.

**Why.** `pfTutorSlots()` returned whatever order the availability grid had stored
(`S.tutorSlots[id]` keeps clicks) or whatever order the directory's jsonb array
happened to hold. Nothing sorted it and nothing de-duplicated it.

**Now.** `pfSlotOrder()` in `core.js` reads a week Monday first, then runs each
day from morning to evening, and a window given twice is one window. It is
applied inside `pfTutorSlots()`, so the request sheet and the checkout page agree
by construction rather than by both remembering to sort.

`pfBandStart()` ranks a band by the five published windows, so 8–10 AM sorts
before 2–4 PM without string comparison tricks, and an imported band that is not
one of the five still lands somewhere sane instead of throwing.

---

## 2 · "That message did not reach the server" — for everybody, at the hour mark

**What was seen.** Two people in a live lesson, video working, board working, and
no chat message reaching the other side. The only thing the page said was that
one sentence.

**Two causes, both in this repo.**

- **The access token was read once, at page load.** An access token lasts an hour
  and a lesson runs longer. `apiCall()` never re-read the session and never
  refreshed, so every write after the hour — chat, raised hand, shared notes, the
  board save — went out with a dead token. The server refused it with
  *Sign in first* (42501) and the browser turned that into "did not reach the
  server".
- **A request that never answered pinned the room.** `Lesson.chatSending` is held
  so a double press cannot send twice. It is cleared in `.finally()`, which never
  runs if the fetch hangs. One hung request and the chat box was dead for the rest
  of the lesson, silently.

**Now, in `assets/js/lesson/api.js`.**

- `apiSyncJwt()` re-reads `pf-session-v1` before each call, so a token refreshed by
  another tab is used.
- `apiJwtExpiry()` reads the token's own `exp`; `apiKeepFresh()` refreshes when
  less than ten minutes are left. A tab that sits idle never rotates a refresh
  token that somebody else is using.
- A 401, a `jwt expired`, or a `42501 / Sign in first` refreshes once and repeats
  the call once.
- Every call now times out after 15 seconds with a sentence that says so, instead
  of waiting for ever.

**And the page says what happened.** `apiWhy()` puts the server's own words into
the toast, and `uiChatUnsent()` marks the message in place: *"Not saved — only on
this screen"*. The row stays, because an unmarked row looks delivered to the
person who wrote it.

If a refusal is a rule rather than a connection — a phone number in the message,
a stranger's booking — the server's sentence is now the one on screen, which is
the difference between a person fixing their message and giving up.

---

## 3 · Where the faces sit

**What was seen.** On the full whiteboard the other person's video was a floating
tile sitting on the corner of the drawing — over the part being written on. In the
ordinary call it was hard to tell whether both of you were on screen.

**Now.** `placeVideos()` in `liveui.js` moves the same two boxes — the other
person large, you small — into `#railVideo`, the slot under the messages in the
chat column, whenever the view is **board** and the panel is open. The board then
owns the whole stage. Switching back to the call puts both boxes back in the
canvas, before the board, in that order.

- Both people are on screen in every view; nobody is a voice with no face.
- The panel is a sheet on a phone, so there the faces stay on the picture instead
  of disappearing with it.
- Closing the panel while on the whiteboard brings the faces back to the stage for
  the same reason.
- Moving a DOM node does not interrupt an Agora track: the `<video>` travels with
  its box. The board is measured again after the move, because the canvas has
  changed width.

---

---

## 4 · One person, three rows in the People list

**What was seen.** A tutor raised a hand in a two-person lesson and the People tab
filled with "Emmanuel Mwangi (you)" three times — once plain, once marked *hand
raised*, once plain again — with TREVOR underneath. The header pill read `4 of 4`
for a room of two.

**Why.** Realtime presence does not hold one state per person; it holds **every
state that client has ever tracked for that key**. The track at join, the track
when the hand went up, and another after a reconnect therefore read back as three
separate people, because `roomPeople()` pushed one row per meta.

**Now, in `room.js`.**

- `roomPeople()` merges by id: one row per person, the newest meta gives the name
  and the role, and a hand that was ever raised stays raised.
- `roomSetHand()` remembers what it last tracked (`Room.handTracked`) and does not
  track the same state again, so the copies stop accumulating in the first place.
  A changed hand state is still tracked, which is what a late joiner reads.

The count in the header and the "in the room" line both come from the same merged
list, so they now say two.

## What the tests now pin

| Suite | Checks added |
| --- | --- |
| `tests/app.test.js` | Monday first, morning to evening, no duplicate window, odd bands not throwing, `pfTutorSlots` sorting both a published grid and a sample record (9 new) |
| `tests/lesson.test.js` | both faces visible in a call; the whiteboard moves them to the rail; the board keeps the stage; the call puts them back in order; a closed panel keeps them on the picture; an expired token renewed and the message still sent; a refusal repeated in the server's words and marked in the row; a failed message does not lock the box; the Notes tab brings the faces back to the picture; three presence states of one person are one row; the same hand state is not tracked twice (42 new) |

`npm run test:all` → 14 suites, 1,907 checks, green.
