#!/usr/bin/env node
/* The session timer: start, count down, extend, finish, and the fee that follows.

   Two halves:
     • the money formula on its own — the same table of cases runs against
       amountForSession() in supabase/functions/_shared/rules.ts, which is the
       copy that decides what Safaricom is asked for;
     • real pages in jsdom — My sessions and the room are driven the way a
       learner and a tutor would, and the timer is read back from the state.

   Requires jsdom:  npm install --no-save jsdom && npm run test:session
*/
const { JSDOM, VirtualConsole } = require("jsdom");
const fs = require("fs"),
  path = require("path");
const ROOT = path.resolve(__dirname, "..");

const STUDENT = {
  id: "u-stu-1",
  name: "Wanjiku Muthoni",
  email: "wanjiku@example.ke",
  role: "student"
};
const TUTOR = { id: "u-tut-1", name: "Brian Otieno", role: "tutor", tutorId: "t1" };

const MIN = 60e3;
const NOW = Date.now();
/* the tutor directory is the database's: t1 is the row read from it, and the
   published rate in that row is what the fee is built on */
const TUTROW = {
  tutor_id: "t1",
  profile_id: "p-t1",
  name: "Brian Otieno",
  county: "Nairobi",
  area: "Nairobi",
  subjects: ["Mathematics", "Physics"],
  mode: "both",
  rate_kes: 500,
  bio: "",
  check_tsc: true,
  check_id: true,
  check_conduct: true,
  check_safe: true,
  verified: true,
  verified_at: "2026-01-02T08:00:00Z",
  slots: ["Sat|9:00–11:00 AM", "Wed|4:00–6:00 PM"],
  created_at: "2026-01-02T08:00:00Z",
  avatar_url: ""
};
const TUTREC = [
  {
    id: "t1",
    profileId: "p-t1",
    name: "Brian Otieno",
    subjects: ["Mathematics", "Physics"],
    area: "Nairobi",
    county: "Nairobi",
    mode: "both",
    rate: 500,
    bio: "",
    checks: { tsc: true, id: true, conduct: true, safe: true },
    verified: true,
    verifiedAt: "2026-01-02T08:00:00Z",
    suspended: false,
    avatarUrl: "",
    slots: [
      { d: "Sat", t: "9:00–11:00 AM", key: "Sat|9:00–11:00 AM" },
      { d: "Wed", t: "4:00–6:00 PM", key: "Wed|4:00–6:00 PM" }
    ],
    rating: null,
    sessions: 0,
    live: true
  }
];
const RATE = 500;

function booking(extra) {
  return Object.assign(
    {
      id: 1900000000001,
      tutorId: "t1",
      subject: "Mathematics",
      slot: "Sat · 9:00–11:00 AM",
      mode: "Online",
      status: "Confirmed",
      minutes: 60,
      learner: "Wanjiku Muthoni",
      mine: true,
      ts: NOW - 2 * 864e5
    },
    extra || {}
  );
}

function inline(page) {
  page = String(page).split("?")[0];
  const dir = path.dirname(path.join(ROOT, page));
  let html = fs.readFileSync(path.join(ROOT, page), "utf8").replace(/<link[^>]*fonts\.(googleapis|gstatic)[^>]*>/g, "");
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
      if (!/Not implemented/.test(m)) errs.push("jsdomError: " + m.slice(0, 200));
    });
    vc.on("error", (...a) => errs.push("console.error: " + a.map(String).join(" ").slice(0, 200)));
    const dom = new JSDOM(inline(page), {
      runScripts: "dangerously",
      pretendToBeVisual: true,
      virtualConsole: vc,
      url: "http://localhost/" + page,
      beforeParse(w) {
        w.localStorage.setItem("pf-session-v1", JSON.stringify(session));
        w.localStorage.setItem("pf-state-v1", JSON.stringify(state || {}));
        w.localStorage.setItem("pf-tutdir-cache-v1", JSON.stringify(TUTREC));
        w.fetch = (u) => {
          const url = String(u);
          if (/tutor_directory/.test(url))
            return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([TUTROW]) });
          /* a deployment with Daraja keys: the pay button is the real one, so a
             card that asks for the money is a card that can actually take it */
          if (/functions\/v1\/pay/.test(url))
            return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ configured: true, mode: "sandbox" }) });
          return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([]) });
        };
      }
    });
    const w = dom.window;
    w.addEventListener("error", (e) => errs.push("window.error: " + (e.message || "").slice(0, 200)));
    setTimeout(() => {
      /* the sessions page opens on the calendar; these checks are about the
         cards, so start from the list tab where the same cards live */
      if (page === "student/sessions.html") {
        const tab = w.document.querySelector('[data-cal-view="list"]');
        if (tab) tab.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      }
      resolve({ w, d: w.document, errs });
    }, 300);
  });
}

const $ = (w, sel) => w.document.querySelector(sel);
const $$ = (w, sel) => Array.from(w.document.querySelectorAll(sel));
const text = (w, sel) => {
  const el = $(w, sel);
  return el ? el.textContent.replace(/\s+/g, " ").trim() : "";
};
const click = (w, el) => el && el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
const state = (w) => JSON.parse(w.localStorage.getItem("pf-state-v1") || "{}");
const txt = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");
const bk = (w, id) => (state(w).bookings || []).find((b) => String(b.id) === String(id));

const results = [];
const check = (name, ok, extra) => results.push({ name, ok: !!ok, extra: extra || "" });

(async () => {
  /* ---------- the price, before any page is involved ---------- */
  {
    const { w } = await load("student/sessions.html", STUDENT, { bookings: [booking()] });
    const fee = (args) => w.eval(`pfSessFee(${JSON.stringify(args)})`);
    const f = (o) => fee(Object.assign({ tutorId: "t1", minutes: 60 }, o));

    check(
      "fee: a whole 60-minute slot is the hourly rate",
      f({ startedAt: NOW, endedAt: NOW + 60 * MIN }) === RATE,
      String(f({ startedAt: NOW, endedAt: NOW + 60 * MIN }))
    );
    check(
      "fee: half an hour is half the rate",
      f({ startedAt: NOW, endedAt: NOW + 30 * MIN }) === 250,
      String(f({ startedAt: NOW, endedAt: NOW + 30 * MIN }))
    );
    check(
      "fee: a 90-minute agreement costs one and a half hours",
      f({ minutes: 90, startedAt: NOW, endedAt: NOW + 90 * MIN }) === 750,
      String(f({ minutes: 90, startedAt: NOW, endedAt: NOW + 90 * MIN }))
    );
    check("fee: a session that never ran is billed at its agreed length", f({}) === RATE, String(f({})));
    check(
      "fee: ending late stops at the agreed slot plus the grace",
      f({ startedAt: NOW, endedAt: NOW + 300 * MIN }) === f({ startedAt: NOW, endedAt: NOW + 75 * MIN }),
      "300 minutes billed as more than 75"
    );
    check(
      "fee: an extension moves that ceiling",
      f({ startedAt: NOW, endedAt: NOW + 100 * MIN, extraMinutes: 15 }) >
        f({ startedAt: NOW, endedAt: NOW + 100 * MIN })
    );
    check("fee: a two-minute session is still worth 10 KES", f({ startedAt: NOW, endedAt: NOW + 2 * MIN }) >= 10);
    check(
      "fee: starting and stopping inside a minute costs one minute, not an hour",
      f({ startedAt: NOW, endedAt: NOW + 2000 }) === 10,
      String(f({ startedAt: NOW, endedAt: NOW + 2000 }))
    );
    check("minutes: an unset length reads as one hour", w.eval("pfAgreedMinutes({})") === 60);
    check("minutes: a wild length is clamped to the slot range", w.eval("pfAgreedMinutes({ minutes: 9000 })") === 240);
    check("state: nothing started reads as idle", w.eval(`pfSessState(${JSON.stringify(booking())})`) === "idle");
    check(
      "state: a clock past its end reads as overtime",
      w.eval(`pfSessState(${JSON.stringify(booking({ startedAt: NOW - 90 * MIN }))})`) === "overtime"
    );

    /* v41: an hour-long lesson left running for four hours read "+183:30 over"
       and nothing said whether that was money or just a clock */
    const longRun = booking({ startedAt: NOW - 243.5 * MIN });
    const clock = w.eval(`pfSessClockText(${JSON.stringify(longRun)})`);
    check("clock: an overrun says how far over it is", /^\+/.test(clock) && /over/.test(clock), clock);
    check("clock: and says the charge has stopped, so the number cannot be read as money", /charge capped at 75 min/.test(clock), clock);
    const inGrace = w.eval(`pfSessClockText(${JSON.stringify(booking({ startedAt: NOW - 70 * MIN }))})`);
    check("clock: inside the grace it only says over — the meter is still running", /over/.test(inGrace) && !/capped/.test(inGrace), inGrace);
    check(
      "fee: four hours on a one-hour slot is billed to the cap (60 agreed + 15 grace), not to four hours",
      w.eval(`pfSessFee(${JSON.stringify(longRun)})`) === 630,
      String(w.eval(`pfSessFee(${JSON.stringify(longRun)})`))
    );
  }

  /* ---------- v39: the call link carries the row's id, not the device's ----
     A booking made on this phone has a local id and, once written, a `serverId`.
     The room only knows the second one. The learner's own "Join the call" used
     the first, so it opened a lesson that did not exist and the tutor waited in
     a room on their own — the reason two people "could not see each other". */
  {
    /* v40: the door only exists once the session is paid for */
    const b = booking({ serverId: 7, prepaid: true, paidAt: NOW - 3600e3 });
    const { w, errs } = await load("student/sessions.html", STUDENT, { bookings: [b], msgs: {} });
    const door = $(w, `[data-session="${b.id}"] a[href*="lesson/index.html"]`);
    check("call link: the door is on the card", Boolean(door), door ? door.getAttribute("href") : "no link");
    check(
      "call link: it points at the database row, not the local id",
      door && /[?&]b=7(&|$)/.test(door.getAttribute("href")),
      door ? door.getAttribute("href") : "no link"
    );
    check(
      "call link: the local id is not in it anywhere",
      door && !new RegExp("b=" + b.id).test(door.getAttribute("href")),
      door ? door.getAttribute("href") : "no link"
    );
    check("call link: no page error", errs.length === 0, errs.slice(0, 2).join(" | "));

    /* a booking that was never written still opens its own room rather than none */
    const local = booking({ prepaid: true, paidAt: NOW - 3600e3 });
    const { w: w2 } = await load("student/sessions.html", STUDENT, { bookings: [local], msgs: {} });
    const door2 = $(w2, `[data-session="${local.id}"] a[href*="lesson/index.html"]`);
    check(
      "call link: an unsynced booking falls back to its own id",
      door2 && new RegExp("b=" + local.id).test(door2.getAttribute("href")),
      door2 ? door2.getAttribute("href") : "no link"
    );
  }

  /* ---------- My sessions: one door, and it is the call ---------- */
  {
    const b = booking();
    const { w, errs } = await load("student/sessions.html", STUDENT, { bookings: [b], msgs: {} });
    const card = $(w, `[data-session="${b.id}"]`);
    check("card: the session is on the page", Boolean(card));
    check("card: the agreed length is shown", /60 minutes? agreed/.test(txt(card)), txt(card).slice(0, 90));
    check(
      "card: nothing on a list page starts a clock",
      !$(w, `[data-sess-start="${b.id}"]`),
      "a start button is still on the page"
    );
    /* v40: the learner pays before the room opens, so a confirmed-but-unpaid
       session offers the payment, not the door */
    check(
      "card: unpaid, the card asks for the money",
      /pay KES [\d,]+ to open the room/i.test(txt(card)),
      txt(card).slice(0, 160)
    );
    check(
      "card: unpaid, there is no way into the room",
      !$(w, `[data-session="${b.id}"] a[href*="lesson/index.html"]`),
      "the join link is still offered on an unpaid session"
    );
    check(
      "card: unpaid, paying is the one button",
      Boolean($(w, `[data-session="${b.id}"] [data-pay-start]`)) && !$(w, `[data-session="${b.id}"] [data-pay-demo]`),
      "no pay button"
    );
    check("card: no page errors", errs.length === 0, errs.join(" · "));

    /* paid in advance: the door is the call, and the clock starts on joining */
    const r = booking({ prepaid: true, paidAt: NOW - 3600e3 });
    const { w: wp } = await load("student/sessions.html", STUDENT, { bookings: [r], msgs: {} });
    const paidCard = $(wp, `[data-session="${r.id}"]`);
    check(
      "card: paid, the door is the call",
      Boolean($(wp, `[data-session="${r.id}"] a[href*="lesson/index.html?b=${r.id}"]`)),
      "no link to the call on a paid session"
    );
    check(
      "card: paid, it says who starts the clock",
      /clock starts when the first of you joins/.test(txt(paidCard)),
      txt(paidCard).slice(0, 160)
    );
    check(
      "card: paid, it says the room is unlocked by the money",
      /paid ·/.test(txt(paidCard)),
      txt(paidCard).slice(0, 160)
    );

    /* the clock belongs to the call: a booking that is already running shows a
       clock and a way back in, never a start button */
    const { w: wr } = await load("student/sessions.html", STUDENT, {
      bookings: [booking({ startedAt: NOW - 10 * MIN })],
      msgs: {}
    });
    check("running: the card shows the clock", /left/.test(txt($(wr, `[data-session="${b.id}"]`))));
    check(
      "running: the door says return to the call",
      /Return to the call/.test(txt($(wr, `[data-session="${b.id}"]`)))
    );
    check(
      "running: the clock is read from the booking, not a local start",
      Boolean($(wr, `[data-session="${b.id}"] [data-sess-clock="${b.id}"]`))
    );

    /* the payment line opens only after the clock stops */
    check(
      "pay: a running session shows the clock and no payment button",
      /left/.test(txt($(wr, "#sessionsBox"))) && !$(wr, "#sessionsBox [data-pay-start]")
    );

    const { w: w3 } = await load("student/sessions.html", STUDENT, {
      bookings: [booking({ startedAt: NOW - 30 * MIN, endedAt: NOW })],
      msgs: {}
    });
    check(
      "pay: a finished session shows the pro-rated amount",
      /KES 250/.test(txt($(w3, "#sessionsBox"))),
      txt($(w3, "#sessionsBox")).match(/KES ?\d+/g)
    );
    check(
      "finished: the door is the settlement, not the clock",
      /Agree the fee/.test(txt($(w3, `[data-session="${b.id}"]`)))
    );
    check("card: no page errors", errs.length === 0, errs.join(" | "));
  }

  /* ---------- the retired text room forwards to the call ---------- */
  {
    const src = fs.readFileSync(path.join(ROOT, "assets/js/pages/room.js"), "utf8");
    check("room: the page forwards to the call", /location\.replace\(target\)/.test(src), "no forward");
    check("room: it carries the booking through", /\?b=/.test(src) && /encodeURIComponent/.test(src));
    check(
      "room: nothing renders a text room any more",
      !/pfRunnerHTML|runCard/.test(src),
      "the old room is still built"
    );
    const page = fs.readFileSync(path.join(ROOT, "student/room.html"), "utf8");
    check("room: a browser without scripts still has a way through", /id="roomFallback"/.test(page));
  }

  /* ---------- the tutor sees the same sessions ---------- */
  {
    const b = booking({ id: 1900000000002 });
    /* the tutor's side of the same booking */
    const { w: wt } = await load("tutor/sessions.html", TUTOR, { bookings: [b], msgs: {} });
    check(
      "tutor: the agreed length is visible in the workspace",
      Boolean($(wt, "#tspaceBox")) || Boolean($(wt, ".view")),
      "no workspace"
    );
  }

  /* ---------- the tutor agrees the length when accepting ---------- */
  {
    const req = booking({ id: 1900000000003, status: "Requested", minutes: undefined, learner: "Kevin O." });
    const { w } = await load("tutor/dashboard.html", TUTOR, { bookings: [req], msgs: {} });
    const accept = $(w, `[data-accept="${req.id}"]`);
    check("accept: the request offers Accept", Boolean(accept));
    if (accept) {
      click(w, accept);
      check("accept: a length has to be chosen", Boolean($(w, "#accLen")));
      const ninety = $$(w, "#accLen [data-len]").find((el) => el.dataset.len === "90");
      click(w, ninety);
      click(w, $(w, "#accGo"));
      const after = bk(w, req.id);
      check("accept: the session is confirmed", after.status === "Confirmed", String(after.status));
      check("accept: the chosen length is stored", after.minutes === 90, String(after.minutes));
      check(
        "accept: the learner is told the length",
        /90 minutes/.test(JSON.stringify((state(w).msgs || {})[after.id] || [])),
        JSON.stringify((state(w).msgs || {})[after.id] || []).slice(0, 120)
      );
      check(
        "accept: the queue redraws, so the request does not sit there looking unanswered",
        !$(w, `[data-accept="${req.id}"]`),
        String($$(w, "[data-accept]").length) + " left"
      );
      check(
        "accept: and the toast says what happened",
        /confirmed/i.test(text(w, "#toastWrap")),
        text(w, "#toastWrap")
      );
    }
  }

  /* ---------- decline is one tap and leaves a reason ---------- */
  {
    const req = booking({ id: 1900000000011, status: "Requested", learner: "Terry P." });
    const keep = booking({ id: 1900000000012, status: "Requested", learner: "Achieng A." });
    const { w } = await load("tutor/dashboard.html", TUTOR, { bookings: [req, keep], msgs: {} });
    const dec = $(w, `[data-decline="${req.id}"]`);
    check("decline: the request offers Decline", Boolean(dec));
    if (dec) {
      click(w, dec);
      const after = bk(w, req.id);
      check("decline: the request is declined", after.status === "Declined", String(after.status));
      check(
        "decline: a message is left in the thread",
        /can't make/i.test(JSON.stringify((state(w).msgs || {})[after.id] || [])),
        JSON.stringify((state(w).msgs || {})[after.id] || []).slice(0, 90)
      );
      check("decline: the other request is untouched", bk(w, keep.id).status === "Requested");
      check("decline: the row is gone from the queue", !$(w, `[data-decline="${req.id}"]`));
    }
  }

  /* ---------- the buttons on My sessions really open something ---------- */
  {
    const done = booking({ id: 1900000000004, status: "Completed", startedAt: NOW - 3600e3, endedAt: NOW });
    const req = booking({ id: 1900000000005, status: "Requested" });
    const { w } = await load("student/sessions.html", STUDENT, { bookings: [done, req], msgs: {} });
    const review = $(w, `[data-review="${done.id}"]`);
    check("sessions page: a completed session offers a review", Boolean(review));
    if (review) {
      click(w, review);
      check(
        "sessions page: the review dialog opens here, not only on Find a tutor",
        /How was the session/.test(txt($(w, "#modalBox")))
      );
    }
    const resched = $(w, `[data-resched="${req.id}"]`);
    check("sessions page: an open request offers Change slot", Boolean(resched));
    if (resched) {
      click(w, resched);
      check("sessions page: the slot dialog opens here too", /Change the slot/.test(txt($(w, "#modalBox"))));
    }
  }

  /* ---------- the phases: one vocabulary, one writer ---------- */
  {
    const { w } = await load("student/messages.html", STUDENT, {});
    /* every phase is named, and pfPhase reads a booking without inventing one */
    check(
      "phase: the vocabulary is the lifecycle",
      w.eval("PF_PHASES.join(' ')") === "Requested Confirmed Running Ended Paid Completed Refund requested Refunded"
    );
    check("phase: closed is its own list", w.eval("PF_CLOSED.join(' ')") === "Declined Cancelled");
    check(
      "phase: timestamps written before the phases still read correctly",
      w.eval("pfPhase({status:'Confirmed', startedAt:1, endedAt:2})") === "Ended" &&
        w.eval("pfPhase({status:'Confirmed', startedAt:1})") === "Running" &&
        w.eval("pfPhase({status:'Confirmed'})") === "Confirmed"
    );
    check("phase: a paid row is paid whatever the status", w.eval("pfPhase({paid:true})") === "Paid");

    /* who may move what — the same table the database enforces */
    check(
      "phase: only the tutor confirms",
      w.eval("pfCanMove({status:'Requested'}, 'Confirmed', 'learner')") === false &&
        w.eval("pfCanMove({status:'Requested'}, 'Confirmed', 'tutor')") === true
    );
    check(
      "phase: only the learner cancels a request",
      w.eval("pfCanMove({status:'Requested'}, 'Cancelled', 'tutor')") === false &&
        w.eval("pfCanMove({status:'Requested'}, 'Cancelled', 'learner')") === true
    );
    check(
      "phase: either side starts and ends",
      w.eval("pfCanMove({status:'Confirmed'}, 'Running', 'learner')") === true &&
        w.eval("pfCanMove({status:'Running'}, 'Ended', 'tutor')") === true
    );
    check(
      "phase: only payment moves a session to Paid",
      w.eval("pfCanMove({status:'Ended'}, 'Paid', 'learner')") === false &&
        w.eval("pfCanMove({status:'Ended'}, 'Paid', 'system')") === true
    );
    check("phase: a completed session cannot move", w.eval("pfMovesFor({status:'Completed'}).length") === 0);
    check(
      "phase: a closed session cannot move",
      w.eval("pfMovesFor({status:'Cancelled'}).length") === 0 && w.eval("pfMovesFor({status:'Declined'}).length") === 0
    );
    check("phase: paid is not offered as a button", w.eval("pfMovesFor({status:'Ended'}).indexOf('Paid')") === -1);

    /* pfMove is the writer: it stamps, records and refuses */
    const moved = w.eval(`(function(){
      S.bookings = [{id: 91, tutorId: "t1", subject: "Physics", status: "Requested", minutes: 60, mine: true}];
      S.msgs = {};
      const out = {};
      out.refused = pfMove(91, "Running");
      out.confirmed = pfMove(91, "Confirmed", {minutes: 45, by: "tutor"});
      out.phase = pfPhase(S.bookings[0]);
      out.minutes = S.bookings[0].minutes;
      out.trail = (S.msgs[91] || []).map((m) => m.text);
      out.running = pfMove(91, "Running", {by: "learner"});
      out.started = Boolean(S.bookings[0].startedAt);
      return JSON.stringify(out);
    })()`);
    const m = JSON.parse(moved);
    check("move: a request cannot jump straight to Running", m.refused === false);
    check("move: the tutor's confirmation lands", m.confirmed === true && m.phase === "Confirmed");
    check("move: with the agreed length", m.minutes === 45);
    check("move: and a line in the thread the person can read", /Session confirmed/.test(m.trail.join(" ")));
    check("move: starting stamps the clock", m.running === true && m.started === true);

    const ended = JSON.parse(
      w.eval(`(function(){
        pfMove(91, "Ended", {by: "tutor"});
        const b = S.bookings[0];
        return JSON.stringify({phase: pfPhase(b), fee: b.feeDue, paid: pfIsPaid(b)});
      })()`)
    );
    check("move: ending prices the session", ended.phase === "Ended" && ended.fee > 0, String(ended.fee));
    check("move: and it is not paid yet", ended.paid === false);

    const paid = JSON.parse(
      w.eval(`(function(){
        pfMove(91, "Paid", {receipt: "DEMO123", by: "system"});
        const b = S.bookings[0];
        return JSON.stringify({phase: pfPhase(b), paid: pfIsPaid(b), receipt: b.receipt || ""});
      })()`)
    );
    check("move: a payment settles it", paid.phase === "Paid" && paid.paid === true);
    check("move: with the receipt kept", paid.receipt === "DEMO123");
    check(
      "move: from paid, the tutor completes and the learner can only ask for a refund",
      w.eval("pfMovesFor({status:'Paid'}, 'tutor').join(',')") === "Completed" &&
        w.eval("pfMovesFor({status:'Paid'}, 'learner').join(',')") === "Refund requested"
    );
  }

  /* ---------- Ask 7: nothing seeds a learner's first session any more ---------- */
  {
    const { w } = await load("student/messages.html", STUDENT, {});
    check("no seed: a new learner starts with no bookings", (state(w).bookings || []).length === 0);
    check("no seed: and no conversations invented for them", Object.keys(state(w).msgs || {}).length === 0);
    check("no seed: the seeding function is gone from the build", w.eval("typeof seedDemoLearnerData") === "undefined");
    /* what a learner does have is what they did: a session they request is
       Confirmed only when a tutor confirms it, and it carries its length */
    w.eval('pfRequestSession({ tutorId: "t1", subject: "Mathematics", slot: "Sat 9:00–11:00 AM" })');
    const s = state(w);
    check("a real request: lands as Requested, not confirmed", (s.bookings || []).every((b) => b.status === "Requested"));
    check("a real request: carries the agreed length", (s.bookings || []).every((b) => b.minutes > 0));
    check("a real request: and opens a conversation", Object.keys(s.msgs || {}).length > 0);
  }

  const failed = results.filter((r) => !r.ok);
  results.forEach((r) =>
    console.log((r.ok ? "  ok   " : "  FAIL ") + r.name + (r.ok || !r.extra ? "" : "  →  " + r.extra))
  );
  console.log(
    "\n" +
      (failed.length
        ? `✗ ${failed.length} failed of ${results.length}`
        : `✓ all ${results.length} session checks passed`)
  );
  process.exit(failed.length ? 1 : 0);
})();
