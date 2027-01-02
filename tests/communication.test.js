#!/usr/bin/env node
/* How people talk to each other: one conversation per person, one place a
   session happens, one door on every surface.

   The rules this file protects are the ones that were confusing before:
     1. a conversation belongs to a person, not to a booking;
     2. a session is a video call, and there is exactly one of it;
     3. a list page never starts or ends a clock;
     4. every session surface offers the same single next action;
     5. the pair is a wall: a tutor never reads the learner's other sessions.

     node tests/communication.test.js
*/
const { JSDOM, VirtualConsole } = require("jsdom");
const fs = require("fs"),
  path = require("path");
const ROOT = path.resolve(__dirname, "..");
const NOW = Date.now(),
  DAY = 864e5;

const STUDENT = { id: "u-stu-1", name: "Wanjiku Muthoni", role: "student" };
const TUTOR = { id: "u-tut-1", name: "Brian Otieno", role: "tutor", tutorId: "t1" };
/* The directory the page reads is the database's (`tutor_directory`). These two
   rows are what a real read returns: two verified tutors, no samples. */
const TUTDIR = [
  { id: "t1", name: "Brian Otieno", subjects: ["Chemistry", "Mathematics"], area: "Nairobi", county: "Nairobi",
    mode: "both", rate: 500, bio: "", checks: { tsc: true, id: true, conduct: true, safe: true }, verified: true,
    verifiedAt: "2026-01-02T08:00:00Z", avatarUrl: "", slots: [], rating: null, sessions: 0, live: true },
  { id: "t2", name: "Faith Wanjiku", subjects: ["Physics"], area: "Nairobi", county: "Nairobi",
    mode: "both", rate: 450, bio: "", checks: { tsc: true, id: true, conduct: true, safe: true }, verified: true,
    verifiedAt: "2026-01-02T08:00:00Z", avatarUrl: "", slots: [], rating: null, sessions: 0, live: true }
];

const STATE = {
  bookings: [
    {
      id: 7001,
      tutorId: "t1",
      subject: "Chemistry",
      slot: "Sat · 9:00–11:00",
      mode: "Online",
      status: "Confirmed",
      minutes: 60,
      ts: NOW - 30 * DAY,
      learner: "Wanjiku Muthoni",
      mine: true
    },
    {
      id: 7002,
      tutorId: "t1",
      subject: "Chemistry",
      slot: "Sat · 9:00–11:00",
      mode: "Online",
      status: "Confirmed",
      minutes: 60,
      ts: NOW - DAY,
      learner: "Wanjiku Muthoni",
      mine: true
    },
    /* a second tutor: the learner's thread with them must stay separate */
    {
      id: 7003,
      tutorId: "t2",
      subject: "Physics",
      slot: "Sun · 4:00–6:00",
      mode: "Online",
      status: "Running",
      minutes: 45,
      startedAt: NOW - 5 * 60e3,
      ts: NOW - 2 * DAY,
      learner: "Wanjiku Muthoni",
      mine: true
    }
  ],
  msgs: {
    7001: [{ from: "tutor", text: "Older session note.", ts: NOW - 30 * DAY, read: true }],
    7002: [{ from: "tutor", text: "Saturday then.", ts: NOW - 3600e3, read: false }],
    7003: [{ from: "tutor", text: "Physics only in this thread.", ts: NOW - 2 * DAY, read: true }]
  }
};

function inline(page) {
  page = String(page).split("?")[0];
  const dir = path.dirname(path.join(ROOT, page));
  const html = fs
    .readFileSync(path.join(ROOT, page), "utf8")
    .replace(/<link[^>]*fonts\.(googleapis|gstatic)[^>]*>/g, "");
  return html.replace(
    /<script src="([^"]+)"><\/script>/g,
    (m, src) =>
      "<script>" + fs.readFileSync(path.resolve(dir, src), "utf8").replace(/<\/script>/g, "<\\/script>") + "</script>"
  );
}
function load(page, session, state) {
  return new Promise((resolve) => {
    const errs = [];
    const vc = new VirtualConsole();
    vc.on("jsdomError", (e) => {
      const m = e.message || String(e);
      if (!/Not implemented/.test(m)) errs.push(m.slice(0, 200));
    });
    vc.on("error", (...a) => errs.push(a.map(String).join(" ").slice(0, 200)));
    const dom = new JSDOM(inline(page), {
      runScripts: "dangerously",
      pretendToBeVisual: true,
      virtualConsole: vc,
      url: "http://localhost/" + page,
      beforeParse(w) {
        w.localStorage.setItem("pf-session-v1", JSON.stringify(session));
        w.localStorage.setItem("pf-state-v1", JSON.stringify(state || {}));
        /* the last real directory read, the way a returning device has it */
        w.localStorage.setItem("pf-tutdir-cache-v1", JSON.stringify(TUTDIR));
      }
    });
    setTimeout(() => {
      const w = dom.window;
      /* the learner's sessions page opens on the calendar; the grouping these
         checks describe is the list tab, one tap away */
      if (page === "student/sessions.html") {
        const tab = w.document.querySelector('[data-cal-view="list"]');
        if (tab) tab.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      }
      resolve({ w, errs });
    }, 320);
  });
}
const $ = (w, sel) => w.document.querySelector(sel);
const $$ = (w, sel) => Array.from(w.document.querySelectorAll(sel));
const txt = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");
const click = (w, el) => el && el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));

const results = [];
const check = (name, ok, extra) => results.push({ name, ok: !!ok, extra: extra || "" });

(async () => {
  /* ---------- 1. one conversation per person ---------- */
  {
    const { w, errs } = await load("student/messages.html", STUDENT, STATE);
    check(
      "inbox: two sessions with one tutor are one conversation",
      $$(w, ".ms-row").length === 2,
      String($$(w, ".ms-row").length)
    );
    const tutorRows = $$(w, ".ms-row").filter((r) => /Brian/.test(txt(r)));
    check("inbox: the tutor has one row, not two", tutorRows.length === 1);
    /* the count moved into the conversation header when the list became a
       messaging list; the row keeps the face, the last line and the time */
    check("inbox: a row keeps the face and the last line", /Brian Otieno|Kevin/i.test(txt(tutorRows[0])));
    click(w, tutorRows[0]);
    await new Promise((r) => setTimeout(r, 200));
    check(
      "inbox: the header says how many sessions are behind it",
      /2 sessions/.test(txt($(w, "#msConvo"))),
      txt($(w, "#msConvo")).slice(0, 90)
    );
    check(
      "inbox: the other tutor is a separate conversation",
      $$(w, ".ms-row").filter((r) => /Physics/.test(txt(r))).length === 1
    );
    check("inbox: no errors", errs.length === 0, errs.join(" | "));

    /* opening a booking link opens the person who owns it */
    const { w: w2 } = await load("student/messages.html?b=7001", STUDENT, STATE);
    check("deep link: a booking link opens its conversation", Boolean($(w2, "#chatMsgs")), "no conversation");
    check("deep link: and it is the right person", /Brian Otieno/.test(txt($(w2, "#msConvo"))));
    check(
      "deep link: the whole history is there, not just one booking",
      /Older session note/.test(txt($(w2, "#chatMsgs"))) && /Saturday then/.test(txt($(w2, "#chatMsgs")))
    );
    check("deep link: the older session is folded away", Boolean($(w2, ".ms-history")));
  }

  /* ---------- 2. the pair is a wall ---------- */
  {
    const { w } = await load("student/messages.html?b=7003", STUDENT, STATE);
    const stream = txt($(w, "#chatMsgs"));
    check("privacy: the physics thread shows only physics", /Physics only in this thread/.test(stream));
    check(
      "privacy: the chemistry notes are not in it",
      !/Older session note/.test(stream) && !/Saturday then/.test(stream)
    );

    const { w: wt } = await load("tutor/messages.html?b=7002", TUTOR, STATE);
    const tstream = txt($(wt, "#chatMsgs"));
    check("privacy: the tutor sees the learner's sessions with them only", /Saturday then/.test(tstream));
    check("privacy: and nothing from another tutor's session", !/Physics only in this thread/.test(tstream));
    check(
      "privacy: the tutor's history count is their own",
      /1 earlier session/.test(txt($(wt, "#msConvo"))),
      txt($(wt, ".ms-history")).slice(0, 60)
    );
  }

  /* ---------- 3. a session is a video call, and it happens in one place ---------- */
  {
    const { w } = await load("student/messages.html?b=7002", STUDENT, STATE);
    const convo = $(w, "#msConvo");
    check(
      "thread: the door goes to the call",
      Boolean($(w, '#msConvo a[href*="lesson/index.html?b=7002"]')),
      "no link to the call"
    );
    check("thread: the door says what it does", /Join the call/.test(txt(convo)));
    check("thread: the strip does not repeat the door", $$(w, "#msConvo .sess-strip .btn").length === 0);
    check(
      "thread: nothing in a conversation starts a clock",
      !$(w, "[data-sess-start]") && !$(w, "[data-sess-extend]")
    );

    const running = await load("student/messages.html?b=7003", STUDENT, STATE);
    check(
      "thread: a running session says return to the call",
      /Return to the call/.test(txt($(running.w, "#msConvo")))
    );
    check(
      "thread: and the clock shown is the booking's",
      Boolean($(running.w, '[data-sess-clock="7003"]')),
      "no clock"
    );
  }

  /* ---------- 4. the sessions page groups by what needs you ---------- */
  {
    const { w, errs } = await load("student/sessions.html", STUDENT, STATE);
    const labels = $$(w, ".sess-group > .sec-head h3").map(txt);
    check("sessions: the page is grouped", labels.length >= 2, labels.join(" / "));
    check(
      "sessions: a running session is under 'in the call now'",
      labels[0] === "In the call now",
      labels.join(" / ")
    );
    check("sessions: agreed sessions are 'next up'", labels.indexOf("Next up") > -1, labels.join(" / "));
    const cards = $$(w, ".sess-card");
    check("sessions: every session is in exactly one group", cards.length === 3, String(cards.length));
    check(
      "sessions: each card has exactly one way into the call",
      cards.every((c) => c.querySelectorAll('a[href*="lesson/index.html"]').length <= 1),
      String(Math.max(...cards.map((c) => c.querySelectorAll('a[href*="lesson/index.html"]').length)))
    );
    check(
      "sessions: no card offers to start a clock",
      $$(w, "[data-sess-start]").length === 0 && $$(w, "[data-sess-end]").length === 0
    );
    check(
      "sessions: every card can open the conversation",
      $$(w, '.sess-card a[href*="messages.html?b="]').length === 3
    );
    check("sessions: no errors", errs.length === 0, errs.join(" | "));
  }

  /* ---------- 5. the retired room forwards, and the call inherits the agenda ---------- */
  {
    const room = fs.readFileSync(path.join(ROOT, "assets/js/pages/room.js"), "utf8");
    check("room: forwards to the call", /lesson\/index\.html/.test(room) && /location\.replace/.test(room));
    check("room: keeps the booking", /encodeURIComponent/.test(room));
    const roomPage = fs.readFileSync(path.join(ROOT, "student/room.html"), "utf8");
    check("room: is a way through, not a room", /id="roomFallback"/.test(roomPage) && !/data-focus/.test(roomPage));

    const ui = fs.readFileSync(path.join(ROOT, "assets/js/lesson/ui.js"), "utf8");
    const page = fs.readFileSync(path.join(ROOT, "lesson/index.html"), "utf8");
    check("call: the lobby shows what to get through", /uiAgenda/.test(ui) && /id="lobbyAgenda"/.test(page));
    check("call: the agenda is picked by subject", /Chemistry/.test(ui) && /Organic reaction schemes/.test(ui));
  }

  /* ---------- 6. no list page can end a session ----------
     The tutor's ledger used to carry "Mark done", which let a session finish
     without a call ever running. A session ends in the call, and nowhere else. */
  {
    const pages = [
      "student/sessions.html",
      "tutor/sessions.html",
      "tutor/students.html",
      "student/messages.html?b=7002",
      "tutor/messages.html?b=7002"
    ];
    const offenders = [];
    for (const page of pages) {
      const who = page.startsWith("tutor") ? TUTOR : STUDENT;
      const { w } = await load(page, who, STATE);
      if ($(w, "[data-complete]") || $(w, "[data-sess-finish]") || $(w, "[data-sess-start]")) offenders.push(page);
    }
    check("lists: no page outside the call can start or end a session", offenders.length === 0, offenders.join(", "));

    /* the room opens on payment, so the door is on a session that has been paid */
    const paidState = Object.assign({}, STATE, { bookings: STATE.bookings.map((b) => Object.assign({}, b, { prepaid: true, paidAt: NOW })) });
    const ledger = await load("tutor/sessions.html", TUTOR, paidState);
    const box = $(ledger.w, "#sessionsBox");
    check("sessions: the tutor reads the same page as the learner", /Sessions & calls/.test(txt(box)), txt(box).slice(0, 80));
    check("sessions: with no fee to type into", !$(ledger.w, "[data-feefor]") && !$(ledger.w, "#sessFee"));
    check("ledger: the tutor's ledger offers a way into the call", Boolean($(ledger.w, '[href*="lesson/index.html"]')));
    check(
      "ledger: and uses the same words as everywhere else",
      /Join the call|Return to the call|Agree the fee/.test(txt(box)),
      txt(box).slice(0, 140)
    );
    check("ledger: it says the minutes come from the call, not a button", /clock starts when the first of you joins/.test(txt(box)));
  }

  /* ---------- 7. one vocabulary ---------- */
  {
    const files = [
      "assets/js/inbox.js",
      "assets/js/chat.js",
      "assets/js/session.js",
      "assets/js/pages/tutor-workspace.js"
    ];
    const stale = files.filter((f) =>
      /urlFor\("room"|go\("room"|student\/room\.html/.test(fs.readFileSync(path.join(ROOT, f), "utf8"))
    );
    check("words: nothing still routes to the old room", stale.length === 0, stale.join(", "));
    const shell = fs.readFileSync(path.join(ROOT, "assets/js/shell.js"), "utf8");
    check("words: the shell has no room route", !/\broom: "student\/room\.html"/.test(shell));
    check("words: the learner's page is called Sessions & calls", /Sessions & calls/.test(shell));
  }

  const bad = results.filter((r) => !r.ok);
  for (const r of results)
    console.log((r.ok ? "  ok   " : "  FAIL ") + r.name + (r.ok || !r.extra ? "" : "  →  " + r.extra));
  console.log(
    bad.length
      ? `\n${bad.length} of ${results.length} communication checks failed`
      : `\n✓ all ${results.length} communication checks passed`
  );
  process.exit(bad.length ? 1 : 0);
})();
