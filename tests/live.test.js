#!/usr/bin/env node
/* v37 — the round trip: a session and its chat, written once and read back.

   Until this file's subject existed, `bookings`, `messages` and `notifications`
   were write-only from the browser. A learner pressed "Request session" and a
   row landed in Postgres; neither side ever read it again, so two real accounts
   on two phones never saw the same lesson, and a tutor's Accept moved a number
   on the tutor's own screen.

   These checks pin the two halves:
     · one session is one row — insert once, then PATCH that row (an upsert with
       no id has nothing to merge on and quietly creates a second booking)
     · what the database holds is what the pages render, with both names on it

     npm install --no-save jsdom && node tests/live.test.js
*/
const { JSDOM, VirtualConsole } = require("jsdom");
const fs = require("fs"),
  path = require("path");
const ROOT = path.resolve(__dirname, "..");

const LEARNER = {
  id: "aaaa1111-1111-4111-8111-111111111111",
  name: "Sam Learner",
  email: "sam@real.ke",
  role: "student",
  county: "Kisumu",
  token: "tok",
  refresh: "ref",
  demo: false
};
const TUTOR = {
  id: "bbbb2222-2222-4222-8222-222222222222",
  name: "Achieng Otieno",
  email: "achieng@real.ke",
  role: "tutor",
  county: "Kisumu",
  token: "tok",
  refresh: "ref",
  demo: false,
  tutorId: "cccc3333-3333-4333-8333-333333333333"
};
/* a real account with no token: nothing on the page can reach the server.
   There is no demo account any more (Ask 7), so this is what "cannot dial out"
   looks like — the session is real, the credential is missing. */
const NOAUTH = { id: "u-stu-1", name: "Sam Learner", role: "student", token: "", refresh: "", demo: false };

const TUTOR_ROW = {
  id: "cccc3333-3333-4333-8333-333333333333",
  profile_id: TUTOR.id,
  subjects: ["Chemistry"],
  area: "Kisumu",
  mode: "both",
  rate_kes: 800,
  bio: "",
  check_tsc: false,
  check_id: false,
  check_conduct: false,
  check_safe: false,
  verified_at: null,
  suspended: false
};

/* what the database returns from session_board */
const BOARD = [
  {
    id: 41,
    learner_id: LEARNER.id,
    tutor_id: TUTOR_ROW.id,
    tutor_profile_id: TUTOR.id,
    subject: "Chemistry",
    slot_day: "Mon",
    slot_time: "4:00–6:00 PM",
    mode: "Online",
    note: "Organic chemistry.",
    status: "Requested",
    minutes: 60,
    extra_minutes: 0,
    started_at: null,
    ended_at: null,
    created_at: "2026-11-19T08:00:00Z",
    fee_kes: null,
    paid_at: null,
    learner_name: "Sam Learner",
    tutor_name: "Achieng Otieno"
  }
];

const localBooking = (over) =>
  Object.assign(
    {
      id: 1760000000000,
      tutorId: TUTOR_ROW.id,
      subject: "Chemistry",
      slot: "Mon 4:00–6:00 PM",
      mode: "Online",
      note: "Organic chemistry.",
      status: "Requested",
      minutes: 60,
      ts: 1760000000000,
      learner: "Sam Learner",
      tutorName: "Achieng Otieno",
      mine: true
    },
    over || {}
  );

function inline(page) {
  const dir = path.dirname(path.join(ROOT, page));
  const html = fs
    .readFileSync(path.join(ROOT, page), "utf8")
    .replace(/<link[^>]*fonts\.(googleapis|gstatic)[^>]*>/g, "");
  return html.replace(
    /<script src="([^"]+)"><\/script>/g,
    (m, src) => "<script>" + fs.readFileSync(path.resolve(dir, src), "utf8").replace(/<\/script>/g, "<\\/script>") + "</script>"
  );
}

/* one fetch stub for every block: records the calls, answers by table */
const stub = (rows) => (w) => {
  w.__calls = [];
  w.fetch = (u, o) => {
    const url = String(u);
    const method = (o && o.method) || "GET";
    w.__calls.push({ url, method, body: (o && o.body) || "" });
    const table = url.replace(/^.*\/rest\/v1\//, "").split("?")[0];
    let body = [];
    if (table === "bookings" && method === "POST") body = [{ id: 41 }];
    else if (rows && rows[table]) body = rows[table];
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
  };
};

function load(page, session, state, pre) {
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
        if (typeof pre === "function") pre(w);
      }
    });
    const w = dom.window;
    w.addEventListener("error", (e) => errs.push("window.error: " + (e.message || "").slice(0, 200)));
    setTimeout(() => resolve({ w, d: w.document, errs }), 340);
  });
}

const txt = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra) => results.push({ name, ok: !!ok, extra: extra || "" });
const st = (w) => JSON.parse(w.localStorage.getItem("pf-state-v1") || "{}");

(async () => {
  const ONB = (s) => ({ onboarding: { [s.id]: { completed: true } } });

  /* ---------- writing: one session is one row ---------- */
  {
    const { w, errs } = await load("student/sessions.html", LEARNER, Object.assign({ bookings: [localBooking()] }, ONB(LEARNER)), stub({}));
    check("write: the page loads without errors", errs.length === 0, errs.join(" | "));

    w.eval('push("booking", S.bookings[0])');
    await wait(80);
    const posts = (w.__calls || []).filter((c) => c.method === "POST" && /\/bookings/.test(c.url));
    check("write: a new request is inserted once", posts.length === 1, JSON.stringify((w.__calls || []).map((c) => c.method + " " + c.url.slice(-30))));
    check("write: the row id comes back to the booking", w.eval("S.bookings[0].serverId") === 41, String(w.eval("S.bookings[0].serverId")));
    check(
      "write: and becomes the booking's own id, so a lesson link points at the row",
      String(w.eval("S.bookings[0].id")) === "41",
      String(w.eval("S.bookings[0].id"))
    );

    /* the second move must be an update of that row, never a second booking */
    w.__calls.length = 0;
    w.eval('S.bookings[0].status = "Confirmed"; push("booking", S.bookings[0])');
    await wait(80);
    /* writes only: the page also re-reads the board on a timer, and a read that
       lands in this window is not a second booking */
    const calls = (w.__calls || []).filter((c) => c.method !== "GET");
    check(
      "write: the next move patches the row instead of inserting a copy",
      calls.length === 1 && calls[0].method === "PATCH" && /bookings\?id=eq\.41/.test(calls[0].url),
      JSON.stringify(calls.map((c) => c.method + " " + c.url.slice(-40)))
    );
    check("write: the patch carries the new phase", /"status":"Confirmed"/.test(calls[0] ? calls[0].body : ""), calls[0] ? calls[0].body : "");
  }

  /* ---------- writing: a session with no credential never dials out ---------- */
  {
    const { w } = await load("student/sessions.html", NOAUTH, { bookings: [localBooking()] }, stub({}));
    w.eval('push("booking", S.bookings[0])');
    await wait(60);
    /* the public directory is read anonymously; nothing is written without a credential */
    const writes = (w.__calls || []).filter((c) => c.method !== "GET");
    check("write: with no token nothing is sent", writes.length === 0, JSON.stringify(writes));
    check("write: and the booking stays where it was", w.eval("S.bookings.length") === 1);
  }

  /* ---------- reading: the board comes back with both names ---------- */
  {
    const { w } = await load(
      "student/sessions.html",
      LEARNER,
      Object.assign({ bookings: [] }, ONB(LEARNER)),
      stub({ session_board: BOARD })
    );
    /* the real path: the page asks the board and merges what comes back */
    await w.eval("pfLiveRefresh()");
    const b = JSON.parse(w.eval("JSON.stringify(S.bookings[0] || null)"));
    check("read: a session on the server appears on the learner's page", !!b, JSON.stringify(b));
    check("read: it carries the tutor's name", !!b && b.tutorName === "Achieng Otieno", b ? b.tutorName : "");
    check("read: it carries the learner's name", !!b && b.learner === "Sam Learner", b ? b.learner : "");
    check("read: the slot is the two columns put back together", !!b && b.slot === "Mon 4:00–6:00 PM", b ? b.slot : "");
    check("read: it is marked as this learner's own", !!b && b.mine === true);
    check("read: the id is the row id", !!b && String(b.id) === "41", b ? String(b.id) : "");
  }

  /* ---------- reading: a change on the other side lands here ---------- */
  {
    const confirmed = Object.assign({}, BOARD[0], { status: "Confirmed", minutes: 90, fee_kes: 1200 });
    const { w } = await load(
      "student/sessions.html",
      LEARNER,
      Object.assign({ bookings: [Object.assign(localBooking(), { id: 41, serverId: 41 })] }, ONB(LEARNER)),
      stub({ session_board: [confirmed] })
    );
    await w.eval("pfLiveRefresh()");
    check("read: the tutor's confirmation arrives", w.eval("S.bookings.length === 1 && S.bookings[0].status") === "Confirmed", w.eval("S.bookings[0].status"));
    check("read: with the length they agreed", w.eval("S.bookings[0].minutes") === 90, String(w.eval("S.bookings[0].minutes")));
    check("read: and the price the server derived", w.eval("S.bookings[0].feeDue") === 1200, String(w.eval("S.bookings[0].feeDue")));
    check("read: no duplicate row was created", w.eval("S.bookings.length") === 1, String(w.eval("S.bookings.length")));
  }

  /* ---------- reading: a request nobody has sent yet is left alone ---------- */
  {
    const { w } = await load(
      "student/sessions.html",
      LEARNER,
      Object.assign({ bookings: [localBooking({ subject: "Physics", id: 1760000009999 })] }, ONB(LEARNER)),
      stub({ session_board: BOARD })
    );
    await w.eval("pfLiveRefresh()");
    check(
      "read: an unsent local request is not overwritten or duplicated",
      w.eval("S.bookings.filter((b) => b.subject === 'Physics').length") === 1 &&
        w.eval("S.bookings.filter((b) => b.subject === 'Chemistry').length") === 1,
      JSON.stringify(w.eval("S.bookings.map((b) => b.subject + ':' + (b.serverId || 'local'))"))
    );
  }

  /* ---------- reading: the tutor's side of the same request ---------- */
  {
    const { w } = await load(
      "tutor/dashboard.html",
      TUTOR,
      Object.assign({ bookings: [] }, ONB(TUTOR)),
      stub({ tutor_profiles: [TUTOR_ROW], session_board: BOARD })
    );
    await wait(120);
    await w.eval("pfLiveRefresh()");
    check("tutor: the learner's request arrives in the workspace", w.eval("S.bookings.length") === 1, String(w.eval("S.bookings.length")));
    check("tutor: it names the learner", w.eval("S.bookings[0] && S.bookings[0].learner") === "Sam Learner", w.eval("S.bookings[0] && S.bookings[0].learner"));
    check("tutor: and is not marked as their own", w.eval("S.bookings[0] && S.bookings[0].mine") === false);
    w.eval('S.tsTab = "requests"; renderTspace()');
    const box = txt(w.document.querySelector("#tsBox"));
    check("tutor: the requests tab shows it", /Chemistry/.test(box) && /Sam Learner/.test(box), box.slice(0, 120));
    check("tutor: with the accept button that moves the row", !!w.document.querySelector("[data-accept]"));
  }

  /* ---------- reading: nothing is invented from a row that is not a session ---------- */
  {
    const junk = [{ tutor_id: "x", name: "Peter Kimani", subjects: ["Physics"] }];
    const { w } = await load(
      "student/sessions.html",
      LEARNER,
      Object.assign({ bookings: [] }, ONB(LEARNER)),
      stub({ session_board: junk })
    );
    await w.eval("pfLiveRefresh()");
    check("read: a row that is not a session is ignored", w.eval("S.bookings.length") === 0, String(w.eval("S.bookings.length")));
  }

  /* ---------- the chat ---------- */
  {
    const msgs = [
      { id: 1, booking_id: 41, sender_id: LEARNER.id, sender_name: "Sam Learner", from_learner: true, body: "Is 4pm okay?", created_at: "2026-11-19T08:05:00Z" },
      { id: 2, booking_id: 41, sender_id: TUTOR.id, sender_name: "Achieng Otieno", from_learner: false, body: "Four is fine.", created_at: "2026-11-19T08:06:00Z" }
    ];
    const { w } = await load(
      "student/sessions.html",
      LEARNER,
      Object.assign({ bookings: [Object.assign(localBooking(), { id: 41, serverId: 41, tutorName: "Achieng Otieno" })], msgs: {} }, ONB(LEARNER)),
      stub({ session_board: [BOARD[0]], session_messages: msgs })
    );
    w.eval("openChat(41, 'learner', true)");
    await wait(120);
    check("chat: a live tutor thread opens without a sample record", !!w.eval("PF_CHAT && PF_CHAT.bid"), String(w.eval("PF_CHAT && PF_CHAT.bid")));
    check("chat: the other person's messages arrive", w.eval("(S.msgs[41] || []).length") === 2, JSON.stringify(w.eval("(S.msgs[41] || []).map((m) => m.text)")));
    check(
      "chat: the sender's side is right on each one",
      w.eval("(S.msgs[41] || []).map((m) => m.from).join(',')") === "me,tutor",
      w.eval("(S.msgs[41] || []).map((m) => m.from).join(',')")
    );
    check("chat: the row id is remembered, so it is not drawn twice", w.eval("(S.msgs[41] || []).map((m) => m.sid).join(',')") === "1,2");

    /* the same load twice must not double the thread */
    await w.eval("pfChatReload()");
    check("chat: loading twice does not duplicate the thread", w.eval("(S.msgs[41] || []).length") === 2, String(w.eval("(S.msgs[41] || []).length")));
  }

  {
    /* a reply typed here is drawn at once and adopted, not copied, when it
       comes back from the server */
    const echo = [
      { id: 7, booking_id: 41, sender_id: LEARNER.id, sender_name: "Sam Learner", from_learner: true, body: "See you then", created_at: new Date().toISOString() }
    ];
    const { w } = await load(
      "student/sessions.html",
      LEARNER,
      Object.assign({ bookings: [Object.assign(localBooking(), { id: 41, serverId: 41 })], msgs: {} }, ONB(LEARNER)),
      stub({ session_board: [BOARD[0]], session_messages: echo })
    );
    w.eval("openChat(41, 'learner', true)");
    await wait(60);
    const before = w.eval("(S.msgs[41] || []).length");
    w.eval('S.msgs[41].push({ from: "me", text: "See you then", ts: Date.now() })');
    await w.eval("pfChatReload()");
    check("chat: a message typed here is adopted, not drawn twice", w.eval("(S.msgs[41] || []).length") === before + 1, String(w.eval("(S.msgs[41] || []).length")));
  }

  {
    /* nobody answers on anybody's behalf: the canned reply went with the demo
       account it was built for (Ask 7) */
    const live = await load(
      "tutor/messages.html",
      TUTOR,
      Object.assign({ bookings: [Object.assign(localBooking(), { id: 41, serverId: 41 })], msgs: {} }, ONB(TUTOR)),
      stub({ tutor_profiles: [TUTOR_ROW], session_board: [BOARD[0]], session_messages: [] })
    );
    const w = live.w;
    w.eval("openChat(41, 'tutor', true)");
    await wait(60);
    w.eval('chatSendText("Karibu, see you at four")');
    const sent = w.eval("(S.msgs[41] || []).length");
    await wait(1900);
    check("chat: the message this tutor typed is in the thread", sent === 1, String(sent));
    check(
      "chat: nobody answers on the learner's behalf on a real build",
      w.eval("(S.msgs[41] || []).length") === 1,
      String(w.eval("(S.msgs[41] || []).length"))
    );

    const quiet = await load(
      "tutor/messages.html",
      Object.assign({}, TUTOR, { token: "" }),
      Object.assign({ bookings: [Object.assign(localBooking(), { id: 500, tutorId: TUTOR_ROW.id, tutorName: "Achieng Otieno" })], msgs: {} }, ONB(TUTOR)),
      stub({})
    );
    quiet.w.eval("openChat(500, 'tutor', true)");
    await wait(60);
    quiet.w.eval('chatSendText("Karibu")');
    await wait(1900);
    check(
      "chat: no build invents a reply, even with the server out of reach",
      quiet.w.eval("(S.msgs[500] || []).length") === 1,
      String(quiet.w.eval("(S.msgs[500] || []).length"))
    );
    check("chat: the canned-reply helper is gone from the code", quiet.w.eval("typeof pfChatAutoReply") === "undefined");

    /* a send with no conversation open is refused, not a crash */
    const closed = await load("tutor/messages.html", Object.assign({}, TUTOR, { token: "" }), ONB(TUTOR), stub({}));
    check(
      "chat: sending with no thread open does nothing and does not throw",
      closed.errs.length === 0 && closed.w.eval('chatSendText("hello")') === false,
      closed.errs.join(" | ")
    );
  }

  /* ---------- the watcher ---------- */
  {
    const { w } = await load(
      "student/sessions.html",
      LEARNER,
      Object.assign({ bookings: [] }, ONB(LEARNER)),
      stub({ session_board: BOARD })
    );
    await wait(1000);
    check("watch: a live page asks for its sessions by itself", (w.__calls || []).some((c) => /session_board/.test(c.url)), JSON.stringify((w.__calls || []).map((c) => c.url.slice(-30))));
    check("watch: and the page now shows the session", w.eval("S.bookings.length") === 1, String(w.eval("S.bookings.length")));
  }

  {
    const { w } = await load("student/sessions.html", NOAUTH, { bookings: [] }, stub({}));
    await wait(1000);
    check("watch: with no token the page never asks", (w.__calls || []).filter((c) => /session_board/.test(c.url)).length === 0);
  }

  /* ---------- report ---------- */
  let bad = 0;
  for (const r of results) {
    if (r.ok) console.log("  ok   " + r.name);
    else {
      bad++;
      console.log("  FAIL " + r.name + (r.extra ? "  → " + r.extra : ""));
    }
  }
  console.log("\n" + (bad ? "✗ " + bad + " failed of " + results.length : "✓ all " + results.length + " round-trip checks passed"));
  process.exit(bad ? 1 : 0);
})();
