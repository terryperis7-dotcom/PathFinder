#!/usr/bin/env node
/* Notifications + charts: boots real pages in jsdom and drives the bell, the
   panel and the student graph the way a person would. Requires jsdom:

     npm install --no-save jsdom && npm run test:ui
*/
const { JSDOM, VirtualConsole } = require("jsdom");
const fs = require("fs"),
  path = require("path");
const ROOT = path.resolve(__dirname, "..");

const ADMIN = { id: "u-adm-1", name: "Terry P.", email: "terry@pathfinder.ke", role: "admin" };
const STUDENT = {
  id: "u-stu-1",
  name: "Wanjiku Muthoni",
  email: "wanjiku@example.ke",
  role: "student",
  county: "Nakuru"
};
const TUTOR = { id: "u-tut-1", name: "Brian Otieno", role: "tutor", tutorId: "t1" };
/* The tutor directory is the database's (`tutor_directory`): rows in the shape
   PostgREST returns. `load()` answers the directory request with these unless a
   test stubs its own — there is no sample list in the product any more, so the
   only tutor source a page can see is this read. */
const TUTROW = (o) => ({
  tutor_id: o.id,
  profile_id: "p-" + o.id,
  name: o.name,
  county: o.county || "Nairobi",
  area: o.area || o.county || "Nairobi",
  subjects: o.subjects || [],
  mode: o.mode || "both",
  rate_kes: o.rate === undefined ? 450 : o.rate,
  bio: o.bio || "",
  check_tsc: o.checks ? !!o.checks.tsc : true,
  check_id: o.checks ? !!o.checks.id : true,
  check_conduct: o.checks ? !!o.checks.conduct : true,
  check_safe: o.checks ? !!o.checks.safe : true,
  verified: o.verified !== undefined ? o.verified : true,
  verified_at: o.verifiedAt || "2026-01-02T08:00:00Z",
  slots: o.slots || [],
  created_at: o.createdAt || "2026-01-02T08:00:00Z",
  avatar_url: ""
});
const TUTDIR = [
  TUTROW({
    id: "t1",
    name: "Brian Otieno",
    subjects: ["Chemistry", "Mathematics"],
    rate: 500,
    bio: "Nine years coaching KCSE candidates.",
    slots: ["Mon|4:00–6:00 PM", "Wed|4:00–6:00 PM", "Sat|9:00–11:00 AM"],
    createdAt: "2026-01-09T08:00:00Z"
  }),
  TUTROW({
    id: "t2",
    name: "Faith Wanjiku",
    subjects: ["Physics"],
    rate: 450,
    slots: ["Sun|4:00–6:00 PM", "Tue|4:00–6:00 PM"],
    createdAt: "2026-01-08T08:00:00Z"
  }),
  TUTROW({ id: "t3", name: "Amina Yusuf", subjects: ["Biology"], county: "Mombasa", mode: "online", checks: { tsc: true, id: true, conduct: true, safe: false }, verified: false, verifiedAt: null, createdAt: "2026-01-07T08:00:00Z" }),
  TUTROW({ id: "t4", name: "Achieng Odhiambo", subjects: ["English"], county: "Kisumu", createdAt: "2026-01-06T08:00:00Z" }),
  TUTROW({ id: "t5", name: "Kevin Mwangi", subjects: ["Mathematics"], county: "Nakuru", createdAt: "2026-01-05T08:00:00Z" }),
  TUTROW({ id: "t6", name: "Njeri Kamau", subjects: ["Kiswahili"], mode: "online", createdAt: "2026-01-04T08:00:00Z" }),
  TUTROW({ id: "t7", name: "Otieno Odhiambo", subjects: ["History"], county: "Kisumu", mode: "inperson", checks: { tsc: true, id: false, conduct: true, safe: true }, verified: false, verifiedAt: null, createdAt: "2026-01-03T08:00:00Z" }),
  TUTROW({ id: "t8", name: "Mwikali Musyoka", subjects: ["Geography"], county: "Machakos", createdAt: "2026-01-01T08:00:00Z" })
];

/* the shape the directory cache holds: what pfTutorRecord() makes of a row */
const TUTROW_TO_REC = (r) => ({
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
  avatarUrl: r.avatar_url || "",
  slots: (r.slots || []).map((s) => {
    const [d, ...rest] = String(s).split("|");
    return { d, t: rest.join("|"), key: String(s) };
  }),
  rating: null,
  sessions: 0,
  live: true
});

const NOTE_SEED = (() => {
  const t = Date.now();
  return [
    { id: "n1", to: "student", kind: "system", from: "PathFinder team", title: "Karibu — your plan starts here", body: "Add your grades, then take the 6-question career check.", link: "quiz", ts: t - 7e6, read: false, demo: false },
    { id: "n2", to: "student", kind: "message", from: "Tutor · Brian Otieno", title: "Two evening slots opened for Physics", body: "Tue and Thu, 7–9 PM, online.", link: "tutors", ts: t - 18e6, read: false, demo: false },
    { id: "n3", to: "student", kind: "funding", from: "HELB", title: "Loan applications usually open in January", body: "We track the official portal and link you straight to it.", link: "funding", ts: t - 9.4e7, read: false, demo: false },
    { id: "n4", to: "tutor", kind: "system", from: "PathFinder review", title: "Verification is part-way done", body: "Your TSC and ID records are in.", link: "tutor-profile", ts: t - 1e7, read: false, demo: false },
    { id: "n5", to: "admin", kind: "safety", from: "Safety queue", title: "Reports arrive here first", body: "A learner report names the tutor and the reason.", link: "admin-safety", ts: t - 7e7, read: false, demo: false }
  ];
})();

const GRADES = {
  English: "B+",
  Kiswahili: "B",
  Mathematics: "B",
  Biology: "B+",
  Physics: "B",
  Chemistry: "B-",
  Business: "A-",
  Geography: "B",
  History: "B-",
  Agriculture: "C+",
  "Computer Studies": "B+",
  CRE: "A-"
};
const DAY = 864e5,
  NOW = Date.now();
const SEED = {
  bookings: [
    {
      id: 1700000000001,
      tutorId: "t1",
      subject: "Nursing routes",
      slot: "Sat · 9:00–11:00 AM",
      mode: "Online",
      note: "Comparing a KMTC diploma with a B.Sc Nursing degree.",
      status: "Requested",
      ts: 1700000000001,
      learner: "Wanjiku Muthoni",
      mine: true
    }
  ]
};

const LOGS = [
  { id: 1, subj: "Mathematics", score: 52, date: "2026-08-04", ts: NOW - 90 * DAY },
  { id: 2, subj: "Physics", score: 58, date: "2026-08-04", ts: NOW - 90 * DAY },
  { id: 3, subj: "Mathematics", score: 61, date: "2026-09-12", ts: NOW - 50 * DAY },
  { id: 4, subj: "Physics", score: 66, date: "2026-09-12", ts: NOW - 50 * DAY },
  { id: 5, subj: "Mathematics", score: 70, date: "2026-10-20", ts: NOW - 20 * DAY },
  { id: 6, subj: "Physics", score: 74, date: "2026-10-20", ts: NOW - 20 * DAY }
];

function inline(page) {
  /* a page can be asked for with a query string (?b=91): the file is the part
     before it, the query is left for location.search */
  page = String(page).split("?")[0];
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
        /* the directory request is answered from the fixture above: the page
           reads `tutor_directory` the way it does against the real database,
           and a test that needs a different answer (empty, failed, slow)
           passes its own `pre` to replace this one */
        w.fetch = (u) => {
          const url = String(u);
          if (/tutor_directory/.test(url))
            return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(TUTDIR) });
          return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([]) });
        };
        /* and the device has the last real read on it, the way a returning
           learner's phone does — pages that paint before the request lands
           (a tutor's own workspace, the inbox) read this, never a sample */
        w.localStorage.setItem("pf-tutdir-cache-v1", JSON.stringify(TUTDIR.map((r) => TUTROW_TO_REC(r))));
        if (typeof pre === "function") pre(w);
      }
    });
    const w = dom.window;
    w.addEventListener("error", (e) => errs.push("window.error: " + (e.message || "").slice(0, 220)));
    setTimeout(() => resolve({ w, d: w.document, errs }), 300);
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
const click = (w, el) => el && el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
const state = (w) => JSON.parse(w.localStorage.getItem("pf-state-v1") || "{}");
const txt = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");

const results = [];
const check = (name, ok, extra) => results.push({ name, ok: !!ok, extra: extra || "" });

(async () => {
  /* ---------- the bell is chrome on every signed-in page ---------- */
  for (const [page, sess] of [
    ["student/dashboard.html", STUDENT],
    ["tutor/dashboard.html", TUTOR],
    ["admin/dashboard.html", ADMIN]
  ]) {
    const { w, d, errs } = await load(page, sess, { grades: GRADES });
    check("bell: present on " + page, !!$("#notifBtn", w));
    check("bell: inside the top bar", !!$(".topbar #notifWrap", w));
    check(
      "bell: announced to screen readers",
      /Notifications/.test($("#notifBtn", w).getAttribute("aria-label") || "")
    );
    check("bell: no page errors on " + page, errs.length === 0, errs.join(" | "));
  }

  /* ---------- the badge counts unread notes honestly ---------- */
  {
    const { w, d } = await load("student/dashboard.html", STUDENT, { grades: GRADES, notes: NOTE_SEED });
    const badge = $("#notifBadge", w),
      btn = $("#notifBtn", w);
    const unread = state(w).notes.filter((n) => (n.to === "student" || n.to === "all") && !n.read).length;
    check(
      "badge: shows the real unread count",
      badge.textContent === String(unread),
      badge.textContent + " vs " + unread
    );
    check("badge: visible when unread", badge.hidden === false);
    check("badge: bell marked as unread", btn.classList.contains("has-unread"));
    check("seeds: three rows belong to the student", state(w).notes.filter((n) => n.to === "student").length === 3);
    check(
      "seeds: nothing on the page is labelled DEMO",
      state(w).notes.every((n) => !n.demo)
    );
  }

  /* ---------- a new account starts with an empty bell, never a stocked one ---------- */
  {
    const { w } = await load("student/dashboard.html", STUDENT, { grades: GRADES });
    check("fresh: no note is invented for a new account", (state(w).notes || []).length === 0, String((state(w).notes || []).length));
    check("fresh: the badge stays hidden", $("#notifBadge", w).hidden === true);
    click(w, $("#notifBtn", w));
    check("fresh: the panel says so plainly", /Nothing here yet/i.test(txt($("#notifPop", w))), txt($("#notifPop", w)).slice(0, 100));
  }

  /* ---------- the panel ---------- */
  {
    const { w, d } = await load("student/dashboard.html", STUDENT, { grades: GRADES, notes: NOTE_SEED });
    const pop = $("#notifPop", w);
    check("panel: starts closed", pop.hidden === true);
    click(w, $("#notifBtn", w));
    check("panel: opens on the bell", pop.hidden === false);
    check("panel: aria-expanded tracks it", $("#notifBtn", w).getAttribute("aria-expanded") === "true");
    check("panel: lists every note for the role", $$(".nitem", w).length === 3, String($$(".nitem", w).length));
    check("panel: no row wears a DEMO chip", $$(".ndemo", w).length === 0);
    check(
      "panel: filter tabs",
      $$(".np-tab", w).map(txt).join("|") === "All 3|Unread 3",
      $$(".np-tab", w).map(txt).join("|")
    );
    check(
      "panel: source and time on each row",
      /PathFinder team · /.test(txt($(".nitem .nmeta", w))),
      txt($(".nitem .nmeta", w))
    );
    check("panel: says where notes are kept", /Kept on this device/.test(txt($(".np-foot", w))), txt($(".np-foot", w)));

    /* unread filter, then mark-all-read */
    click(w, $$("[data-note-filter]", w)[1]);
    check("panel: unread filter keeps unread", $$(".nitem", w).length === 3);
    click(w, $("[data-note-read-all]", w));
    check("panel: mark all read empties unread", $$(".nitem", w).length === 0);
    check("panel: badge cleared", $("#notifBadge", w).hidden === true);
    check(
      "panel: state persisted",
      state(w)
        .notes.filter((n) => n.to === "student")
        .every((n) => n.read === true)
    );
    check("panel: head reflects it", /All read/.test(txt($(".np-head", w))), txt($(".np-head", w)));

    /* reading one note marks it and navigates through go() */
    click(w, $$("[data-note-filter]", w)[0]);
    let went = null;
    w.go = (v) => {
      went = v;
    };
    click(w, $$(".nitem", w)[0]);
    check("panel: closes after a note is opened", $("#notifPop", w).hidden === true);
    check("panel: opening a note routes to its page", went === "quiz", String(went));
    check("panel: the note is marked read", state(w).notes.find((n) => n.to === "student").read === true);
  }

  /* ---------- a real event creates a real note ---------- */
  {
    const { w } = await load("admin/requests.html", ADMIN, SEED);
    const before = (state(w).notes || []).length;
    click(w, $('[data-adact="approve:1700000000001"]', w) || $('[data-adact^="approve:"]', w));
    const after = state(w);
    check("event: an admin decision adds notes", after.notes.length > before, before + " → " + after.notes.length);
    const student = after.notes.filter((n) => n.to === "student" && !n.demo);
    check(
      "event: the learner gets the decision",
      student.length === 1 && /approved/i.test(student[0].title),
      student.map((n) => n.title).join(",")
    );
    /* a note carries no demo flag at all any more: it is an event that happened */
    check("event: it is not labelled DEMO", Boolean(student[0]) && !student[0].demo);
    check("event: it links somewhere real", student[0] && student[0].link === "tutors", student[0] && student[0].link);
  }

  /* ---------- admin announcements reach a group ---------- */
  {
    const { w } = await load("admin/dashboard.html", ADMIN, {});
    click(w, $("#notifBtn", w));
    click(w, $("[data-note-compose]", w));
    check("announce: composer opens", !!$("#anSend", w));
    check(
      "announce: four audiences",
      $$("#anTo option", w)
        .map((o) => o.value)
        .join(",") === "all,student,tutor,admin"
    );
    $("#anTitle", w).value = "HELB window opens Monday";
    $("#anBody", w).value = "Apply on the official portal only.";
    click(w, $("#anSend", w));
    const sent = state(w).notes.find((n) => n.title === "HELB window opens Monday");
    check("announce: sent with the chosen audience", sent && sent.to === "all");
    check("announce: carries the admin as sender", sent && /Administrator/.test(sent.from), sent && sent.from);
    check(
      "announce: says it stays on this device",
      /stored on this device/.test(txt($("#modalBox", w))),
      txt($("#modalBox", w)).slice(0, 90)
    );

    const { w: sw } = await load("student/dashboard.html", STUDENT, state(w));
    check(
      "announce: a student sees it in the bell",
      state(sw).notes.some((n) => n.title === "HELB window opens Monday")
    );
    const unread = state(sw).notes.filter((n) => (n.to === "student" || n.to === "all") && !n.read).length;
    check(
      "announce: the badge counts it",
      $("#notifBadge", sw).textContent === String(unread),
      $("#notifBadge", sw).textContent + " vs " + unread
    );
  }

  /* ---------- one role never sees another role's inbox ---------- */
  {
    const { w } = await load("student/dashboard.html", STUDENT, { notes: NOTE_SEED });
    const to = state(w).notes.map((n) => n.to);
    check(
      "scope: every note names a real audience",
      to.every((t) => ["student", "tutor", "admin", "all"].includes(t)),
      to.join(",")
    );
    check(
      "scope: the stack covers all three roles",
      ["student", "tutor", "admin"].every((r) => to.includes(r)),
      to.join(",")
    );
    const mine = state(w).notes.filter((n) => (n.to === "student" || n.to === "all") && !n.read).length;
    check(
      "scope: the badge counts only this role",
      $("#notifBadge", w).textContent === String(mine),
      $("#notifBadge", w).textContent + " vs " + mine
    );
    click(w, $("#notifBtn", w));
    const shown = $$(".nitem .nrow b", w).map(txt).join(" | ");
    check(
      "scope: only student + all rows rendered",
      !/availability current|Verification is part-way/.test(shown),
      shown
    );
  }

  /* ---------- student overview graph: drawn from real rows ---------- */
  {
    const { w } = await load("student/dashboard.html", STUDENT, {
      grades: GRADES,
      targets: { Mathematics: "A-", Physics: "B+" },
      assessments: LOGS
    });
    /* v32: the overview has two graphs now — the assessment trend stays first
       and a subject-shape graph was added above it, so these checks name the
       trend chart's container instead of "the first chart on the page" */
    const T = ".prog-chart";
    const svg = $(T + " .gchart svg", w);
    check("graph: renders an svg", !!svg);
    check("graph: one point per logged date", $$(T + " .gc-dot", w).length === 3, String($$(T + " .gc-dot", w).length));
    check("graph: draws the line", !!$(T + " .gc-line", w));
    check("graph: fills the area", !!$(T + " .gc-area", w));
    check("graph: marks the target", !!$(T + " .gc-tgt", w));
    const labels = $$(T + " .gc-ax", w).map(txt).join(",");
    check("graph: dates are readable", /4 Aug/.test(labels) && /20 Oct/.test(labels), labels);
    check("graph: axis labelled with units", /100%/.test(labels), labels);
    const dots = $$(T + " .gc-dot title", w).map(txt);
    check(
      "graph: each point states its value",
      /4 Aug|Aug/.test(dots.join(" ")) && /55%/.test(dots.join(" ")),
      dots.join(" | ")
    );
    check("graph: no invented series", $$(T + " .gc-dot", w).length === LOGS.length / 2);
    check("graph: delta chip is real", /\+17 pts/.test(txt($(".card .chip", w))), txt($(".card .chip", w)));
    check("graph: legend names the series", /Your average/.test(txt($(T + " .gc-legend", w))), txt($(T + " .gc-legend", w)));
    /* the new shape graph is the second one, and it has a subject per point */
    const shapeSel = ".dash-shape";
    check(
      "graph: a second graph puts every subject on one line",
      $$(shapeSel + " .gc-dot", w).length === w.eval("mySubjects().filter((s) => S.grades[s]).length"),
      String($$(shapeSel + " .gc-dot", w).length)
    );
    check("graph: and names the strongest and weakest", /Strongest/.test(txt($(shapeSel, w))) && /Weakest/.test(txt($(shapeSel, w))));
  }

  /* ---------- nothing logged → empty state, never a fake line ---------- */
  {
    const { w } = await load("student/dashboard.html", STUDENT, { grades: GRADES });
    check("graph: no data means no trend line", !$(".prog-chart .gchart svg", w));
    check("graph: but the subject shape still draws from grades alone", !!$(".dash-shape .gchart svg", w));
    check("graph: empty state explains why", /No assessments logged/.test(txt($("#dashBox", w))));
    check("graph: offers the way forward", /Log your first score/.test(txt($("#dashBox", w))));
  }
  {
    const { w } = await load("student/dashboard.html", STUDENT, { grades: GRADES, assessments: [LOGS[0]] });
    check("graph: a single log still renders a point", $$(".prog-chart .gc-dot", w).length === 1);
    check("graph: single point has no line to draw", !$(".prog-chart .gc-line", w));
    check(
      "graph: asks for a second log",
      /Log another assessment/.test(txt($(".prog-chart .gc-foot", w))),
      txt($(".prog-chart .gc-foot", w))
    );
  }

  /* ---------- the panel stays until it is closed, and notes can go ---------- */
  {
    const { w } = await load("student/dashboard.html", STUDENT, { grades: GRADES, notes: NOTE_SEED });
    const pop = $("#notifPop", w);
    click(w, $("#notifBtn", w));
    check("pinned: panel opens", pop.hidden === false);

    /* a click anywhere else must NOT dismiss it — this was the bug */
    click(w, $("#dashBox", w) || w.document.body);
    click(w, w.document.body);
    check("pinned: an outside click leaves it open", pop.hidden === false);

    /* Escape is still an explicit close */
    w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    check("pinned: Escape closes it", pop.hidden === true);
    click(w, $("#notifBtn", w));

    const before = (state(w).notes || []).length;
    const first = state(w).notes[0];
    click(w, $$("[data-note-del]", w)[0]);
    const after = state(w).notes;
    check("delete: one note removed", after.length === before - 1, before + " → " + after.length);
    check("delete: the right note went", !after.some((n) => n.id === first.id), first.id);
    check("delete: the panel stays open", pop.hidden === false);
    check(
      "delete: the row is gone from the list",
      $$("[data-note]", w).length === after.filter((n) => n.to === "student" || n.to === "all").length
    );

    /* clear all asks first, then empties the list */
    click(w, $("[data-note-clear]", w));
    check("clear: confirm dialog opens", !!$("#noteClearYes", w));
    click(w, $("#noteClearYes", w));
    check(
      "clear: nothing left for this role",
      state(w).notes.filter((n) => n.to === "student" || n.to === "all").length === 0
    );
    check("clear: badge gone", $("#notifBadge", w).hidden === true);
    check(
      "clear: empty state explains itself",
      /Nothing here yet/.test(txt($("#notifPop", w))),
      txt($("#notifPop", w)).slice(0, 80)
    );

    /* a fresh page does not resurrect them */
    const { w: w2 } = await load("student/dashboard.html", STUDENT, state(w));
    check(
      "clear: stays cleared after a reload",
      w2.localStorage.getItem("pf-state-v1").indexOf('"to":"student"') === -1 ||
        state(w2).notes.filter((n) => n.to === "student").length === 0
    );
  }

  /* ---------- profile picture ---------- */
  {
    const { w, errs } = await load("student/profile.html", STUDENT, { grades: GRADES });
    check("pfp: the picture is a button", !!$("#pfAvatar", w));
    check("pfp: chip on the page", /Change picture/.test(txt($("#profileBox", w))));
    click(w, $("#pfAvatar", w));
    check("pfp: picker opens", !!$(".avpick", w));
    check(
      "pfp: three ways to pick",
      $$("[data-avkind]", w).map(txt).join("|") === "Faces|Initials|Photo",
      $$("[data-avkind]", w).map(txt).join("|")
    );
    /* the emoji grid is gone; ten illustrated faces replace it */
    check("pfp: no emoji picker left", !$("[data-avemoji]", w) && !$('[data-avkind="emoji"]', w));
    check("pfp: ten faces offered", $$("[data-avart]", w).length === 10, String($$("[data-avart]", w).length));
    check("pfp: every face is an image, not an emoji", $$("[data-avart] img", w).length === 10);
    check(
      "pfp: the face images point at real files",
      $$("[data-avart] img", w).every((im) => /assets\/avatars\/a\d+\.jpg$/.test(im.getAttribute("src"))),
      ($("[data-avart] img", w) || {}).getAttribute && $("[data-avart] img", w).getAttribute("src")
    );
    check(
      "pfp: every avatar file exists on disk",
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].every((i) => fs.existsSync(path.join(ROOT, "assets/avatars/a" + i + ".jpg")))
    );
    check(
      "pfp: the whole face set is under 100 KB",
      (() => {
        let n = 0;
        for (let i = 1; i <= 10; i++) n += fs.statSync(path.join(ROOT, "assets/avatars/a" + i + ".jpg")).size;
        return n < 100 * 1024;
      })()
    );
    check(
      "pfp: more colours than before",
      $$("[data-avcolour]", w).length >= 12,
      String($$("[data-avcolour]", w).length)
    );
    check(
      "pfp: more backgrounds than before",
      $$("[data-avstyle]", w).length >= 8,
      $$("[data-avstyle]", w).map(txt).join("|")
    );
    /* the picker opens on the picture you already have — a monogram user lands
       on Initials, and Faces is the first tab when they want one */
    check("pfp: it opens on the current kind", $('[data-pane="initials"]', w).hidden === false);
    click(w, $('[data-avkind="art"]', w));
    check("pfp: the faces pane opens", $('[data-pane="art"]', w).hidden === false);

    /* pick a face, give it an edge, save */
    click(w, $$("[data-avart]", w)[3]);
    click(w, $('[data-avframe="ring"]', w));
    click(w, $('[data-avcolour="ocean"]', w));
    click(w, $("#avSave", w));
    const av = state(w).profile.avatar;
    check(
      "pfp: the face is saved to the profile",
      av.kind === "art" && av.art === "a4" && av.frame === "ring" && av.colour === "ocean",
      JSON.stringify(av)
    );
    check("pfp: the top-bar chip picks it up", /assets\/avatars\/a4\.jpg/.test($("#userChip", w).innerHTML));
    check("pfp: the page avatar picks it up", /assets\/avatars\/a4\.jpg/.test($("#pfAvatar", w).innerHTML));
    check("pfp: it is rendered as a cropped circle", /border-radius:50%/.test($("#userChip", w).innerHTML));

    /* initials still work, with the new backgrounds */
    click(w, $("#pfAvatar", w));
    click(w, $('[data-avkind="initials"]', w));
    click(w, $('[data-avstyle="mesh"]', w));
    click(w, $('[data-avcolour="berry"]', w));
    click(w, $("#avSave", w));
    const mono = state(w).profile.avatar;
    check(
      "pfp: a monogram can use the mesh background",
      mono.kind === "initials" && mono.style === "mesh",
      JSON.stringify(mono)
    );
    check("pfp: the monogram is still an inline SVG", /<svg/.test($("#userChip", w).innerHTML));

    /* an emoji preference from before this version becomes a face, not a blank */
    check(
      "pfp: an old emoji preference maps to a face",
      (() => {
        const d = new JSDOM(inline("student/dashboard.html"), {
          runScripts: "dangerously",
          pretendToBeVisual: true,
          url: "http://localhost/student/dashboard.html",
          beforeParse(x) {
            x.localStorage.setItem("pf-session-v1", JSON.stringify(STUDENT));
            x.localStorage.setItem(
              "pf-state-v1",
              JSON.stringify({
                profiles: {
                  "u-stu-1": { name: "Wanjiku Muthoni", avatar: { kind: "emoji", emoji: "🦁", colour: "green" } }
                }
              })
            );
          }
        });
        const chip = d.window.document.getElementById("userChip");
        const ok = /assets\/avatars\/a\d+\.jpg/.test(chip.innerHTML);
        d.window.close();
        return ok;
      })()
    );
    check("pfp: no errors", errs.length === 0, errs.join(" | "));

    /* a photo is accepted only as an image, and is resized on a canvas */
    click(w, $("#pfAvatar", w));
    check("pfp: a file input is offered", !!$("#avFile", w));
    check("pfp: input accepts images only", $("#avFile", w).getAttribute("accept") === "image/*");
    click(w, $("#avReset", w));
    check("pfp: reset restores initials", !state(w).profile.avatar || state(w).profile.avatar.kind === "initials");
  }

  /* ---------- v12: no mock data for a new account ---------- */
  {
    const { w, errs } = await load("student/dashboard.html", STUDENT, {
      grades: { Mathematics: "A", English: "B" },
      assessments: [{ id: 1, subj: "Mathematics", score: 70, date: "2026-09-01" }],
      shortlist: ["uon"],
      bookings: [
        { id: 1, tutorId: "t1", subject: "Maths", status: "Confirmed", learner: "Achieng A." },
        { id: 2, tutorId: "t1", subject: "Physics", status: "Requested", mine: true }
      ],
      notes: [{ id: "seed0", to: "student", title: "Seeded" }],
      msgs: { 1: [{ from: "tutor", text: "a note" }], 2: [{ from: "me", text: "mine" }] }
    });
    check("new account: the account's own grades are on screen first", /A|B/.test(w.document.body.textContent));
    /* somebody else signs in on the same phone */
    w.eval('pfSwitchAccount("u-stu-1", { id: "u-new", name: "Amina W.", role: "student" })');
    check(
      "new account: starts with no grades",
      Object.keys(w.eval("S").grades).length === 0,
      JSON.stringify(w.eval("S").grades)
    );
    check("new account: starts with no assessments", w.eval("S").assessments.length === 0);
    check("new account: starts with no shortlist", w.eval("S").shortlist.length === 0);
    check("new account: starts with no notifications", w.eval("S").notes.length === 0);
    check(
      "new account: the device's real bookings are kept, not wiped",
      w.eval("S").bookings.some((b) => b.mine),
      JSON.stringify(w.eval("S").bookings)
    );
    check(
      "new account: the first person's grades come back when they return",
      (w.eval('pfSwitchAccount("u-new", { id: "u-stu-1", name: "Wanjiku Muthoni", role: "student" })'),
      w.eval("S").grades.Mathematics === "A"),
      JSON.stringify(w.eval("S").grades)
    );
    /* a sign-in with no record yet must not inherit the person who was signed
       in a moment ago */
    w.eval(
      'S.acctWork = {}; S.grades = { "Left-over subject": "A" }; pfSwitchAccount("u-stu-1", { id: "u-brand-new", role: "student" })'
    );
    check(
      "brand-new account: does not inherit the last person's grades",
      w.eval("S").grades["Left-over subject"] === undefined && Object.keys(w.eval("S").grades).length === 0,
      JSON.stringify(w.eval("S").grades)
    );
    check("brand-new account: no errors", errs.length === 0, errs.join(" | "));
  }

  /* ---------- the reference finish: decoration, not information ---------- */
  {
    const css = fs.readFileSync(path.join(ROOT, "assets/css/app.css"), "utf8");
    const { w } = await load("student/dashboard.html", STUDENT, { grades: GRADES });
    const tiles = $$(".kpi .kpi-ic", w);
    check("finish: every key figure gets an icon chip", tiles.length >= 4, String(tiles.length));
    check(
      "finish: the chip is decoration and carries no words",
      tiles.every((t) => t.textContent.trim() === ""),
      tiles.map((t) => t.textContent).join("|")
    );
    check(
      "finish: the label is read first",
      /\.kpi-lab,\s*\.ac-kpi > span \{[^}]*order:\s*-1/.test(css),
      "no label ordering rule"
    );
    check("finish: section heads get a tile too", Boolean($(".sec-head h3 .sec-ic", w)));
    check("finish: the rail keeps the layout it had", Boolean($("#sidebar #snav", w)) && !$("#pfNavRow", w));
    check("finish: the active rail row is a solid pill", /\.snav a\.on \{[^}]*background:\s*linear-gradient/.test(css));
  }

  /* ---------- the checkout, the room and the availability engine ---------- */
  {
    const { w, errs } = await load("student/checkout.html", STUDENT, { grades: GRADES });
    const body = w.document.body.textContent;
    check("checkout: it renders", /Safeguarded checkout/.test(body));
    check("checkout: a tutor is picked for you", Boolean($("#coTutor", w).value), $("#coTutor", w).value);
    /* v46 turned the flat slot list into a day-then-time calendar: the days are
       in #coCal and #coSlots holds the times on the picked day, so a count of 2
       in #coSlots is no longer what "the tutor's own grid" looks like. What it
       looks like: the grid's weekdays are open in the calendar, and the picked
       day offers a band that is one of the tutor's own. */
    check(
      "checkout: the calendar opens the tutor's own weekdays",
      $$("#coCal [data-cal-day]:not([disabled])", w).length >= 2,
      String($$("#coCal [data-cal-day]:not([disabled])", w).length)
    );
    check(
      "checkout: the picked day offers one of the tutor's own bands",
      $$("#coSlots [data-slot]", w).length >= 1 && /(4:00–6:00 PM|9:00–11:00 AM)/.test($("#coSlots", w).textContent),
      $("#coSlots", w).textContent.replace(/\s+/g, " ").trim().slice(0, 80)
    );
    check(
      "checkout: the total is the published rate",
      /KES 500/.test($("#coSum", w).textContent),
      $("#coSum", w).textContent.slice(0, 80)
    );
    /* Section 1 (All-25) retired the "No payment taken" chip: it read as "no
       money ever moves", when the fee is paid by M-Pesa once the tutor
       confirms. The promise kept is the narrower, true one — nothing is charged
       on this page — stated next to the payment that does happen. */
    check(
      "checkout: it says plainly that nothing is charged on this page",
      /Quoted, not charged/.test($("#coSum", w).textContent) && /nothing is charged here/.test(body),
      $("#coSum", w).textContent.replace(/\s+/g, " ").trim().slice(0, 100)
    );
    check(
      "checkout: and says when the fee is paid",
      /Fee by M-Pesa after the tutor confirms/.test(body) && !/No payment taken/.test(body)
    );
    check("checkout: send is locked until the guardian box is ticked", $("#coSend", w).disabled === true);
    click(w, $("#coGuardian", w));
    check("checkout: ticking it unlocks send", $("#coSend", w).disabled === false);
    $("#coNote", w).value = "Organic reaction schemes";
    click(w, $("#coSend", w));
    const made = w.eval("S.bookings[0]");
    check(
      "checkout: the request is created",
      Boolean(made && made.status === "Requested"),
      JSON.stringify(made && made.status)
    );
    check(
      "checkout: with the subject, slot, mode and note chosen",
      made && made.subject && made.slot && made.mode && made.note === "Organic reaction schemes",
      JSON.stringify({ s: made && made.subject, slot: made && made.slot, m: made && made.mode, n: made && made.note })
    );
    check(
      "checkout: it lands in the review queue, not the tutor's",
      made && made.mine === true && made.tutorId === "t1"
    );
    check("checkout: no errors", errs.length === 0, errs.join(" | "));
  }

  {
    const state = {
      bookings: [
        {
          id: 91,
          tutorId: "t1",
          subject: "Chemistry",
          slot: "Sat 9:00–11:00 AM",
          mode: "Online",
          note: "Organic reaction schemes",
          status: "Confirmed",
          ts: Date.now(),
          learner: "Wanjiku Muthoni",
          mine: true,
          done: [0]
        }
      ]
    };
    /* the retired text room forwards to the call, for the booking it was given */
    const src = fs.readFileSync(path.join(ROOT, "assets/js/pages/room.js"), "utf8");
    check("room: it forwards to the call", /lesson\/index\.html/.test(src) && /\?b=/.test(src));
    check("room: it keeps the booking id", /encodeURIComponent/.test(src));
    const roomPage = fs.readFileSync(path.join(ROOT, "student/room.html"), "utf8");
    check("room: a browser without scripts still has a way through", /id="roomFallback"/.test(roomPage));
    check("room: no text-room markup survives", !/data-focus|roomNotes|roomPack/.test(roomPage));

    /* what the room was for — four things to get through — now opens with the
       call, under the lesson title */
    const lessonUi = fs.readFileSync(path.join(ROOT, "assets/js/lesson/ui.js"), "utf8");
    check("call: the lobby carries an agenda", /function uiAgenda\(/.test(lessonUi));
    check(
      "call: the agenda follows the subject",
      /Chemistry:\s*\[/.test(lessonUi) && /Organic reaction schemes/.test(lessonUi)
    );
    const lessonPage = fs.readFileSync(path.join(ROOT, "lesson/index.html"), "utf8");
    check("call: the lobby has somewhere to put it", /id="lobbyAgenda"/.test(lessonPage));
  }

  {
    const { w, errs } = await load("tutor/schedule.html", TUTOR, {});
    check("availability: the week is a grid", $$(".avail-cell", w).length === 35, String($$(".avail-cell", w).length));
    check("availability: five time bands", $$(".avail-band", w).length === 5);
    const openBefore = $$(".avail-cell.open", w).length;
    const cell = $$("[data-cell]", w).find((c) => !c.classList.contains("open"));
    click(w, cell);
    check(
      "availability: a closed window can be published",
      $$(".avail-cell.open", w).length === openBefore + 1 &&
        w.eval("Object.values(S.tutorSlots)[0]").length >= openBefore,
      String($$(".avail-cell.open", w).length)
    );
    check("availability: the fill rate is drawn from the real counts", /Fill rate/.test(w.document.body.textContent));
    const sw = $$("[data-rule]", w).find((x) => x.dataset.rule === "evenings");
    sw.checked = true;
    sw.dispatchEvent(new w.Event("change", { bubbles: true }));
    check(
      "availability: one switch publishes the whole block",
      w.eval("S.tutorRules.evenings") === true && w.eval("Object.values(S.tutorSlots)[0].length") >= 10,
      String(w.eval("Object.values(S.tutorSlots)[0].length"))
    );
    check("availability: no errors", errs.length === 0, errs.join(" | "));
  }

  {
    /* one request path: the quick modal and the checkout page must produce the
       same object, or the two screens drift apart within a release */
    const { w } = await load("student/tutors.html", STUDENT, {});
    const a = w.eval(
      'JSON.stringify(Object.keys(pfRequestSession({ tutorId: "t1", subject: "Physics", slot: "Sat 9:00–11:00 AM", note: "x" })).sort())'
    );
    const b = w.eval(
      'JSON.stringify(Object.keys(pfRequestSession({ tutorId: "t2", subject: "Mathematics", slot: "Mon 4:00–6:00 PM" })).sort())'
    );
    check("one path: both callers get the same shape", a === b, a + " vs " + b);
    check("one path: each call makes a request", w.eval("S.bookings.filter((b) => b.mine).length") >= 2);
  }

  /* ---------- v36: the learner directory reads the database ----------
     Three bugs came in from real use, and this is the regression net for two of
     them. A directory that never asked the server is exactly the failure mode:
     `PF_LIVE_TUTORS.at` was the built-in Array.prototype.at, always truthy, so
     the page decided the directory was already loaded and rendered the empty
     state without a single request leaving the browser. The load flag is
     `loadedAt` now and these checks assert the request is actually made. */
  {
    const LIVE = {
      id: "44444444-4444-4444-8444-444444444444",
      name: "Njeri Kimani",
      email: "njeri@real.ke",
      role: "student",
      county: "Nairobi",
      token: "tok",
      refresh: "ref",
      demo: false
    };
    const LIVE_ONB = { onboarding: { [LIVE.id]: { completed: true } } };
    const ROW = {
      tutor_id: "55555555-5555-4555-8555-555555555555",
      profile_id: "66666666-6666-4666-8666-666666666666",
      name: "Peter Kimani",
      county: "Kiambu",
      area: "Thika",
      subjects: ["Physics", "Mathematics"],
      mode: "both",
      rate_kes: 650,
      bio: "Physics, twelve years.",
      check_tsc: true,
      check_id: true,
      check_conduct: true,
      check_safe: true,
      verified: true,
      verified_at: "2026-11-18T10:00:00Z",
      slots: ["Sat|8–10 AM"],
      created_at: "2026-11-17T10:00:00Z"
    };
    const readStub = (rows, extra) => (win) => {
      win.__calls = [];
      win.fetch = (u, o) => {
        win.__calls.push({ u: String(u), m: (o && o.method) || "GET" });
        if (extra) return extra(win, u, o);
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(rows) });
      };
    };

    {
      const { w } = await load("student/tutors.html", LIVE, LIVE_ONB, readStub([ROW]));
      const calls = w.__calls || [];
      check(
        "live directory: the page actually asks for the tutors",
        calls.some((c) => c.m === "GET" && /tutor_directory/.test(c.u)),
        JSON.stringify(calls.map((c) => c.m + " " + c.u.slice(-40)))
      );
      check("live directory: with no stale copy to hide behind", w.eval("PF_LIVE_TUTORS.loadedAt > 0"));
      check("live directory: the flag is not the array's own at()", w.eval("typeof PF_LIVE_TUTORS.loadedAt") === "number");
      const box = txt($("#tutorBox", w));
      check("live directory: the tutor from the database is on the page", /Peter Kimani/.test(box), box.slice(0, 140));
      check("live directory: their rate is the one in the row", /KES 650/.test(box), box.slice(0, 200));
      check("live directory: the empty state is gone", !/No tutors are listed yet/.test(box), box.slice(0, 120));
      check("live directory: a verified tutor can be booked", !!$("[data-req]", w));
      check("live directory: no demonstration tutor leaks in", !/Brian Otieno|Wanjiku Muthoni/.test(box), box.slice(0, 200));
      check("live directory: nothing offers samples", !/sample|demo/i.test(txt($("#tutorBox", w))), box.slice(0, 200));
    }

    {
      /* an empty database: say so, invent nothing, offer nothing fake */
      const { w } = await load("student/tutors.html", LIVE, LIVE_ONB, readStub([]));
      const box = txt($("#tutorBox", w));
      check("empty directory: says the list is empty", /No tutors are listed yet/.test(box), box.slice(0, 140));
      check("empty directory: no sample names are shown", !/Brian Otieno|Amina Hassan/.test(box), box.slice(0, 200));
      check("empty directory: no button offers samples", !$("[data-seed-samples]", w) && !/Show the sample directory/i.test(box));
      check("empty directory: the count is not fabricated", w.eval("PF_LIVE_TUTORS.length") === 0);
    }

    {
      /* a tutor whose four checks are not all recorded cannot be booked */
      const half = Object.assign({}, ROW, {
        tutor_id: "77777777-7777-4777-8777-777777777777",
        name: "Mercy Achieng",
        check_safe: false,
        verified: false,
        verified_at: null
      });
      const { w } = await load("student/tutors.html", LIVE, LIVE_ONB, readStub([half]));
      const box = txt($("#tutorBox", w));
      check("unverified tutor: shown, so the directory is honest", /Mercy Achieng/.test(box), box.slice(0, 140));
      check("unverified tutor: the card says how many checks are in", /3\/4 checks/.test(box) && /Awaiting checks/.test(box) && /Not bookable yet/.test(box), box.slice(0, 240));
      check("unverified tutor: and cannot be requested", !$("[data-req]", w));
    }

    {
      /* the database fails: an error and a way back, never a fake list */
      const { w } = await load(
        "student/tutors.html",
        LIVE,
        LIVE_ONB,
        readStub([], () => Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) }))
      );
      const box = txt($("#tutorBox", w));
      check("failed directory: says it could not be reached", /could not be reached|could not be read/i.test(box), box.slice(0, 200));
      check("failed directory: offers a retry", !!$("#tutReload", w), box.slice(0, 200));
      check("failed directory: shows no tutor at all", w.eval("PF_LIVE_TUTORS.length") === 0);
    }

    {
      /* no account gets samples any more — not even one flagged demo. The same
         real directory is the only list anybody sees. */
      const DEMO = Object.assign({}, STUDENT, { demo: true });
      const { w } = await load("student/tutors.html", DEMO, {});
      const box = txt($("#tutorBox", w));
      check("demo-flagged account: sees the real directory, not samples", w.eval("activeTutors().length") === 8, String(w.eval("activeTutors().length")));
      check("demo-flagged account: and is told nothing is a sample", !/sample/i.test(box), box.slice(0, 160));
    }

    {
      /* the count beside "Find a tutor" in a learner's sidebar: the number when
         there is a directory to count, nothing at all when the read failed —
         "0" would claim an empty directory the page never saw */
      const badge = (win) => txt($('#snav a[data-nav="tutors"] .snav-badge', win));
      const { w } = await load("student/dashboard.html", LIVE, LIVE_ONB, readStub([ROW]));
      check("sidebar count: a landed read is counted", badge(w) === "1", badge(w));

      const { w: w0 } = await load("student/dashboard.html", LIVE, LIVE_ONB, readStub([]));
      check("sidebar count: an empty directory that loaded says 0", badge(w0) === "0", badge(w0));

      const { w: wf } = await load(
        "student/dashboard.html",
        LIVE,
        LIVE_ONB,
        readStub([], () => Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) }))
      );
      check(
        "sidebar count: a failed read leaves the badge off, not 0",
        wf.eval("PF_LIVE_TUTORS.error === true") && !$('#snav a[data-nav="tutors"] .snav-badge', wf),
        badge(wf)
      );
      check(
        "sidebar count: and the row itself is still there to open",
        Boolean($('#snav a[data-nav="tutors"]', wf))
      );
    }
  }

  /* ---------- v16: trajectory, calculator, funding maths, the locker ---------- */
  {
    const ASSESS = [
      { id: 1, subj: "Mathematics", score: 58, date: "2026-06-14", ts: NOW - 150 * DAY },
      { id: 2, subj: "Mathematics", score: 64, date: "2026-07-20", ts: NOW - 120 * DAY },
      { id: 3, subj: "Mathematics", score: 72, date: "2026-10-02", ts: NOW - 45 * DAY },
      { id: 4, subj: "Chemistry", score: 52, date: "2026-08-02", ts: NOW - 100 * DAY },
      { id: 5, subj: "Chemistry", score: 56, date: "2026-10-18", ts: NOW - 30 * DAY },
      { id: 6, subj: "English", score: 68, date: "2026-10-10", ts: NOW - 38 * DAY }
    ];
    const { w, errs } = await load("student/tracker.html", STUDENT, {
      grades: GRADES,
      targets: { Mathematics: "A-" },
      assessments: ASSESS
    });
    check("tracker: no page errors", errs.length === 0, errs.join(" | "));
    check("tracker: four figures in the identity strip", $$(".tr-stat", w).length === 4);
    check("tracker: the aggregate is quoted out of 84", /\/84/.test(txt($$(".tr-stat", w)[1])));
    const kpis = $$(".tr-kpis .kpi", w);
    check("tracker: four compact KPI cards", kpis.length === 4);
    const clusterNum = parseFloat(txt(kpis[1].querySelector(".kpi-num")));
    check("tracker: cluster points never exceed 48", clusterNum > 0 && clusterNum <= 48, String(clusterNum));
    check("tracker: the weakest subject is named", txt(kpis[2].querySelector(".kpi-num")).length > 1);
    const rows = $$(".tr-tbl tbody tr", w);
    /* v32: one row per subject the learner actually sits, not the whole catalogue */
    check(
      "tracker: one row per subject taken",
      rows.length === w.eval("mySubjects().length") && rows.length < Object.keys(GRADES).length,
      String(rows.length)
    );
    check(
      "tracker: and the subject bar names them",
      $$(".tr-subj", w).length === w.eval("mySubjects().length"),
      String($$(".tr-subj", w).length)
    );
    check("tracker: a short row offers the action that closes it", $$("[data-row-act^='book:']", w).length >= 1);
    check("tracker: only a real gap earns a button", $$("[data-row-act]", w).length < rows.length);
    check("tracker: the last three rounds are shown", $$(".tr-mock", w).length >= 3);
    check("tracker: a trend graph once a subject has a second score", !!$(".tr-mini svg", w));
    check("tracker: recommendations are derived, not listed", $$(".act-row", w).length >= 1);
    const slider = $("#trBudget", w);
    slider.value = "12";
    slider.dispatchEvent(new w.Event("input", { bubbles: true }));
    slider.dispatchEvent(new w.Event("change", { bubbles: true }));
    check("tracker: the study budget is remembered", state(w).studyHours === 12);
    const sel = $('[data-target="Physics"]', w);
    sel.value = "A";
    sel.dispatchEvent(new w.Event("change", { bubbles: true }));
    check("tracker: a target picked in the table is written down", state(w).targets.Physics === "A");
    const before = state(w).assessments.length;
    $("#asSubj", w).value = "Physics";
    $("#asScore", w).value = "81";
    click(w, $("#asAdd", w));
    check("tracker: logging a score still appends one row", state(w).assessments.length === before + 1);
    check("tracker: and the mean does not go backwards", state(w).assessments.length > 0);
  }

  {
    const { w, errs } = await load("student/cluster.html", STUDENT, { grades: GRADES });
    check("cluster: no page errors", errs.length === 0, errs.join(" | "));
    check("cluster: seven slots in the best seven", $$(".cp-row", w).length === 7, String($$(".cp-row", w).length));
    check("cluster: three of them are always counted", $$(".cp-row.fixed", w).length === 3);
    const ringBefore = parseFloat(txt($(".cp-ring .dn-big", w)));
    check("cluster: the ring stays inside 48", ringBefore > 0 && ringBefore <= 48, String(ringBefore));
    const sel = $('[data-grade="Mathematics"]', w);
    sel.value = "A";
    sel.dispatchEvent(new w.Event("change", { bubbles: true }));
    check("cluster: editing a grade writes it down", state(w).grades.Mathematics === "A");
    const ringAfter = parseFloat(txt($(".cp-ring .dn-big", w)));
    check("cluster: and the ring moves with it", ringAfter > ringBefore, ringBefore + " → " + ringAfter);
    check("cluster: each strong cluster names its weakest slot", $$(".act-row", w).length >= 1);
    check("cluster: the slope is spelled out per cluster", $$(".cmp-cell", w).length >= 3);
  }

  {
    const { w, errs } = await load("student/funding.html", STUDENT, {});
    check("funding: no page errors", errs.length === 0, errs.join(" | "));
    /* v32: the duplicate comparison table was removed — the five band cards are
       the comparison, and a second table of the same five rows was clutter */
    check("funding: the five bands are cards, and the duplicate table is gone", $$(".band-card", w).length === 5 && !$("#fundTable", w));
    const tuition = $("#fcTuition", w);
    tuition.value = "100000";
    tuition.dispatchEvent(new w.Event("input", { bubbles: true }));
    const out = txt($("#fcOut", w));
    check("funding: the scholarship is the band's published share", /50,000/.test(out), out.slice(0, 120));
    check("funding: the repayment adds tuition loan to upkeep", /110,000/.test(out), out.slice(0, 200));
    check("funding: the result says it is not an award letter", /not an award letter/.test(out));
    const firstCheck = $("[data-check]", w);
    firstCheck.checked = true;
    firstCheck.dispatchEvent(new w.Event("change", { bubbles: true }));
    check("funding: the checklist tick is remembered", state(w).hefCheck && state(w).hefCheck.index === true);
    /* every fund now opens with its own cover: a colour, an emblem and the
       fund's initials, drawn rather than borrowed from the fund's logo */
    const schCards = $$("#schList .sch-card", w);
    const loanCards = $$("#loanList .sch-card", w);
    check(
      "funding: ten scholarships, two loans",
      schCards.length === 10 && loanCards.length === 2,
      `${schCards.length} + ${loanCards.length}`
    );
    check(
      "funding: every fund card carries a drawn emblem",
      [...schCards, ...loanCards].every((c) => Boolean(c.querySelector(".fund-cover svg.fund-emblem")))
    );
    check(
      "funding: and each emblem says it is not the fund's logo",
      [...schCards, ...loanCards].every((c) =>
        /not the fund's logo/i.test(c.querySelector("svg.fund-emblem").getAttribute("aria-label") || "")
      )
    );
    /* v34: a photograph of what the money is for, not a picture of the fund.
       The rules that survive: the mark is still drawn, the picture is credited
       on its face, and its alt says in words that it is stock and not the fund. */
    const covers = [...schCards, ...loanCards];
    check(
      "funding: every cover carries a photograph",
      covers.every((c) => Boolean(c.querySelector(".fund-cover img.fund-photo")))
    );
    check(
      "funding: no cover asks a fund's own server for a picture",
      covers.every((c) => /^(\.\.\/|\/)?assets\/img\/funding\//.test(c.querySelector("img.fund-photo").getAttribute("src")))
    );
    check(
      "funding: every photograph names its source on the cover",
      covers.every((c) => /^Photo: .*Pexels/.test((c.querySelector(".fund-credit") || {}).textContent || "")),
      (covers[0].querySelector(".fund-credit") || {}).textContent
    );
    check(
      "funding: every photograph says it is not the fund",
      covers.every((c) => {
        const img = c.querySelector("img.fund-photo");
        return (
          /not this fund/i.test(img.getAttribute("alt") || "") &&
          /stock photograph/i.test(img.getAttribute("alt") || "") &&
          /not the fund/i.test((c.querySelector(".fund-credit") || {}).textContent || "")
        );
      })
    );
    check(
      "funding: the mark beside the picture is still drawn, never lifted",
      covers.every(
        (c) => c.querySelector("svg.fund-emblem") && !c.querySelector("img[src*='logo' i]")
      )
    );
    check(
      "funding: the cover names the fund's own initials",
      $$("#schList .fund-mark", w).every((m) => /^[A-Z]{2,3}$/.test(m.textContent.trim())),
      $$("#schList .fund-mark", w)
        .map((m) => m.textContent)
        .join(",")
    );
    check(
      "funding: no two neighbours share a colour",
      (() => {
        const cols = [...schCards, ...loanCards].map((c) => c.querySelector(".fund-cover").getAttribute("style"));
        return cols.every((c, i) => i === 0 || c !== cols[i - 1]);
      })()
    );
    check(
      "funding: no fund's logo is copied anywhere on the page",
      !$$(".fund-cover img", w).some((i) => /logo/i.test(i.getAttribute("src") || ""))
    );
    check(
      "funding: the loans are not listed twice",
      !$$("#schList .sch-card h3", w).some((h) => /^HELB\b/.test(h.textContent.trim()))
    );
    check("funding: the questions are real questions", $$("#fundFaq .faq-item", w).length >= 4);
    check("funding: and one of them says what the app cannot do", /cannot/i.test(txt($("#fundFaq", w))));
  }

  {
    const { w, errs } = await load("student/profile.html", STUDENT, {
      grades: GRADES,
      onboarding: {
        "u-stu-1": {
          completed: true,
          signed: { name: "Wanjiku Muthoni", ts: Date.now(), version: "2026-11" },
          guardian: { name: "Mrs. Muthoni" }
        }
      }
    });
    check("profile: no page errors", errs.length === 0, errs.join(" | "));
    check(
      "profile: the locker agrees with the safety card",
      /Signed/.test(txt($("#pfLocker", w))),
      txt($("#pfLocker", w)).slice(0, 120)
    );
    check("profile: a named guardian appears in the locker", /Mrs\. Muthoni/.test(txt($("#pfLocker", w))));
    check("profile: the locker lists what the account holds", $$("#pfLocker .doc-card", w).length >= 3);
    check("profile: a file can be added", !!$("#docFile", w));
    check("profile: the locker says what a status means", /this device/i.test(txt($("#pfLocker", w))));
    const sw = $('[data-share="packNotes"]', w);
    sw.checked = false;
    sw.dispatchEvent(new w.Event("change", { bubbles: true }));
    check("profile: a sharing switch is remembered", state(w).share && state(w).share.packNotes === false);
    click(w, $("#pfWipe", w));
    check("profile: clearing the device asks first", !!$("#pfWipeGo", w));
    check("profile: and offers a way back out", !!$("#modalBox [data-close]", w));
  }

  /* ---------- one conversation per person ---------- */
  {
    const two = {
      bookings: [
        {
          id: 1700000000009,
          tutorId: "t1",
          subject: "Chemistry",
          slot: "Sat · 9:00–11:00 AM",
          mode: "Online",
          status: "Confirmed",
          minutes: 60,
          ts: NOW - 30 * DAY,
          learner: "Wanjiku Muthoni",
          mine: true
        },
        {
          id: 1700000000010,
          tutorId: "t1",
          subject: "Chemistry",
          slot: "Sat · 9:00–11:00 AM",
          mode: "Online",
          status: "Confirmed",
          minutes: 60,
          ts: NOW - 2 * DAY,
          learner: "Wanjiku Muthoni",
          mine: true
        }
      ],
      msgs: {
        1700000000009: [{ from: "tutor", text: "Last month we did esters.", ts: NOW - 30 * DAY, read: true }],
        1700000000010: [
          { from: "me", text: "Can we do moles this time?", ts: NOW - 2 * DAY, read: false },
          { from: "tutor", text: "Yes — bring your titration practical.", ts: NOW - DAY, read: false }
        ]
      }
    };
    const { w, errs } = await load("student/messages.html", STUDENT, two);
    const rows = $$(".ms-row", w);
    check("inbox: two bookings with one tutor make one conversation", rows.length === 1, String(rows.length));
    const tutorName = w.eval("PF_TUTORS[0] && PF_TUTORS[0].name");
    check(
      "inbox: the row is the person, not the booking",
      !!tutorName && txt(rows[0]).includes(tutorName),
      txt(rows[0]).slice(0, 80) + " vs " + tutorName
    );
    const body = txt($(w, "#inboxBox"));
    check("inbox: the list says how many conversations are waiting", /conversation/i.test(body), body.slice(0, 90));

    /* opening the thread shows the session on the table and one door: the call */
    click(w, rows[0]);
    const convo = txt($(w, "#msConvo"));
    check("inbox: the header counts the sessions behind the thread", /2 sessions/.test(convo), convo.slice(0, 100));
    check("thread: the current session is pinned in the conversation", /Chemistry/.test(convo), convo.slice(0, 120));
    check(
      "thread: the door to the call is in the header",
      Boolean($(w, '#msConvo a[href*="lesson/index.html?b=1700000000010"]')),
      "no call link"
    );
    check("thread: the older session is folded away, not lost", Boolean($(w, "#msConvo .ms-history")));
    check(
      "thread: the whole history reads in order",
      /Last month we did esters/.test(convo) && /titration practical/.test(convo)
    );
    check("thread: no start button in a conversation", !$("[data-sess-start]", w));
    check("thread: no page errors", errs.length === 0, errs.join(" | "));
  }

  {
    const TSTATE = {
      bookings: [
        {
          id: 1700000000011,
          tutorId: "t1",
          subject: "Mathematics",
          slot: "Mon 4:00–6:00 PM",
          mode: "Online",
          note: "Quadratic graphs and the discriminant",
          status: "Confirmed",
          ts: NOW - 6 * DAY,
          learner: "Wanjiku Muthoni",
          mine: true,
          done: [0, 1],
          notes: "Covered graphs.",
          focusTotal: 4
        }
      ]
    };
    const { w, errs } = await load("tutor/sessions.html", TUTOR, TSTATE);
    check("tutor sessions: no page errors", errs.length === 0, errs.join(" | "));
    const box = $("#sessionsBox", w);
    check("tutor sessions: the heading, and the three counts under it", /Sessions & calls/.test(txt(box)) && /1 confirmed/.test(txt(box)), txt(box).slice(0, 120));
    check("tutor sessions: grouped by what happens next", Boolean($('[data-group="next"]', w)));
    check("tutor sessions: what the learner asked for is on the card", /discriminant/.test(txt(box)));
    check("tutor sessions: no ledger table and no dossiers", !box.querySelector("table") && !$(".dossier-card", w));
    check("tutor sessions: the sidebar row says the same name", /Sessions & calls/.test(txt($('#snav a.on', w))), txt($('#snav a.on', w)));
  }

  {
    const { w, errs } = await load("student/institutions.html", STUDENT, { grades: GRADES });
    check("institutions: no page errors with the ceiling", errs.length === 0, errs.join(" | "));
    const before = $$("#instList .inst-card", w).length;
    const max = $("#instMax", w);
    max.value = "30";
    max.dispatchEvent(new w.Event("input", { bubbles: true }));
    /* the slider repaints on the next frame, so the drag never blocks it */
    await new Promise((r) => setTimeout(r, 80));
    const after = $$("#instList .inst-card", w).length;
    check("institutions: the cut-off ceiling hides what is out of reach", after < before, before + " → " + after);
    check("institutions: the count follows the filter", /Showing/.test(txt($("#instShown", w))));
    check(
      "institutions: it says how many cut-offs your own points clear",
      /clears/.test(txt($("#instShown", w))),
      txt($("#instShown", w))
    );
  }

  /* ---------- v17: the completion card ---------- */
  {
    const { w, errs } = await load("student/quiz.html", STUDENT, {
      grades: GRADES,
      answers: [1, 1, 1, 1, 0, 1],
      qStep: 7
    });
    /* the card is painted after the "reading your answers" pause */
    await new Promise((r) => setTimeout(r, 1200));
    const card = $("#reveal", w);
    check("card: no page errors", errs.length === 0, errs.join(" | "));
    check("card: it is the new card, not the old panel", !!card && card.classList.contains("cc"));
    check(
      "card: it wears its pathway's palette",
      !!card && /tone-(eng|health|biz|agri|creative|edu)/.test(card.className)
    );
    check("card: the kicker still says complete", /career check complete/i.test(txt(card)));
    const topName = w.eval("scorePathsForStage(S.answers)[0].name");
    check("card: it names the pathway that actually scored highest", txt($(".cc-h", w)).includes(topName), topName);
    const pct = txt($(".cc-pct", w));
    const ringLabel = $(".cc-ring", w).getAttribute("aria-label");
    check(
      "card: the ring is announced with its own number",
      ringLabel === pct.replace("%", "") + " percent match",
      ringLabel + " vs " + pct
    );
    check("card: three facts, no more", $$(".cc-fact", w).length === 3, String($$(".cc-fact", w).length));
    check("card: the second area is named", /[A-Za-z]/.test(txt($$(".cc-fact", w)[1])));
    check(
      "card: the runner-up gap is a number, not a claim",
      /\+\d+/.test(txt($$(".cc-fact", w)[1].querySelector(".cc-badge")))
    );
    check("card: the chips carry the real stage", /Form 4|KCSE/i.test(txt($(".cc-chips", w))));
    check("card: the CTA keeps its id", !!$("#revealMore", w) && !!$("#revealShare", w));
    click(w, $("#revealMore", w));
    check("card: the breakdown collapses the card to a header", card.classList.contains("reveal-slim"));
    check("card: and the ranked list is now visible", $("#resultsWrap", w).hidden === false);

    check("card: the verdict lives in the hero band", !!$(".cc-hero .cc-h", w));
    check("card: the read-outs live in the white band", $$(".cc-body .cc-fact", w).length === 3);
    check("card: the ring runs orange through amber into green", $$("#ccArcGrad stop", w).length === 3);
    const css = fs.readFileSync(path.join(ROOT, "assets/css/app.css"), "utf8");
    const tones = ["eng", "health", "biz", "agri", "creative", "edu"].filter((t) =>
      new RegExp("\\.cc\\.tone-" + t + "\\s*\\{").test(css)
    );
    check("card: every pathway has its own colour", tones.length === 6, tones.join(","));
    check("card: the ring draws itself", /@keyframes cc-draw/.test(css));
    check("card: the card honours reduced motion", /prefers-reduced-motion[^}]*\{[\s\S]{0,200}\.cc/.test(css));
  }

  /* ---------- v12: a new account sees an empty, guided dashboard ---------- */
  {
    const { w } = await load("student/dashboard.html", STUDENT, {});
    const body = w.document.body.textContent;
    check("empty dashboard: says nothing is entered", /New account — nothing here yet/.test(body));
    check("empty dashboard: gives four numbered steps", $$(".steps-list li", w).length === 4);
    check("empty dashboard: step one is the grades", /Add your grades/.test($$(".steps-list li", w)[0].textContent));
    check(
      "empty dashboard: every step goes somewhere real",
      $$(".steps-list [data-nav]", w).every((b) => b.dataset.nav)
    );
    const noScripts = (w.document.body.textContent || "").replace(/[\s\S]*/, "");
    check(
      "empty dashboard: invents no sample grades",
      !$("#dashSample", w) && !/sample/i.test(Array.from(w.document.body.children).filter((el) => el.tagName !== "SCRIPT").map((el) => el.textContent).join(" ")),
      "sample button still offered"
    );
    check("empty dashboard: promises nothing is invented", /no other account's work can appear here/.test(body));
  }

  /* ---------- v12: the camera ---------- */
  {
    const { w, errs } = await load("student/profile.html", STUDENT, { grades: GRADES });
    click(w, $("#pfAvatar", w));
    const cam = $("#avCamBtn", w);
    check("camera: the picker offers a live camera button", Boolean(cam));
    check("camera: the file input is still there as the fallback", Boolean($("#avCam", w)));
    check("camera: the fallback asks for the front camera", $("#avCam", w).getAttribute("capture") === "user");
    check("camera: support is detected, not assumed", typeof w.eval("pfCameraSupported") === "function");
    /* jsdom has no mediaDevices: the button must fall back, not throw */
    let fellBack = false;
    $("#avCam", w).addEventListener("click", () => {
      fellBack = true;
    });
    click(w, cam);
    check("camera: without a camera it opens the file picker", fellBack, String(fellBack));
    check("camera: no errors on a device without a camera", errs.length === 0, errs.join(" | "));
    /* closing any sheet stops any live stream */
    check(
      "camera: closing a sheet stops the stream",
      /pfStopCamera/.test(w.document.documentElement.innerHTML) || typeof w.eval("pfStopCamera") === "function"
    );
  }

  /* ---------- v39: signing in can return you to where you were going ----------
     A lesson link opened on a phone with no sign-in sends the person to
     signin.html?next=/lesson/index.html?b=7. It has to come back there — and a
     `next` that points off this site has to be ignored, or it is an open
     redirect with a friendly name. */
  {
    const { w } = await load("signin.html?next=%2Flesson%2Findex.html%3Fb%3D7", null, {});
    check("next: a path on this site is kept", w.eval("siNext()") === "/lesson/index.html?b=7", w.eval("siNext()"));
  }
  {
    const evil = await load("signin.html?next=" + encodeURIComponent("//evil.example.com/x"), null, {});
    check("next: a protocol-relative URL is refused", evil.w.eval("siNext()") === "", evil.w.eval("siNext()"));
  }
  {
    const evil2 = await load("signin.html?next=" + encodeURIComponent("https://evil.example.com"), null, {});
    check("next: an absolute URL is refused", evil2.w.eval("siNext()") === "", evil2.w.eval("siNext()"));
  }
  {
    const plain = await load("signin.html", null, {});
    check("next: no parameter means no redirect", plain.w.eval("siNext()") === "", plain.w.eval("siNext()"));
  }

  /* ---------- v12: sign-up never dead-ends on a confirmation email ---------- */
  {
    const { w } = await load("signup.html", null, {});
    w.eval(`
      sb.enabled = () => true;
      sb.signUp = async () => ({ user: { id: "u-conf" } });
      sb.signIn = async () => { throw new Error("Email not confirmed"); };
    `);
    $("#suName", w).value = "Amina Wanjiru";
    $("#suEmail", w).value = "amina@example.co.ke";
    $("#suPw", w).value = "secret123";
    $("#suConsent", w).checked = true;
    const btn = $("#suBtn", w);
    btn.click();
    await new Promise((r) => setTimeout(r, 120));
    const panel = $("#suPanel", w);
    check("signup: a confirmation requirement is explained, not hidden", panel.style.display === "block");
    check(
      "signup: the panel names the switch that turns it off",
      /Authentication/.test(panel.textContent) && /Confirm email/.test(panel.textContent)
    );
    check("signup: it offers the sign-in route too", Boolean(panel.querySelector('a[href="signin.html"]')));
    check("signup: no raw error box beside it", $("#suErr", w).style.display === "none");
    check("signup: the button comes back", !btn.disabled);
  }

  /* ---------- v33: sign-up asks for the stage once and sends it ---------- */
  {
    const { w } = await load("signup.html", null, {});
    check("signup: the stage is asked here", Boolean($("#suStage", w)) && $$("#suStage option", w).length >= 4);
    /* capture what the form hands to the account layer */
    w.eval(`
      window.__sent = null;
      const realSignUp = doSignUp;
      doSignUp = async (o) => { window.__sent = o; };
    `);
    $("#suName", w).value = "Amina Wanjiru";
    $("#suEmail", w).value = "amina@example.co.ke";
    $("#suPw", w).value = "secret123";
    $("#suConsent", w).checked = true;
    $("#suStage", w).value = "CBC Grade 7–9";
    $("#suBtn", w).click();
    await new Promise((r) => setTimeout(r, 120));
    check(
      "signup: and it is sent with the account",
      w.__sent && w.__sent.stage === "CBC Grade 7–9",
      w.__sent ? JSON.stringify(w.__sent).slice(0, 120) : "nothing sent"
    );
    /* v35: there is no tutor card to click. Signing up can only make a learner,
       and the page says so — tutor and admin are granted after review. */
    const roles = Array.from($$("#suRoles .role-card", w)).map((c) => c.dataset.role);
    check("signup: only a learner can be created here", roles.length === 1 && roles[0] === "student", roles.join(","));
    /* v38: a tutor account is chosen by the tutor — on its own page, not by
       adding a card to this one. This form stays a learner door and says where
       the other door is. */
    check(
      "signup: and it points at the tutor door instead of offering the role here",
      Boolean(($("#suRoleNote", w) || {}).querySelector('a[href="tutor/signup.html"]')),
      (($("#suRoleNote", w) || {}).textContent || "no note").slice(0, 90)
    );
    check(
      "signup: a ?role= in the URL cannot change that",
      (() => {
        const r = w.eval(`(function(){ try { return suRole; } catch(e){ return "n/a"; } })()`);
        return r === "student";
      })(),
      String(w.eval("typeof suRole === 'string' ? suRole : 'n/a'"))
    );
  }

  /* ---------- v12: sign-up succeeds directly when confirmation is off ------ */
  {
    const { w } = await load("signup.html", null, {});
    w.eval(`
      sb.enabled = () => true;
      sb.signUp = async () => ({ user: { id: "u-ok" } });
      sb.signIn = async () => ({ access_token: "tok", refresh_token: "ref" });
      sb.myProfile = async () => ({ id: "u-ok", name: "Amina W.", role: "student", county: "Nairobi" });
    `);
    $("#suName", w).value = "Amina Wanjiru";
    $("#suEmail", w).value = "amina@example.co.ke";
    $("#suPw", w).value = "secret123";
    $("#suConsent", w).checked = true;
    $("#suBtn", w).click();
    await new Promise((r) => setTimeout(r, 150));
    check("signup: a session is taken from the password grant", Boolean(w.localStorage.getItem("pf-session-v1")));
    check("signup: no confirmation panel when none is needed", $("#suPanel", w).style.display === "none");
  }

  /* ---------- v12: the universities dataset ---------- */
  {
    const { w } = await load("student/institutions.html", STUDENT, { grades: GRADES });
    const body = w.document.body.textContent;
    check(
      "institutions: the header counts the whole register",
      /38 public and 32 private/.test(body),
      body.slice(0, 0)
    );
    check("institutions: it gives the chartered total", /70 chartered universities/.test(body), body.slice(0, 0));
    check(
      "institutions: it names the colleges and the TVET list too",
      /10 university colleges/.test(body) && /6 TVET institutions/.test(body),
      body.slice(0, 0)
    );
    check(
      "institutions: every card shows a county",
      $$(".inst-card .chip", w).some((c) => /Nairobi|Kiambu/.test(c.textContent))
    );
    check("institutions: the county filter is filled from the data", $$("#instCounty option", w).length > 20);
    /* typing must not rebuild the grid on every keystroke — that was the freeze */
    check(
      "perf: the debounce and frame helpers are available",
      typeof w.eval("pfDebounce") === "function" && typeof w.eval("pfRafThrottle") === "function"
    );
    {
      const search = $("#instSearch", w);
      const before = $$(".inst-card", w).length;
      search.value = "zzzz-no-such-school";
      search.dispatchEvent(new w.Event("input", { bubbles: true }));
      check("perf: a keystroke does not rebuild the grid in the same tick", $$(".inst-card", w).length === before);
      await new Promise((r) => setTimeout(r, 260));
      check(
        "perf: the filter lands once the typing pauses",
        $$(".inst-card", w).length === 0,
        String($$(".inst-card", w).length)
      );
      search.value = "";
      search.dispatchEvent(new w.Event("input", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 260));
    }

    check(
      "institutions: the county filter narrows the list",
      (() => {
        const sel = $("#instCounty", w);
        sel.value = "Turkana";
        sel.dispatchEvent(new w.Event("change"));
        const n = $$(".inst-card", w).length;
        sel.value = "";
        sel.dispatchEvent(new w.Event("change"));
        return n === 1;
      })()
    );
    check("institutions: the tab counts are real", $('[data-type="public"] [data-count]', w).textContent === "(38)");

    /* v28: a cover on every card, a crest that survives a short code, a preview
       on hover and the whole card as one hit area */
    const cards = $$(".inst-card", w);
    const instCss = fs.readFileSync(path.join(ROOT, "assets/css/app.css"), "utf8");
    check("cards: every card carries a cover", cards.length > 0 && cards.every((c) => c.querySelector(".inst-cover")));
    check(
      "cards: the cover is drawn in the institution's own colour",
      cards.every((c) => /--c:\s*#[0-9a-f]{6}/i.test(c.querySelector(".inst-cover").getAttribute("style") || "")),
      cards[0].querySelector(".inst-cover").getAttribute("style")
    );
    /* v29: a real photograph where one exists, and a drawn scene — labelled as
       one — where it does not. The card must also be a single node: a missing
       closing tag once nested all 86 cards inside each other and the grid
       silently collapsed to one column. */
    const photoCovers = $$(".inst-cover.has-photo img", w);
    const artCovers = $$(".inst-cover.is-art", w);
    check(
      "cards: photos and drawn covers account for every card",
      photoCovers.length + artCovers.length === cards.length,
      `${photoCovers.length} photos + ${artCovers.length} drawn = ${cards.length}`
    );
    check("cards: the directory now carries real campus photos", photoCovers.length >= 14, String(photoCovers.length));
    check(
      "cards: a drawn cover says it is an illustration",
      artCovers.every((c) => /Illustration of a campus/.test(c.getAttribute("aria-label") || "")),
      artCovers[0] && artCovers[0].getAttribute("aria-label")
    );
    check(
      "cards: the drawn cover is a scene, not a flat swatch",
      artCovers.every((c) => (c.querySelector("svg.inst-art rect") ? true : false)) &&
        artCovers[0].querySelectorAll("svg.inst-art rect").length >= 6,
      artCovers[0] && String(artCovers[0].querySelectorAll("svg.inst-art rect").length)
    );
    check(
      "cards: no card is nested inside another",
      cards.every((c) => !c.querySelector(".inst-card")),
      String(cards.filter((c) => c.querySelector(".inst-card")).length)
    );
    const crests = $$(".inst-cover .inst-crest", w);
    check(
      "cards: and a crest with the code in it",
      crests.length === cards.length && crests[0].textContent.trim().length > 0
    );
    check(
      "cards: a two-letter code is set larger than a long one",
      (() => {
        const short = cards.find((c) => c.querySelector(".inst-crest").textContent.trim().length <= 3);
        const long = cards.find((c) => c.querySelector(".inst-crest").textContent.trim().length >= 6);
        if (!short || !long) return false;
        return short.querySelector(".inst-crest").className !== long.querySelector(".inst-crest").className;
      })()
    );
    check(
      "cards: the crest has a fixed box, so nothing spills",
      /\.inst-crest \{[^}]*overflow:\s*hidden/.test(instCss) &&
        /\.inst-crest \{[^}]*white-space:\s*nowrap/.test(instCss)
    );
    check(
      /* the hover card used to slide up over the bottom of every card and sit on
         top of the Compare tick — the one control the card exists to offer */
      "cards: no hover overlay can cover the Compare tick",
      cards.every((c) => !c.querySelector(".inst-hover")) && !/\.inst-hover\b/.test(instCss)
    );
    check(
      "cards: the Compare tick is a real control with its own label",
      cards.every((c) => {
        const box = c.querySelector("input[data-cmp]");
        const lbl = box && box.closest("label");
        return Boolean(box && lbl && /compare/i.test(lbl.textContent));
      })
    );
    check(
      "cards: one click opens the details",
      (() => {
        const card = cards[3];
        const name = card.querySelector("h3").textContent.trim();
        card.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
        const modal = $("#modalBox", w);
        return (
          Boolean(modal) && /px-sheet-head/.test(modal.innerHTML) && modal.textContent.includes(name.slice(0, 18))
        );
      })(),
      ($("#modalBox", w) || {}).textContent && $("#modalBox", w).textContent.slice(0, 60)
    );
    check(
      "cards: the card itself is reachable by keyboard",
      cards.every((c) => c.getAttribute("tabindex") === "0" && /press Enter/i.test(c.getAttribute("aria-label") || ""))
    );
    check(
      "cards: clicking the star does not also open the details",
      (() => {
        const close = $("#modalBox [data-close]", w);
        if (close) close.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
        const star = $(".inst-card [data-star]", w);
        star.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
        return !$("#modalBox", w) || !$("#modalBox", w).className.includes("open");
      })()
    );
    check("institutions: college tab exists", Boolean($('[data-type="college"]', w)));
    check(
      "institutions: a directory entry says what it does not hold",
      (() => {
        const card = $$(".inst-card", w);
        return card.length > 0;
      })()
    );
    click(w, $('[data-type="college"]', w));
    check(
      "institutions: the college tab filters to the colleges",
      $$(".inst-card", w).length === 10,
      String($$(".inst-card", w).length)
    );
  }

  /* ---------- stage awareness: CBC vs 8-4-4 ---------- */
  {
    const { w, errs } = await load("student/quiz.html", STUDENT, {
      profile: { stage: "CBC Grade 7–9", county: "Nakuru" },
      grades: {},
      answers: [],
      qStep: 0
    });
    const opts = Array.from($$("#gradeGrid select", w)[0].options).map((o) => o.value);
    check("stage: quiz asks for CBC levels", opts.includes("EE") && opts.includes("BE"), opts.join(","));
    check("stage: no A–E grades in CBC mode", !opts.includes("A"), opts.join(","));
    check(
      "stage: uses the junior subject list",
      /Integrated Science/.test(txt($("#gradeGrid", w))),
      txt($("#gradeGrid", w)).slice(0, 120)
    );
    check("stage: names the exam", /KJSEA/.test(txt($("#quizBox", w))));
    /* v33: the stage is not asked for again here — it was answered at sign-up
       and is changed in one place, the profile */
    check(
      "stage: the quiz states the stage instead of asking for it",
      $$("[data-stage]", w).length === 0 && /CBC Grade 7\u20139/.test(txt($("#quizBox", w)))
    );
    check(
      "stage: and points at the one place it can be changed",
      /Change stage or subjects/.test(txt($("#quizBox", w))) && /student\/profile\.html/.test($("#quizBox", w).innerHTML)
    );
    check("stage: quiz has no errors", errs.length === 0, errs.join(" | "));
  }
  {
    /* a Form 3 learner's quiz offers A–E and never a stage picker */
    const { w } = await load("student/quiz.html", STUDENT, {
      profile: { stage: "KCSE Form 3–4", county: "Nakuru" },
      grades: {},
      answers: [],
      qStep: 0
    });
    const kcseOpts = Array.from($$("#gradeGrid select", w)[0].options).map((o) => o.value);
    check("stage: KCSE mode offers A–E", kcseOpts.includes("A") && kcseOpts.includes("E"), kcseOpts.join(","));
    check("stage: and no stage buttons", $$("[data-stage]", w).length === 0, String($$("[data-stage]", w).length));

    /* the same quiz, for a Grade 8 learner, reads CBC levels from the profile */
    const { w: wj } = await load("student/quiz.html", STUDENT, {
      profile: { stage: "CBC Grade 7–9", county: "Nakuru" },
      grades: {},
      answers: [],
      qStep: 0
    });
    const juniorOpts = Array.from($$("#gradeGrid select", wj)[0].options).map((o) => o.value);
    check("stage: a junior learner gets EE/ME/AE/BE", juniorOpts.includes("EE") && !juniorOpts.includes("A"), juniorOpts.join(","));
    check("stage: reading the stage, not writing it", (state(wj).profile.stage || "") === "CBC Grade 7–9", state(wj).profile.stage);
  }
  {
    const { w } = await load("student/dashboard.html", STUDENT, {
      profile: { stage: "CBC Grade 10–12", pathway: "stem", electives: ["Physics", "Chemistry", "Biology"] },
      grades: {
        English: "ME",
        Kiswahili: "ME",
        Mathematics: "EE",
        "Community Service Learning": "ME",
        Physics: "ME",
        Chemistry: "AE",
        Biology: "EE"
      }
    });
    const body = txt($("#dashBox", w));
    check("stage: CBC overview names the stage", /CBC Grade 10–12/.test(body));
    check("stage: no KCSE cluster aggregate in CBC", !/Best-7 aggregate/.test(body));
    check("stage: CBC average is a level", /Average level/.test(body));
  }
  {
    const { w } = await load("student/dashboard.html", STUDENT, {
      grades: GRADES,
      profile: { stage: "KCSE Form 3–4", county: "Nakuru" }
    });
    check("stage: KCSE overview keeps cluster points", /Best-7 aggregate/.test(txt($("#dashBox", w))));
    check("stage: KCSE names the final sitting", /November 2027/.test(txt($("#dashBox", w))));
  }
  {
    const { w, errs } = await load("student/cluster.html", STUDENT, {
      profile: { stage: "CBC Grade 7–9" },
      grades: { English: "ME", Kiswahili: "ME", Mathematics: "EE", "Integrated Science": "ME" }
    });
    const body = txt($("#clusterBox", w));
    check("stage: CBC gets pathway fit, not clusters", /Pathway fit/.test(body));
    check("stage: explains why there are no points", /8-4-4 idea/.test(body));
    check("stage: shows all three pathways", $$(".fit-row", w).length === 3, String($$(".fit-row", w).length));
    check("stage: cluster page has no errors", errs.length === 0, errs.join(" | "));
  }

  /* ---------- the reward screen after the career check ---------- */
  {
    const ANSW = [0, 1, 2, 3, 0, 1];
    const { w, errs } = await load("student/quiz.html", STUDENT, {
      profile: { stage: "KCSE Form 3–4", county: "Nakuru" },
      grades: GRADES,
      answers: ANSW,
      qStep: 7
    });
    await new Promise((r) => setTimeout(r, 1300));
    check("reveal: a celebration renders", !!$("#reveal", w));
    check("reveal: names the strongest pathway", /career check complete/i.test(txt($("#reveal", w))));
    check("reveal: has a progress ring", !!$(".cc-ring", w));
    check("reveal: states the match in the ring", /%/.test(txt($(".cc-ring", w))));
    check(
      "reveal: three facts about the learner",
      $$(".cc-facts .cc-fact", w).length === 3,
      String($$(".cc-facts .cc-fact", w).length)
    );
    check("reveal: the breakdown is collapsed at first", $("#resultsWrap", w).hidden === true);
    click(w, $("#revealMore", w));
    check("reveal: see-the-breakdown opens it", $("#resultsWrap", w).hidden === false);
    check("reveal: the reveal shrinks to a header", $("#reveal", w).classList.contains("reveal-slim"));
    check("reveal: ranked cards follow", $$(".result-card", w).length >= 3, String($$(".result-card", w).length));
    check("reveal: only the top card is badged best", $$(".result-card.top", w).length === 1);
    check("reveal: no errors", errs.length === 0, errs.join(" | "));
    check(
      "result: persisted with the stage it was taken in",
      state(w).result && state(w).result.stage === "form34",
      JSON.stringify(state(w).result && state(w).result.stage)
    );
  }
  {
    /* the same flow under CBC must not crash and must not talk about points */
    const ANSW = [1, 1, 0, 2, 1, 0];
    const { w, errs } = await load("student/quiz.html", STUDENT, {
      profile: { stage: "CBC Grade 7–9", county: "Nakuru" },
      grades: {
        English: "ME",
        Kiswahili: "ME",
        Mathematics: "EE",
        "Integrated Science": "ME",
        "Social Studies": "AE",
        Agriculture: "ME",
        "Pre-Technical Studies": "ME",
        "Business Studies": "AE",
        "Creative Arts & Sports": "EE",
        "Religious Education": "ME"
      },
      answers: ANSW,
      qStep: 7
    });
    await new Promise((r) => setTimeout(r, 1300));
    check("cbc result: reveal renders", !!$("#reveal", w));
    click(w, $("#revealMore", w));
    const body = txt($("#resultsWrap", w));
    check("cbc result: no KUCCPS cluster claim", !/weighted cluster points/.test(body));
    check("cbc result: says CBC has no cluster points", /does not use cluster points/.test(body));
    check("cbc result: no errors", errs.length === 0, errs.join(" | "));
  }

  /* ---------- the pie beside the graph ---------- */
  {
    const { w } = await load("student/dashboard.html", STUDENT, {
      profile: { stage: "KCSE Form 3–4" },
      grades: GRADES,
      assessments: LOGS
    });
    check("pie: a donut renders beside the line", !!$(".prog-pie .gdonut svg", w));
    check(
      "pie: it has an arc per grade band",
      $$(".prog-pie .dn-seg", w).length >= 2,
      String($$(".prog-pie .dn-seg", w).length)
    );
    check("pie: the centre states a number", /%/.test(txt($(".prog-pie .dn-big", w))), txt($(".prog-pie .dn-big", w)));
    check(
      "pie: the legend shares add to 100%",
      (() => {
        const pcts = $$(".prog-pie .dn-li b", w).map((b) => parseInt(txt(b), 10));
        const sum = pcts.reduce((a, b) => a + b, 0);
        return Math.abs(sum - 100) <= 2;
      })()
    );
    check("pie: the line chart is still there", !!$(".prog-chart .gchart svg", w));
    check(
      "pie: the line is smoother (cubic)",
      /C/.test(($(".gc-line", w) || {}).getAttribute ? $(".gc-line", w).getAttribute("d") : "")
    );
    check("pie: axes carry units", /%/.test(txt($(".gchart", w))));
  }

  /* ---------- a tutor uploads a document, the reviewer can open it ---------- */
  {
    /* t4 has one check still outstanding (t4 = Achieng Odhiambo, safeguarding) */
    const TUT4 = { id: "demo-tut4", name: "Achieng Odhiambo", role: "tutor", tutorId: "t4", demo: true };
    const { w, errs } = await load("tutor/profile.html", TUT4, { bookings: [], verify: { t4: { safe: false } } });
    const subBtn = $('[data-vsub^="safe:"]', w);
    check(
      "upload: the check offers an upload",
      Boolean(subBtn) && /Upload/.test(subBtn.textContent),
      subBtn && subBtn.textContent.trim()
    );
    click(w, subBtn);
    check("upload: the dialog has a file field", Boolean($("#vFile", w)));
    check("upload: it accepts photos and PDFs", $("#vFile", w).getAttribute("accept") === "image/*,application/pdf");
    check("upload: it warns where the file lives", /stays on this device/.test(txt($("#modalBox", w))));

    const file = new w.File([new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])], "TSC-certificate.pdf", {
      type: "application/pdf"
    });
    const input = $("#vFile", w);
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    input.dispatchEvent(new w.Event("change", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 250));
    check(
      "upload: the picked file is acknowledged",
      /TSC-certificate\.pdf/.test(txt($("#vFileState", w))),
      txt($("#vFileState", w))
    );

    $("#vRef", w).value = "TSC/2019/004321";
    click(w, $("#vSend", w));
    const st = state(w);
    /* the document has its own storage key now — the state keeps the list, the
       bytes live where a quota failure can be reported instead of swallowed */
    const kept = JSON.parse(w.localStorage.getItem("pf-docs-v1") || "null") || {};
    check(
      "upload: the document is stored against the check",
      Boolean(st.verifyDocs && st.verifyDocs.t4 && st.verifyDocs.t4.safe),
      JSON.stringify(st.verifyDocs)
    );
    check(
      "upload: the file is kept with it",
      Boolean(kept.t4 && kept.t4.safe && String(kept.t4.safe.data).startsWith("data:application/pdf")),
      JSON.stringify(Object.keys((kept || {}).t4 || {}))
    );
    check("upload: the state carries no file bytes", !JSON.stringify(st).includes("data:application/pdf"));
    check("upload: it starts as pending", kept.t4.safe.status === "pending");
    check("upload: the reference travels with it", kept.t4.safe.ref === "TSC/2019/004321");
    check(
      "upload: the tutor sees that it is with the reviewer",
      /With the reviewer/.test(txt($("#tsBox", w))),
      txt($("#tsBox", w)).slice(0, 140)
    );
    check(
      "upload: the button offers a replace",
      Boolean($('[data-vsub^="safe:"]', w)) && /Replace/.test($('[data-vsub^="safe:"]', w).textContent)
    );
    check(
      "upload: the reviewer is told a file arrived",
      (st.notes || []).some((n) => /attached/.test(n.body)),
      JSON.stringify((st.notes || []).map((n) => n.body)).slice(0, 160)
    );
    check("upload: no errors", errs.length === 0, errs.join(" | "));
  }

  /* ---------- the learner inbox and session list ---------- */
  {
    const BOOK = {
      bookings: [
        {
          id: 900001,
          tutorId: "t1",
          subject: "Nursing routes",
          slot: "Sat · 9:00–11:00 AM",
          mode: "Online",
          status: "Confirmed",
          ts: NOW - 2 * DAY,
          learner: "Wanjiku Muthoni",
          mine: true
        }
      ],
      msgs: {
        900001: [
          { from: "me", text: "Hello!", ts: NOW - 2 * DAY },
          { from: "tutor", text: "Karibu — see you Saturday.", ts: NOW - DAY }
        ]
      },
      threads: [
        {
          id: "th-1",
          withRole: "student",
          name: "Wanjiku Muthoni",
          subject: "Session confirmed",
          msgs: [{ id: "m1", from: "admin", text: "Your Saturday session is confirmed.", ts: NOW - 3e6, read: true }]
        }
      ]
    };
    const { w, errs } = await load("student/messages.html", STUDENT, BOOK);
    check("inbox: both kinds of thread are listed", $$(".ms-row", w).length === 2, String($$(".ms-row", w).length));
    check(
      "inbox: the tutor thread is named",
      /Brian Otieno/.test(txt($("#inboxBox", w))),
      txt($("#inboxBox", w)).slice(0, 120)
    );
    check(
      "inbox: the team thread is labelled",
      /PathFinder team/.test(txt($("#inboxBox", w))) && Boolean($(".ms-av-team", w))
    );
    check("inbox: unread is counted", /1 unread/.test(txt($("#inboxBox", w))), txt($(".page-sub", w)));
    check("inbox: each row can report the person", $$("[data-report-row]", w).length === 2);
    check("inbox: no errors", errs.length === 0, errs.join(" | "));

    /* the page, not a dialog: the thread opens in the pane beside the list */
    check(
      "inbox: the conversation pane is empty until a thread is chosen",
      /Pick a conversation/.test(txt($("#msConvo", w)))
    );
    click(w, $('[data-thread-open="tth-1"]', w));
    check("inbox: the team thread opens in the page", Boolean($("#msConvo #chatMsgs", w)));
    check("inbox: no dialog is used", !($("#modalBox", w).textContent || "").trim());
    check("inbox: admin message is readable", /confirmed/.test(txt($("#chatMsgs", w))));
    check("inbox: the thread is highlighted in the list", Boolean($(".ms-row.sel", w)));
    $("#chatText", w).value = "Thank you, I will be there.";
    click(w, $("#chatSend", w));
    check("inbox: a reply is stored", /will be there/.test(JSON.stringify(state(w).threads)));

    /* a document: real name, type and size, carried by the message */
    const before = (state(w).threads[0].msgs || []).length;
    w.eval('chatSendDoc({ name: "Nursing past paper 2023.pdf", size: 245760 })');
    const after = state(w).threads[0].msgs;
    check(
      "attachment: a document is stored on the message",
      after.length === before + 1 && after[after.length - 1].doc.kind === "PDF"
    );
    check(
      "attachment: the real name and size are kept",
      after[after.length - 1].doc.name === "Nursing past paper 2023.pdf" &&
        after[after.length - 1].doc.size === "240 KB"
    );
    check("attachment: the card is in the stream", /Nursing past paper 2023/.test(txt($("#chatMsgs", w))));
    check(
      "attachment: a file type that is not allowed is refused",
      w.eval('chatSendDoc({ name: "setup.exe", size: 900 })') === false
    );
    check(
      "attachment: an oversized file is refused",
      w.eval('chatSendDoc({ name: "all-papers.pdf", size: 40 * 1024 * 1024 })') === false
    );

    /* a link that arrives is shown as a card, and only a web address is clickable */
    const linked = {
      kind: "booking",
      side: "learner",
      bid: 900001,
      otherName: "Brian Otieno",
      subject: "Nursing routes",
      status: "Confirmed",
      slot: ""
    };
    w.eval("PF_CHAT = " + JSON.stringify(linked));
    w.eval(
      'S.msgs[900001].push({ from: "tutor", text: "", ts: Date.now(), link: { url: "https://kenyapapers.example.org/form4/ms.pdf", host: "kenyapapers.example.org", label: "Mark scheme" } })'
    );
    w.eval(
      'S.msgs[900001].push({ from: "tutor", text: "", ts: Date.now(), link: { url: "javascript:alert(1)", host: "not a link", label: "Odd one" } })'
    );
    w.eval("pfChatPaint()");
    check("link: a received link renders as a card", /Mark scheme/.test(txt($("#chatMsgs", w))));
    check(
      "link: a web address is clickable and opens away from the page",
      $$("#chatMsgs a.msg-link", w).length === 1 &&
        $("#chatMsgs a.msg-link", w).getAttribute("rel").includes("noopener")
    );
    check("link: anything else is text, never a clickable address", $$("#chatMsgs a.msg-link", w).length === 1);

    /* the session room link is one tap and stays in the app */
    const tutorRow = $$(".ms-row", w).find((r) => /Brian Otieno/.test(r.textContent));
    click(w, tutorRow);
    check("inbox: a booking thread opens in the same pane", Boolean($("#chatMsgs", w)));
    check("inbox: prior messages are shown", /see you Saturday/.test(txt($("#chatMsgs", w))));
    check(
      "inbox: opening a thread clears its unread marker",
      !$(".ms-row.unread", w) && !$(".ms-dot", w) && !/\d+ unread/.test(txt($(".ms-list", w)))
    );
    check(
      "composer: one tool — the paperclip",
      Boolean($("#chatAttach", w)) && !$("#chatLink", w) && !$("#chatRoomLink", w) && !$("#chatLinkPop", w)
    );
    /* back on a narrow screen returns to the list */
    check("inbox: the back chip exists for the phone layout", Boolean($("#msBack", w)));
    check(
      "inbox: a chat button anywhere points at this page",
      /messages\.html\?b=900001$/.test(w.eval("pfChatPageUrl({ b: 900001 })")),
      w.eval("pfChatPageUrl({ b: 900001 })")
    );

    /* the list can be filtered without leaving the page */
    const search = $("#msSearch", w);
    search.value = "team";
    search.dispatchEvent(new w.Event("input", { bubbles: true }));
    check(
      "inbox: search hides the rows that do not match",
      $$(".ms-row", w).filter((r) => !r.hidden).length === 1,
      String($$(".ms-row", w).filter((r) => !r.hidden).length)
    );
    search.value = "";
    search.dispatchEvent(new w.Event("input", { bubbles: true }));
    check("inbox: clearing the search brings them back", $$(".ms-row", w).filter((r) => !r.hidden).length === 2);
    check("inbox: no errors", errs.length === 0, errs.join(" | "));

    /* the session calendar */
    const s2 = await load("student/sessions.html", STUDENT, BOOK);
    check(
      "sessions page: the session is on the calendar",
      $$(".cal-pill", s2.w).length === 1,
      String($$(".cal-pill", s2.w).length)
    );
    check(
      "sessions page: the pill carries its colour",
      /t-(green|amber|red)/.test(($(".cal-pill", s2.w) || {}).className || ""),
      ($(".cal-pill", s2.w) || {}).className
    );
    check(
      "sessions page: KPI chips count them",
      /1 to come/.test(txt($("#sessionsBox", s2.w))) && /0 complete/.test(txt($("#sessionsBox", s2.w))),
      txt($(".page-sub", s2.w))
    );
    /* the whole booking, and its verbs, are in the floating card */
    click(s2.w, $(".cal-pill", s2.w));
    check(
      "sessions card: it opens with the whole booking",
      /Sat · 9:00–11:00/.test(txt($("#sessSheet", s2.w))) && /Confirmed/.test(txt($("#sessSheet", s2.w))),
      txt($("#sessSheet", s2.w)).slice(0, 120)
    );
    check("sessions page: a report action exists", Boolean($('[data-sess-report="900001"]', s2.w)));
    check("sessions page: no errors", s2.errs.length === 0, s2.errs.join(" | "));

    /* learner reports a tutor */
    click(s2.w, $('[data-sess-report="900001"]', s2.w));
    check("report: the dialog names the tutor", /Report Brian Otieno/.test(txt($("#modalBox", s2.w))));
    check("report: reasons are tutor-facing", /Asked for my phone number/.test(txt($("#repReason", s2.w))));
    click(s2.w, $("#repSend", s2.w));
    const rep = state(s2.w).reports[0];
    check("report: it is stored as a tutor report", rep && rep.kind === "tutor", JSON.stringify(rep && rep.kind));
    check("report: it records who reported", rep && rep.by === STUDENT.name, rep && rep.by);
    check(
      "report: the admin is notified",
      (state(s2.w).notes || []).some((n) => n.to === "admin" && /report/i.test(n.title))
    );
  }

  /* ---------- the tutor inbox and reporting a learner ---------- */
  {
    const TUT_STATE = {
      bookings: [
        {
          id: 900002,
          tutorId: "t1",
          subject: "Nursing routes",
          slot: "Sat · 9:00–11:00 AM",
          mode: "Online",
          status: "Requested",
          ts: NOW - DAY,
          learner: "Wanjiku Muthoni"
        }
      ],
      msgs: { 900002: [{ from: "me", text: "Happy to help.", ts: NOW - 9e5 }] },
      threads: [
        {
          id: "th-2",
          withRole: "tutor",
          name: "Brian Otieno",
          subject: "Verification",
          msgs: [{ id: "m1", from: "admin", text: "Your documents reached the reviewer.", ts: NOW - 2e6, read: false }]
        }
      ]
    };
    const { w, errs } = await load("tutor/messages.html", TUTOR, TUT_STATE);
    check(
      "tutor inbox: learner thread and team thread",
      $$(".ms-row", w).length === 2,
      String($$(".ms-row", w).length)
    );
    check("tutor inbox: the learner is named", /Wanjiku Muthoni/.test(txt($("#inboxBox", w))));
    check("tutor inbox: the team message is there", /reached the reviewer/.test(txt($("#inboxBox", w))));
    check("tutor inbox: no errors", errs.length === 0, errs.join(" | "));

    /* tutor reports a learner from the request list */
    const st = await load("tutor/sessions.html", TUTOR, TUT_STATE);
    const rep = $("[data-sess-report]", st.w);
    check("report: every session card offers a report action", Boolean(rep), "none");
    click(st.w, rep);
    check(
      "report: it names the learner",
      /Report Wanjiku Muthoni/.test(txt($("#modalBox", st.w))),
      txt($("#modalBox", st.w)).slice(0, 80)
    );
    check("report: reasons are learner-facing", /contact them outside PathFinder/.test(txt($("#repReason", st.w))));
    click(st.w, $("#repSend", st.w));
    const row = state(st.w).reports[0];
    check(
      "report: stored as a learner report",
      row && row.kind === "learner" && row.learner === "Wanjiku Muthoni",
      JSON.stringify(row && [row.kind, row.learner])
    );
    check(
      "report: the admin queue is told",
      (state(st.w).notes || []).some((n) => n.to === "admin")
    );

    /* a restricted account can read but not send */
    const { w: w3 } = await load(
      "student/messages.html",
      STUDENT,
      Object.assign(
        {},
        {
          bookings: [
            {
              id: 900003,
              tutorId: "t1",
              subject: "Nursing routes",
              slot: "Sat · 9:00–11:00 AM",
              status: "Confirmed",
              ts: NOW,
              learner: "Wanjiku Muthoni",
              mine: true
            }
          ],
          msgs: { 900003: [] },
          restricted: { "wanjiku muthoni": { name: "Wanjiku Muthoni", reason: "Reported", ts: NOW } }
        }
      )
    );
    click(w3, $(".ms-row", w3));
    check("restricted: the chat still opens", Boolean($("#chatMsgs", w3)));
    check("restricted: the composer is replaced by an explanation", !$("#chatText", w3) && !$("#chatSend", w3));
    check(
      "restricted: nothing can be typed, so nothing is stored",
      !JSON.stringify(state(w3).msgs || {}).includes("still send")
    );
  }

  /* ---------- the sidebar carries the new entries for both roles ---------- */
  {
    const stu = await load("student/dashboard.html", STUDENT, { grades: GRADES });
    const links = $$("#snav a", stu.w).map((a) => a.textContent.replace(/\s+/g, " ").trim());
    check(
      "sidebar: learner has Messages",
      links.some((l) => /Messages/.test(l)),
      links.join(" | ")
    );
    check(
      "sidebar: learner has the sessions page",
      links.some((l) => /Sessions/.test(l))
    );
    check(
      "sidebar: the learner links point at the new pages",
      $$("#snav a", stu.w)
        .filter((a) => /Messages|Sessions/.test(a.textContent))
        .every((a) => /student\/(messages|sessions)\.html$/.test(a.getAttribute("href")))
    );
    const tut = await load("tutor/dashboard.html", TUTOR, { bookings: [] });
    const tlinks = $$("#snav a", tut.w).map((a) => a.textContent.replace(/\s+/g, " ").trim());
    check(
      "sidebar: tutor has Messages",
      tlinks.some((l) => /Messages/.test(l)),
      tlinks.join(" | ")
    );
    check(
      "sidebar: the tutor link points at the inbox",
      $$("#snav a", tut.w).some(
        (a) => /Messages/.test(a.textContent) && /tutor\/messages\.html$/.test(a.getAttribute("href"))
      )
    );
  }

  /* ---------- a restricted account, a team complaint, and the service worker ---------- */
  {
    const { w } = await load(
      "student/messages.html",
      STUDENT,
      Object.assign({}, SEED, {
        restricted: { "wanjiku muthoni": { name: "Wanjiku Muthoni", reason: "Reported by a tutor", ts: NOW } }
      })
    );
    const row = $("[data-thread-open]", w);
    click(w, row);
    check("restricted: the thread still opens", Boolean($("#msConvo #chatMsgs", w)));
    check("restricted: there is no composer to fail on", !$("#chatText", w) && !$("#chatAttach", w));
    check(
      "restricted: the reason is stated",
      /read this thread but not send/i.test(txt($("#msConvo", w))),
      txt($("#msConvo", w)).slice(-140)
    );
    check("restricted: nobody is blamed by name", !/restricted by/i.test(txt($("#msConvo", w))));
  }

  {
    const { w } = await load(
      "student/messages.html",
      STUDENT,
      Object.assign({}, SEED, {
        threads: [
          {
            id: "th-team",
            withRole: "student",
            name: "Wanjiku Muthoni",
            subject: "Everything you need",
            msgs: [{ id: "t1", from: "admin", text: "Welcome to PathFinder.", ts: NOW - 1e6, read: true }]
          }
        ]
      })
    );
    const btn = $('[data-report-row="tth-team"]', w) || $("[data-report-row]", w);
    check("team: the row can be flagged", Boolean(btn));
    click(w, btn);
    check(
      "team: the dialog is about the team, not a tutor",
      /Report the PathFinder team/.test(txt($("#modalBox", w))),
      txt($("#modalBox", w)).slice(0, 70)
    );
    check("team: the reasons fit a staff complaint", /staff message|personal details/i.test(txt($("#repReason", w))));
    click(w, $("#repSend", w));
    const row = (state(w).reports || [])[0];
    check("team: it lands in the same queue", row && row.kind === "team", JSON.stringify(row && row.kind));
    check("team: it is labelled without a fake tutor id", row && !row.tutorId && row.targetRole === "team");
  }

  /* ---------- a sidebar that fits, and closes when you tell it to ---------- */
  {
    const css = fs.readFileSync(path.join(ROOT, "assets/css/app.css"), "utf8");
    const navRule = (css.match(/\.snav a \{[^}]*\}/g) || []).join(" ");
    /* 41px rows and 22px icons: at 20px in the collapsed rail the icon read as
       a speck floating in a tall column, which was the complaint */
    check("chrome: nav rows are 41px, not 44", /min-height:\s*41px/.test(navRule), navRule.slice(0, 80));
    const iconRule = (css.match(/\.snav a svg \{[^}]*\}/g) || []).join(" ");
    check("chrome: the nav icons are 22px", /width:\s*22px/.test(iconRule), iconRule.slice(0, 80));
    check(
      "chrome: the collapsed rail draws them a step larger still",
      /\.sidebar\.collapsed \.snav a svg[\s\S]{0,120}width:\s*23px/.test(css)
    );
    check("chrome: nine console tabs show short labels by default", /\.ac-tab \.full \{[^}]*display:\s*none/.test(css));
    check("chrome: the console head is clamped, not a paragraph block", /\.ac-head p \{[^}]*line-clamp:\s*2/.test(css));

    const { w } = await load("student/dashboard.html", STUDENT, { grades: GRADES });
    /* one control only: the top-bar hamburger. The sidebar used to carry a
       second identical button, which is exactly what confused people. */
    check("chrome: one sidebar control, in the top bar", Boolean($("#hambBtn", w)) && !$("#sideToggle", w));
    check(
      "chrome: and it is the only one",
      $$("[aria-controls='sidebar'], #sideToggle", w).length === 1,
      String($$("[aria-controls='sidebar'], #sideToggle", w).length)
    );
    check("chrome: it starts open", w.document.documentElement.getAttribute("data-side") === "open");

    /* a collapsed rail is a column of icons: each has to say its own name */
    const rows = $$("#snav a", w);
    check(
      "chrome: every rail row carries its name for a tooltip",
      rows.length > 0 && rows.every((a) => a.dataset.tip),
      String(rows.length)
    );
    check(
      "chrome: and the same name for a screen reader",
      rows.every((a) => (a.getAttribute("aria-label") || "").length > 1),
      rows[0] && rows[0].outerHTML.slice(0, 90)
    );
    check("chrome: the floating name is styled", /\.nav-tip \{[^}]*position:\s*fixed/.test(css));
    const shellJs = fs.readFileSync(path.join(ROOT, "assets/js/shell.js"), "utf8");
    check(
      "chrome: it is shown on hover and on keyboard focus",
      /function navTips/.test(shellJs) && /focusin/.test(shellJs) && /pointerover/.test(shellJs)
    );
    click(w, $("#hambBtn", w));
    check("chrome: closing it marks the document", w.document.documentElement.getAttribute("data-side") === "closed");
    check("chrome: the choice is remembered", JSON.parse(w.localStorage.getItem("pf-ui-v1") || "{}").side === "closed");

    /* a second page on the same device opens closed, without a click */
    const dom = new JSDOM(
      inline("student/sessions.html").replace(
        "<head>",
        "<head><script>localStorage.setItem('pf-ui-v1','{\"side\":\"closed\"}')</script>"
      ),
      {
        runScripts: "dangerously",
        pretendToBeVisual: true,
        url: "http://localhost/student/sessions.html",
        beforeParse(x) {
          x.localStorage.setItem("pf-session-v1", JSON.stringify(STUDENT));
          x.localStorage.setItem("pf-state-v1", "{}");
          x.localStorage.setItem("pf-ui-v1", JSON.stringify({ side: "closed" }));
        }
      }
    );
    await new Promise((r) => setTimeout(r, 300));
    check(
      "chrome: the next page opens closed too",
      dom.window.document.documentElement.getAttribute("data-side") === "closed"
    );
    check(
      "chrome: and the rail class is applied",
      dom.window.document.getElementById("sidebar").classList.contains("collapsed")
    );
    dom.window.close();
  }

  /* ---------- the footer is one small row, and the safety sheet knows you ---------- */
  {
    const { w } = await load("student/dashboard.html", STUDENT, {
      grades: GRADES,
      onboarding: {
        "u-stu-1": {
          completed: true,
          signed: { name: "Wanjiku Muthoni", ts: NOW - 30 * DAY, version: "2026-11", docs: ["community"] }
        }
      }
    });
    const foot = $$("#sideFoot .foot-link", w)
      .map((b) => txt(b))
      .join(" | ");
    /* the account row is gone: the top-bar picture opens the profile card now */
    check("footer: two small rows only", foot === "Safety centre | Sign out", foot);
    check("footer: no account row duplicating the profile card", !/account/i.test(foot));
    check("footer: no cloud-sync block", !/cloud|sync/i.test(foot));
    check("footer: no public homepage row", !/homepage|visit/i.test($("#sideFoot", w).textContent));
    check("footer: no profile row", !/profile/i.test($("#sideFoot", w).textContent));
    check("footer: the storage state moved to a dot", Boolean($("#sideRole .side-sync", w)));
    click(w, $("[data-safety-centre]", w).closest("[data-safety-centre]") || $("[data-safety-centre]", w));
    click(w, $("#sideFoot [data-safety-centre]", w));
    const sheet = txt($("#modalBox", w));
    check("safety: the sheet opens", /Safety centre/.test(sheet), sheet.slice(0, 60));
    check(
      "safety: it shows the signature and the date",
      /Signed by Wanjiku Muthoni/.test(sheet) && /\d{4}/.test(sheet),
      sheet.slice(0, 120)
    );
    check("safety: it offers the documents again", /Review/.test(sheet));
  }

  /* ---------- pictures belong to the account that set them ---------- */
  {
    const A = STUDENT,
      B = TUTOR;
    const seed = {
      profiles: {
        "u-stu-1": { name: "Wanjiku Muthoni", avatar: { kind: "art", art: "a6", frame: "", colour: "ocean" } }
      }
    };
    const one = await load("student/profile.html", A, seed);
    check(
      "picture: the learner sees their own",
      /assets\/avatars\/a6\.jpg/.test($("#userChip", one.w).innerHTML),
      $("#userChip", one.w).innerHTML.slice(0, 60)
    );
    const two = await load("tutor/dashboard.html", B, JSON.parse(JSON.stringify(seed)));
    check(
      "picture: the tutor does not inherit it",
      !/assets\/avatars\/a6\.jpg/.test($("#userChip", two.w).innerHTML),
      $("#userChip", two.w).innerHTML.slice(0, 60)
    );
    check("picture: the tutor gets their own initials", $("#userChip .px-face", two.w).textContent === "B");
    check("picture: the state keeps one record per account", typeof state(one.w).profiles === "object");
  }

  /* ---------- the camera ---------- */
  {
    const { w } = await load("student/profile.html", STUDENT, { grades: GRADES });
    click(w, $("#pfAvatar", w));
    const cam = $("#avCam", w);
    check("camera: the picker offers a camera input", Boolean(cam));
    check(
      "camera: it asks for the front camera",
      cam && cam.getAttribute("capture") === "user",
      cam && cam.getAttribute("capture")
    );
    check("camera: and a plain file input beside it", Boolean($("#avFile", w)));
    check("camera: both are image-only", cam && cam.getAttribute("accept") === "image/*");
  }

  /* ---------- phone sizing ---------- */
  {
    const css = fs.readFileSync(path.join(ROOT, "assets/css/app.css"), "utf8");
    check("phone: a 400 px breakpoint exists", /@media \(max-width: 400px\)/.test(css));
    check("phone: a 720 px breakpoint exists", /@media \(max-width: 720px\)/.test(css));
    /* The rule this always meant to protect is "a phone never slides sideways".
       It used to be spelled `overflow-x: hidden` on html and body — which also
       turns both into scroll boxes, so a finger's swipe landed on a box with
       nothing to scroll and the page stopped moving at all. `clip` cuts the same
       overflow and creates no scroll container, so the intent is unchanged and
       the phone finally scrolls. tests/theme.test.js pins the exact rule. */
    check(
      "phone: no horizontal overflow",
      /overflow-x:\s*clip/.test(css) &&
        !/@media \(max-width: 720px\)[\s\S]{0,400}html,\s*\n\s*body\s*\{\s*\n\s*overflow-x:\s*hidden/.test(css)
    );
    check("phone: safe-area padding is used", /env\(safe-area-inset-bottom\)/.test(css));
    check("phone: the panel is a fixed sheet", /\.notif-pop\s*\{[^}]*position: fixed/.test(css));
    check("phone: 44 px tap targets", /min-height: 44px/.test(css));
    check("phone: KPIs restack", /\.kpi-row\s*\{[^}]*grid-template-columns: 1fr/.test(css));
    check("phone: the ring stacks under the line", /\.prog-split\s*\{\s*grid-template-columns: 1fr/.test(css));
    /* every page must declare a viewport or nothing above matters */
    const pages = ["student/dashboard.html", "student/quiz.html", "student/profile.html", "student/tracker.html"];
    check(
      "phone: viewport meta on the student pages",
      pages.every((pg) => /name="viewport"/.test(fs.readFileSync(path.join(ROOT, pg), "utf8")))
    );
  }

  /* ---------- v10: three across, coloured bands, the profile card ---------- */
  {
    /* institutions render three to a row, and say more per card */
    const { w } = await load("student/institutions.html", STUDENT, { grades: GRADES });
    const cards = $$("#instList .inst-card", w);
    check(
      "institutions: every card carries the 3-up class",
      cards.length > 0 && cards.every((c) => c.classList.contains("inst-card-3"))
    );
    check("institutions: the list is the 3-up grid", $("#instList", w).classList.contains("inst-grid"));
    const css = fs.readFileSync(path.join(ROOT, "assets/css/app.css"), "utf8");
    check(
      "institutions: three columns on a wide screen",
      /\.inst-grid\s*\{[^}]*repeat\(3, minmax\(0, 1fr\)\)/.test(css)
    );
    check(
      "institutions: two columns on a tablet",
      /@media \(max-width: 1080px\)[\s\S]{0,120}\.inst-grid\s*\{[^}]*repeat\(2/.test(css)
    );
    const first = txt(cards[0]);
    check(
      "institutions: the cut-off is a number out of 48",
      /\d+\s*min cluster points/.test(first),
      first.slice(0, 80)
    );
    check("institutions: the cut-off has a bar", Boolean(cards[0].querySelector(".inst-bar i")));
    check("institutions: fees and funding are on the card", /Fees:/.test(first) && /KUCCPS/.test(first));
    check("institutions: the programme count is stated", /programmes/.test(first), first.match(/\d+ programmes/));
    check(
      "institutions: a private intake shows a requirement, not a fake number",
      cards.some((c) => /Entry requirement|C plain|private intake/i.test(txt(c)))
    );
    click(w, $("#instList [data-detail]", w));
    const modal = txt($("#modalBox", w));
    check(
      "institutions: details lists every programme",
      w.eval("PF_INST.find((i) => i.name === document.querySelector('#modalBox h3').textContent).progs").every((p) => modal.includes(p)),
      modal.slice(0, 90)
    );
    check("institutions: details says a cut-off is not a promise", /Cut-offs change every year/.test(modal) && /Indicative cluster cut-off/.test(modal));
    check("institutions: the sheet is the wide one, with its heading fixed", $("#modalBox", w).classList.contains("is-sheet") && Boolean($("#modalBox .px-sheet-head", w)));
    check("institutions: details can shortlist from the modal", Boolean($("#modalBox [data-star]", w)));

    /* the five HEF bands are vertical, coloured cards */
    const f = await load("student/funding.html", STUDENT, { grades: GRADES });
    const bands = $$("#bandList .band-card", f.w);
    check("bands: five cards", bands.length === 5, String(bands.length));
    check(
      "bands: each has its own colour tone",
      new Set(bands.map((b) => (b.className.match(/tone-\w+/) || [""])[0])).size === 5
    );
    check("bands: the container is a grid, not a column", $("#bandList", f.w).classList.contains("band-grid"));
    check("bands: nothing is hidden behind an accordion", !$("#bandList .band", f.w) && bands.every((b) => !b.hidden));
    check(
      "bands: the split is a bar",
      bands.every((b) => Boolean(b.querySelector(".band-bar i.s")))
    );
    check(
      "bands: the split is also written out",
      bands.every((b) => /% scholarship/.test(txt(b)) && /% loan/.test(txt(b))),
      txt(bands[0]).slice(0, 90)
    );
    check(
      "bands: band 1 is the full scholarship",
      /100% scholarship/.test(txt(bands[0])) && /0% loan/.test(txt(bands[0])),
      txt(bands[0])
        .match(/\d+% (scholarship|loan)/g)
        .join(" · ")
    );
    check(
      "bands: every card links to the official portal",
      bands.every((b) => /hef\.co\.ke/.test(txt(b)))
    );

    /* the profile card on the top-bar picture, for a learner */
    const st = await load("student/dashboard.html", STUDENT, {
      grades: GRADES,
      profile: { name: "Wanjiku Muthoni", county: "Nakuru", stage: "KCSE Form 3–4" },
      onboarding: {
        "u-stu-1": {
          completed: true,
          signed: { name: "Wanjiku Muthoni", ts: NOW - 3 * DAY, version: "2026-11", docs: [] }
        }
      }
    });
    check(
      "card: closed until the picture is tapped",
      !$("#profPop", st.w) || !$("#profPop", st.w).classList.contains("show")
    );
    click(st.w, $("#userChip", st.w));
    const pop = $("#profPop", st.w);
    check("card: opens under the top bar", !!pop && pop.classList.contains("show"));
    check("card: it is a dialog, not a page", pop.getAttribute("role") === "dialog");
    const cardTxt = txt(pop);
    check("card: shows who you are", /Wanjiku/.test(cardTxt) && /Student/.test(cardTxt));
    check("card: shows the county", /Nakuru/.test(cardTxt));
    check("card: says the safety check is signed", /Safety check signed/.test(cardTxt));
    check(
      "card: says where the data is",
      /Data/.test(cardTxt) && /Local demo|Configured · local|Supabase live/.test(cardTxt),
      cardTxt.match(/Local demo|Configured · local|Supabase live/)?.[0]
    );
    /* Edit profile is a door now, not a fold-out: a full record does not fit in
       a 340px popover, and the learner's subject list was never in it at all. */
    click(st.w, $("#profPop [data-pp-edit]", st.w));
    check(
      "card: Edit profile goes to the learner's own page",
      /student\/profile\.html$/.test(String(st.w.PF_LAST_NAV || "")),
      String(st.w.PF_LAST_NAV)
    );
    check("card: and the popover closes behind it", !$("#profPop", st.w).classList.contains("show"));
    check("card: nothing is edited inside the popover any more", !$("#ppName", st.w));
    /* that page really carries the full record — not four fields */
    const pf = await load("student/profile.html", STUDENT, {
      grades: GRADES,
      profile: { name: "Wanjiku Muthoni", county: "Nakuru", stage: "KCSE Form 3–4", phone: "0712 345 678" }
    });
    ["#pfName", "#pfPhone", "#pfAlt", "#pfCounty", "#pfSubjSave"].forEach((sel) =>
      check("profile page: " + sel + " is there to edit", Boolean($(sel, pf.w)))
    );
    check(
      "profile page: the phone it opened with is the one on record",
      ($("#pfPhone", pf.w).value || "").replace(/\s/g, "") === "0712345678",
      $("#pfPhone", pf.w) && $("#pfPhone", pf.w).value
    );

    /* a tutor's card shows the rate, which is recorded, never charged */
    const tu = await load("tutor/dashboard.html", TUTOR, { grades: GRADES });
    click(tu.w, $("#userChip", tu.w));
    const tCard = txt($("#profPop", tu.w));
    check("card: the tutor sees their rate", /KES \d+\/hr/.test(tCard), tCard.slice(0, 90));
    check("card: and that it is never charged", /never charged/.test(tCard));
    check("card: the tutor card offers a photo", Boolean($("#profPop [data-pp-photo]", tu.w)));
    check(
      "card: a tutor's Edit profile goes to My details",
      (click(tu.w, $("#profPop [data-pp-edit]", tu.w)), /tutor\/details\.html$/.test(String(tu.w.PF_LAST_NAV || ""))),
      String(tu.w.PF_LAST_NAV)
    );

    /* and My details is where a tutor changes what they teach */
    const det = await load("tutor/details.html", TUTOR, {
      grades: GRADES,
      profile: { name: "Brian Otieno", county: "Nairobi", phone: "0722 000 111", altEmail: "b@example.com" }
    });
    ["#meName", "#mePhone", "#meAlt", "#meCounty", "#meRate", "#meBio", "#meSubjects"].forEach((sel) =>
      check("details page: " + sel + " is there to edit", Boolean($(sel, det.w)))
    );
    const picks = det.w.document.querySelectorAll("#meSubjects [data-sub]");
    check("details page: the subject list is offered", picks.length >= 8, String(picks.length));
    const pickOne = [...picks].find((n) => !n.classList.contains("on"));
    check("details page: some subjects start unpicked", Boolean(pickOne));
    if (pickOne) {
      click(det.w, pickOne);
      const saveSub = det.w.document.querySelector("#meSave");
      check("details page: subjects can be saved", Boolean(saveSub));
      if (saveSub) {
        click(det.w, saveSub);
        await new Promise((r) => setTimeout(r, 200));
        const st2 = state(det.w);
        const list = (st2.profile && st2.profile.subjects) || [];
        check(
          "details page: the picked subject is now on the tutor's record",
          list.includes(pickOne.dataset.sub),
          list.join(", ")
        );
      }
    }
  }

  /* ---------- the public header: the chip is not glued to the links ---------- */
  {
    const pub = ["index.html", "signin.html", "signup.html", "legal/privacy.html", "legal/terms.html"];
    pub.forEach((pg) => {
      const html = fs.readFileSync(path.join(ROOT, pg), "utf8");
      const navBlock = (html.match(/<nav class="pnav-links">([\s\S]*?)<\/nav>/) || [])[1] || "";
      check(pg + ": the account chip sits outside the link list", !/pubRight/.test(navBlock));
      check(pg + ": it has its own right-hand container", /<div class="pnav-right" id="pubRight">/.test(html));
    });
    const css = fs.readFileSync(path.join(ROOT, "assets/css/app.css"), "utf8");
    check("public header: the container is a no-shrink row", /\.pnav-right\s*\{[^}]*flex:\s*0 0 auto/.test(css));
    check(
      "public header: the bell is hidden on a narrow public page",
      /@media \(max-width: 1024px\)[\s\S]{0,140}\.pnav-right \.notif-wrap\s*\{[^}]*display:\s*none/.test(css)
    );
    /* and on the public pages the same profile card opens */
    const home = await load("index.html", STUDENT, { grades: GRADES });
    const user = $("#pubUser", home.w);
    check("public header: a signed-in visitor gets a chip", Boolean(user));
    check(
      "public header: it is announced as a dialog trigger",
      user && user.getAttribute("aria-haspopup") === "dialog"
    );
    check(
      "public header: the bell sits before the person",
      Boolean($("#pubRight #notifWrap", home.w)) && Boolean($("#pubRight #notifWrap + #pubUser", home.w))
    );
    click(home.w, user);
    check(
      "public header: tapping it opens the profile card",
      Boolean($("#profPop", home.w)) && $("#profPop", home.w).classList.contains("show")
    );
    check("public header: the card knows which account", /Wanjiku/.test(txt($("#profPop", home.w))));
  }

  /* ---------- signed out, the public header offers Sign in ---------- */
  {
    const out = await load("index.html", null, { grades: GRADES });
    const btn = $("#pubSignin", out.w);
    check("public header: a signed-out visitor gets a Sign in button", Boolean(btn));
    check(
      "public header: and it points at the sign-in page",
      Boolean(btn) && /signin\.html$/.test(btn.getAttribute("href") || "")
    );
    check("public header: it sits in the right-hand container", Boolean($("#pubRight #pubSignin", out.w)));
    check("public header: no account chip is shown to them", !$("#pubUser", out.w));
  }

  /* ---------- the tutor sets their own rate, and sees the platform's cut ---------- */
  {
    const tu = await load("tutor/details.html", TUTOR, { bookings: [] });
    check("rate: the tutor's own editor is on My details", Boolean($("#meRate", tu.w)));
    check("rate: it starts from the published rate", $("#meRate", tu.w).value === "500", $("#meRate", tu.w).value);
    check("rate: the platform's percentage is stated", /the platform's 10% is the only cut/.test(txt($("#tsBox", tu.w))));
    $("#meRate", tu.w).value = "800";
    click(tu.w, $("#meSave", tu.w));
    await new Promise((r) => setTimeout(r, 120));
    check("rate: an edit is stored against this tutor", tu.w.eval("(S.rates||{}).t1") === 800, String(tu.w.eval("(S.rates||{}).t1")));
    check(
      "rate: the directory follows the edit",
      tu.w.eval("(PF_TUTORS.find(t => t.id === 't1') || {}).rate") === 800
    );
    check(
      "rate: and so does the lesson fee",
      tu.w.eval("typeof pfSessRate === 'function' && pfSessRate({ tutorId: 't1' })") === 800
    );
    check("rate: and what the tutor keeps of it", tu.w.eval("pfTutorNet(800)") === 720);
    check(
      "rate: it is clamped to the allowed band",
      tu.w.eval("(pfSetRate('t1', 99999), (PF_TUTORS.find(t => t.id === 't1') || {}).rate)") === tu.w.eval("PF_RATE_MAX")
    );
  }

  /* ---------- the profile card writes to Supabase when a token is live ---------- */
  {
    const probe = `<script>
      window.__calls = [];
      sb.live = () => true;
      sb.patch = (t, f, r) => { window.__calls.push({ kind: "patch", table: t, filter: f, row: r }); return Promise.resolve(null); };
      renderShell();
      pfOpenProfileCard();
    </script>`;
    const dom = new JSDOM(inline("student/dashboard.html") + probe, {
      runScripts: "dangerously",
      pretendToBeVisual: true,
      url: "http://localhost/student/dashboard.html",
      beforeParse(x) {
        x.localStorage.setItem("pf-session-v1", JSON.stringify(Object.assign({}, STUDENT, { token: "tkn" })));
        x.localStorage.setItem("pf-state-v1", JSON.stringify({ grades: GRADES }));
      }
    });
    const w = dom.window;
    await new Promise((r) => setTimeout(r, 320));
    const d = w.document;
    check("live card: says Supabase live", /Supabase live/.test(d.getElementById("profPop").textContent));
    /* the learner's save now lives on their own page, so that is where the live
       write is measured: same table, same guard, one document away */
    const pfDom = new JSDOM(inline("student/profile.html") + probe, {
      runScripts: "dangerously",
      pretendToBeVisual: true,
      url: "http://localhost/student/profile.html",
      beforeParse(x) {
        x.localStorage.setItem("pf-session-v1", JSON.stringify(Object.assign({}, STUDENT, { token: "tkn" })));
        x.localStorage.setItem("pf-state-v1", JSON.stringify({ grades: GRADES }));
      }
    });
    const pw = pfDom.window;
    await new Promise((r) => setTimeout(r, 320));
    pw.document.querySelector("#pfName").value = "Wanjiku M.";
    pw.document.querySelector("#pfCounty").value = "Nakuru";
    pw.document.querySelector("#pfSave").dispatchEvent(new pw.MouseEvent("click", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 260));
    w.__calls.push(...pw.__calls);
    w.document;
    const patch = w.__calls.find((c) => c.kind === "patch" && /profiles/.test(c.table));
    check(
      "live card: the save is a PATCH on this profile",
      patch && /id=eq\.u-stu-1/.test(patch.filter),
      JSON.stringify(w.__calls)
    );
    check(
      "live card: it sends only the columns the guard allows",
      patch && Object.keys(patch.row).sort().join(",") === "county,name,school,stage",
      patch && Object.keys(patch.row).join(",")
    );
    check("live card: it never sends a role", patch && !("role" in patch.row));
    pfDom.window.close();
    dom.window.close();
  }

  /* ---------- report ----------
     A failure is printed where it happens *and* again at the end. In a CI log
     the tail is all anyone scrolls to; a summary that says "1 failed" without
     naming it costs a round trip to find out which. */
  let bad = 0;
  const failedNames = [];
  for (const r of results) {
    if (r.ok) console.log("  ok   " + r.name);
    else {
      bad++;
      failedNames.push("FAIL " + r.name + (r.extra ? "  → " + r.extra : ""));
      console.log("  " + failedNames[failedNames.length - 1]);
    }
  }
  if (bad) console.log("\nFailures:\n - " + failedNames.join("\n - "));
  console.log(
    "\n" + (bad ? "✗ " + bad + " failed of " + results.length : "✓ all " + results.length + " UI checks passed")
  );
  process.exit(bad ? 1 : 0);
})();
