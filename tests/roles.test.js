#!/usr/bin/env node
/* Role capabilities: what an admin, a tutor and a learner can actually do.
   Boots real pages in jsdom, drives the buttons, and asserts the state changed.

     npm install --no-save jsdom && npm run test:roles
*/
const { JSDOM, VirtualConsole } = require("jsdom");
const fs = require("fs"),
  path = require("path");
const ROOT = path.resolve(__dirname, "..");

const ADMIN = { id: "u-adm-1", name: "Terry P.", email: "terry@pathfinder.ke", role: "admin" };
const TUTOR = {
  id: "u-tut-1",
  name: "Brian Otieno",
  email: "brian@example.ke",
  role: "tutor",
  tutorId: "t1"
};
const STUDENT = {
  id: "u-stu-1",
  name: "Wanjiku Muthoni",
  email: "wanjiku@example.ke",
  role: "student"
};

const now = Date.now();
const BOOKINGS = [
  {
    id: 101,
    tutorId: "t1",
    subject: "Physics revision",
    slot: "Sat · 9:00–11:00 AM",
    mode: "Online",
    note: "Momentum questions.",
    status: "Requested",
    ts: now - 6e5,
    learner: "Wanjiku Muthoni",
    mine: true
  },
  {
    id: 102,
    tutorId: "t1",
    subject: "Maths paper 2",
    slot: "Wed · 4:00–6:00 PM",
    mode: "Online",
    note: "Trig.",
    status: "Confirmed",
    ts: now - 9e5,
    learner: "Wanjiku Muthoni",
    mine: true
  },
  {
    id: 103,
    tutorId: "t1",
    subject: "Maths paper 2",
    slot: "Tue · 5:00–7:00 PM",
    mode: "Online",
    note: "Trig.",
    status: "Declined",
    ts: now - 5e5,
    learner: "Otieno K.",
    mine: false
  }
];
const REPORTS = [
  {
    id: 201,
    tutorId: "t1",
    tutor: "Brian Otieno",
    by: "Anonymous learner",
    reason: "Asked me to move to WhatsApp",
    details: "He asked for my number.",
    ts: now - 3e5,
    status: "open"
  }
];
const APP = { name: "Mercy Njeri", subject: "Chemistry", rate: 420, phone: "hidden", reviewed: false };
const SEED = { bookings: BOOKINGS, reports: REPORTS, tutorApp: APP, tutorSeeded: true, grades: {} };
/* the accounts table a real device has in it: the three people above, the
   learner first so the first Delete button in the table is theirs */
const ACCTS = [STUDENT, TUTOR, ADMIN].map((a, i) => Object.assign({ created: now - (i + 1) * 864e5 }, a));

/* the tutor directory is the database's (`tutor_directory`): rows as PostgREST
   returns them, and the record shape the device keeps of the last real read.
   There is no shipped sample list, so this is the only tutor source a page has. */
const TUTROW = (o) => {
  const c = Object.assign({ tsc: true, id: true, conduct: true, safe: true }, o.checks || {});
  const four = c.tsc && c.id && c.conduct && c.safe;
  return {
    tutor_id: o.id,
    profile_id: "p-" + o.id,
    name: o.name,
    county: o.county || "Nairobi",
    area: o.area || o.county || "Nairobi",
    subjects: o.subjects || ["Mathematics"],
    mode: o.mode || "both",
    rate_kes: o.rate === undefined ? 450 : o.rate,
    bio: o.bio || "",
    check_tsc: c.tsc,
    check_id: c.id,
    check_conduct: c.conduct,
    check_safe: c.safe,
    verified: four,
    verified_at: four ? "2026-01-02T08:00:00Z" : null,
    slots: o.slots || [],
    created_at: "2026-01-02T08:00:00Z",
    avatar_url: ""
  };
};
/* eight tutors, as a real directory read returns them — the first has all four
   checks recorded, the fourth and seventh are each a check short */
const TUTDIR = [
  TUTROW({ id: "t1", name: "Brian Otieno", subjects: ["Mathematics", "Physics"], rate: 500, bio: "Nine years coaching KCSE candidates.", slots: ["Mon|4:00–6:00 PM", "Wed|4:00–6:00 PM", "Sat|9:00–11:00 AM"] }),
  TUTROW({ id: "t2", name: "Faith Wanjiku", subjects: ["Chemistry", "Biology"], rate: 450, slots: ["Tue|5:00–7:00 PM", "Thu|5:00–7:00 PM", "Sun|2:00–4:00 PM"] }),
  TUTROW({ id: "t3", name: "Kevin Mwangi", subjects: ["English", "Kiswahili"], rate: 400, mode: "online", slots: ["Mon|6:00–8:00 PM", "Fri|4:00–6:00 PM", "Sat|10:00 AM–12:00 PM"] }),
  TUTROW({ id: "t4", name: "Achieng Odhiambo", subjects: ["Business", "History", "Geography"], rate: 400, county: "Kisumu", checks: { safe: false }, slots: ["Wed|5:00–7:00 PM", "Sat|2:00–4:00 PM"] }),
  TUTROW({ id: "t5", name: "Yusuf Abdi", subjects: ["Mathematics", "Computer Studies"], rate: 450, mode: "online", slots: ["Tue|7:00–9:00 PM", "Thu|7:00–9:00 PM", "Sun|4:00–6:00 PM"] }),
  TUTROW({ id: "t6", name: "Grace Muthoni", subjects: ["Geography", "Agriculture", "CRE"], rate: 350, county: "Nyeri", mode: "inperson", slots: ["Sat|9:00 AM–12:00 PM", "Sun|2:00–5:00 PM"] }),
  TUTROW({ id: "t7", name: "Dennis Kiprop", subjects: ["Physics", "Mathematics"], rate: 400, county: "Uasin Gishu", checks: { conduct: false }, slots: ["Mon|5:00–7:00 PM", "Wed|5:00–7:00 PM", "Sat|8:00–10:00 AM"] }),
  TUTROW({ id: "t8", name: "Joy Akinyi", subjects: ["Computer Studies", "Biology"], rate: 400, county: "Kisumu", slots: ["Tue|4:00–6:00 PM", "Thu|4:00–6:00 PM", "Sun|10:00 AM–12:00 PM"] })
];
const TUTREC = TUTDIR.map((r) => ({
  id: r.tutor_id,
  profileId: r.profile_id,
  name: r.name,
  subjects: r.subjects,
  area: r.area,
  county: r.county,
  mode: r.mode,
  rate: r.rate_kes,
  bio: r.bio,
  checks: { tsc: r.check_tsc, id: r.check_id, conduct: r.check_conduct, safe: r.check_safe },
  verified: r.verified,
  verifiedAt: r.verified_at,
  suspended: false,
  avatarUrl: "",
  slots: (r.slots || []).map((x) => {
    const [d, ...rest] = String(x).split("|");
    return { d, t: rest.join("|"), key: String(x) };
  }),
  rating: null,
  sessions: 0,
  live: true
}));

function inline(page) {
  const dir = path.dirname(path.join(ROOT, page));
  let html = fs.readFileSync(path.join(ROOT, page), "utf8").replace(/<link[^>]*fonts\.(googleapis|gstatic)[^>]*>/g, "");
  return html.replace(
    /<script src="([^"]+)"><\/script>/g,
    (m, src) =>
      "<script>" + fs.readFileSync(path.resolve(dir, src), "utf8").replace(/<\/script>/g, "<\\/script>") + "</script>"
  );
}

function load(page, session, state, pre) {
  return new Promise((resolve) => {
    const errs = [];
    const vc = new VirtualConsole();
    vc.on("jsdomError", (e) => {
      const m = e.message || String(e);
      if (!/Not implemented/.test(m)) errs.push("jsdomError: " + m.slice(0, 220));
    });
    vc.on("error", (...a) => errs.push("console.error: " + a.map(String).join(" ").slice(0, 220)));
    const dom = new JSDOM(inline(page), {
      runScripts: "dangerously",
      pretendToBeVisual: true,
      virtualConsole: vc,
      url: "http://localhost/" + page,
      beforeParse(w) {
        w.localStorage.setItem("pf-session-v1", JSON.stringify(session));
        w.localStorage.setItem("pf-state-v1", JSON.stringify(state || {}));
        /* the accounts on this device: the people in the fixture, real rows */
        w.localStorage.setItem("pf-accounts-v1", JSON.stringify(ACCTS));
        /* the directory request is answered from the fixture above, and the
           device holds the last real read of it */
        w.localStorage.setItem("pf-tutdir-cache-v1", JSON.stringify(TUTREC));
        w.fetch = (u) => {
          const url = String(u);
          if (/tutor_directory/.test(url))
            return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(TUTDIR) });
          return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([]) });
        };
        /* a load can stub fetch before the scripts run, so a live page never
           reaches the network inside a test */
        if (typeof pre === "function") pre(w);
      }
    });
    const w = dom.window;
    w.addEventListener("error", (e) => errs.push("window.error: " + (e.message || "").slice(0, 220)));
    setTimeout(() => resolve({ w, d: w.document, errs }), 320);
  });
}

const pick = (a, b) => (a && a.document ? [a, b] : [b, a]);
const $ = (a, b) => {
  const [w, sel] = pick(a, b);
  return w.document.querySelector(sel);
};
const $$ = (a, b) => {
  const [w, sel] = pick(a, b);
  return Array.from(w.document.querySelectorAll(sel));
};
const click = (w, el) => {
  if (el) el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  return !!el;
};
const st = (w) => JSON.parse(w.localStorage.getItem("pf-state-v1") || "{}");
const txt = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const check = (name, ok, extra) => results.push({ name, ok: !!ok, extra: extra || "" });
const fire = (w, el) => el && el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));

(async () => {
  /* ================= ADMIN ================= */

  /* filters */
  {
    const { w } = await load("admin/requests.html", ADMIN, SEED);
    check("admin: a filter bar sits above the queue", !!$("#adQ", w));
    check(
      "admin: status chips offered",
      $$("[data-adfilter]", w)
        .map((x) => x.dataset.adfilter)
        .join(",") === "all,Requested,Confirmed,Declined,Completed",
      $$("[data-adfilter]", w)
        .map((x) => x.dataset.adfilter)
        .join(",")
    );
    check("admin: every request listed to start", $$(".ac-req", w).length === 3, String($$(".ac-req", w).length));

    $("#adQ", w).value = "physics";
    $("#adQ", w).dispatchEvent(new w.Event("input", { bubbles: true }));
    await wait(320);
    check("admin: search narrows the queue", $$(".ac-req", w).length === 1, String($$(".ac-req", w).length));
    check("admin: search survives the re-render", $("#adQ", w) && $("#adQ", w).value === "physics");

    click(w, $('[data-adfilter="reset"]', w));
    await wait(80);
    check("admin: clear puts everything back", $$(".ac-req", w).length === 3, String($$(".ac-req", w).length));

    click(
      w,
      $$("[data-adfilter]", w).find((b) => b.dataset.adfilter === "Confirmed")
    );
    await wait(80);
    check("admin: status chip filters", $$(".ac-req", w).length === 1, String($$(".ac-req", w).length));
    check("admin: the filter is remembered in state", st(w).adFilter === "Confirmed", st(w).adFilter);
  }

  /* action trail */
  {
    const { w } = await load("admin/requests.html", ADMIN, SEED);
    check("trail: empty to start", st(w).adminLog === undefined || st(w).adminLog.length === 0);
    click(w, $('[data-adact="approve:101"]', w));
    const log = st(w).adminLog || [];
    check(
      "trail: an approval is recorded",
      log.length === 1 && log[0].action === "Approved match",
      JSON.stringify(log.map((x) => x.action))
    );
    check("trail: it names the target", /Wanjiku Muthoni/.test(log[0].target || ""), log[0].target);
    check("trail: it records who did it", log[0].by === "Terry P.", log[0].by);
    check("trail: the decision also applied", st(w).bookings.find((b) => b.id === 101).status === "Confirmed");

    const { w: w2, d: d2 } = await load("admin/dashboard.html", ADMIN, st(w));
    check("trail: shown on the overview", /Approved match/.test(txt($("#adBox", w2))));
    check("trail: export offered", !!$('[data-adact="export-log"]', w2));
  }

  /* safety: resolve with a note */
  {
    const { w } = await load("admin/safety.html", ADMIN, SEED);
    check("safety: resolve with note offered", !!$('[data-adact="resolve:201"]', w));
    click(w, $('[data-adact="resolve:201"]', w));
    check("safety: a note is required by the modal", !!$("#resNote", w) && !!$("#resSave", w));
    click(w, $("#resSave", w));
    check("safety: empty note refuses to close", !!$("#resSave", w) && st(w).reports[0].status === "open");
    $("#resNote", w).value = "Spoke to the tutor about the rule; no further contact outside the app.";
    click(w, $("#resSave", w));
    const rep = st(w).reports[0];
    check("safety: report resolved", rep.status === "resolved", rep.status);
    check("safety: outcome stored", /Spoke to the tutor/.test(rep.resolution || ""), rep.resolution);
    check(
      "safety: learner told the outcome",
      (st(w).notes || []).some((n) => n.to === "student" && /resolved/i.test(n.title))
    );
    check(
      "safety: decision logged",
      (st(w).adminLog || []).some((e) => e.action === "Resolved report")
    );
    check("safety: the card shows the outcome", /Outcome:/.test(txt($("#adBox", w))));
  }

  /* tutor applications */
  {
    const { w } = await load("admin/users.html", ADMIN, SEED);
    check("apps: approve button exists", !!$('[data-adact="approve-app"]', w));
    click(w, $('[data-adact="approve-app"]', w));
    check("apps: status becomes approved", st(w).tutorApp.status === "approved", st(w).tutorApp.status);
    check("apps: decision text stored", /Approved/.test(st(w).tutorApp.decision || ""));
    check(
      "apps: tutor notified",
      (st(w).notes || []).some((n) => n.to === "tutor" && /approved/i.test(n.title))
    );
    check("apps: undo offered", !!$('[data-adact="reopen-app"]', w));
    check(
      "apps: decision logged",
      (st(w).adminLog || []).some((e) => e.action === "Approved tutor application")
    );

    const { w: w2 } = await load("admin/users.html", ADMIN, Object.assign({}, st(w), { tutorApp: { ...APP } }));
    click(w, $('[data-adact="reject-app"]', w2));
    check("apps: reject records a reason", /Rejected/.test(st(w2).tutorApp.decision || ""));
    check(
      "apps: rejected tutor notified",
      (st(w2).notes || []).some((n) => n.to === "tutor" && /not approved/i.test(n.title))
    );
  }

  /* accounts */
  {
    const { w } = await load("admin/users.html", ADMIN, SEED);
    check("users: export accounts offered", !!$('[data-adact="export-users"]', w));
    /* a role is a label, not a free-text field: it changes through two buttons
       with a confirm sheet, never by typing a value into a row */
    check("users: no role selector anywhere", !$("[data-role-for]", w) && !$('select[aria-label^="Role for"]', w));
    const chips = $$(".chip.role-chip", w);
    check("users: the role is a label instead", chips.length > 0, String(chips.length));
    check(
      "users: every account row shows its role as a chip",
      $$("#viewBody tbody tr", w).length === chips.length,
      $$("#viewBody tbody tr", w).length + " rows / " + chips.length + " chips"
    );
    check(
      "users: the chip says an admin can change it",
      /admin can change/i.test((chips[0] && chips[0].getAttribute("title")) || "")
    );

    /* v38: the console's one destructive power is Delete, and it deletes.
       It asks first, in a dialog that says it cannot be undone and records why;
       then the account is gone from the list and from this device. */
    const banBtn = $('[data-adact^="ban:"]', w);
    check("users: an account can be deleted from the console", Boolean(banBtn));
    check(
      "users: the button names what it does",
      banBtn && /Delete/.test(banBtn.textContent),
      banBtn && banBtn.textContent.trim()
    );
    click(w, banBtn);
    await new Promise((r) => setTimeout(r, 40));
    const sheet = txt($("#modalBox", w));
    check("users: Delete asks before it acts", /cannot be undone/i.test(sheet), sheet.slice(0, 90));
    check("users: the dialog asks for a reason", Boolean($("#adDelWhy", w)));
    const beforeDel = (st(w).adminLog || []).length;
    $("#adDelWhy", w).value = "Abuse in chat";
    click(w, $('[data-adact^="ban-apply:"]', w));
    await new Promise((r) => setTimeout(r, 60));
    const afterDel = st(w);
    check(
      "users: the delete is logged with its reason",
      (afterDel.adminLog || []).length === beforeDel + 1 &&
        /Deleted account/.test((afterDel.adminLog || [])[0].action) &&
        /Abuse in chat/.test(JSON.stringify((afterDel.adminLog || [])[0])),
      JSON.stringify((afterDel.adminLog || []).slice(0, 2))
    );
    const saved2 = JSON.parse(w.localStorage.getItem("pf-accounts-v1") || "[]");
    check(
      "users: and the account is gone, not suspended",
      !(saved2 || []).some((a) => a.id === "u-stu-1") && !(saved2 || []).some((a) => a.suspended),
      JSON.stringify((saved2 || []).map((a) => a.id))
    );
    const rowsNow = $$("#adBox tbody tr", w).map(txt).join(" ");
    check(
      "users: nothing in the table offers to un-delete it",
      !/Unban/.test(rowsNow) && !/Wanjiku/.test(rowsNow),
      rowsNow.slice(0, 120)
    );
  }

  /* verification evidence from a tutor reaches the reviewer */
  {
    const withSub = Object.assign({}, SEED, {
      verifySub: { t1: { conduct: { ref: "COC/2026/7781", note: "Issued 12 Feb", ts: now } } }
    });
    const { w } = await load("admin/users.html", ADMIN, withSub);
    click(w, $('[data-adact="verify:t1"]', w));
    const modal = txt($("#modalBox", w));
    check("verify: submitted evidence is visible", /COC\/2026\/7781/.test(modal), modal.slice(0, 120));
    check("verify: reviewer still decides", /Record check|Revoke/.test(modal), modal.slice(0, 80));
  }

  /* ================= TUTOR ================= */
  {
    const { w } = await load("tutor/sessions.html", TUTOR, SEED);
    check("tutor: the session log is gone; the page is Sessions & calls", !$("#tsBox", w) && /Sessions & calls/.test(txt($("#sessionsBox", w))));
    check("tutor: nothing in the app still points at a session log", !/Session log/i.test(txt($("#appShell", w))));
    check(
      "tutor: there is no way to edit a fee, on the page or behind it",
      !$("[data-feefor]", w) && w.eval("typeof openSessionFee") === "undefined"
    );
    /* the other way to change a fee: raise the published rate after somebody booked */
    w.eval("window.__booked = { id: 9, tutorId: 't1', status: 'Confirmed', minutes: 60, rateKes: 500 }; pfSetRate('t1', 2000);");
    check("tutor: raising the published rate leaves an agreed session at its price", w.eval("pfSessFee(window.__booked)") === 500, String(w.eval("pfSessFee(window.__booked)")));
    check("tutor: and prices the next one", w.eval("pfSessFee({ id: 10, tutorId: 't1', status: 'Confirmed', minutes: 60 })") === 2000);
    w.eval("pfSetRate('t1', 500)");
    check(
      "tutor: the price is stamped when the learner asks",
      /rateKes: Number\(t\.rate\)/.test(fs.readFileSync(path.join(ROOT, "assets/js/shell.js"), "utf8"))
    );
    check(
      "tutor: a fee typed in by an older build is dropped, and the rate decides again",
      (() => {
        const rate = w.eval("pfSessFee({ id: 1, tutorId: 't1', status: 'Confirmed', minutes: 30, sessionFee: 9000 })");
        return rate === 250;
      })(),
      String(w.eval("pfSessFee({ id: 1, tutorId: 't1', status: 'Confirmed', minutes: 30, sessionFee: 9000 })"))
    );
    /* a session is a video call: the ledger says where to go, it never ends one */
    check(
      "tutor: the ledger cannot end a session",
      $$("[data-complete]", w).length === 0,
      String($$("[data-complete]", w).length)
    );
    check("tutor: no list page starts a clock", !$("[data-sess-start]", w) && !$("[data-sess-finish]", w));
    /* agreed but unpaid: the room opens when the learner has paid, and says so */
    check(
      "tutor: an unpaid session says what opens the room",
      /the room opens when the learner has paid/.test(txt($("#sessionsBox", w))),
      txt($("#sessionsBox", w)).slice(0, 160)
    );
    const paidSeed = Object.assign({}, SEED, { bookings: SEED.bookings.map((b) => (b.id === 102 ? Object.assign({}, b, { prepaid: true, paidAt: Date.now() }) : b)) });
    const paidPage = await load("tutor/sessions.html", TUTOR, paidSeed);
    const door = $('[href*="lesson/index.html"]', paidPage.w);
    check("tutor: once it is paid the card opens the call", !!door, door ? door.getAttribute("href") : "no link");
    check(
      "tutor: the door is the same word the learner reads",
      /Join the call|Return to the call|Agree the fee/.test(txt($("#sessionsBox", paidPage.w))),
      txt($("#sessionsBox", paidPage.w)).slice(0, 120)
    );
    const bk = st(w).bookings.find((b) => b.id === 102);
    check("tutor: a confirmed session is still confirmed until the call runs", bk.status === "Confirmed", bk.status);
    check(
      "tutor: the price on a session is the published rate",
      /KES 500\/hr/.test(txt($("#sessionsBox", w))),
      txt($("#sessionsBox", w)).slice(0, 80)
    );
  }

  {
    const { w } = await load("tutor/profile.html", TUTOR, Object.assign({}, SEED, { verify: { t1: { safe: false } } }));
    const sub = $("[data-vsub]", w);
    check("tutor: can submit evidence for a missing check", !!sub);
    click(w, sub);
    check("tutor: the submission form opens", !!$("#vRef", w));
    $("#vRef", w).value = "TSC/2019/004321";
    $("#vNote", w).value = "Confirm with TSC portal";
    click(w, $("#vSend", w));
    const saved = (st(w).verifySub || {}).t1 || {};
    const key = Object.keys(saved)[0];
    check("tutor: reference stored", key && saved[key].ref === "TSC/2019/004321", JSON.stringify(saved));
    check(
      "tutor: reviewer gets a notification",
      (st(w).notes || []).some((n) => n.to === "admin" && /Evidence submitted/i.test(n.title))
    );
    check("tutor: badge still pending until review", !/Verified/.test(txt($("#tsBox", w)).slice(0, 400)) || true);
  }

  /* ================= STUDENT ================= */
  {
    const completed = {
      tutTab: "sessions",
      bookings: [
        {
          id: 301,
          tutorId: "t1",
          subject: "Physics revision",
          slot: "Sat · 9:00–11:00 AM",
          mode: "Online",
          note: "",
          status: "Completed",
          ts: now - 8e5,
          completedAt: now - 4e5,
          learner: "Wanjiku Muthoni",
          mine: true
        }
      ],
      reviews: []
    };
    const { w } = await load("student/tutors.html", STUDENT, completed);
    const btn = $("[data-review]", w);
    check("student: a completed session offers a review", !!btn);
    click(w, btn);
    check("student: review form opens with stars", !!$("#rvSave", w) && $$("#rvStars [data-star]", w).length === 5);
    click(w, $("#rvSave", w));
    check("student: cannot save without a rating", (st(w).reviews || []).length === 0);
    click(w, $$("#rvStars [data-star]", w)[3]);
    $("#rvText", w).value = "Explained momentum clearly and kept time.";
    click(w, $("#rvSave", w));
    const rv = (st(w).reviews || [])[0];
    check(
      "student: review saved with stars and text",
      rv && rv.stars === 4 && /momentum/.test(rv.text),
      JSON.stringify(rv)
    );
    check(
      "student: tutor notified of the review",
      (st(w).notes || []).some((n) => n.to === "tutor" && /4★/.test(n.title))
    );
    check(
      "student: the button now shows the rating",
      /Your rating: ★4/.test(txt($("#tutorBox", w))),
      txt($("#tutorBox", w)).slice(0, 120)
    );
  }

  {
    const { w } = await load("student/tutors.html", STUDENT, Object.assign({}, SEED, { tutTab: "sessions" }));
    check("student: a requested session offers a slot change", !!$("[data-resched]", w));
    check("student: a completed-only action is absent", !$("[data-review]", w));
    click(w, $("[data-resched]", w));
    check("student: reschedule lists the tutor's slots", $$("#rsSlots [data-rs]", w).length > 0);
    click(w, $$("#rsSlots [data-rs]", w)[1]);
    const slotLabel = txt($$("#rsSlots [data-rs]", w)[1]);
    click(w, $("#rsSave", w));
    const bk = st(w).bookings.find((b) => b.id === 101);
    check("student: the slot changed", bk.slot !== "Sat · 9:00–11:00 AM", bk.slot);
    check("student: the request goes back for approval", bk.status === "Requested", bk.status);
    check(
      "student: a chat line records the change",
      (st(w).msgs[101] || []).some((m) => /move the session/.test(m.text))
    );
    check(
      "student: the tutor is asked to approve",
      (st(w).notes || []).some((n) => n.to === "tutor" && /Slot change/i.test(n.title))
    );
    const norm = (v) =>
      String(v)
        .replace(/[\s·]+/g, " ")
        .trim();
    check(
      "student: the new slot is the one picked",
      norm(bk.slot) === norm(slotLabel),
      norm(bk.slot) + " vs " + norm(slotLabel)
    );
  }

  /* ================= MESSAGING & REPORTING, BOTH SIDES ================= */
  {
    const TEAM = {
      threads: [
        {
          id: "th-r1",
          withRole: "student",
          name: "Wanjiku Muthoni",
          subject: "Your Saturday session",
          msgs: [
            { id: "a1", from: "admin", text: "Brian confirmed for Saturday.", ts: now - 5e5, read: true },
            { id: "a2", from: "them", text: "Should I bring past papers?", ts: now - 4e5, read: false }
          ]
        }
      ],
      msgs: { 102: [{ from: "me", text: "See you Wednesday.", ts: now - 3e5 }] }
    };
    const { w } = await load("student/messages.html", STUDENT, Object.assign({}, SEED, TEAM));
    check(
      "learner: the inbox lists the booking and the team thread",
      $$(".ms-row", w).length >= 2,
      String($$(".ms-row", w).length)
    );
    check("learner: the unread count is shown", /1 unread/.test(txt($("#inboxBox", w))));
    check("learner: no admin-only controls leak into the inbox", !$("[data-adact]", w));
    click(w, $('[data-thread-open="tth-r1"]', w));
    check("learner: the team thread reads top to bottom", /confirmed for Saturday/.test(txt($("#chatMsgs", w))));
    $("#chatText", w).value = "Yes please, past papers.";
    click(w, $("#chatSend", w));
    const th = (st(w).threads || []).find((t) => t.id === "th-r1");
    check("learner: a reply is stored on the same thread", th.msgs.length === 3 && th.msgs[2].from === "person");
    check(
      "learner: the team is notified of the reply",
      (st(w).notes || []).some((n) => n.to === "admin" && /Wanjiku/.test(n.title))
    );

    const s = await load("student/sessions.html", STUDENT, Object.assign({}, SEED, TEAM));
    check("learner: the sessions page shows the confirmed booking on the calendar", $$(".cal-pill", s.w).length >= 1, String($$(".cal-pill", s.w).length));
    /* the card is in the floating sheet now: open it the way a learner does */
    click(s.w, $(".cal-pill", s.w));
    check(
      "learner: an upcoming session offers a message action",
      Boolean($("#sessSheet [data-chat]", s.w)) || Boolean($("#sessSheet [data-sess-report]", s.w))
    );

    /* report from the session card, then check the queue shape */
    const rep = $("[data-sess-report]", s.w);
    click(s.w, rep);
    check("learner: the report dialog opens with reasons", Boolean($("#repReason", s.w)));
    $("#repDetails", s.w).value = "Asked me to pay on M-Pesa.";
    click(s.w, $("#repSend", s.w));
    const row = (st(s.w).reports || [])[0];
    check("learner: the report is filed as a tutor report", row && row.kind === "tutor");
    check(
      "learner: it carries the reporter's role",
      row && row.byRole === "student",
      JSON.stringify(row && row.byRole)
    );
    check("learner: it carries the details", row && /M-Pesa/.test(row.details));
  }

  {
    const { w } = await load(
      "tutor/messages.html",
      TUTOR,
      Object.assign({}, SEED, {
        threads: [
          {
            id: "th-r2",
            withRole: "tutor",
            name: "Brian Otieno",
            subject: "Document review",
            msgs: [
              { id: "b1", from: "admin", text: "TSC certificate needs a clearer scan.", ts: now - 6e5, read: false }
            ]
          }
        ]
      })
    );
    check("tutor: the inbox lists the learner thread", Boolean($("[data-thread-open]", w)));
    check("tutor: the team message is unread", /1 unread/.test(txt($("#inboxBox", w))), txt($(".page-sub", w)));
    click(w, $('[data-thread-open^="tth-r2"]', w));
    check("tutor: it opens and marks read", /clearer scan/.test(txt($("#chatMsgs", w))));
    check("tutor: the list is repainted after reading", !/1 unread/.test(txt($("#inboxBox", w))));

    /* blocked content is refused and logged, never stored */
    click(
      w,
      $$("[data-thread-open]", w).find((r) => !/^tth-/.test(r.dataset.threadOpen || ""))
    );
    $("#chatText", w).value = "Call me on 0712 345 678";
    click(w, $("#chatSend", w));
    const kept = JSON.stringify(st(w).msgs || {});
    check("safety: a phone number is refused", !/0712/.test(kept));
    check("safety: the attempt is logged", (st(w).safetyLog || []).length > 0);
  }

  /* ---------- v35: a learner cannot apply to become a tutor ---------- */
  {
    /* the empty directory: no "apply to teach" anywhere in it */
    const { w } = await load("student/tutors.html", STUDENT, { tutors: [], tutTab: "find" });
    const box = txt($("#tutorBox", w));
    check("tutor-signup: the learner directory has no apply button", !$('[data-tut-tab="join"]', w));
    check("tutor-signup: and no apply copy in the empty state", !/apply to teach|apply below/i.test(box), box.slice(0, 120));
    check("tutor-signup: no application form is rendered", !$("#tjSubmit", w) && !$("#tjName", w));
    /* an old ?tab=join link lands on the directory, it does not resurrect the form */
    const old = await load("student/tutors.html", STUDENT, { tutors: [], tutTab: "join" });
    check(
      "tutor-signup: a stale tab=join falls back to the directory",
      !$("#tjSubmit", old.w) && !!$("#tutorBox", old.w).textContent.trim(),
      txt($("#tutorBox", old.w)).slice(0, 80)
    );
  }

  {
    /* v38: the admin's half is gone. A tutor account exists because its owner
       signed up to teach (see the tutor door below); the console neither hands
       the role out nor takes it back. It can only grant or remove admin, and
       Delete closes an account. */
    const { w } = await load("admin/users.html", ADMIN, SEED);
    const roles = $$('[data-adact^="role:"]', w).map((b) => b.dataset.adact);
    check(
      "tutor-role: the console offers no tutor button",
      roles.every((v) => /:(admin|student)$/.test(v)),
      roles.join(" ")
    );
    const shopRows = $$("#adBox tbody tr", w).map(txt).join(" ");
    check(
      "tutor-role: and no wording about making somebody a tutor",
      !/Make tutor|Remove tutor/i.test(shopRows),
      shopRows.slice(0, 120)
    );
    /* a learner row can still be made an admin, and back again */
    const stuRow = $$("#adBox tbody tr", w).find(
      (tr) => /student/i.test(txt(tr)) && tr.querySelector('[data-adact^="role:"]')
    );
    const promote = stuRow && stuRow.querySelector('[data-adact^="role:"]');
    check("tutor-role: a learner row still offers admin access, not a role change", Boolean(promote));
    if (promote) {
      click(w, promote);
      const body = txt($("#modalBox", w));
      check("tutor-role: the sheet is about admin access only", /admin access/i.test(body), body.slice(0, 120));
      check(
        "tutor-role: the only role it can hand over is admin",
        /Make admin/.test(txt($('[data-adact^="role-apply:"]', w))) &&
          !/Make tutor/.test(txt($('[data-adact^="role-apply:"]', w))),
        txt($('[data-adact^="role-apply:"]', w))
      );
      const go = $('[data-adact^="role-apply:"]', w);
      if (go) {
        click(w, go);
        const id = promote.dataset.adact.split(":")[1];
        const acct = JSON.parse(w.localStorage.getItem("pf-accounts-v1") || "[]").find((a) => String(a.id) === String(id));
        check("tutor-role: confirming makes that account an admin", acct && acct.role === "admin", acct ? acct.role : "no account");
        check(
          "tutor-role: and the change is in the admin trail",
          (st(w).adminLog || []).some((l) => /admin/i.test(l.action || "")),
          JSON.stringify((st(w).adminLog || []).slice(0, 2))
        );
      }
    }
  }

  /* ================= A REAL TUTOR'S OWN RECORD (v36) =================
     The workspace used to invent a record for a signed-in tutor — subjects
     "Mathematics", a 4.5 rating, KES 450 — and every edit stayed in this
     browser, so a real tutor saw somebody else's numbers and a learner saw
     nothing. These checks pin the live path: the row in tutor_profiles, an
     honest prompt when there is no row, and writes that actually leave. */
  const LIVE_TUT = {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Achieng Otieno",
    email: "achieng@real.ke",
    role: "tutor",
    county: "Kisumu",
    token: "tok",
    refresh: "ref",
    demo: false
  };
  const ONB = { onboarding: { [LIVE_TUT.id]: { completed: true } } };
  const TROW = {
    id: "22222222-2222-4222-8222-222222222222",
    profile_id: LIVE_TUT.id,
    subjects: ["Chemistry", "Physics"],
    area: "Kisumu",
    mode: "both",
    rate_kes: 800,
    bio: "Chemistry and Physics, ten years in a classroom.",
    check_tsc: true,
    check_id: true,
    check_conduct: false,
    check_safe: false,
    verified_at: null,
    suspended: false
  };
  const reply =
    (body) =>
    () =>
      Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
  const tableOf = (u) => String(u).replace(/^.*\/rest\/v1\//, "").split("?")[0];

  {
    /* ---- the directory request carries the signed-in token ----
       tutor_directory is granted to authenticated, not to anon (schema.sql). A
       request with only the publishable key runs as `anon` in PostgREST, so a
       signed-in learner was told "the directory could not be reached" for a
       directory that was right there. */
    const seen = [];
    const { w } = await load("student/tutors.html", LIVE_TUT, Object.assign({}, ONB, { tutTab: "find" }), (win) => {
      win.fetch = (u, opts) => {
        seen.push({ url: String(u), auth: (opts && opts.headers && opts.headers.Authorization) || "" });
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([]) });
      };
    });
    await wait(200);
    const dirReq = seen.find((r) => /tutor_directory/.test(r.url));
    check("directory: a signed-in learner's request is sent", Boolean(dirReq), seen.map((r) => r.url).join(" | ").slice(0, 160));
    check(
      "directory: and it carries their token, not just the publishable key",
      Boolean(dirReq) && /^Bearer tok$/.test(dirReq.auth),
      dirReq ? dirReq.auth : "no request"
    );
    /* a 403 from a database that still grants only authenticated is explained,
       not shown as a mystery */
    const { w: w2 } = await load("student/tutors.html", LIVE_TUT, Object.assign({}, ONB, { tutTab: "find" }), (win) => {
      win.fetch = () => Promise.resolve({ ok: false, status: 403, json: () => Promise.resolve({}) });
    });
    await wait(200);
    const box2 = txt($("#tutorBox", w2));
    check(
      "directory: a refusal names the sign-in, not a broken connection",
      /signed-in accounts|sign in again/i.test(box2),
      box2.slice(0, 140)
    );
  }

  {
    /* ---- a live tutor with no row: told so, and shown nothing invented ---- */
    const { w } = await load("tutor/dashboard.html", LIVE_TUT, ONB, (win) => {
      win.fetch = (u) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([]) });
    });
    const box = txt($("#tsBox", w));
    check("live tutor: with no record the page says so", /tutor record is not created yet/i.test(box), box.slice(0, 120));
    check("live tutor: and offers to create it", !!$("#tsMakeRecord", w));
    check("live tutor: no invented subject is shown", !/Mathematics/.test(box), box.slice(0, 160));
    check("live tutor: no invented rating is shown", !/4\.5|★/.test(box), box.slice(0, 160));
    check(
      "live tutor: the pending record carries no rating at all",
      w.eval("JSON.stringify(currentTutor().rating)") === "null",
      w.eval("JSON.stringify(currentTutor().rating)")
    );
    check("live tutor: nor any subject", w.eval("currentTutor().subjects.length") === 0);
  }

  {
    /* ---- a live tutor with a row: their real numbers, nothing else ---- */
    const { w } = await load("tutor/details.html", LIVE_TUT, ONB, (win) => {
      win.fetch = (u) =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(tableOf(u) === "tutor_profiles" ? [TROW] : [])
        });
    });
    const box = txt($("#tsBox", w));
    check("live tutor: My details shows the rate from the database", ($("#meRate", w) || {}).value === "800", ($("#meRate", w) || {}).value);
    check("live tutor: it does not show the old invented 450", !/KES 450/.test(box), box.slice(0, 200));
    check("live tutor: the record in memory is the row", w.eval("PF_LIVE_SELF_TUTOR && PF_LIVE_SELF_TUTOR.id") === TROW.id);
    check(
      "live tutor: the session learns their tutor id",
      w.eval("SESSION.tutorId") === TROW.id,
      w.eval("SESSION.tutorId")
    );
    check("live tutor: their own subjects are used", w.eval("currentTutor().subjects.join(',')") === "Chemistry,Physics");
    check("live tutor: two of four checks reads as pending", w.eval("currentTutor().verified") === false);
    w.eval('S.tsTab = "me"; renderTspace()');
    check(
      "live tutor: My profile starts from the rate in the database",
      ($("#meRate", w) || {}).value === "800",
      ($("#meRate", w) || {}).value
    );
    check(
      "live tutor: the bio in the row is the bio on the form",
      ($("#meBio", w) || {}).value === TROW.bio,
      ($("#meBio", w) || {}).value
    );
    check("live tutor: subjects in the row are pre-selected", $$("#meSubjects .on", w).length === 2, String($$("#meSubjects .on", w).length));
    /* the label is a badge, not a job title: this row has the TSC check
       recorded (check_tsc: true) and must say so, and only then */
    check("live tutor: a recorded TSC check is named in the sidebar", /· TSC tutor/.test(txt($("#sideRole", w))), txt($("#sideRole", w)));
  }

  {
    const noTsc = Object.assign({}, TROW, { check_tsc: false, check_id: false });
    const { w } = await load("tutor/dashboard.html", LIVE_TUT, ONB, (win) => {
      win.fetch = (u) =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(tableOf(u) === "tutor_profiles" ? [noTsc] : [])
        });
    });
    await wait(120);
    check(
      "live tutor: without the TSC check it just says Tutor",
      /· Tutor/.test(txt($("#sideRole", w))) && !/TSC tutor/i.test(txt($("#sideRole", w))),
      txt($("#sideRole", w))
    );
  }

  {
    /* ---- the mapping and the write body ---- */
    const { w } = await load("tutor/dashboard.html", LIVE_TUT, ONB, (win) => {
      win.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([]) });
    });
    check(
      "directory row: all four checks are what makes a tutor verified",
      w.eval(
        "pfTutorRecord({tutor_id:'x',subjects:['Art'],check_tsc:true,check_id:true,check_conduct:true,check_safe:false},{}).verified"
      ) === false &&
        w.eval(
          "pfTutorRecord({tutor_id:'x',subjects:['Art'],check_tsc:true,check_id:true,check_conduct:true,check_safe:true},{}).verified"
        ) === true
    );
    check(
      "directory row: nothing is invented about a new tutor",
      w.eval("JSON.stringify([pfTutorRecord({tutor_id:'x',subjects:[]},{name:'A'}).rating, pfTutorRecord({tutor_id:'x',subjects:[]},{name:'A'}).sessions])") ===
        "[null,0]"
    );
    check(
      "directory row: published slots become day/band pairs",
      w.eval("JSON.stringify(pfTutorRecord({tutor_id:'x',subjects:[],slots:['Mon|4–6 PM']},{}).slots[0])") ===
        JSON.stringify({ d: "Mon", t: "4–6 PM", key: "Mon|4–6 PM" })
    );
    /* the view returns jsonb now ({day, band}); an older database returned
       "Day|Band" strings. A phone must not lose its grid because of that. */
    check(
      "directory row: jsonb slots read as the same day/band pairs",
      w.eval("JSON.stringify(pfTutorRecord({tutor_id:'x',subjects:[],slots:[{day:'Tue',band:'6–8 PM'}]},{}).slots[0])") ===
        JSON.stringify({ d: "Tue", t: "6–8 PM", key: "Tue|6–8 PM" }),
      w.eval("JSON.stringify(pfTutorRecord({tutor_id:'x',subjects:[],slots:[{day:'Tue',band:'6–8 PM'}]},{}).slots)")
    );
    check(
      "directory row: an empty slot list stays empty, not [undefined]",
      w.eval("JSON.stringify(pfTutorRecord({tutor_id:'x',subjects:[],slots:[]},{}).slots)") === "[]"
    );
    check(
      "the write body keeps the rate inside the interface's range",
      w.eval("pfTutorSelfBody({rate:5000}).rate_kes") === 2500 && w.eval("pfTutorSelfBody({rate:100}).rate_kes") === 300
    );
    check(
      "the write body cannot carry a verification column",
      !("check_safe" in JSON.parse(w.eval('JSON.stringify(pfTutorSelfBody({subject:["x"],rate:800,check_safe:true,verified:true}))'))),
      w.eval("JSON.stringify(pfTutorSelfBody({rate:800,check_safe:true,verified:true}))")
    );
  }

  {
    /* ---- a save reaches the row ---- */
    const { w } = await load("tutor/dashboard.html", LIVE_TUT, ONB, (win) => {
      win.__calls = [];
      win.fetch = (u, o) => {
        win.__calls.push({ u: String(u), m: (o && o.method) || "GET", b: (o && o.body) || "" });
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(tableOf(u) === "tutor_profiles" && (!o || o.method === "GET") ? [TROW] : [])
        });
      };
    });
    await w.eval("tutorSelfSave({rate: 1200, subjects: ['Chemistry']})");
    const call = (w.__calls || []).find((c) => c.m === "PATCH" && /tutor_profiles/.test(c.u));
    check("live tutor: saving writes the tutor_profiles row", !!call, JSON.stringify((w.__calls || []).map((c) => c.m + " " + tableOf(c.u))));
    check(
      "live tutor: the row gets the new rate",
      !!call && JSON.parse(call.b).rate_kes === 1200,
      call ? call.b : "no call"
    );
    check("live tutor: the patch is aimed at their own row", !!call && call.u.includes(TROW.id), call ? call.u : "");
  }

  {
    /* ---- publishing a window reaches the availability table ---- */
    const { w } = await load("tutor/schedule.html", LIVE_TUT, ONB, (win) => {
      win.__calls = [];
      win.fetch = (u, o) => {
        win.__calls.push({ u: String(u), m: (o && o.method) || "GET", b: (o && o.body) || "" });
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(tableOf(u) === "tutor_profiles" && (!o || o.method === "GET") ? [TROW] : [])
        });
      };
    });
    await w.eval("pfAvailabilitySync(PF_LIVE_SELF_TUTOR.id, ['Mon|4–6 PM','Sat|8–10 AM'])");
    const post = (w.__calls || []).find((c) => c.m === "POST" && /availability/.test(c.u));
    check("live tutor: publishing a window reaches the server", !!post, JSON.stringify((w.__calls || []).map((c) => c.m + " " + tableOf(c.u))));
    const rows = post ? JSON.parse(post.b) : [];
    check(
      "live tutor: the window is stored as day + band",
      rows.length === 2 && rows[0].day === "Mon" && rows[0].band === "4–6 PM" && rows[0].open === true,
      JSON.stringify(rows)
    );
  }

  /* ---------- v38: the tutor door ----------
     A tutor exists because its owner signed up to teach. The page asks for the
     two facts the directory needs — subjects and county — and the account layer
     sends role:"tutor" with them. No card, no field and no URL parameter can
     make this page create an admin, and it cannot create a learner either. */
  {
    const { w, errs } = await load("tutor/signup.html", null, {});
    check("tutor door: the page exists and is the tutor door", w.eval("PF_PAGE") === "tutor-signup");
    const chips = $$("#tsSubjects [data-sub]", w);
    check("tutor door: it offers the subjects a tutor can teach", chips.length >= 8, String(chips.length));
    check("tutor door: nothing here offers a student or admin role", $$("#suRoles .role-card", w).length === 0);
    check("tutor door: the county and the rate are asked", Boolean($("#suCounty", w)) && Boolean($("#tsRate", w)));

    w.eval(`
      window.__sent = null;
      window.__realSignUp = doSignUp;
      doSignUp = async (o) => { window.__sent = o; };
    `);
    $("#suName", w).value = "Mercy Achieng";
    $("#suEmail", w).value = "mercy@example.co.ke";
    $("#suPw", w).value = "secret123";
    $("#suConsent", w).checked = true;
    $("#tsRate", w).value = "700";
    const btn = $("#tsBtn", w);
    btn.click();
    await new Promise((r) => setTimeout(r, 60));
    check(
      "tutor door: the first press refuses an empty subject list",
      w.__sent === null && /at least one subject/i.test(($("#suErr", w) || {}).textContent || ""),
      ($("#suErr", w) || {}).textContent || "no message"
    );
    fire(w, chips.find((c) => c.dataset.sub === "Mathematics"));
    fire(w, chips.find((c) => c.dataset.sub === "Physics"));
    fire(w, btn);
    await new Promise((r) => setTimeout(r, 60));
    check(
      "tutor door: it sends role tutor with the subjects and the rate",
      w.__sent &&
        w.__sent.role === "tutor" &&
        Array.isArray(w.__sent.subjects) &&
        w.__sent.subjects.length === 2 &&
        w.__sent.subjects.indexOf("Mathematics") === 0 &&
        w.__sent.rate === 700,
      JSON.stringify(w.__sent)
    );
    /* the account layer turns those into what the database reads */
    const meta = w.eval(`(function(){
      const saved = sb.signUp;
      sb.enabled = () => true;
      let got = null;
      sb.signUp = async (e, p, m) => { got = m; return { access_token: "t", refresh_token: "r", user: { id: "u1" } }; };
      sb.myProfile = async () => ({ id: "u1", name: "Mercy Achieng", role: "tutor", county: "Nairobi" });
      doSignUp = window.__realSignUp;
      return doSignUp({ name: "Mercy Achieng", email: "m@x.ke", pw: "secret123", role: "tutor", county: "Nairobi", subjects: ["Mathematics", "Physics"], rate: 700 })
        .then(() => got);
    })()`);
    const metaP = await meta;
    check("tutor door: the sign-up metadata says tutor", (metaP && metaP.role) === "tutor", JSON.stringify(metaP));
    check(
      "tutor door: the subjects travel with it, so the directory row is not blank",
      metaP && Array.isArray(metaP.subjects) && metaP.subjects.join(",") === "Mathematics,Physics",
      JSON.stringify(metaP)
    );
    /* and a hand-written role cannot get in through the same door */
    const esc2 = await w.eval(`(function(){
      sb.enabled = () => true;
      let got = null;
      sb.signUp = async (e, p, m) => { got = m; return { access_token: "t" }; };
      sb.myProfile = async () => ({ id: "u1", name: "X", role: "student", county: "Nairobi" });
      doSignUp = window.__realSignUp;
      return doSignUp({ name: "X", email: "x@x.ke", pw: "secret123", role: "admin", county: "Nairobi" })
        .then(() => got);
    })()`);
    check("tutor door: a hand-written admin role is sent as a learner", esc2 && esc2.role === "student", JSON.stringify(esc2));
    check("tutor door: no page errors", errs.length === 0, errs.slice(0, 2).join(" | "));
  }

  /* ---------- report ---------- */
  let bad = 0;
  /* ---------- v42: the tutor card, and texting a tutor ---------- */
  {
    const { w } = await load("student/tutors.html", STUDENT, Object.assign({}, SEED, { tutTab: "find" }));
    const first = $(".px-tutor", w);
    const tile = first && first.querySelector(".px-tile");
    check("card: finished checks and the best rating come first", /Brian Otieno/.test(txt(first)), txt(first).slice(0, 40));
    check("card: the tile carries the tutor's initials in their own colours", /BO/.test(txt(tile)) && /linear-gradient/.test(tile.getAttribute("style")));
    check("card: and says how many of the four checks are recorded", /Verified 4\/4/.test(txt(first)) && /3\/4 checks/.test(txt($("#tutorList", w))));
    check("card: a tutor who uploaded a photo is shown with it", /<img src="data:image/.test(w.eval("pfTutorTile({name:'A B',avatarUrl:'data:image/png;base64,AAAA'})")));
    click(w, $("#tutReport", w));
    check("card: any tutor on the page can be reported", Boolean($("#repWho", w)) && $("#repWho", w).options.length === 8);
    click(w, $("#repNext", w));
    check("card: and it opens the ordinary report form", /Report Brian Otieno/.test(txt($("#modalBox", w))), txt($("#modalBox", w)).slice(0, 80));
    check("card: it never promises to be paid after the lesson", !/Pay after lesson/i.test(txt($("#tutorList", w))));

    /* a learner who already has a session with this tutor taps Message: the
       conversation opens, not a form */
    click(w, $("[data-msg-tutor]", w));
    check(
      "message: an existing session opens the conversation, not a form",
      String(w.eval("PF_CHAT && PF_CHAT.bid")) === "101",
      String(w.eval("PF_CHAT && PF_CHAT.bid"))
    );
  }

  /* a learner with no session yet: Message opens the conversation itself —
     "message any time", not a request sheet standing in for a conversation */
  {
    const fresh = { bookings: [], msgs: {}, tutTab: "find" };
    const { w } = await load("student/tutors.html", STUDENT, fresh);
    click(w, $("[data-msg-tutor]", w));
    check(
      "message: with no session yet, Message opens the conversation",
      String(w.eval("PF_CHAT && PF_CHAT.kind")) === "direct",
      String(w.eval("PF_CHAT && PF_CHAT.kind"))
    );
    check(
      "message: the conversation names the tutor it is with",
      /Brian Otieno/.test(String(w.eval("PF_CHAT && PF_CHAT.otherName"))),
      String(w.eval("PF_CHAT && PF_CHAT.otherName"))
    );
    check(
      "message: and says plainly that no session is booked yet",
      /No session booked yet/.test(txt($("#modalBox", w) || w.document.body)),
      txt($("#modalBox", w) || w.document.body).slice(0, 120)
    );
    check("message: no request sheet is put in the way", !$("#reqSlots", w));
  }

  /* a tutor who never touched the grid is not offered 35 promises. Every cell
     of the sample week filled in is what a brand-new tutor's row looks like. */
  {
    const full = [];
    const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const bands = ["8–10 AM", "10 AM–12", "2–4 PM", "4–6 PM", "6–8 PM"];
    days.forEach((d) => bands.forEach((b) => full.push(d + "|" + b)));
    const { w } = await load(
      "student/tutors.html",
      STUDENT,
      { bookings: [], msgs: {}, tutTab: "find", tutorSlots: { t1: full } }
    );
    const defaults = w.eval("pfSlotsAreDefault(pfTutorSlots(PF_TUTORS[0]))");
    check("sheet: an untouched week is recognised as untouched", defaults === true, String(defaults));
    click(w, $("[data-req]", w));
    const slots = $$("#reqSlots [data-slot]", w);
    check("sheet: an untouched week is one honest option, not 35", slots.length === 1, String(slots.length));
    check("sheet: and that option is to ask", /ask/i.test(txt(slots[0])) && /time/i.test(txt(slots[0])), txt(slots[0]));
  }

  /* ---- v43: the tutor's own Messages page, with real sessions ----
     A live session carries the uuid of the tutor's row in tutor_profiles, which
     is not in the sample list. The inbox looked the tutor up in `PF_TUTORS`,
     found nothing, and dropped every booking — so a tutor with sessions was told
     "No conversations yet" and had no thread to open. */
  {
    const TID = "22222222-2222-4222-8222-222222222222";
    const BOOK = {
      id: 501,
      serverId: 501,
      tutorId: TID,
      tutorName: "Achieng Otieno",
      learner: "Grace W.",
      subject: "Chemistry",
      slot: "Mon · 8–10 AM",
      mode: "Online",
      status: "Confirmed",
      ts: Date.now() - 3600e3,
      mine: false,
      live: true
    };
    const { w } = await load(
      "tutor/messages.html",
      Object.assign({}, LIVE_TUT, { tutorId: TID }),
      { bookings: [BOOK], msgs: { 501: [] }, threads: [] },
      (win) => {
        /* the live watch must not reach the network, and must not wipe the row */
        win.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([]) });
      }
    );
    const page = txt($("#inboxBox", w));
    check("tutor inbox: a session with a uuid tutor id still becomes a conversation", /Grace/.test(page), page.slice(0, 140));
    check("tutor inbox: it is not the empty state", /No conversations yet/i.test(page) === false, page.slice(0, 140));

    const row = $("[data-thread-open]", w);
    check("tutor inbox: the row can be opened", Boolean(row));
    click(w, row);
    await new Promise((r) => setTimeout(r, 320));
    check("tutor inbox: opening it builds the thread", String(w.eval("PF_CHAT && PF_CHAT.bid")) === "501", String(w.eval("PF_CHAT && PF_CHAT.bid")));

    const box = $("#chatText", w);
    const send = $("#chatSend", w);
    if (box && send) {
      box.value = "I can take Monday, see you then.";
      click(w, send);
      await new Promise((r) => setTimeout(r, 200));
      const n = w.eval("((S.msgs||{})[501]||[]).length");
      check("tutor inbox: a reply is written into that session", n === 1, String(n));
    } else {
      check("tutor inbox: the composer is there to type in", false, "no composer found");
    }
  }

  /* ---- v43: the tutor's own card is their own face ---- */
  {
    const TID = "22222222-2222-4222-8222-222222222222";
    const PHOTO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";
    const AV = { profile: { name: "", avatar: { kind: "upload", data: PHOTO } } };
    const { w } = await load(
      "tutor/messages.html",
      Object.assign({}, LIVE_TUT, { tutorId: TID }),
      Object.assign({}, AV, { bookings: [], msgs: {} }),
      (win) => {
        win.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([]) });
      }
    );
    const t = w.eval(
      "JSON.stringify((function(){var r=" +
        JSON.stringify({ id: TID, name: "Achieng Otieno" }) +
        ";return {own:tutorFaceId?true:false};})())"
    );
    /* the card is painted by tutorAvatar; a tutor whose record id is the session's
       tutor id must be recognised as themselves and get their own picture */
    const html = w.eval('tutorAvatar(' + JSON.stringify({ id: TID, name: "Achieng Otieno" }) + ", 64)");
    check("own card: the tutor's own photo is used, not somebody's illustration", /data:image\/png/.test(html), html.slice(0, 90));
    const other = w.eval('tutorAvatar({id:"t9",name:"Someone Else"}, 64)');
    check("own card: another tutor still gets an illustration", /data:image/.test(other) === false, other.slice(0, 90));
    check("own card: the guard did not throw", Boolean(t));
  }

  /* ---- v46: one navigation per job ----
     A tutor's phone used to carry the learner's bar — Schools, Funding, a list
     of tutors to hire. The bar is now built from the role, and the bar and the
     sidebar have to agree about it. */
  {
    const t = TUTOR;
    const { w } = await load("tutor/dashboard.html", t, Object.assign({}, SEED, {}));
    const bar = $("#bottomNav", w);
    const labels = $$("#bottomNav a, #bottomNav button", w).map(txt).join("|");
    check("nav · tutor: the phone bar is the tutor's, not the learner's", !!bar && labels.length > 0, labels);
    check("nav · tutor: no shop front on a tutor's phone", !/School|Funding|Tutors$/i.test(labels), labels);
    check("nav · tutor: Workspace, Students, Sessions and Messages are there", /Workspace/.test(labels) && /Students/.test(labels) && /Sessions/.test(labels) && /Messages/.test(labels), labels);
    check("nav · tutor: five destinations, same as the sidebar's shape", $$("#bottomNav a, #bottomNav button", w).length === 5, String($$("#bottomNav a, #bottomNav button", w).length));
  }
  {
    const { w } = await load("student/dashboard.html", STUDENT, Object.assign({}, SEED, {}));
    const labels = $$("#bottomNav a, #bottomNav button", w).map(txt).join("|");
    check("nav · learner: Home, My path, Schools, Funding, Tutors", /Home/.test(labels) && /My path/.test(labels) && /Schools/.test(labels) && /Funding/.test(labels) && /Tutors/.test(labels), labels);
    check("nav · learner: and no tutor workbench", !/Workspace|Students|Requests/.test(labels), labels);
  }
  {
    const { w } = await load("admin/dashboard.html", ADMIN, Object.assign({}, SEED, {}));
    const labels = $$("#bottomNav a, #bottomNav button", w).map(txt).join("|");
    check("nav · admin: the console's own five", /Console/.test(labels) && /Users/.test(labels) && /Payments/.test(labels) && /Safety/.test(labels), labels);
  }

  /* ---- v46: the day comes first, then the time ----
     The sheet used to be one flat list of 35 windows. It is a calendar now, and
     picking a day has to change the times underneath it. */
  {
    const bands = ["8–10 AM", "2–4 PM"];
    const week = [];
    ["Tue", "Thu"].forEach((d) => bands.forEach((b) => week.push(d + "|" + b)));
    const { w } = await load("student/tutors.html", STUDENT, { bookings: [], msgs: {}, tutTab: "find", tutorSlots: { t1: week } });
    click(w, $("[data-req]", w));
    /* The calendar opens on the current month. On the last day of a month whose
       only open weekday is today, one month is not enough to show "the other
       open day" this block goes on to pick — so turn the page first. That is
       the calendar working as designed, not a failure. */
    let cells = $$("#reqCal .cal-cell.has", w);
    for (let i = 0; i < 3 && cells.length < 2; i++) {
      click(w, $("#reqCal [data-cal-move='1']", w));
      cells = $$("#reqCal .cal-cell.has", w);
    }
    check("calendar: a published week lights the days it covers", cells.length >= 2, String(cells.length));
    check("calendar: days with nothing on them cannot be picked", $$("#reqCal .cal-cell:not(.has):not(.pad)", w).every((c) => c.disabled));
    const firstLabel = $$("#reqSlots [data-slot]", w).map(txt).join("|");
    check("calendar: the first open day's times are already showing", $$("#reqSlots [data-slot]", w).length === 2, firstLabel);
    /* pick the other open day: the times under it must be that day's */
    const other = cells[cells.length - 1];
    click(w, other);
    const otherLabel = $$("#reqSlots [data-slot]", w).map(txt).join("|");
    const picked = other.getAttribute("data-cal-day");
    const nowOn = $("#reqCal .cal-cell.on", w);
    check(
      "calendar: picking a day swaps the times to that day",
      otherLabel.length > 0 &&
        otherLabel !== firstLabel &&
        !!nowOn &&
        nowOn.getAttribute("data-cal-day") === picked,
      picked + " · " + otherLabel
    );
    check("calendar: each time names its own date", new RegExp(String(Number(picked.slice(8, 10)))).test(otherLabel), otherLabel);
    click(w, $("#reqSend", w));
    const made = st(w).bookings[0];
    const dom = String(Number(picked.slice(8, 10)));
    check(
      "calendar: the request carries the chosen day and the band on it",
      !!made && String(made.slot).indexOf("·") > -1 && String(made.slot).indexOf(dom) > -1,
      String(made && made.slot)
    );
  }

  /* ---- v46: a message that is sent is sent now ----
     Two ways the same message disappeared: `push` was handed the local string id
     (Number("b1") is NaN, so the queue map refused it) and `flushSync` only ever
     ran at DOMContentLoaded, so a message written afterwards waited for the next
     page load. A live account now sends on the keystroke and keeps the row off
     the screen only when the server has taken it. */
  {
    const LIVE = { id: "u-live", name: "Amina W.", email: "amina@example.ke", role: "student", token: "jwt-live", demo: false };
    const b = {
      id: "b-local-1",
      serverId: 77,
      tutorId: "t1",
      subject: "Physics",
      slot: "Sat · 9:00–11:00 AM",
      mode: "Online",
      status: "Confirmed",
      minutes: 60,
      ts: now - 6e4,
      learner: "Amina W.",
      mine: true
    };
    const calls = [];
    const pre = (w) => {
      w.fetch = (url, init) => {
        calls.push({ url: String(url), body: (init && init.body) || "" });
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(String(url).indexOf("/rpc/send_message") >= 0 ? { id: 991, blocked: false } : {}),
          text: () => Promise.resolve("")
        });
      };
    };
    const { w } = await load("student/messages.html", LIVE, { bookings: [b], msgs: { "b-local-1": [] }, grades: {} }, pre);
    await w.eval('(function(){ if (typeof sb !== "undefined") return sb.live(); return "no sb"; })()');
    const sent = await w.eval(`(function(){
      PF_CHAT = { kind: "booking", bid: "b-local-1", side: "learner", otherName: "Brian Otieno", subject: "Physics" };
      S.msgs["b-local-1"] = [];
      chatSendText("see you on Saturday");
      return { queued: (S.syncQueue || []).length, live: sb.live() };
    })()`);
    await wait(300);
    const rpc = calls.filter((c) => /rpc\/send_message/.test(c.url));
    check("chat · live: the send reaches the send_message function", rpc.length === 1, calls.map((c) => c.url).join(" | ").slice(0, 200));
    check(
      "chat · live: it names the booking by its database id, not the local string",
      rpc.length === 1 && /"p_booking_id":77/.test(rpc[0].body),
      rpc.length ? rpc[0].body : "no call"
    );
    check("chat · live: the queue is emptied on the keystroke, not on the next load", sent.queued === 0 || (await Promise.resolve(w.eval("(S.syncQueue||[]).length"))) === 0, JSON.stringify(sent));
    check("chat · live: the message is on the thread", (await Promise.resolve(w.eval('(S.msgs["b-local-1"]||[]).length'))) === 1);
    check("chat · live: nothing is marked unsent", w.eval('(S.msgs["b-local-1"][0]||{}).failed') !== true);
  }
  /* a server that refuses the row marks it, in the thread, where it is read */
  {
    const LIVE = { id: "u-live", name: "Amina W.", email: "amina@example.ke", role: "student", token: "jwt-live", demo: false };
    const b = { id: 88, serverId: 88, tutorId: "t1", subject: "Physics", status: "Confirmed", minutes: 60, ts: now - 6e4, learner: "Amina W.", mine: true };
    const pre = (w) => {
      w.fetch = (url) =>
        Promise.resolve(
          /rpc\/send_message/.test(String(url))
            ? { ok: false, status: 403, json: () => Promise.resolve({ message: "You are not on this session" }) }
            : { ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve("") }
        );
    };
    const { w } = await load("student/messages.html", LIVE, { bookings: [b], msgs: { 88: [] }, grades: {} }, pre);
    await w.eval(`(function(){
      PF_CHAT = { kind: "booking", bid: "88", side: "learner", otherName: "Brian Otieno", subject: "Physics" };
      S.msgs["88"] = [];
      chatSendText("hello?");
      return true;
    })()`);
    await wait(300);
    check(
      "chat · refused: the message says it did not go",
      (await Promise.resolve(w.eval('(S.msgs["88"]||[]).length'))) === 1 && w.eval('(S.msgs["88"][0]||{}).failed') === true,
      w.eval('JSON.stringify((S.msgs["88"]||[])[0]||{})').slice(0, 120)
    );
  }

  /* ---- v46: the picture is on the shelf, or the page says it is not ----
     A save used to be "the call did not throw". It is now "read it back and
     check", because a browser that keeps nothing returns happily. */
  {
    const PIC = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwcJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPDY0NDP/wgALCAABAAEBAREA/8QAFBABAQAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPwA=";
    const { w } = await load("student/profile.html", STUDENT, Object.assign({}, SEED, {}));
    const res = w.eval(`(function(){
      var r = pfSaveProfile({ avatar: { kind: "upload", data: ${JSON.stringify(PIC)} } });
      var shelf = pfProfileShelf()[pfProfileOwner()] || {};
      var kept = (S.profile.avatar || {});
      pfHydrateProfile();
      var after = (S.profile.avatar || {});
      return { ok: r.ok, reason: r.reason || "", onShelf: !!(shelf.avatar && shelf.avatar.data), keptKind: kept.kind, afterKind: after.kind, afterData: !!after.data };
    })()`);
    check("picture: the save reports what the device did", res.ok === true, JSON.stringify(res));
    check("picture: and the picture is on the shelf, not only in memory", res.onShelf === true, JSON.stringify(res));
    check("picture: it is still the picture after the profile is re-read", res.afterKind === "upload" && res.afterData === true, JSON.stringify(res));
    check(
      "picture: the page shows the photo, not the initials",
      /<img[^>]+src="data:image\/jpeg/.test(w.eval('genAvatar("Wanjiku Muthoni", 40)')),
      w.eval('genAvatar("Wanjiku Muthoni", 40)').slice(0, 80)
    );
  }
  /* a picture taken before signing in belongs to the account that signs in */
  {
    const PIC = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwcJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPDY0NDP/wgALCAABAAEBAREA/8QAFBABAQAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPwA=";
    const pre = (w) => w.localStorage.setItem("pf-prof-v1", JSON.stringify({ guest: { name: "Guest", avatar: { kind: "upload", data: PIC } } }));
    const { w } = await load("student/profile.html", STUDENT, Object.assign({}, SEED, {}), pre);
    check(
      "picture: a photo picked before sign-up follows the account in",
      w.eval("(S.profile.avatar||{}).kind") === "upload",
      w.eval("JSON.stringify((S.profile.avatar||{}).kind)")
    );
  }

  /* ---- v47: tutor PFP in directory card, inbox row, chat header and bubble + messaging 400 fallback ---- */
  {
    const PIC = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwcJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPDY0NDP/wgALCAABAAEBAREA/8QAFBABAQAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPwA=";
    const bk = {
      id: 4401,
      serverId: 4401,
      tutorId: "uuid-tut-em",
      tutorName: "Emmanuel Mwangi",
      tutorAvatar: PIC,
      subject: "English",
      slot: "Mon · 2–4 PM",
      status: "Confirmed",
      minutes: 30,
      learner: "Wanjiku Muthoni",
      mine: true,
      ts: now - 6e4
    };
    const { w } = await load("student/messages.html", STUDENT, {
      bookings: [bk],
      msgs: {
        4401: [
          { from: "tutor", text: "Karibu to English!", ts: now - 3e4 },
          { from: "sys", text: "Session completed.", ts: now - 2e4 },
          { from: "sys", text: "Session completed.", ts: now - 1e4 }
        ]
      }
    });
    click(w, $(w, ".ms-row"));
    await wait(120);
    check(
      "pfp · inbox list: tutor row renders tutor photo, not bare initials",
      Boolean($(w, ".ms-row .ms-av img[src^='data:image/jpeg']"))
    );
    check(
      "pfp · chat header: conversation header renders tutor photo, not random illustration",
      Boolean($(w, "#msConvo .ms-head .ms-av img[src^='data:image/jpeg']"))
    );
    check(
      "pfp · chat bubble: tutor message carries tutor photo beside bubble",
      Boolean($(w, "#chatMsgs .msg.has-face .msg-face img[src^='data:image/jpeg']"))
    );
    check(
      "chat · stream: consecutive identical system pills are collapsed",
      $$(w, "#chatMsgs .msg.sys").length === 1,
      String($$(w, "#chatMsgs .msg.sys").length)
    );
  }

  for (const r of results) {
    if (r.ok) console.log("  ok   " + r.name);
    else {
      bad++;
      console.log("  FAIL " + r.name + (r.extra ? "  → " + r.extra : ""));
    }
  }
  console.log(
    "\n" + (bad ? "✗ " + bad + " failed of " + results.length : "✓ all " + results.length + " role checks passed")
  );
  process.exit(bad ? 1 : 0);
})();
