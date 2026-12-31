# Talking to people

This is how a learner and a tutor reach each other on PathFinder, and where a
session fits into that. It exists because the old arrangement did not answer the
first question anybody asks: **where do I talk to this person?**

## The three things, and what each one is

| Thing            | What it is                                                                                             | Where it lives                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| **Conversation** | everything between you and one other person: messages, files, and every session you have had with them | `student/messages.html`, `tutor/messages.html` |
| **Session**      | a **video call** at an agreed time, with a clock, a fee and two signatures                             | `lesson/index.html?b=<booking id>`             |
| **Session list** | the diary: what is in the call now, what is next, what is waiting, what is finished                    | `student/sessions.html`                        |

There is **one** conversation per person and **one** place a session happens. No
second inbox, no second room, no "start the session" button on a list.

## A conversation is a person, not a booking

If you have had three lessons with the same tutor, you have **one** thread. The
thread holds:

- **the messages** — every message you have ever exchanged, in order, whether it
  was written before the first lesson or after the third;
- **the documents** — attached to the message that carried them;
- **the session on the table** — a strip under the person's name that says what
  the next (or current) session is doing, and the one door that acts on it;
- **the history** — "3 earlier sessions with this tutor", folded away. Nothing is
  deleted; it just stops shouting.

The database still stores messages against the booking they were written in
(`messages.booking_id`). The reading surface merges them; a new message is
written into the session on the table. That keeps the schema honest about when a
message was sent and still gives people one conversation.

**The pair is a wall.** A thread is built from `tutorId` **and** learner — a
tutor never sees the sessions the learner had with somebody else, and a learner
never sees another learner's thread. This is enforced in `openChat()` when it
collects the history, not only by a filter in the list.

## A session is a video call

- The call opens in the browser (`lesson/index.html?b=…`). It is the same page on
  a phone and on a laptop: preview, join, board, chat, clock, settlement.
- **The clock starts when the first of the two people joins** and is written to
  the booking. Nobody can start a clock from a list page — that button is gone,
  and `Session runs` in the diary only ever means "somebody is in the call".
- **Extend** and **Finish and settle** live in the call, next to the clock they
  change. At 00:00 nothing is cut off: extend by 15 minutes, or finish and agree
  the fee.
- **Signing is not paying.** Both sides sign the same figure in the call; the fee
  is pinned then, and the learner pays it from the session card with M-Pesa (or
  the demo flow).

The old `student/room.html` was a _text_ room with a focus list — a second place
a session could happen, with a second idea of "started". It is retired: the page
now forwards an old link to the call, and its one good idea (four things to get
through) opens with the call, under the lesson title.

## One door on every surface

Every surface answers the same question the same way — _what is the next thing I
can do about this session?_

| The session is…    | The door says              | Where it goes                     |
| ------------------ | -------------------------- | --------------------------------- |
| Requested, learner | wait for the tutor         | (Change slot / Cancel are nearby) |
| Requested, tutor   | Accept & set the length    | opens the length dialog           |
| Confirmed          | **Join the call**          | the call for that booking         |
| Running            | **Return to the call**     | the same call                     |
| Ended, not signed  | **Agree the fee**          | the call's settlement             |
| Signed, not paid   | pay from the card          | M-Pesa / demo flow                |
| Paid / Completed   | receipt, or leave a review | the call summary, or the rating   |

The tutor reads the same page as the learner (`tutor/sessions.html` → Sessions &
calls): it says what each session is worth at the published rate and offers one way in —
_Join the call_, _Return to the call_ or _Agree the fee_ — and it cannot end a
session, because only the call can do that.

A conversation shows that door in its header; a session card shows it at the
bottom of the card. Never both at once — the strip under the header, and the
strip on a card, are statements, not buttons (`pfSessStripHTML(b, { door: false })`).

## Where every message goes

| Surface                   | What it is for                                                                  |
| ------------------------- | ------------------------------------------------------------------------------- |
| Messages → a conversation | writing, files, the session strip, the history                                  |
| Sessions & calls          | the diary, grouped: **In the call now / Next up / Waiting / Finished / Closed** |
| The call                  | the lesson itself: board, notes, chat, clock, settlement                        |
| Notifications (the bell)  | a pointer to one of the above, never a place to reply                           |

Chat used to also open as a modal from a session card. It does not any more: a
message written in a pop-up and a message written on the page are the same
message, and having two windows onto one stream made people think there were two
inboxes. A "Reply" button now opens the conversation itself
(`messages.html?b=<id>`, which resolves to the person who owns that booking).

## What is guarded by tests

`tests/communication.test.js` (36 checks) holds the model still:

- two bookings with one tutor → one conversation, marked "2 sessions";
- a booking deep link opens the person, with their whole history and the older
  sessions folded;
- a tutor's thread contains only their own sessions with that learner;
- every conversation and every card has **at most one** link into the call;
- no page except the call can start or stop a clock;
- the retired room forwards, and the lobby carries the agenda;
- nothing still routes to `student/room.html`.

`tests/session.test.js` covers the phases and the money, `tests/lesson.test.js`
covers the call itself, and `tests/theme.test.js` keeps both modes readable.
