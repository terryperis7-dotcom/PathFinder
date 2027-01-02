#!/usr/bin/env node
/* Admin console behaviour: boots each of the eleven tabs in jsdom, drives the real
   buttons, and asserts that the console changes state instead of only looking
   right. Requires jsdom (dev dependency, same as tools/render_check.js):

     npm install --no-save jsdom && npm run test:admin
*/
const { JSDOM, VirtualConsole } = require("jsdom");
const fs = require("fs"),
  path = require("path");
const ROOT = path.resolve(__dirname, "..");

const ADMIN = {
  id: "u-adm-1",
  name: "Terry P.",
  email: "terry@pathfinder.ke",
  role: "admin",
  county: "Nairobi"
};
const STUDENT = {
  id: "u-stu-1",
  name: "Wanjiku Muthoni",
  email: "wanjiku@example.ke",
  role: "student",
  county: "Nakuru"
};
/* the accounts table a real device has in it */
const ACCTS = [
  Object.assign({ created: Date.now() - 3 * 864e5 }, STUDENT),
  Object.assign({ created: Date.now() - 20 * 864e5 }, { id: "u-tut-1", name: "Brian Otieno", email: "brian@example.ke", role: "tutor", tutorId: "t1" }),
  Object.assign({ created: Date.now() - 90 * 864e5 }, ADMIN)
];
/* the tutor directory is the database's (`tutor_directory`), read once; these
   are the rows a real read returns and the record the device keeps of it */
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
const TUTDIR = [
  TUTROW({ id: "t1", name: "Brian Otieno", subjects: ["Mathematics", "Physics"], rate: 500, slots: ["Sat|9:00–11:00 AM", "Wed|4:00–6:00 PM"] }),
  TUTROW({ id: "t2", name: "Faith Wanjiku", subjects: ["Chemistry", "Biology"], rate: 450, checks: { safe: false }, slots: ["Sun|4:00–6:00 PM"] })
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

const SEED = {
  bookings: [
    {
      id: 1700000000001,
      tutorId: "t1",
      subject: "Nursing routes",
      slot: "Sat · 9:00–11:00 AM",
      mode: "Online",
      note: "I scored a C+ and want to compare a KMTC diploma with a B.Sc Nursing degree.",
      status: "Requested",
      ts: 1700000000001,
      learner: "Wanjiku Muthoni",
      mine: true
    },
    {
      id: 1700000000002,
      tutorId: "t2",
      subject: "Physics revision",
      slot: "Wed · 4:00–6:00 PM",
      mode: "In-person",
      note: "Momentum questions keep costing me marks.",
      status: "Confirmed",
      ts: 1700000000002,
      learner: "Guest learner",
      mine: false
    }
  ],
  reports: [
    {
      id: 1700000000003,
      tutorId: "t2",
      tutor: "Brian Otieno",
      by: "Anonymous learner",
      reason: "Asked me to move to WhatsApp",
      details: "He asked for my number and said we should talk outside the app.",
      ts: 1700000000003,
      status: "open"
    }
  ]
};

function inline(page, offline) {
  const dir = path.dirname(path.join(ROOT, page));
  let html = fs.readFileSync(path.join(ROOT, page), "utf8").replace(/<link[^>]*fonts\.(googleapis|gstatic)[^>]*>/g, "");
  const out = html.replace(
    /<script src="([^"]+)"><\/script>/g,
    (m, src) =>
      "<script>" + fs.readFileSync(path.resolve(dir, src), "utf8").replace(/<\/script>/g, "<\\/script>") + "</script>"
  );
  /* a local build: no Supabase project, which is the only place the demo tour
     exists now */
  return offline ? out.replace(/const SUPABASE = \{[\s\S]*?\};/, 'const SUPABASE = { url: "", anonKey: "" };') : out;
}

function load(page, session, state, offline) {
  return new Promise((resolve) => {
    const errs = [];
    const vc = new VirtualConsole();
    vc.on("jsdomError", (e) => {
      const m = e.message || String(e);
      if (!/Not implemented/.test(m)) errs.push("jsdomError: " + m.slice(0, 240));
    });
    vc.on("error", (...a) => errs.push("console.error: " + a.map(String).join(" ").slice(0, 240)));
    const dom = new JSDOM(inline(page, offline), {
      runScripts: "dangerously",
      pretendToBeVisual: true,
      virtualConsole: vc,
      url: "http://localhost/" + page,
      beforeParse(w) {
        w.localStorage.setItem("pf-session-v1", JSON.stringify(session));
        w.localStorage.setItem("pf-state-v1", JSON.stringify(Object.assign({ tutorSeeded: true }, state || {})));
        w.localStorage.setItem("pf-accounts-v1", JSON.stringify(ACCTS));
        w.localStorage.setItem("pf-tutdir-cache-v1", JSON.stringify(TUTREC));
        w.fetch = (u) => {
          const url = String(u);
          if (/tutor_directory/.test(url))
            return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(TUTDIR) });
          return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([]) });
        };
      }
    });
    const w = dom.window;
    w.addEventListener("error", (e) => errs.push("window.error: " + (e.message || "").slice(0, 240)));
    setTimeout(() => resolve({ w, d: w.document, errs }), 260);
  });
}

// accept both (window, selector) and (selector, window)
const pick = (a, b) => (a && a.document ? [a, b] : [b, a]);
const $ = (a, b) => {
  const [w, sel] = pick(a, b);
  return w.document.querySelector(sel);
};
const $$ = (a, b) => {
  const [w, sel] = pick(a, b);
  return Array.from(w.document.querySelectorAll(sel));
};
const fire = (w, el) => el && el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
function clickAct(w, act) {
  const el = $(w, `[data-adact="${act}"]`);
  if (!el) return false;
  el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  return true;
}
const state = (w) => JSON.parse(w.localStorage.getItem("pf-state-v1") || "{}");
const leanerSafe = (w) => (w.document.body.textContent || "").slice(0, 120).replace(/\s+/g, " ");

const results = [];
const check = (name, ok, extra) => results.push({ name, ok: !!ok, extra: extra || "" });

(async () => {
  /* ---------- shell: eleven tabs, one per page ---------- */
  const PAGES = [
    ["admin/dashboard.html", "dash", "Overview"],
    ["admin/requests.html", "requests", "Requests"],
    ["admin/sessions.html", "sessions", "Scheduled sessions"],
    ["admin/payments.html", "payments", "Payments"],
    ["admin/messages.html", "messages", "Messaging"],
    ["admin/users.html", "users", "Users & roles"],
    ["admin/safety.html", "safety", "Safety"],
    ["admin/data.html", "data", "Data audit"],
    ["admin/institutions.html", "inst", "Institutions"],
    ["admin/deployment.html", "deploy", "Deployment"],
    ["admin/dpa.html", "dpa", "Data protection"]
  ];
  let allErrors = [];
  for (const [page, tab, label] of PAGES) {
    const { w, d, errs } = await load(page, ADMIN, SEED);
    allErrors = allErrors.concat(errs);
    check(`${label}: page boots without errors`, errs.length === 0, errs.join(" | "));
    /* App health is drawn from its own reference: one heading, no console hero */
    if (tab === "data") {
      check(`${label}: it opens on its own heading`, /App health & data sources/.test($(w, "#adBox h1")?.textContent || ""));
      continue;
    }
    check(
      `${label}: console head renders`,
      d.querySelector(".ac-head h1")?.textContent.includes("Run the platform honestly")
    );
    const tabs = $$(w, ".ac-tab");
    check(`${label}: eleven tabs`, tabs.length === 11, String(tabs.length));
    check(
      `${label}: correct tab is active`,
      $(w, ".ac-tab.on")?.dataset.adtab === tab,
      $(w, ".ac-tab.on")?.dataset.adtab
    );
    check(
      `${label}: tabs link to real pages`,
      tabs.every((t) => /admin\/[a-z]+\.html$/.test(t.getAttribute("href")))
    );
  }

  /* ---------- console chrome: groups, order, footer, sheets ---------- */
  {
    const { w } = await load("admin/dashboard.html", ADMIN, SEED);
    const groups = $$(w, "#snav h5").map((h) => h.textContent.trim());
    check(
      "chrome: three sidebar groups",
      groups.join("|") === "Admin console|Operations|Public surface",
      groups.join("|")
    );
    const labels = $$(w, "#snav a").map((a) => a.textContent.replace(/\s+/g, " ").trim());
    const want = [
      "Platform overview",
      "User control",
      "Learning requests",
      "Safety reports",
      "App health & data",
      "Deployment centre",
      "Data protection"
    ].every((l) => labels.some((x) => x.startsWith(l)));
    check("chrome: every console link present", want, labels.join(" / "));
    check(
      "chrome: the public surface row is the directory",
      labels.some((x) => x.startsWith("Institution directory"))
    );
    /* no "Public homepage" row anywhere: the brand at the top of the column is
       the way home, in every role */
    check("chrome: no public homepage row", !labels.some((x) => /Public homepage/i.test(x)), labels.join(" / "));

    const foot = $$(w, "#sideFoot .foot-link, #sideFoot a").map((a) => a.textContent.trim());
    /* two rows: safety, then out. The account row moved into the profile card
       on the top-bar picture, so it is not duplicated here any more. */
    check("chrome: footer rows", foot.join("|") === "Safety centre|Sign out", foot.join("|"));
    check("chrome: one sidebar control", Boolean($(w, "#hambBtn")) && !$(w, "#sideToggle"));
    check("chrome: the footer carries no cloud-sync block", !/cloud sync/i.test($(w, "#sideFoot").textContent));
    check("chrome: the storage state is a dot beside the workspace", Boolean($(w, "#sideRole .side-sync")));

    const order = $$(w, ".ac-tab")
      .map((t) => t.dataset.adtab)
      .join(",");
    check(
      "chrome: tab order",
      order === "dash,users,requests,sessions,payments,messages,safety,data,inst,deploy,dpa",
      order
    );
    check(
      "chrome: head says not connected",
      $(".ac-eyebrow", w).textContent.includes("not connected"),
      $(".ac-eyebrow", w).textContent
    );
    check("chrome: shield watermark", Boolean($(".ac-mark svg", w)));

    // the profile card behind the top-bar picture
    $(w, "#userChip").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    const card = $(w, "#profPop");
    const accHtml = card ? card.textContent : "";
    check("profile card: opens from the picture", !!card && card.classList.contains("show"));
    check(
      "profile card: the chip says so for screen readers",
      $(w, "#userChip").getAttribute("aria-expanded") === "true"
    );
    check("profile card: names the account", accHtml.includes("Terry P."), accHtml.slice(0, 80));
    check("profile card: says the role from the database", /Administrator/.test(accHtml));
    /* the storage mode has to be stated — which mode depends on whether a
       Supabase project is configured, so accept any of the honest ones */
    check(
      "profile card: storage mode stated",
      /Supabase live|Configured · local|Not connected/.test(accHtml),
      accHtml.match(/Supabase live|Configured · local|Not connected/)?.[0]
    );
    check(
      "profile card: export + sign out offered",
      Boolean($(w, "#profPop [data-account-export]")) && Boolean($(w, "#profPop [data-signout]"))
    );
    check("profile card: edit is offered", Boolean($(w, "#profPop [data-pp-edit]")));
    check("profile card: the photo is a control", Boolean($(w, "#profPop [data-pp-photo]")));

    /* editing writes to this account, and the role is not editable */
    $(w, "#profPop [data-pp-edit]").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    check("profile card: the edit form opens", Boolean($(w, "#ppName")));
    check(
      "profile card: no role field",
      !$(w, "#ppRole") && /role is set by the database/i.test($(w, "#profPop").textContent)
    );
    check("profile card: no email field (it is the login)", !$(w, "#ppEmail"));
    $(w, "#ppName").value = "Terry Peris";
    $(w, "#profPop [data-pp-save]").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 300));
    const saved = JSON.parse(w.localStorage.getItem("pf-accounts-v1") || "[]").find((a) => a.id === "u-adm-1");
    check(
      "profile card: saving updates the account",
      saved && saved.name === "Terry Peris",
      JSON.stringify(saved && saved.name)
    );
    check("profile card: saving returns to the view", $(w, "#profPop").dataset.mode === "view");
    check("profile card: saving does not change a role", saved && saved.role === "admin", saved && saved.role);

    // safety centre from inside the profile card
    $(w, "#profPop [data-safety-centre]").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    const safeHtml = $(w, "#modalBox").textContent;
    check("safety centre: opens from the profile card", safeHtml.includes("Safety centre"));
    check("safety centre: six rules", $$(w, "#modalBox .ac-li").length >= 6, String($$(w, "#modalBox .ac-li").length));
    check("safety centre: contact blocking explained", safeHtml.includes("Contact details blocked"));
    check("safety centre: lists your reports", safeHtml.includes("Reports you have filed"));
    check("safety centre: emergency route stated", safeHtml.includes("In an emergency"));

    $(w, "#modalBox [data-close]").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    check("modal closes again", !$("#modalBg", w).classList.contains("open"));
  }

  /* ---------- overview ---------- */
  {
    const { w, d } = await load("admin/dashboard.html", ADMIN, SEED);
    check(
      "overview: six KPI tiles — accounts, requests, reports, blocks, tutors to pay, learners to refund",
      $$(w, ".ac-kpi").length === 6 &&
        ["Signed-in accounts", "Learner requests", "Open reports", "Blocks", "Tutors to pay", "Learners to refund"].every((k) =>
          ($("#adBox", w).textContent || "").includes(k)
        ),
      String($$(w, ".ac-kpi").length)
    );
    const txt = $("#adBox", w).textContent;
    check("overview: signed-in accounts tile", txt.includes("Signed-in accounts"));
    check("overview: learner requests tile", txt.includes("Learner requests"));
    check("overview: open reports tile", txt.includes("Open reports"));
    check("overview: blocks tile", txt.includes("Blocks"));
    check("overview: pending request counted", /Learning requests[\s\S]{0,40}1 awaiting/.test(txt), txt.slice(0, 0));
    check("overview: open report counted", /Safety reports[\s\S]{0,20}1 open/.test(txt));
    check(
      "overview: directory row",
      /* the numbers come from the dataset the page loaded, so they cannot drift */
      (() => {
        const m = txt.match(/Institution directory[\s\S]{0,60}?(\d+) listings/);
        return !!m && Number(m[1]) >= 80 && /without a photo/.test(txt);
      })(),
      (txt.match(/Institution directory[^\n]{0,60}/) || [""])[0]
    );
    check("overview: live verification row", txt.includes("Live verification"));
    check(
      "overview: no sample row can be invented on a live console",
      $$(w, '[data-adact="seed-request"]').length === 0 && $$(w, '[data-adact="seed-report"]').length === 0,
      "seed buttons still present"
    );
    check(
      "overview: the data source is on screen",
      /Not connected|Supabase configured|Supabase connected/.test(txt),
      txt.match(/Not connected[^·]*|Supabase (?:configured|connected)/)?.[0]
    );
    check("overview: activity feed has seeded events", $$(w, "#adBox .ac-li").length >= 6);
    check("overview: pathway coverage listed", txt.includes("Pathway coverage") && txt.includes("Health & Medicine"));
    /* the four honesty sentences moved into docs/AUDIT.md: a dashboard is for
       what needs doing, not for a creed the console cannot act on */
    check(
      "overview: no creed panel on the dashboard",
      !txt.includes("Honesty rules") && !txt.includes("A badge follows a record")
    );
  }

  /* ---------- the directory editor ---------- */
  {
    const { w } = await load("admin/institutions.html", ADMIN, SEED);
    const rows = $$(w, "[data-instrow]");
    check("institutions: every listing is editable", rows.length === 86, String(rows.length));
    check("institutions: a search box and a county filter", Boolean($(w, "#instQ")) && Boolean($(w, "#instCounty")));
    check(
      "institutions: the county filter lists the counties in the data",
      $$(w, "#instCounty option").length > 20,
      String($$(w, "#instCounty option").length)
    );

    /* a filter that changes what is on screen */
    $(w, '[data-instonly="nophoto"]').dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    const noPhoto = $$(w, "[data-instrow]").length;
    check("institutions: the no-photo filter narrows the list", noPhoto > 0 && noPhoto < 86, String(noPhoto));
    $(w, '[data-instonly=""]').dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    check("institutions: clearing the filter restores every row", $$(w, "[data-instrow]").length === 86);

    /* the search box is debounced, so wait for it */
    const q = $(w, "#instQ");
    q.value = "karatina";
    q.dispatchEvent(new w.Event("input", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 320));
    check(
      "institutions: search narrows to the match",
      $$(w, "[data-instrow]").length === 1 && /Karatina/i.test($(w, "[data-instrow]").textContent),
      $$(w, "[data-instrow]")
        .map((r) => r.dataset.instrow)
        .join(",")
    );
    /* the render replaces the box, so the box is re-queried before typing again */
    const q2 = $("#instQ", w);
    q2.value = "";
    q2.dispatchEvent(new w.Event("input", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 320));

    /* open, edit, save */
    $(w, '[data-insted="uon"]').dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    const modal = $("#modalBox", w);
    check("institutions: the editor opens on the row", modal.textContent.includes("University of Nairobi"));
    check(
      "institutions: nine editable fields and a photo control",
      modal.querySelectorAll("[data-instf]").length === 9 && Boolean(modal.querySelector("[data-instphoto]")),
      String(modal.querySelectorAll("[data-instf]").length)
    );
    modal.querySelector('[data-instf="name"]').value = "University of Nairobi — Main Campus";
    modal.querySelector('[data-instf="region"]').value = "Nairobi";
    modal.querySelector('[data-instf="minPts"]').value = "41";
    modal.querySelector('[data-instsave="uon"]').dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    const ed = state(w).instEdit || {};
    check(
      "institutions: saving writes an override, not the dataset",
      ed.uon && ed.uon.name === "University of Nairobi — Main Campus" && ed.uon.minPts === 41,
      JSON.stringify(ed.uon || {})
    );
    check(
      "institutions: the row now says edited",
      /EDITED/.test($(w, '[data-instrow="uon"]').textContent),
      $(w, '[data-instrow="uon"]').textContent.slice(0, 90)
    );
    check("institutions: reset appears only on edited rows", Boolean($(w, '[data-instreset="uon"]')));

    /* the edit reaches the learner's directory */
    const st2 = state(w);
    const learner = await load("student/institutions.html", STUDENT, st2);
    check(
      "institutions: the learner directory shows the edit",
      learner.w.document.body.textContent.includes("University of Nairobi — Main Campus"),
      leanerSafe(learner.w)
    );
    check(
      "institutions: the shipped name is gone from the learner view",
      !/University of Nairobi<\/b>|University of Nairobi ·/.test(learner.w.document.body.textContent)
    );

    /* and reset puts the shipped row back */
    $(w, '[data-instreset="uon"]').dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    check("institutions: reset clears the override", !(state(w).instEdit || {}).uon);
    check(
      "institutions: the row goes back to shipped",
      /University of Nairobi/.test($(w, '[data-instrow="uon"]').textContent)
    );
  }

  /* ---------- requests: approve, reveal, decline, seed ---------- */
  {
    const { w, d } = await load("admin/requests.html", ADMIN, SEED);
    check("requests: one card per booking", $$(w, ".ac-req").length === 2, String($$(w, ".ac-req").length));
    check("requests: contact is masked by default", $("#adBox", w).textContent.includes("•"), "no mask");
    check(
      "requests: masked contact hides the real address",
      !$("#adBox", w).textContent.includes("wanjiku@example.ke")
    );

    clickAct(w, "reveal:1700000000001");
    check("requests: reveal shows the real contact", $("#adBox", w).textContent.includes("wanjiku@example.ke"));
    clickAct(w, "reveal:1700000000001");
    check("requests: hide masks it again", !$("#adBox", w).textContent.includes("wanjiku@example.ke"));

    clickAct(w, "approve:1700000000001");
    check(
      "requests: approve persists Confirmed",
      state(w).bookings.find((b) => b.id === 1700000000001).status === "Confirmed"
    );
    check("requests: approved card offers Reopen", $(w, '[data-adact="reopen:1700000000001"]') !== null);
    clickAct(w, "reopen:1700000000001");
    check(
      "requests: reopen returns to Requested",
      state(w).bookings.find((b) => b.id === 1700000000001).status === "Requested"
    );

    clickAct(w, "review:1700000000001");
    check(
      "requests: in-review is a flag, not a phase",
      state(w).bookings.find((b) => b.id === 1700000000001).review === true &&
        state(w).bookings.find((b) => b.id === 1700000000001).status === "Requested"
    );
    clickAct(w, "decline:1700000000001");
    check("requests: decline persists", state(w).bookings.find((b) => b.id === 1700000000001).status === "Declined");

  }

  /* Ask 7: nothing can be seeded into a queue any more — no build writes a
     demonstration request, and the button that did is gone */
  {
    const { w } = await load("admin/requests.html", ADMIN, SEED, true);
    const before = state(w).bookings.length;
    check("requests: there is no button that invents a request", !$(w, '[data-adact="seed-request"]'));
    check("requests: and no state can be seeded from it", state(w).bookings.length === before);
    w.close();
  }

  /* ---------- users: role change, verify modal, self-protection ---------- */
  {
    const { w, d } = await load("admin/users.html", ADMIN, SEED);
    const rows = $$(w, "#adBox tbody tr");
    check("users: every account is listed", rows.length >= 3, String(rows.length));
    check("users: verification states listed", $("#adBox", w).textContent.includes("Tutor verification states"));
    /* a role is set at registration: no select, no self-promotion, no way to
       demote another person from this page */
    check("users: there is no role select at all", $$(w, "[data-role-for]").length === 0);
    const selfRow = $$(w, "#adBox tbody tr").find((tr) => /This is you/.test(tr.textContent));
    check("users: the admin's own row says so instead of offering a ban", Boolean(selfRow));
    check(
      "users: the page says admins can add admins",
      /Admins can add admins/.test(($(w, "#adBox") || {}).textContent || "")
    );

    /* one admin can make another — through a confirm sheet, never a bare click */
    const promote = $(w, '[data-adact^="role:"]');
    check("users: a non-admin row offers Make admin", Boolean(promote) && /Make admin/.test(promote.textContent));
    const promoteId = promote ? promote.dataset.adact.split(":")[1] : "";
    if (promote) {
      fire(w, promote);
      const sheet = $(w, "#modalBox");
      check(
        "users: the confirm sheet names the power being handed over",
        /admin access/.test(sheet.textContent) && /payments/i.test(sheet.textContent)
      );
      const apply = sheet.querySelector('[data-adact^="role-apply:"]');
      check("users: nothing changes until the sheet is confirmed", Boolean(apply));
      if (apply) {
        const beforeLog = (state(w).adminLog || []).length;
        fire(w, apply);
        await new Promise((r) => setTimeout(r, 60));
        const acct = JSON.parse(w.localStorage.getItem("pf-accounts-v1") || "[]").find(
          (x) => String(x.id) === String(promoteId)
        );
        check("users: confirming makes the account an admin", acct && acct.role === "admin", acct && acct.role);
        check(
          "users: the promotion is written into the admin trail",
          (state(w).adminLog || []).length === beforeLog + 1
        );
        check("users: the sheet closes after it is applied", !$(w, "#modalBox").classList.contains("is-on"));
      }
    }
    const roleBtnsOnSelf = $$(w, "#adBox tbody tr")
      .filter((tr) => /This is you/.test(tr.textContent))
      .map((tr) => tr.querySelector('[data-adact^="role:"]'))
      .filter(Boolean);
    check("users: your own row offers no role button", roleBtnsOnSelf.length === 0);

    const verifyBtn = $(w, '[data-adact^="verify:"]');
    const TID_AFTER = verifyBtn ? verifyBtn.dataset.adact.split(":")[1] : "";
    check("users: verify button present", Boolean(verifyBtn));
    if (verifyBtn) {
      verifyBtn.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      const modal = $("#modalBox", w);
      check(
        "users: verify modal opens with four checks",
        modal.innerHTML.includes("National ID") && modal.querySelectorAll("[data-vtog]").length === 4
      );
      const toggle = modal.querySelector('[data-vtog="conduct"]');
      const before = toggle.textContent.trim();
      toggle.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      const v = state(w).verify || {};
      const after = $("#modalBox", w).querySelector('[data-vtog="conduct"]').textContent.trim();
      check(
        "users: a check toggle persists an override",
        Boolean(v.t1) && typeof v.t1.conduct === "boolean",
        JSON.stringify(v)
      );
      check("users: the button flips to the opposite action", before !== after, before + " → " + after);

      /* the review has an end: the admin finishes it and the status says so */
      const footer = $("#modalBox", w);
      check("users: review state chip in the footer", /Awaiting review|In review/.test(footer.textContent));
      const doneBtn = footer.querySelector("[data-vdone]");
      check("users: a mark-done button exists", Boolean(doneBtn));
      doneBtn.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      const rv = (state(w).verifyReview || {})[TID_AFTER] || null;
      check("users: marking done records the review", Boolean(rv) && rv.checks >= 1, JSON.stringify(rv));
      check(
        "users: the row now says Checked",
        /Checked/.test($("#adBox", w).textContent),
        ($("#adBox", w).textContent.match(/Checked[^<]{0,16}/) || [""])[0]
      );
      check("users: the toast confirms the change", /status now Checked/.test($("#toastWrap", w).textContent));
    }
  }

  /* ---------- safety: suspend, reinstate, dismiss ---------- */
  {
    const { w } = await load("admin/safety.html", ADMIN, SEED);
    check("safety: report card rendered", $$(w, ".ac-req").length >= 1);
    /* v32: the queue is where an admin most needs to reach a person off-site */
    check(
      "safety: an open report offers a way to message the person",
      $$(w, '.ac-req-actions [data-adact^="reach:"]').length >= 1,
      String($$(w, '.ac-req-actions [data-adact^="reach:"]').length)
    );
    check(
      "safety: that button names an account, not a blank",
      $$(w, '.ac-req-actions [data-adact^="reach:"]').every((b) =>
        /reach:\S+/.test(b.getAttribute("data-adact"))
      )
    );
    check("safety: learner quote shown", $("#adBox", w).textContent.includes("outside the app"));

    clickAct(w, "dismiss:1700000000003");
    check(
      "safety: dismiss closes the report",
      state(w).reports.find((r) => r.id === 1700000000003).status === "dismissed"
    );
    check("safety: reopen control appears", $(w, '[data-adact="reopen-report:1700000000003"]') !== null);

    clickAct(w, "reopen-report:1700000000003");
    check("safety: reopen restores the queue", state(w).reports.find((r) => r.id === 1700000000003).status === "open");

    /* v32: suspending opens a sheet — the length, the reason and the email are
       chosen before anything changes */
    clickAct(w, "suspend:t2:1700000000003");
    check("safety: suspending asks for a length", !!$(w, "#susGo"));
    check("safety: and offers five lengths", $$(w, "[data-len]").length === 5);
    check("safety: and a reason box", !!$(w, "#susReason"));
    check("safety: and an email switch", !!$(w, "#susEmail"));
    check("safety: nothing is suspended until it is confirmed", !state(w).suspended || !state(w).suspended.t2);
    fire(w, $(w, '[data-len="24h"]'));
    check("safety: the end date follows the length", /Back on/.test($(w, "#susEnd").textContent), $(w, "#susEnd").textContent);
    $(w, "#susReason").value = "asked a learner to move to WhatsApp";
    fire(w, $(w, "#susGo"));
    const st = state(w);
    check("safety: suspend hides the tutor", Boolean(st.suspended && st.suspended.t2));
    check(
      "safety: with an end date, not a bare flag",
      st.suspended.t2 && typeof st.suspended.t2 === "object" && !!st.suspended.t2.until,
      JSON.stringify(st.suspended.t2)
    );
    check("safety: and the reason is kept", /WhatsApp/.test(st.suspended.t2.reason || ""));
    /* no address on this device's account → the switch is off and nothing is
       claimed; with an address it is queued, never "sent" */
    check(
      "safety: the email is queued, or honestly not offered",
      st.suspended.t2.email === null || st.suspended.t2.email.status === "queued",
      JSON.stringify(st.suspended.t2.email)
    );
    check("safety: the trail records the length", /24 hours/.test(st.adminLog[0].action), st.adminLog[0].action);
    check("safety: report marked suspended", st.reports.find((r) => r.id === 1700000000003).status === "suspended");
    check("safety: reinstate control appears", $(w, '[data-adact="reinstate:t2"]') !== null);
    clickAct(w, "reinstate:t2");
    check("safety: reinstate clears the flag", !state(w).suspended.t2);

  }

  /* and no build offers to invent a report either */
  {
    const { w } = await load("admin/dashboard.html", ADMIN, SEED, true);
    check("safety: there is no button that invents a report", !$(w, '[data-adact="seed-report"]'));
    w.close();
  }

  /* ---------- data audit ---------- */
  {
    const { w } = await load("admin/data.html", ADMIN, SEED);
    const rows = $$(w, "#adBox .px-check");
    check("data: twenty-five checks are run", rows.length === 25, String(rows.length));
    check(
      "data: and the heading counts what passed, it does not state it",
      $(w, "#adBox h2").textContent.trim() === "25 of 25 automated checks passing",
      $(w, "#adBox h2").textContent.trim()
    );
    check("data: all of them hold on this build", $$(w, "#adBox .px-check.is-bad").length === 0, $$(w, "#adBox .px-check.is-bad").map((x) => x.textContent).join(" | "));
    check("data: the sheet says when the checks ran", /at \d\d:\d\d:\d\d/.test($(w, "#adBox").textContent));
    check(
      "data: checks are grouped by category, with a per-group score",
      $$(w, ".px-health-group").length >= 5 &&
        $$(w, ".px-health-gh").every((h) => /\d+\/\d+/.test(h.textContent)),
      String($$(w, ".px-health-group").length)
    );
    /* break something and it has to say so */
    w.eval("PF_FUNDS.pop()");
    $(w, "[data-adact='rerun-audit']").click();
    check(
      "data: a check that stops holding is shown failing, and named in the heading",
      $$(w, "#adBox .px-check.is-bad").length === 1 && /1 of 25 checks failing/.test($(w, "#adBox h2").textContent),
      $(w, "#adBox h2").textContent
    );
    check(
      "data: the failing check is lifted out above the passing ones, with its reason",
      (() => {
        const bad = $(w, ".px-health-bad");
        return Boolean(bad) && /did not hold/.test(bad.textContent) && bad.querySelectorAll(".px-check.is-bad").length === 1 &&
          bad.textContent.includes("HEF funding bands");
      })(),
      (($(w, ".px-health-bad") || {}).textContent || "").replace(/\s+/g, " ").trim().slice(0, 120)
    );
    check(
      "data: the group carrying the failure is put first",
      (() => {
        const first = $(w, ".px-health-group .px-health-gh b");
        return !!first && /Datasets/.test(first.textContent) && /10\/11/.test($(w, ".px-health-group .chip").textContent);
      })(),
      (($(w, ".px-health-group .px-health-gh") || {}).textContent || "").replace(/\s+/g, " ").trim()
    );
    /* the export button exports THIS page's rows: 25 checks, pass or fail */
    check(
      "data: Export the audit writes the health checks that are on the screen, not the Data audit's rows",
      (() => {
        const src = fs.readFileSync(path.join(ROOT, "assets/js/pages/admin.js"), "utf8");
        const i = src.indexOf('if (verb === "export-audit")');
        return i > 0 && /const rows = adHealth\(\)/.test(src.slice(i, i + 500)) && !/adAudit\(\)\.map/.test(src.slice(i, i + 900));
      })()
    );
    const links = $$(w, "#adBox a[href^='https://']");
    check(
      "data: official sources are HTTPS",
      links.length >= 7 && links.every((a) => a.href.startsWith("https://")),
      String(links.length)
    );
    check(
      "data: KUCCPS linked",
      links.some((a) => /kuccps/.test(a.href))
    );
    check("data: the way back is offered", Boolean($(w, "#adBox a[href$='institutions.html']") || $(w, "#adBox .px-head-acts a")));
  }

  /* ---------- deployment ---------- */
  {
    const { w } = await load("admin/deployment.html", ADMIN, SEED);
    check("deploy: live checks rendered", $$(w, "#adBox .audit-row").length >= 9);
    const t = $("#adBox", w).textContent;
    check("deploy: the connection state is stated honestly", /not connected|Not connected/i.test(t), t.slice(0, 0));
    check("deploy: supabase steps listed", t.includes("supabase-config.js"));
  }

  /* ---------- dpa ---------- */
  {
    const { w } = await load("admin/dpa.html", ADMIN, SEED);
    const t = $("#adBox", w).textContent;
    check("dpa: posture rows", $$(w, "#adBox .audit-row").length >= 9, String($$(w, "#adBox .audit-row").length));
    check("dpa: data inventory named", t.includes("pf-state-v1") && t.includes("pf-accounts-v1"));
    check("dpa: launch gaps listed", t.includes("Minimum before launch"));
    check("dpa: no false compliance claim", t.includes("not a certified compliance claim"));
  }

  /* ---------- access control ---------- */
  {
    const { w } = await load("admin/requests.html", STUDENT, SEED);
    const t = $("#viewBody", w).textContent;
    check("guard: a student cannot read the console", !t.includes("Run the platform honestly."), t.slice(0, 60));
    check("guard: locked panel explains why", /admin console needs an admin account/i.test(t));
    check("guard: the console tabs are not rendered", $$(w, ".ac-tab").length === 0);

    /* v36: a live deployment offers no demo tour — a person who has just made a
       real account must not find three imaginary ones beside it */
    check("guard: no demo tour on a live build", !$(w, '[data-demo="admin"]'));
    check("guard: the way in is signing in", /Sign in/i.test(t), t.slice(0, 80));
  }

  /* Ask 7: there is no demonstration sign-in on any build, local included —
     a locked panel offers only the real way in */
  {
    const { w } = await load("admin/requests.html", STUDENT, SEED, true);
    check("guard: no build offers a demonstration sign-in", !$(w, '[data-demo="admin"]') && !$(w, "[data-demo]"));
    check("guard: the console stays locked", !$(w, ".ac-head") && !$(w, ".ac-tab"));
  }

  /* ---------- payments: the read-only ledger ---------- */
  {
    const PAY_SEED = Object.assign({}, SEED, {
      payments: [
        {
          id: "pay-1",
          bookingId: 1700000000001,
          subject: "Chemistry",
          learner: "Amina W.",
          tutor: "Brian Otieno",
          amount: 500,
          masked: "2547•••678",
          status: "success",
          mode: "mpesa",
          receipt: "QKB4XY12ZT",
          minutes: 60,
          ts: 1700000600000
        },
        /* what an older build left behind: a receipt for money that never moved */
        {
          id: "pay-old",
          bookingId: 1700000000001,
          subject: "Chemistry",
          learner: "Amina W.",
          tutor: "Brian Otieno",
          amount: 560,
          status: "success",
          mode: "demo",
          receipt: "DEMO2601ABCD",
          minutes: 60,
          ts: 1700000500000
        },
        {
          id: "pay-2",
          bookingId: 1700000000003,
          subject: "Physics",
          learner: "Otieno K.",
          tutor: "Mercy Njeri",
          amount: 250,
          masked: "2541•••012",
          status: "success",
          mode: "mpesa",
          receipt: "NLJ7RT61SV",
          minutes: 30,
          ts: 1700000700000
        },
        {
          id: "pay-3",
          bookingId: 1700000000004,
          subject: "Maths",
          learner: "Amina W.",
          tutor: "Brian Otieno",
          amount: 500,
          masked: "2547•••678",
          status: "cancelled",
          mode: "mpesa",
          receipt: "",
          minutes: 60,
          ts: 1700000800000
        }
      ]
    });
    const { w, errs } = await load("admin/payments.html", ADMIN, PAY_SEED);
    const body = () => $(w, "#adBox").textContent;
    check("payments: its own console tab", Boolean($(w, ".ac-tab.on[data-adtab='payments']")));
    check("payments: the section head renders", /Money in from learners/.test(body()));
    check("payments: one row per attempt", $$(w, "[data-payrow]").length === 3, String($$(w, "[data-payrow]").length));
    check("payments: a demo receipt is not listed", !/DEMO/.test(body()), (body().match(/.{0,30}DEMO.{0,30}/) || [""])[0]);
    check("payments: nor counted anywhere", !/560/.test(body()) && !/no money moved/i.test(body()));
    check("payments: and it is off the device for good", w.eval("(S.payments||[]).every((r) => r.mode !== 'demo')"));
    check("payments: a real receipt is shown as it is", /NLJ7RT61SV/.test(body()));
    check("payments: the phone is masked, never whole", /2547•••678/.test(body()) && !/0771234678/.test(body()));
    check("payments: the amounts are the ones paid", /KES 250/.test(body()) && /KES 500/.test(body()));
    check("payments: no page errors", errs.length === 0, errs.join(" | "));

    /* the totals are the rows, added up */
    check(
      "payments: collected is the settled rows added up, with no demo figure beside it",
      /KES 750/.test(body()) && /collected by M-Pesa/.test(body()) && !/demo receipts/i.test(body())
    );

    /* ---------- money out: what each tutor is owed ---------- */
    check(
      "payments: a payouts block lists tutors",
      $$(w, "[data-payout]").length === 2,
      String($$(w, "[data-payout]").length)
    );
    check("payments: commission is 10% of the lesson", /Our 10%/.test(body()));
    check(
      "payments: the tutor is sent the rest — 450 and 225",
      /KES 450/.test(body()) && /KES 225/.test(body()) && /KES 675/.test(body()),
      body().slice(0, 0) || "expected 450 / 225 / 675"
    );
    check("payments: the run date is stated", /due \w{3} \d{1,2} \w{3}/.test(body()));
    check(
      "payments: each tutor can be paid or shown a statement",
      $$(w, "[data-adact^='payout-tutor']").length === 2 && $$(w, "[data-adact^='payout-statement']").length === 2
    );
    check("payments: the payout run can be exported", Boolean($(w, "[data-act='payout-export']")));

    /* recording a payout clears that tutor's balance */
    $(w, "[data-adact^='payout-tutor']").click();
    const saveBtn = $(w, "[data-adact^='payout-save']");
    check(
      "payments: Pay opens a payout sheet with the net figure",
      Boolean(saveBtn) && /Send by M-Pesa/.test($(w, "#modalBox").textContent)
    );
    $(w, "#payoutCode").value = "SFJ7K2LQ9M";
    saveBtn.click();
    check(
      "payments: the payout is recorded",
      w.eval("(S.payouts||[]).length") === 1,
      String(w.eval("(S.payouts||[]).length"))
    );
    check(
      "payments: the tutor leaves the list once paid",
      $$(w, "[data-payout]").length === 1,
      String($$(w, "[data-payout]").length)
    );
    check(
      "payments: the payout is kept as a record",
      $$(w, "[data-payoutrec]").length === 1,
      String($$(w, "[data-payoutrec]").length)
    );
    check("payments: the record carries a code", /SFJ7K2LQ9M/.test(body()));

    /* the statement explains the number the tutor will be sent */
    $(w, "[data-adact^='payout-statement']").click();
    const sheet = $(w, "#modalBox").textContent;
    check("payments: a statement lists the lessons", /Send by M-Pesa/.test(sheet) && /Less our 10%/.test(sheet));
  }

  /* ---------- the commission is a setting, not a hard-coded 10 ---------- */
  {
    const { w } = await load(
      "admin/payments.html",
      ADMIN,
      Object.assign({}, SEED, {
        payments: [
          {
            id: "c-1",
            bookingId: 1,
            subject: "Chemistry",
            learner: "Amina W.",
            tutor: "Brian Otieno",
            amount: 500,
            masked: "2547•••678",
            status: "success",
            mode: "mpesa",
            receipt: "QKB4XY12ZT",
            minutes: 60,
            ts: 1700000600000
          },
          {
            id: "c-2",
            bookingId: 2,
            subject: "Physics",
            learner: "Otieno K.",
            tutor: "Mercy Njeri",
            amount: 250,
            masked: "2541•••012",
            status: "success",
            mode: "mpesa",
            receipt: "NLJ7RT61SV",
            minutes: 30,
            ts: 1700000700000
          }
        ]
      })
    );
    const body = () => $(w, "#adBox").textContent;
    check("commission: the control is offered", Boolean($(w, "[data-adact='commission-edit']")));
    $(w, "[data-adact='commission-edit']").click();
    const pctInput = $(w, "#commissionPct");
    check(
      "commission: the sheet opens on the current rate",
      Boolean(pctInput) && pctInput.value === "10",
      pctInput && pctInput.value
    );
    pctInput.value = "15";
    pctInput.dispatchEvent(new w.Event("input", { bubbles: true }));
    $(w, "[data-adact='commission-save']").click();
    check(
      "commission: the new rate is stored",
      w.eval("pfCommissionPct()") === 15,
      String(w.eval("pfCommissionPct()"))
    );
    check("commission: the table relabels itself", /Our 15%/.test(body()));
    check(
      "commission: the tutors' net follows — 425 and 212 sent, 637 in total",
      /KES 425/.test(body()) && /KES 212/.test(body()) && /KES 637/.test(body())
    );
    check("commission: the tutor's own page reads the same number", w.eval("pfTutorNet(500)") === 425);
    check("commission: it is clamped to a sane band", w.eval("(pfSetCommission(0.9), pfCommissionPct())") === 35);
    check("commission: and it cannot go below the floor", w.eval("(pfSetCommission(0.01), pfCommissionPct())") === 5);
  }

  /* ---------- payments: a lesson that ended unpaid is called out ---------- */
  {
    const OWED = Object.assign({}, SEED, {
      bookings: SEED.bookings.concat([
        {
          id: 1700000000009,
          tutorId: "t1",
          subject: "Chemistry",
          slot: "Sat · 9:00–11:00 AM",
          status: "Ended",
          minutes: 60,
          agreedFee: 500,
          startedAt: 1700000500000,
          endedAt: 1700000600000,
          learner: "Amina W.",
          ts: 1700000500000
        }
      ])
    });
    const { w } = await load("admin/payments.html", ADMIN, OWED);
    check(
      "payments: an ended unpaid lesson is listed",
      $$(w, "[data-payunpaid]").length === 1,
      String($$(w, "[data-payunpaid]").length)
    );
    check("payments: its amount is the signed fee", /KES 500/.test($(w, "#adBox").textContent));
  }

  /* ---------- v40: the week's payout sheet (what the admin actually sends) ----
     The learner pays PathFinder before the room opens, so the money a tutor is
     owed is money the platform already holds. Once a week the admin is asked one
     question — how much to send each tutor — and the answer is worked out from
     the sessions that were paid for (public.pf_admin_payouts). */
  {
    const { w } = await load("admin/payments.html", ADMIN, SEED);
    check("sheet: a week starts on Monday", w.eval("adPayDayKey(adPayWeekStart(new Date('2026-11-19T10:00:00')))") === "2026-11-16");
    check("sheet: a Sunday belongs to the week that began on Monday", w.eval("adPayDayKey(adPayWeekStart(new Date('2026-11-22T23:00:00')))") === "2026-11-16");
    check(
      "sheet: the week is written as a range a person reads",
      /16 Nov – 22 Nov/.test(w.eval("adPayWeekLabel('2026-11-16','2026-11-22')")),
      String(w.eval("adPayWeekLabel('2026-11-16','2026-11-22')"))
    );

    /* the shape the database returns, as the page reads it. The week is pinned
       so the test says the same thing in any month. */
    w.__adSheetWeek = new Date("2026-11-16T00:00:00");
    w.__adSheet = {
      live: true,
      from: "2026-11-16",
      to: "2026-11-22",
      data: {
        from: "2026-11-16",
        to: "2026-11-22",
        commission_pct: 10,
        totals: { tutors: 2, sessions: 3, gross: 1800, commission: 180, payable: 1620, sent: 500, due: 1120 },
        tutors: [
          { tutor_id: "t-1", name: "Brian Otieno", sessions: 2, minutes: 120, gross: 1200, commission: 120, payable: 1080, sent: 0, due: 1080, lines: [] },
          { tutor_id: "t-2", name: "Amina Yusuf", sessions: 1, minutes: 60, gross: 600, commission: 60, payable: 540, sent: 540, due: 0, lines: [] }
        ]
      }
    };
    const t1 = w.eval("adSheetTutors(window.__adSheet)");
    check("sheet: one row per tutor with work", t1.length === 2, String(t1.length));
    check("sheet: the sessions counted are the ones paid for", t1[0].sessions === 2 && t1[0].minutes === 120);
    check("sheet: the money in is what the learners paid", t1[0].gross === 1200);
    check("sheet: the cut is taken before the tutor is paid", t1[0].payable === 1080);
    check("sheet: a tutor already paid has nothing due", t1[1].due === 0);

    const html = String(w.eval("adSheetBlock()"));
    check("sheet: the page shows the week", /16 Nov – 22 Nov/.test(html), html.slice(0, 120));
    check("sheet: each tutor is on it", /Brian Otieno/.test(html) && /Amina Yusuf/.test(html));
    check("sheet: the amount to send is a figure, not a guess", /1,080/.test(html), html.slice(0, 400));
    check("sheet: it says what is still to send", /still to send/i.test(html));
    check("sheet: a tutor with nothing due has no Record button", (html.match(/sheet-pay:/g) || []).length === 1);
    check("sheet: the week can be stepped back and forward", /sheet-week:/.test(html));

    /* recording a payout: the modal asks for the code, the call is the database's */
    let rpcCall = null;
    w.eval("sb.rpc = function (n, a) { window.__rpc = [n, a]; return Promise.resolve({ amount: 1080, reference: 'QK1' }); };");
    /* the sheet is only drawn on a live console, so the rendered panel is put in
       place here — the click still goes through the page's own dispatcher */
    w.document.querySelector("#adBox").innerHTML = html;
    const rec = $(w, '[data-adact="sheet-pay:t-1"]');
    check("sheet: there is a Record button on a due row", Boolean(rec));
    if (rec) {
      fire(w, rec);
      const modal = w.document.body.innerHTML;
      check("sheet: recording names the tutor and the week", /Brian Otieno/.test(modal) && /16 Nov – 22 Nov/.test(modal));
      check("sheet: it shows what is being sent", /1,080/.test(modal));
      const ref = $(w, "#sheetRef");
      check("sheet: it asks for the M-Pesa code", Boolean(ref));
      if (ref) {
        fire(w, $(w, "#sheetGo"));
        await new Promise((r) => setTimeout(r, 30));
        check("sheet: a blank code does not record a payment", !w.__rpc || w.__rpc[0] !== "pf_mark_payout", String(w.__rpc));
        ref.value = "QK70SENT";
        fire(w, $(w, "#sheetGo"));
        await new Promise((r) => setTimeout(r, 40));
        rpcCall = w.__rpc;
        check("sheet: the code is sent with the tutor and the week", rpcCall && rpcCall[0] === "pf_mark_payout", JSON.stringify(rpcCall));
        check(
          "sheet: the arguments are the database's names",
          rpcCall && rpcCall[1] && rpcCall[1].p_tutor === "t-1" && rpcCall[1].p_from === "2026-11-16" && rpcCall[1].p_reference === "QK70SENT",
          JSON.stringify(rpcCall && rpcCall[1])
        );
      }
    }
  }

  /* ---------- v40: the callback address, on the deployment tab ----------
     Safaricom refuses a whole STK push with "Bad Request - Invalid CallBackURL"
     and nothing else, so the one string that decides whether a prompt ever
     reaches a phone is shown on the console rather than left in the logs. */
  {
    const { w } = await load("admin/deployment.html", ADMIN, SEED);

    /* a deployment that can take money: the address is named */
    w.eval(`PF_PAY.cfg = { configured: true, mode: "sandbox", shortcode_tail: "4379",
      callback: { ok: true, url: "https://abcdefgh.supabase.co/functions/v1/pay/QK70", why: null } };`);
    const good = String(w.eval("adMoney()"));
    check("callback: a usable address is shown", /functions\/v1\/pay\/QK70/.test(good), good.slice(0, 200));
    check("callback: and it is called accepted", /accepted shape/i.test(good), good.slice(0, 200));
    check("callback: payments read as on", /STK prompts are on/.test(good.replace(/<[^>]+>/g, " ")));

    /* a deployment that cannot: the rule that was broken, in words */
    w.eval(`PF_PAY.cfg = { configured: true, mode: "sandbox", shortcode_tail: "4379",
      callback: { ok: false, url: "http://localhost:54321/functions/v1/pay",
        why: "M-Pesa will only call an https address, and MPESA_CALLBACK_URL is http://localhost:54321/functions/v1/pay." } };`);
    const bad = String(w.eval("adMoney()"));
    check("callback: a refused address says so", /callback refused/i.test(bad), bad.slice(0, 200));
    check("callback: it quotes the reason", /only call an https address/i.test(bad), bad.slice(0, 240));
    check("callback: it says nothing is charged meanwhile", /Nothing is charged/i.test(bad));
    check("callback: it names the secret to fix", /MPESA_CALLBACK_URL/.test(bad));
    check("callback: it does not claim payments are on", !/STK prompts are on/.test(bad));

    /* an older deployment that does not report the address at all still renders */
    w.eval(`PF_PAY.cfg = { configured: true, mode: "sandbox", shortcode_tail: "4379" };`);
    const plain = String(w.eval("adMoney()"));
    check("callback: an old config still draws the card", /STK prompts are on/.test(plain.replace(/<[^>]+>/g, " ")));
    check("callback: and invents no address", !/functions\/v1\/pay\//.test(plain));
  }

  /* ---------- payments: an empty ledger says so, and stays read-only ---------- */
  {
    const { w } = await load("admin/payments.html", ADMIN, SEED);
    check("payments: an empty ledger explains itself", /No payments yet/.test($(w, "#adBox").textContent));
    check(
      "payments: with nothing paid there is nobody to refund and nothing to waive",
      !$(w, "[data-adact^='refund-sent']") && !$(w, "[data-adact*='waive']")
    );
    check(
      "payments: but the two settings are still reachable",
      Boolean($(w, "[data-adact='commission-edit']")) && Boolean($(w, "[data-adact='refund-fee']"))
    );
  }

  /* ---------- uploaded verification documents reach the reviewer ---------- */
  {
    const DOC = {
      verify: { t1: { tsc: false } },
      verifyDocs: {
        t1: {
          tsc: {
            name: "TSC-certificate.pdf",
            mime: "application/pdf",
            size: 184320,
            data: "data:application/pdf;base64,JVBERi0xLjQK",
            ts: 1700000005000,
            status: "pending",
            ref: "TSC/2019/004321"
          },
          id: {
            name: "national-id.jpg",
            mime: "image/jpeg",
            size: 96400,
            data: "data:image/jpeg;base64,/9j/4AAQ",
            ts: 1700000004000,
            status: "pending",
            ref: "ID-998877"
          },
          conduct: {
            name: "good-conduct.pdf",
            mime: "application/pdf",
            size: 2.4e6,
            data: "",
            ts: 1700000003000,
            status: "pending",
            note: "over the device limit — details saved, file not kept"
          }
        }
      }
    };
    const { w, errs } = await load("admin/users.html", ADMIN, Object.assign({}, SEED, DOC));
    check("docs: the uploads table renders", /Documents tutors have uploaded/.test($(w, "#adBox").textContent));
    check(
      "docs: a row per openable file",
      $$(w, "[data-docview]").length === 2,
      String($$(w, "[data-docview]").length)
    );
    check("docs: the tutor row is badged with a count", /3 docs/.test($(w, "#adBox").textContent));
    check("docs: KPI counts what needs review", /Docs to review/.test($(w, "#adBox").textContent));
    check("docs: no page errors with documents attached", errs.length === 0, errs.join(" | "));

    clickAct(w, "verify:t1");
    const panel = $(w, "#modalBox").textContent;
    check(
      "docs: the panel has one row per check",
      $$(w, "#vRows .vrow").length === 4,
      String($$(w, "#vRows .vrow").length)
    );
    check("docs: the panel names the uploaded file", /TSC-certificate\.pdf/.test(panel), panel.slice(0, 160));
    check("docs: it says when it was uploaded", /uploaded/.test(panel));
    check("docs: a missing file says so instead of pretending", /details saved, file not kept/.test(panel));
    check("docs: the footer counts the documents", /3 documents uploaded/.test(panel), panel.slice(-220));

    $(w, '[data-docview="t1:id"]').dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    check("docs: the viewer opens the image", Boolean($(w, ".docimg")), "no .docimg");
    check("docs: the viewer names the check", /National ID/.test($(w, "#modalBox").textContent));
    check("docs: there is a download link", Boolean($(w, '.modal a[download="national-id.jpg"]')));

    /* back to the panel: the viewer closed over it */
    clickAct(w, "verify:t1");
    $$(w, "[data-vtog]")[0].dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    const after = state(w);
    check(
      "docs: recording sets the verification record",
      after.verify && after.verify.t1 && after.verify.t1.tsc === true,
      JSON.stringify(after.verify)
    );
    check(
      "docs: the document is marked checked",
      after.verifyDocs.t1.tsc.status === "checked",
      after.verifyDocs.t1.tsc.status
    );
    check("docs: the row now reads Checked", /Checked/.test($(w, "#vRows").textContent));

    $$(w, "[data-vtog]")[0].dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    check("docs: revoking marks the document sent back", state(w).verifyDocs.t1.tsc.status === "rejected");
    check("docs: the document itself is still there", Boolean(state(w).verifyDocs.t1.tsc.name));
  }

  /* ---------- scheduled sessions ---------- */
  {
    const { w, errs } = await load("admin/sessions.html", ADMIN, SEED);
    const body = $(w, "#adBox").textContent;
    check("sessions: its own console tab", Boolean($(w, ".ac-tab.on[data-adtab='sessions']")));
    check("sessions: the section head renders", /Scheduled sessions/.test(body));
    check(
      "sessions: KPIs count the diary",
      /Confirmed/.test(body) && /Session value/.test(body) && /Awaiting payment/.test(body)
    );
    check(
      "sessions: a column per day of the week",
      $$(w, ".diary-day").length === 7,
      String($$(w, ".diary-day").length)
    );
    check(
      "sessions: every booking is listed",
      $$(w, "#adBox tbody tr").length >= 2,
      String($$(w, "#adBox tbody tr").length)
    );
    check(
      "sessions: the pending one offers a decision",
      Boolean($(w, '[data-adact^="approve:"]')) && Boolean($(w, '[data-adact^="decline:"]'))
    );
    check("sessions: no page errors", errs.length === 0, errs.join(" | "));

    clickAct(w, "approve:1700000000001");
    check(
      "sessions: approving confirms the booking",
      (state(w).bookings.find((b) => b.id === 1700000000001) || {}).status === "Confirmed"
    );
    check(
      "sessions: the confirmed session enters the diary",
      $$(w, ".diary-slot").length >= 1,
      String($$(w, ".diary-slot").length)
    );
    check("sessions: it now offers Mark done", Boolean($(w, '[data-adact^="complete:"]')));
    clickAct(w, "complete:1700000000001");
    const ended = state(w).bookings.find((b) => b.id === 1700000000001) || {};
    check("sessions: marking done ends it, it does not skip payment", ended.status === "Ended", ended.status);
    check("sessions: and prices the session", /\d+/.test(String(ended.feeDue || "")), String(ended.feeDue));
    check("sessions: the fee shows for an ended session", /KES \d/.test($(w, "#adBox").textContent));
    check("sessions: an ended session offers Complete", Boolean($(w, '[data-adact^="complete:"]')));
    clickAct(w, "complete:1700000000001");
    check(
      "sessions: completing an ended session is the second step",
      (state(w).bookings.find((b) => b.id === 1700000000001) || {}).status === "Completed"
    );
    check(
      "sessions: the filter chips cover every phase",
      $$(w, "[data-adfilter]").length === 8,
      String($$(w, "[data-adfilter]").length)
    );
  }

  /* ---------- admin messaging ---------- */
  {
    const { w, errs } = await load("admin/messages.html", ADMIN, SEED);
    const body = $(w, "#adBox").textContent;
    check("messages: its own console tab", Boolean($(w, ".ac-tab.on[data-adtab='messages']")));
    check(
      "messages: nothing is seeded into a new moderator's inbox",
      $$(w, ".ac-threads .thread").length === 0,
      String($$(w, ".ac-threads .thread").length)
    );
    check("messages: the empty inbox says so", /No messages yet/i.test(body), body.replace(/\s+/g, " ").slice(0, 120));
    check("messages: it explains the filter", /rejected before a message is saved/.test(body));
    check("messages: no page errors", errs.length === 0, errs.join(" | "));

    clickAct(w, "thread-new");
    check("messages: new-message dialog opens", Boolean($(w, "#thWho")));
    check(
      "messages: it offers learners and tutors",
      $$(w, "#thWho option").length >= 3,
      String($$(w, "#thWho option").length)
    );
    $(w, "#thWho").value = $$(w, "#thWho option")[0].value;
    $(w, "#thSubj").value = "Saturday session";
    $(w, "#thBody").value = "Please bring the mock paper you mentioned.";
    $(w, "#thCreate").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    check("messages: a thread is created", state(w).threads.length === 1, String(state(w).threads.length));
    check("messages: the message is stored", /mock paper/.test(JSON.stringify(state(w).threads[0].msgs)));

    const before = state(w).threads.length;
    clickAct(w, "thread-new");
    $(w, "#thWho").value = $$(w, "#thWho option")[0].value;
    $(w, "#thBody").value = "call me on 0712 345 678";
    $(w, "#thCreate").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    check("messages: contact details are refused", state(w).threads.length === before, String(state(w).threads.length));

    const tid = state(w).threads[0].id;
    $(w, `[data-thread="${tid}"]`).dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    check("messages: the thread opens", Boolean($(w, "#thText")));
    check(
      "messages: prior messages are shown",
      /mock paper/i.test($(w, "#thMsgs").textContent),
      $(w, "#thMsgs").textContent.slice(0, 100)
    );
    $(w, "#thText").value = "It reached the reviewer, thank you.";
    $(w, "#thSend").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    check("messages: the reply is saved", /reached the reviewer/.test(JSON.stringify(state(w).threads)));
    check(
      "messages: the other side is notified",
      (state(w).notes || []).some((n) => n.kind === "message")
    );
  }

  /* ---------- the sidebar carries both ---------- */
  {
    const { w } = await load("admin/dashboard.html", ADMIN, SEED);
    const nav = $$(w, "#snav a");
    const links = nav.map((a) => a.textContent.replace(/\s+/g, " ").trim());
    check(
      "sidebar: Messaging is there",
      links.some((l) => /Messaging/.test(l)),
      links.join(" | ")
    );
    check(
      "sidebar: Scheduled sessions is there",
      links.some((l) => /Scheduled sessions/.test(l)),
      links.join(" | ")
    );
    check(
      "sidebar: both point at real pages",
      nav
        .filter((a) => /Messaging|Scheduled sessions/.test(a.textContent))
        .every((a) => /admin\/(messages|sessions)\.html$/.test(a.getAttribute("href")))
    );
  }

  /* ---------- reports against learners, and restrictions ---------- */
  {
    const SEED2 = Object.assign({}, SEED, {
      reports: [
        {
          id: 1700000009001,
          kind: "learner",
          learner: "Wanjiku Muthoni",
          targetName: "Wanjiku Muthoni",
          targetRole: "learner",
          by: "Brian Otieno",
          byRole: "tutor",
          reason: "Asked me to contact them outside PathFinder",
          details: "They shared a phone number in the chat.",
          ts: 1700000000009,
          status: "open"
        }
      ].concat(SEED.reports)
    });
    const { w, errs } = await load("admin/safety.html", ADMIN, SEED2);
    const body = $(w, "#adBox").textContent;
    check("reports: a learner report is in the queue", /Wanjiku Muthoni/.test(body));
    check("reports: the kind is labelled", /Learner/.test(body) && /reported by Brian Otieno \(tutor\)/.test(body));
    check(
      "reports: it offers a restriction, not a suspension",
      Boolean($(w, '[data-adact^="restrict:"]')) && !$(w, '[data-adact="suspend:undefined:1700000009001"]')
    );
    check("reports: KPIs separate the two kinds", /Against learners/.test(body));
    check("reports: nobody restricted yet", /Restricted accounts \(0\)/.test(body));
    check("reports: no page errors", errs.length === 0, errs.join(" | "));

    clickAct(w, "restrict:1700000009001");
    const st = state(w);
    check(
      "restrict: the account is restricted",
      Boolean(st.restricted && st.restricted["wanjiku muthoni"]),
      JSON.stringify(st.restricted)
    );
    check(
      "restrict: the reason is kept",
      /outside PathFinder/.test((st.restricted["wanjiku muthoni"] || {}).reason || "")
    );
    check(
      "restrict: the report is marked resolved",
      (st.reports.find((r) => r.id === 1700000009001) || {}).status === "restricted"
    );
    check(
      "restrict: the reporter is told",
      (st.notes || []).some((n) => n.to === "tutor" && /restricted/i.test(n.title))
    );
    check("restrict: it appears in the restricted list", /Restricted accounts \(1\)/.test($(w, "#adBox").textContent));

    clickAct(w, "unrestrict:wanjiku muthoni");
    check("restrict: it can be lifted", !(state(w).restricted || {})["wanjiku muthoni"]);
    check("restrict: the list empties again", /Restricted accounts \(0\)/.test($(w, "#adBox").textContent));
  }

  /* ---------- the learner and tutor sidebars carry messaging + sessions ---------- */
  {
    const STU = {
      id: "demo-stu",
      name: "Wanjiku Muthoni",
      email: "wanjiku@example.ke",
      role: "student",
      county: "Nakuru",
      demo: true
    };
    const { w } = await load("student/dashboard.html", STU, SEED);
    const links = $$(w, "#snav a");
    check(
      "sidebar: learner Messages",
      links.some((a) => /Messages/.test(a.textContent))
    );
    check(
      "sidebar: learner Sessions & calls",
      links.some((a) => /Sessions/.test(a.textContent))
    );
    check(
      "sidebar: both resolve to real pages",
      links
        .filter((a) => /Messages|My sessions/.test(a.textContent))
        .every((a) => /student\/(messages|sessions)\.html$/.test(a.getAttribute("href")))
    );
    const TUT = { id: "demo-tut", name: "Brian Otieno", role: "tutor", tutorId: "t1", demo: true };
    const { w: tw } = await load("tutor/dashboard.html", TUT, SEED);
    check("sidebar: tutor Messages", $$(w, "#snav a") && $$(tw, "#snav a").some((a) => /Messages/.test(a.textContent)));
  }

  /* ---------- a complaint about the team itself ---------- */
  {
    const SEED3 = Object.assign({}, SEED, {
      reports: [
        {
          id: 1700000009010,
          kind: "team",
          targetName: "PathFinder team",
          targetRole: "team",
          by: "Wanjiku Muthoni",
          byRole: "student",
          reason: "A staff message was rude or unhelpful",
          details: "The reply I got was dismissive.",
          ts: 1700000000010,
          status: "open"
        }
      ]
    });
    const { w } = await load("admin/safety.html", ADMIN, SEED3);
    const body = $(w, "#adBox").textContent;
    check("team: the complaint is in the queue", /PathFinder team/.test(body));
    check("team: it is labelled as a team report", /Team/.test(body));
    check(
      "team: there is no suspend or restrict button for it",
      !$(w, '[data-adact^="suspend:undefined"]') && !$(w, '[data-adact="restrict:1700000009010"]')
    );
    check("team: it can still be resolved", Boolean($(w, '[data-adact="resolve:1700000009010"]')));
  }

  /* ---------- live mode: the database has the last word ---------- */
  {
    const TXT = (el) => (el ? el.textContent.replace(/\s+/g, " ") : "");
    const probe = `<script>
      window.__calls = [];
      window.__sb = sb;
      sb.live = () => true;
      sb.patch = (t, f, r) => { window.__calls.push({ kind: "patch", table: t, filter: f, row: r }); return Promise.resolve(null); };
      sb.insert = (t, rows) => { window.__calls.push({ kind: "insert", table: t, rows }); return Promise.resolve(null); };
      ACCOUNTS.push({ id: "live-1", name: "Live Learner", email: "live@x.ke", role: "student", county: "Nairobi", live: true, suspended: false });
      /* this block is about the write paths, so the read is stubbed to succeed:
         the account list IS the database's on a live console, and a failed read
         shows an error panel rather than falling back to the samples. */
      window.__adLive = false;
      adminHydrate = () => Promise.resolve(ACCOUNTS);
      renderAdmin();
    </script>`;
    const dom = new JSDOM(inline("admin/users.html") + probe, {
      runScripts: "dangerously",
      pretendToBeVisual: true,
      url: "http://localhost/admin/users.html",
      beforeParse(x) {
        x.localStorage.setItem("pf-session-v1", JSON.stringify(Object.assign({}, ADMIN, { token: "tkn" })));
        x.localStorage.setItem("pf-state-v1", JSON.stringify(Object.assign({ tutorSeeded: true }, SEED)));
      }
    });
    const w = dom.window;
    const bodyText = () => (($(w, "#adBox") || {}).textContent || "").replace(/\s+/g, " ");
    await new Promise((r) => setTimeout(r, 320));
    const row = $(w, '[data-adact="ban:live-1"]');
    check("live: the account row offers Delete, not Remove", row && /Delete/.test(row.textContent), row ? row.textContent : "no button");
    check("live: and there is no second Remove button", !$(w, '[data-adact="del:live-1"]'));
    check("live: it is labelled as live", /live/.test(bodyText()), bodyText().slice(0, 60));
    check("live: the KPI says the accounts are live", /Live · Supabase/.test(bodyText()));

    /* Delete is a dialog, and the dialog says what it does. Nothing is written
       until the second press. */
    row.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 40));
    const modalText = (($(w, "#modalBox") || {}).textContent || "").replace(/\s+/g, " ");
    check("live: Delete asks first", /cannot be undone/i.test(modalText), modalText.slice(0, 120));
    check("live: the confirm asks for a reason", Boolean($(w, "#adDelWhy")));
    check("live: and nothing has been written yet", w.__calls.length === 0, JSON.stringify(w.__calls));

    /* pf_ban_user() is the only path: it writes the audit row and deletes the
       auth user in one transaction, so the browser never sends a bare DELETE */
    w.__sb.rpc = (fn, args) => {
      w.__calls.push({ kind: "rpc", fn, args });
      return Promise.resolve("deleted");
    };
    $(w, "#adDelWhy").value = "Abuse in chat, reported twice";
    $(w, '[data-adact="ban-apply:live-1"]').dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 80));
    const rpc = w.__calls.find((c) => c.kind === "rpc");
    check(
      "live: deleting goes through pf_ban_user with the reason",
      rpc && rpc.fn === "pf_ban_user" && rpc.args.p_profile === "live-1" && /Abuse in chat/.test(rpc.args.p_reason),
      JSON.stringify(w.__calls)
    );
    check("live: the row is gone from the table", !$(w, '[data-adact="ban:live-1"]'));
    check(
      "live: the console says the reason was kept",
      /kept the|trail/i.test((($(w, "#toastWrap") || {}).textContent || "")),
      ($(w, "#toastWrap") || {}).textContent || ""
    );

    /* the role is not a control at all any more */
    check("live: there is no role control on a live account", !$(w, '[data-role-for="live-1"]'));

    /* a refused delete has to say so, and must not pretend the account is gone */
    const dom2 = new JSDOM(inline("admin/users.html") + probe, {
      runScripts: "dangerously",
      pretendToBeVisual: true,
      url: "http://localhost/admin/users.html",
      beforeParse(x) {
        x.localStorage.setItem("pf-session-v1", JSON.stringify(Object.assign({}, ADMIN, { token: "tkn" })));
        x.localStorage.setItem("pf-state-v1", JSON.stringify(Object.assign({ tutorSeeded: true }, SEED)));
      }
    });
    await new Promise((r) => setTimeout(r, 320));
    const w2 = dom2.window;
    w2.__sb.rpc = () => {
      const e = new Error("refused");
      e.status = 400;
      return Promise.reject(e);
    };
    $(w2, '[data-adact="ban:live-1"]').dispatchEvent(new w2.MouseEvent("click", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 40));
    $(w2, '[data-adact="ban-apply:live-1"]').dispatchEvent(new w2.MouseEvent("click", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 80));
    check(
      "live: a refused delete is said out loud",
      /refused/i.test((($(w2, "#toastWrap") || {}).textContent || "")),
      ($(w2, "#toastWrap") || {}).textContent || ""
    );
    check("live: and the account is still listed", Boolean($(w2, '[data-adact="ban:live-1"]')));
    dom2.window.close();

    /* a live console with no network must say so, and must NOT paint this
       device's three rows as if they were the platform's users */
    const off = new JSDOM(
      inline("admin/users.html") +
        `<script>sb.live = () => true; sb.select = () => Promise.reject(new Error("offline")); renderAdmin();</script>`,
      {
        runScripts: "dangerously",
        pretendToBeVisual: true,
        url: "http://localhost/admin/users.html",
        beforeParse(x) {
          x.localStorage.setItem("pf-session-v1", JSON.stringify(Object.assign({}, ADMIN, { token: "tkn" })));
          x.localStorage.setItem("pf-state-v1", JSON.stringify(Object.assign({ tutorSeeded: true }, SEED)));
        }
      }
    );
    await new Promise((r) => setTimeout(r, 320));
    const ow = off.window;
    const errBox = (ow.document.querySelector("#adBox") || {}).textContent || "";
    check("live: an unreachable database is admitted, not hidden", /could not be read/i.test(errBox), errBox.slice(0, 80));
    check("live: it names the status", /HTTP|network/.test(errBox), errBox.slice(0, 120));
    check("live: it offers a retry, not a fallback", Boolean(ow.document.querySelector('[data-adact="reload-accounts"]')));
    check(
      "live: and it does not paint this device's accounts as the platform's users",
      !ow.document.querySelector("#adBox tbody tr") && !/student@demo\.pathfinder\.ke/.test(errBox),
      errBox.slice(0, 120)
    );
    off.window.close();
    w.close();
  }

  /* ---------- v39: a check recorded in the console is a check in the database --
     The directory lists verified tutors only, so this is the path that puts a
     tutor in front of a learner. The console must reach a real tutor_profiles
     row, write through pf_record_check(), and take the tick back off when the
     database refuses. */
  {
    const probe = `<script>
      window.__calls = [];
      sb.live = () => true;
      sb.select = (path) => {
        if (/^tutor_profiles/.test(path))
          return Promise.resolve([{ id: 41, profile_id: "live-tut", subjects: ["Physics"],
            area: "Nairobi", rate_kes: 700, check_tsc: true, check_id: false,
            check_conduct: false, check_safe: false, suspended: false, verified_at: null }]);
        return Promise.resolve([{ id: "live-tut", name: "Mercy A.", email: "mercy@x.ke",
          role: "tutor", county: "Nairobi", demo: false, suspended: false,
          created_at: "2026-11-01T00:00:00Z" }]);
      };
      sb.rpc = (fn, args) => { window.__calls.push({ fn, args }); return Promise.resolve({ verified_at: null }); };
      window.__adLive = false;
      adminHydrate().then(() => renderAdmin());
    </script>`;
    const dom = new JSDOM(inline("admin/users.html") + probe, {
      runScripts: "dangerously",
      pretendToBeVisual: true,
      url: "http://localhost/admin/users.html",
      beforeParse(x) {
        x.localStorage.setItem("pf-session-v1", JSON.stringify(Object.assign({}, ADMIN, { token: "tkn" })));
        x.localStorage.setItem("pf-state-v1", JSON.stringify(Object.assign({ tutorSeeded: true }, SEED)));
      }
    });
    const w = dom.window;
    await new Promise((r) => setTimeout(r, 400));
    const btn = $(w, '[data-adact="verify:41"]');
    check("verify live: a real tutor has a verification panel", Boolean(btn), btn ? btn.textContent : "no button");
    if (btn) {
      btn.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 60));
      const modal = $(w, "#modalBox");
      check("verify live: the panel names the four checks", modal && modal.querySelectorAll("[data-vtog]").length === 4);
      const conduct = modal.querySelector('[data-vtog="conduct"]');
      conduct.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 80));
      const call = w.__calls.find((c) => c.fn === "pf_record_check");
      check(
        "verify live: the check goes to the database through pf_record_check",
        call && call.args.p_tutor === 41 && call.args.p_check === "conduct" && call.args.p_on === true,
        JSON.stringify(w.__calls)
      );

      /* a refused check must not leave a badge on the screen */
      const st = JSON.parse(w.localStorage.getItem("pf-state-v1") || "{}");
      check("verify live: the tick was recorded on this device too", Boolean((st.verify || {})["41"]), JSON.stringify(st.verify));
      w.__sb = w.eval("sb");
      w.eval('sb.rpc = () => Promise.reject(Object.assign(new Error("Only an admin can record a verification check"), { status: 403 }))');
      const revoke = $(w, "#modalBox").querySelector('[data-vtog="conduct"]');
      revoke.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 120));
      const st2 = JSON.parse(w.localStorage.getItem("pf-state-v1") || "{}");
      const kept = (st2.verify || {})["41"] || {};
      check(
        "verify live: a refused check comes back off the console",
        typeof kept.conduct !== "boolean",
        JSON.stringify(kept)
      );
      check(
        "verify live: and the database's own sentence is shown",
        /Only an admin can record a verification check/.test(($(w, "#toastWrap") || {}).textContent || ""),
        ($(w, "#toastWrap") || {}).textContent || ""
      );
    }
    w.close();
  }

  /* ---------- v47: overview reconciliation + refunds & tutor payouts ---------- */
  {
    const now = Date.now();
    const RECON_SEED = Object.assign({}, SEED, {
      bookings: [
        {
          id: 9001,
          tutorId: "t1",
          tutorName: "Brian Otieno",
          subject: "Physics",
          slot: "Mon · 2–4 PM",
          status: "Completed",
          minutes: 60,
          startedAt: now - 7200e3,
          endedAt: now - 3600e3,
          feeDue: 500,
          paidAt: now - 8000e3,
          learner: "Wanjiku Muthoni",
          ts: now - 9000e3
        },
        {
          id: 9002,
          tutorId: "t2",
          tutorName: "Faith Wanjiku",
          subject: "Chemistry",
          slot: "Wed · 4–6 PM",
          status: "Refund requested",
          minutes: 60,
          startedAt: now - 5400e3,
          endedAt: now - 3600e3,
          feeDue: 450,
          paidAt: now - 7000e3,
          refundReason: "Tutor audio failed mid-lesson",
          refundAskedAt: now - 1800e3,
          refundDueAt: now + 48 * 3600e3,
          learner: "Wanjiku Muthoni",
          ts: now - 8000e3
        },
        {
          id: 9003,
          tutorId: "t1",
          tutorName: "Brian Otieno",
          subject: "Mathematics",
          slot: "Sat · 9–11 AM",
          status: "Cancelled",
          minutes: 60,
          learner: "Otieno K.",
          ts: now - 10000e3,
          cancel: {
            at: now - 5000e3,
            by: "learner",
            reason: "Exam timetable clash",
            gross: 500,
            used: 0,
            earned: 0,
            feePct: 15,
            fee: 75,
            refund: 425,
            state: "due",
            sentAt: 0,
            reference: ""
          }
        }
      ],
      payments: [
        { id: "rp-1", bookingId: 9001, learner: "Wanjiku Muthoni", tutor: "Brian Otieno", tutorId: "t1", subject: "Physics", amount: 500, masked: "2547•••678", status: "success", mode: "mpesa", receipt: "QKB4XY12ZT", minutes: 60, ts: now - 8000e3 },
        { id: "rp-2", bookingId: 9002, learner: "Wanjiku Muthoni", tutor: "Faith Wanjiku", tutorId: "t2", subject: "Chemistry", amount: 450, masked: "2547•••678", status: "success", mode: "mpesa", receipt: "NLJ7RT61SV", minutes: 60, ts: now - 7000e3 },
        { id: "rp-3", bookingId: 9003, learner: "Otieno K.", tutor: "Brian Otieno", tutorId: "t1", subject: "Mathematics", amount: 500, masked: "2541•••234", status: "success", mode: "mpesa", receipt: "SFJ8MN45PQ", minutes: 60, ts: now - 10000e3 }
      ]
    });
    const { w, errs } = await load("admin/dashboard.html", ADMIN, RECON_SEED);
    const ovTxt = ($(w, "#adBox") || {}).textContent || "";
    check("overview ledger: renders Who to refund & who to pay", Boolean($(w, ".ov-ledger-card")) && /Who to refund & who to pay/.test(ovTxt));
    check("overview ledger: excludes cancelled and disputed sessions from tutor payouts", w.eval("adPayouts().length === 1 && adPayouts()[0].send === 450"));
    /* the head-counts the admin asked for: how many people to pay, how many to refund */
    check(
      "overview counts: one tutor to pay, named on the tile and in the column chip",
      (() => {
        const kpis = $$(w, ".ac-kpi");
        const payTile = kpis.find((k) => /Tutors to pay/.test(k.textContent));
        const chip = Array.from(w.document.querySelectorAll(".ov-col-head .chip")).map((c) => c.textContent).join(" | ");
        return !!payTile && /^1/.test(payTile.querySelector("b").textContent.trim()) && /1 tutor · KES 450/.test(chip);
      })(),
      Array.from(w.document.querySelectorAll(".ov-col-head .chip")).map((c) => c.textContent).join(" | ")
    );
    check(
      "overview counts: two learners to refund — one dispute and one approved refund",
      (() => {
        const kpis = $$(w, ".ac-kpi");
        const refundTile = kpis.find((k) => /Learners to refund/.test(k.textContent));
        const chip = Array.from(w.document.querySelectorAll(".ov-col-head .chip")).map((c) => c.textContent).join(" | ");
        return !!refundTile && /^2/.test(refundTile.querySelector("b").textContent.trim()) && /2 learners/.test(chip);
      })(),
      Array.from(w.document.querySelectorAll(".ov-col-head .chip")).map((c) => c.textContent).join(" | ")
    );
    check(
      "overview counts: the cash tiles print the head-count beside the money",
      /2 learners to refund/.test(ovTxt) && /1 tutor to pay/.test(ovTxt)
    );
    const quiet = await load("admin/dashboard.html", ADMIN, SEED);
    const quietTxt = quiet.w.eval("adDash()");
    check(
      "overview counts: the tiles read 0 when nobody is due",
      /0 to refund/.test(quietTxt) && /0 to pay/.test(quietTxt),
      (quietTxt.match(/0 to (refund|pay)/g) || []).join(",")
    );
    check("overview counts: the quiet console logs no error", quiet.errs.length === 0, quiet.errs.slice(0, 2).join(" | "));
    quiet.w.close();
    check("overview ledger: lists both open dispute and due refund", /Wanjiku Muthoni/.test(ovTxt) && /Otieno K\./.test(ovTxt) && /KES 425/.test(ovTxt));
    clickAct(w, "refund-decide:9002");
    check("dispute modal: opens pro-rata calculator", Boolean($(w, "[data-adact='refund-yes:9002']")) && Boolean($(w, "[data-adact='refund-prorata-tutor:9002']")));
    clickAct(w, "refund-prorata-tutor:9002");
    const afterPro = w.eval("pfRefundsDue().find(b => b.id === 9002)");
    check(
      "dispute modal: approving pro-rata queues exact unearned refund and releases earned tutor share",
      Boolean(afterPro && afterPro.cancel) && afterPro.cancel.refund > 0 && afterPro.cancel.earned > 0 && w.eval("adPayouts().length === 2")
    );
    check("overview ledger: no page errors", errs.length === 0, errs.join(" | "));
    w.close();
  }

  check("no page logged an error", allErrors.length === 0, allErrors.slice(0, 3).join(" | "));

  const bad = results.filter((r) => !r.ok);
  results.forEach((r) =>
    console.log(`${r.ok ? "  ok  " : "FAIL  "}${r.name}${r.ok || !r.extra ? "" : "  → " + r.extra}`)
  );
  console.log(
    bad.length
      ? `\n${bad.length} of ${results.length} admin checks failed`
      : `\n✓ all ${results.length} admin checks passed`
  );
  process.exit(bad.length ? 1 : 0);
})();

function ACCOUNTS_SELECT(w) {
  return $$(w, "[data-role-for]").find((s) => !s.disabled) || null;
}
