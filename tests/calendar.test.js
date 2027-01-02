#!/usr/bin/env node
/* The sessions calendar, the floating card, cancelling, and the money that
   follows a cancellation.

   Four questions, all of them about one learner and one tutor:

     1. does a session land on a day, and is that day the same one every time?
     2. is the colour the one the timetable is supposed to mean — green
        complete, amber not yet, red cancelled or no-show?
     3. does tapping a pill open the floating card, without locking the page?
     4. when a learner cancels, is the refund *partial*, is the fee the one in
        force at that moment, and does the console see who to refund?

   Requires jsdom:  npm install --no-save jsdom && npm run test:calendar */

const { JSDOM, VirtualConsole } = require("jsdom");
const fs = require("fs"),
  path = require("path");
const ROOT = path.resolve(__dirname, "..");

const STUDENT = { id: "u-stu-1", name: "Wanjiku Muthoni", role: "student" };
const ADMIN = { id: "u-adm-1", name: "Admin", role: "admin" };

/* The tutor on these sessions is a real directory record (Ask 7: no shipped
   sample list). The rate and the name come from the database's view. */
const TUTROW = {
  tutor_id: "t1",
  profile_id: "p-t1",
  name: "Brian Otieno",
  county: "Nairobi",
  area: "Nairobi",
  subjects: ["Mathematics", "Chemistry"],
  mode: "both",
  rate_kes: 500,
  bio: "",
  check_tsc: true,
  check_id: true,
  check_conduct: true,
  check_safe: true,
  verified: true,
  verified_at: "2026-01-02T08:00:00Z",
  slots: ["Sat|9:00–11:00 AM"],
  created_at: "2026-01-02T08:00:00Z",
  avatar_url: ""
};
const TUTREC = [
  {
    id: "t1",
    profileId: "p-t1",
    name: "Brian Otieno",
    subjects: ["Mathematics", "Chemistry"],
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
    slots: [{ d: "Sat", t: "9:00–11:00 AM", key: "Sat|9:00–11:00 AM" }],
    rating: null,
    sessions: 0,
    live: true
  }
];
const DAY = 864e5;
const NOW = Date.now();

const base = {
  tutorId: "t1",
  subject: "Mathematics",
  mode: "Online",
  minutes: 60,
  learner: "Wanjiku Muthoni",
  mine: true
};
let seq = 1900000000000;
function booking(extra) {
  seq += 1;
  return Object.assign({}, base, { id: seq, status: "Confirmed", slot: "Sat · 9:00–11:00 AM", ts: NOW - 3 * DAY }, extra || {});
}

function inline(page) {
  page = String(page).split("?")[0];
  const dir = path.dirname(path.join(ROOT, page));
  let html = fs.readFileSync(path.join(ROOT, page), "utf8").replace(/<link[^>]*fonts\.(googleapis|gstatic)[^>]*>/g, "");
  return html.replace(
    /<script src="([^"]+)"><\/script>/g,
    (m, src) => "<script>" + fs.readFileSync(path.resolve(dir, src), "utf8").replace(/<\/script>/g, "<\\/script>") + "</script>"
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
          const table = url.replace(/^.*\/rest\/v1\//, "").split("?")[0];
          const body = table === "tutor_directory" ? [TUTROW] : [];
          return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
        };
      }
    });
    const w = dom.window;
    w.addEventListener("error", (e) => errs.push("window.error: " + (e.message || "").slice(0, 200)));
    setTimeout(() => {
      CUR = w;
      resolve({ w, d: w.document, errs });
    }, 320);
  });
}
/* The newest page the tests loaded: a selector on its own means "in that page". */
let CUR = null;
const pick = (a, b) => (b === undefined ? [CUR, a] : [a, b]);
const $ = (a, b) => {
  const [w, s] = pick(a, b);
  return w ? w.document.querySelector(s) : null;
};
const $$ = (a, b) => {
  const [w, s] = pick(a, b);
  return w ? Array.from(w.document.querySelectorAll(s)) : [];
};
const click = (w, el) => el && el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
const state = (w) => JSON.parse(w.localStorage.getItem("pf-state-v1") || "{}");
const bk = (w, id) => (state(w).bookings || []).find((b) => String(b.id) === String(id));
const clean = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");

const results = [];
const check = (name, ok, extra) => results.push({ name, ok: !!ok, extra: extra || "" });

(async () => {
  /* ---------- 1. the day a session sits on ---------- */
  {
    const b = booking({ slot: "Wed · 4:00–6:00 PM", ts: new Date(2026, 4, 4, 10, 0, 0).getTime() }); // a Monday
    const { w, errs } = await load("student/sessions.html", STUDENT, { bookings: [b] });
    const parts = w.eval(`pfSlotParts(${JSON.stringify(b.slot)})`);
    check("slot: the weekday is read from the window", parts && parts.dow === 3, JSON.stringify(parts));
    check("slot: '4:00–6:00 PM' is four in the afternoon", parts && parts.h === 16 && parts.m === 0, JSON.stringify(parts));
    const am = w.eval(`pfSlotParts("Sat · 9:00–11:00 AM")`);
    check("slot: '9:00–11:00 AM' is nine in the morning", am && am.h === 9, JSON.stringify(am));

    /* v42: a published band has no minutes in it, and the old parser gave up and
       fell back to 09:00 — a 4 o'clock lesson was reported as nine in the morning */
    const band = w.eval(`pfSlotParts("Tue · 4–6 PM")`);
    check("slot: a band, '4–6 PM', is four in the afternoon", band && band.h === 16 && band.m === 0, JSON.stringify(band));
    check("slot: and it keeps the weekday", band && band.dow === 2, JSON.stringify(band));
    const morning = w.eval(`pfSlotParts("Sat · 8–10 AM")`);
    check("slot: '8–10 AM' is eight, not the nine o'clock fallback", morning && morning.h === 8, JSON.stringify(morning));
    const noonish = w.eval(`pfSlotParts("Mon · 10 AM–12 PM")`);
    check("slot: the label '10 AM–12 PM' reads as ten in the morning", noonish && noonish.h === 10, JSON.stringify(noonish));
    const spelled = w.eval(`pfSlotParts("Mon · 10 AM–12")`);
    check("slot: the stored key '10 AM–12' reads as ten too", spelled && spelled.h === 10, JSON.stringify(spelled));
    const six = w.eval(`pfSlotParts("Sun · 6–8 PM")`);
    check("slot: an evening band is not a morning one", six && six.h === 18, JSON.stringify(six));

    const when = w.eval(`pfSessWhen(${JSON.stringify(b)})`);
    const d = new Date(when);
    check("when: a Wednesday window lands on a Wednesday", d.getDay() === 3, d.toString());
    check("when: on or after the day it was requested", when >= b.ts, new Date(b.ts).toString());
    check("when: not a week later than it has to be", when - b.ts <= 7 * DAY, String((when - b.ts) / DAY));

    const again = w.eval(`pfSessWhen(${JSON.stringify(b)})`);
    check("when: asked twice gives the same day", again === when);

    const ran = Object.assign({}, b, { startedAt: NOW - 2 * DAY });
    check("when: a session that ran sits on the day it ran", w.eval(`pfSessWhen(${JSON.stringify(ran)})`) === NOW - 2 * DAY);
    const own = Object.assign({}, b, { schedAt: new Date(2026, 6, 1, 9, 0, 0).getTime() });
    check(
      "when: a row with its own date keeps it",
      w.eval(`pfSessWhen(${JSON.stringify(own)})`) === new Date(2026, 6, 1, 9, 0, 0).getTime()
    );
    check("no page errors while reading a timetable", errs.length === 0, errs.join(" | "));
  }

  /* ---------- 2. the three colours ---------- */
  {
    const { w } = await load("student/sessions.html", STUDENT, { bookings: [booking()] });
    const tone = (status, extra) =>
      w.eval(`pfSessTone(${JSON.stringify(Object.assign({ id: 1, tutorId: "t1", minutes: 60, status: status }, extra || {}))})`);
    check("green: a completed session", tone("Completed") === "green", tone("Completed"));
    check("amber: a session that has not run", tone("Confirmed") === "amber", tone("Confirmed"));
    check("amber: a request still waiting", tone("Requested") === "amber", tone("Requested"));
    check("amber: paid but not signed off", tone("Paid") === "amber", tone("Paid"));
    check("amber: ended and unpaid", tone("Ended") === "amber", tone("Ended"));
    check("red: cancelled", tone("Cancelled") === "red", tone("Cancelled"));
    check("red: declined — a tutor who did not take it", tone("Declined") === "red", tone("Declined"));
    const words = {
      g: w.eval(`pfSessToneWord({id:2,status:"Completed"})`),
      r: w.eval(`pfSessToneWord({id:3,status:"Cancelled"})`)
    };
    check("the word under the colour agrees with it", words.g === "Complete" && words.r === "Cancelled", JSON.stringify(words));
  }

  /* ---------- 3. the calendar itself ---------- */
  {
    const list = [
      booking({ status: "Completed", slot: "Mon · 4:00–6:00 PM", startedAt: NOW - 36e5, subject: "Physics" }),
      /* the one that is actually next: its own date, two days out, so the
         "Next up" line does not depend on which weekday the suite happens to
         run on */
      booking({ status: "Confirmed", slot: "Wed · 4:00–6:00 PM", subject: "Chemistry", schedAt: NOW + 2 * DAY }),
      booking({ status: "Cancelled", slot: "Sat · 9:00–11:00 AM", subject: "Biology" }),
      booking({ status: "Requested", slot: "Fri · 4:00–6:00 PM", subject: "English" })
    ];
    const { w, d, errs } = await load("student/sessions.html", STUDENT, { bookings: list });
    PF_CAL_RESET(w);
    check("the page is a calendar, not the old list", !!$(".cal-grid"), (d.getElementById("sessionsBox") || {}).innerHTML ? "no grid" : "empty box");
    check("one pill per session", $$(".cal-pill").length === 4, String($$(".cal-pill").length));
    check("the grid starts on a Monday", clean($(".cal-head span")) === "Mon", clean($(".cal-head span")));
    check("the month is named", /^[A-Z][a-z]+ \d{4}$/.test(clean($("#calTitle"))), clean($("#calTitle")));
    check("there is a legend for the three colours", $$(".cal-legend .clg").length === 3, String($$(".cal-legend .clg").length));
    const tones = $$(".cal-pill").map((p) => (p.className.match(/t-(green|amber|red)/) || [])[1]);
    check("the pills carry the three colours", tones.indexOf("green") !== -1 && tones.indexOf("amber") !== -1 && tones.indexOf("red") !== -1, tones.join(","));
    check("today is marked", $$(".cal-cell.today").length === 1, String($$(".cal-cell.today").length));
    check("next up is named", /Next up/.test(clean($(".cal-next"))), clean($(".cal-next")).slice(0, 60));

    /* a week view and a list view exist, and the tabs switch */
    const week = $$("[data-cal-view]").find((b) => b.dataset.calView === "week");
    click(w, week);
    check("the week tab draws a week", !!$(".cal-week") && $$(".cal-wday").length === 7, String($$(".cal-wday").length));
    const listTab = $$("[data-cal-view]").find((b) => b.dataset.calView === "list");
    click(w, listTab);
    check("the list tab is still there for whoever wants it", $$(".sess-card").length === 4, String($$(".sess-card").length));
    const monthTab = $$("[data-cal-view]").find((b) => b.dataset.calView === "month");
    click(w, monthTab);
    const titleBefore = clean($("#calTitle"));
    click(w, $("[data-cal-step]"));
    check("stepping back moves the month", clean($("#calTitle")) !== titleBefore, titleBefore + " → " + clean($("#calTitle")));
    click(w, $("[data-cal-step='1']"));
    check("and forward again comes back", clean($("#calTitle")) === titleBefore);
    click(w, $("[data-cal-today]"));
    check("today is one tap away", clean($("#calTitle")) === monthName(w), clean($("#calTitle")));
    check("no page errors while drawing a calendar", errs.length === 0, errs.join(" | "));
  }

  /* ---------- 4. the floating card ---------- */
  {
    const b = booking({ status: "Confirmed", subject: "Mathematics" });
    const { w } = await load("student/sessions.html", STUDENT, { bookings: [b] });
    PF_CAL_RESET(w);
    const sheet = w.document.getElementById("sessSheet");
    check("nothing is floating until something is tapped", !sheet || sheet.hidden, "open at boot");
    click(w, $(".cal-pill"));
    const el = w.document.getElementById("sessSheet");
    check("tapping a session opens the card", el && !el.hidden);
    const text = clean(el);
    check("the card names the session", /Mathematics/.test(text), text.slice(0, 80));
    check("it says when", /When/.test(text), text.slice(0, 120));
    check("it says who", /Brian Otieno/.test(text), text.slice(0, 200));
    check("it says how much", /KES/.test(text), text.slice(0, 300));
    check("it says what state it is in", /Confirmed|Not finished|asked|waiting/i.test(text), text.slice(0, 260));
    check("it offers the cancel door", !!$("[data-cal-cancel]"), "no cancel button");
    check("the page behind it still scrolls", w.document.body.style.overflow !== "hidden", w.document.body.style.overflow);
    check("there is no full-screen layer to swallow a tap", !$(".sess-sheet-bg") && !$("#sessSheet .sheet-scrim"));
    const x = $("[data-cal-close]");
    click(w, x);
    check("the × closes it", w.document.getElementById("sessSheet").hidden);
    click(w, $(".cal-pill"));
    w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    check("Escape closes it too", w.document.getElementById("sessSheet").hidden);

    /* a busy day, and the cell that holds it */
    const busy = [booking({ subject: "Maths" }), booking({ subject: "Physics" })];
    const p2 = await load("student/sessions.html", STUDENT, { bookings: busy });
    PF_CAL_RESET(p2.w);
    const cell = $(".cal-cell[data-cal-day-open]");
    check("a day with sessions is tappable", !!cell, "no tappable cell");
    click(p2.w, cell);
    const dayText = clean(p2.w.document.getElementById("sessSheet"));
    check("tapping the day lists the whole day", /2 sessions/.test(dayText), dayText.slice(0, 60));
    check("the tap that opens it does not also close it", !p2.w.document.getElementById("sessSheet").hidden);
    click(p2.w, p2.w.document.body);
    check("a tap outside closes it", p2.w.document.getElementById("sessSheet").hidden);
  }

  /* ---------- 5. cancelling, and the partial refund ---------- */
  {
    const paid = booking({ status: "Confirmed", slot: "Wed · 4:00–6:00 PM" });
    const { w, errs } = await load("student/sessions.html", STUDENT, {
      bookings: [paid],
      payments: [{ id: "pay-1", bookingId: paid.id, amount: 500, status: "success", mode: "mpesa", receipt: "QKB4XY12ZT", ts: NOW }]
    });
    PF_CAL_RESET(w);
    check("the fee opens at 15%", w.eval("pfRefundFeePct()") === 15, String(w.eval("pfRefundFeePct()")));
    const split = w.eval("pfRefundOf(500)");
    check("15% of 500 is 75 kept", split.fee === 75, JSON.stringify(split));
    check("and 425 goes back — a refund, never the whole amount", split.net === 425, JSON.stringify(split));
    check("the learner paid 500, and the page knows it", w.eval(`pfSessPaidAmount(${JSON.stringify(paid)})`) === 500);

    const bad = w.eval(`pfCancelBooking(${JSON.stringify(paid.id)}, "no")`);
    check("a cancellation without a reason is refused", bad.ok === false, JSON.stringify(bad));
    check("and nothing moved", bk(w, paid.id).status === "Confirmed", bk(w, paid.id).status);

    const res = w.eval(`pfCancelBooking(${JSON.stringify(paid.id)}, "The tutor did not join the call")`);
    check("cancelling with a reason works", res.ok === true, JSON.stringify(res));
    check("the session is cancelled", bk(w, paid.id).status === "Cancelled", bk(w, paid.id).status);
    const c = bk(w, paid.id).cancel || {};
    check("the money that came in is recorded", c.gross === 500, JSON.stringify(c));
    check("the fee is the one in force", c.fee === 75 && c.feePct === 15, JSON.stringify(c));
    check("the refund is the remainder, not the full amount", c.refund === 425, JSON.stringify(c));
    check("the refund is due, not claimed as done", c.state === "due", c.state);
    check("the reason is kept for the tutor and the admin", /tutor did not join/i.test(c.reason || ""), c.reason);
    check("the console can see it", w.eval("pfRefundsDue().length") === 1, String(w.eval("pfRefundsDue().length")));
    check("the learner is told what comes back", /425/.test(JSON.stringify(state(w).msgs || {})), "no message");
    check("no page errors while cancelling", errs.length === 0, errs.join(" | "));
  }

  /* ---------- 6. nothing paid, nothing to refund ---------- */
  {
    const free = booking({ status: "Requested", slot: "Mon · 4:00–6:00 PM" });
    const { w } = await load("student/sessions.html", STUDENT, { bookings: [free] });
    const res = w.eval(`pfCancelBooking(${JSON.stringify(free.id)}, "Plans changed, I cannot make it")`);
    check("an unpaid session can be cancelled", res.ok === true, JSON.stringify(res));
    const c = bk(w, free.id).cancel || {};
    check("and there is no refund to send", c.refund === 0 && c.state === "none", JSON.stringify(c));
    check("so the console has nothing to do", w.eval("pfRefundsDue().length") === 0, String(w.eval("pfRefundsDue().length")));
  }

  /* ---------- 7. a finished session cannot be cancelled ---------- */
  {
    const done = booking({ status: "Completed", startedAt: NOW - 3 * DAY, endedAt: NOW - 3 * DAY + 36e5 });
    const { w } = await load("student/sessions.html", STUDENT, { bookings: [done] });
    check("a completed session is not cancellable", w.eval(`pfSessCanCancel(${JSON.stringify(done)})`) === false);
    const res = w.eval(`pfCancelBooking(${JSON.stringify(done.id)}, "changed my mind about it")`);
    check("and the attempt says why", res.ok === false && /complete/i.test(res.why || ""), JSON.stringify(res));
  }

  /* ---------- 8. the fee is a setting, and it is not the commission ---------- */
  {
    const { w } = await load("student/sessions.html", STUDENT, { bookings: [booking()] });
    const before = [w.eval("pfCommissionPct()"), w.eval("pfRefundFeePct()")];
    w.eval("pfSetRefundFee(0.2)");
    const after = [w.eval("pfCommissionPct()"), w.eval("pfRefundFeePct()")];
    check("the refund fee moves when it is set", before[1] === 15 && after[1] === 20, JSON.stringify({ before, after }));
    check("the commission does not move with it", after[0] === 10, JSON.stringify(after));
    check("20% of 500 is 100, 400 back", JSON.stringify(w.eval("pfRefundOf(500)")) === JSON.stringify({ gross: 500, feePct: 20, fee: 100, net: 400 }), JSON.stringify(w.eval("pfRefundOf(500)")));
    w.eval("pfSetRefundFee(-1)");
    check("a negative fee is ignored", w.eval("pfRefundFeePct()") === 20, String(w.eval("pfRefundFeePct()")));
    w.eval("pfSetRefundFee(5)");
    check("an absurd fee is capped at 50", w.eval("pfRefundFeePct()") === 50, String(w.eval("pfRefundFeePct()")));
    const odd = w.eval("pfRefundOf(333)");
    check("an odd amount still adds up", odd.fee + odd.net === 333, JSON.stringify(odd));
  }

  /* ---------- 9. the console: who to refund, and the fee in the box ---------- */
  {
    const cancelled = booking({
      status: "Cancelled",
      slot: "Sat · 9:00–11:00 AM",
      subject: "Chemistry",
      cancel: { at: NOW - 2 * DAY, by: "learner", reason: "The tutor did not join", gross: 500, feePct: 15, fee: 75, refund: 425, state: "due", sentAt: 0, reference: "" }
    });
    const other = booking({
      status: "Cancelled",
      learner: "Otieno Kimani",
      subject: "Physics",
      cancel: { at: NOW - 3 * DAY, by: "learner", reason: "School trip", gross: 1000, feePct: 15, fee: 150, refund: 850, state: "due", sentAt: 0, reference: "" }
    });
    const { w, errs } = await load("admin/payments.html", ADMIN, {
      bookings: [cancelled, other],
      payments: [{ id: "p1", bookingId: cancelled.id, amount: 500, status: "success", mode: "mpesa", receipt: "QKB4XY12ZT", ts: NOW, learner: "Wanjiku Muthoni", subject: "Chemistry", tutor: "Brian Otieno" }]
    });
    const panel = w.document.getElementById("adRefunds");
    check("the console has a refunds panel", !!panel, "missing");
    const rows = $$(w, "[data-refund]");
    check("both cancellations are listed", rows.length === 2, String(rows.length));
    const all = clean(panel);
    check("it says who to send money to", /Wanjiku Muthoni/.test(all) && /Otieno Kimani/.test(all), all.slice(0, 80));
    check("it says how much to send back", /425/.test(all) && /850/.test(all), all.slice(0, 200));
    check("it says what is kept", /75/.test(all) && /150/.test(all), all.slice(0, 200));
    check("the fee is editable here", (w.document.getElementById("adRefundFee") || {}).value === "15", (w.document.getElementById("adRefundFee") || {}).value);
    check("and the commission is quoted separately and unchanged", /Commission stays 10%/.test(all), all.slice(0, 160));

    w.document.getElementById("adRefundFee").value = "20";
    click(w, w.document.getElementById("adRefundFeeSave"));
    check("saving the fee changes the fee", w.eval("pfRefundFeePct()") === 20, String(w.eval("pfRefundFeePct()")));
    check("saving the fee leaves the commission alone", w.eval("pfCommissionPct()") === 10, String(w.eval("pfCommissionPct()")));
    check("the refunds already owed keep the fee they were computed at", (bk(w, cancelled.id).cancel || {}).feePct === 15, JSON.stringify(bk(w, cancelled.id).cancel));

    click(w, $(w, "[data-adact^='refund-sent:']"));
    check("recording a refund asks for the code first", !!w.document.getElementById("adRefundRef"), "no reference field");
    w.document.getElementById("adRefundRef").value = "SFJ7K2LQ9M";
    click(w, $(w, "[data-adact^='refund-sent-yes:']"));
    const sent = bk(w, cancelled.id).cancel;
    check("the row closes once it is sent", sent.state === "sent", JSON.stringify(sent));
    check("the code is kept as the proof", sent.reference === "SFJ7K2LQ9M", sent.reference);
    check("one refund is left", $$(w, "[data-refund]").length === 1, String($$(w, "[data-refund]").length));
    check("no page errors in the console", errs.length === 0, errs.join(" | "));
  }

  /* ============================================================ */
  console.log("");
  const failed = results.filter((r) => !r.ok);
  results.forEach((r) => console.log((r.ok ? "  ok   " : "  FAIL ") + r.name + (r.ok || !r.extra ? "" : "  → " + r.extra)));
  console.log(
    "\n" + (failed.length ? "✗ " + failed.length + " failed, " + (results.length - failed.length) + " passed" : "✓ all " + results.length + " checks passed")
  );
  if (failed.length) process.exit(1);
})();

/* the calendar keeps its view between renders; a test starts from the month */
function PF_CAL_RESET(w) {
  try {
    w.eval('PF_CAL.view = "month"; PF_CAL.cursor = null; PF_CAL.openId = null;');
    w.eval("renderMySessions()");
  } catch (e) {
    /* the page has not drawn yet: the first render will */
  }
}
function monthName(w) {
  const d = new Date();
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return months[d.getMonth()] + " " + d.getFullYear();
}
