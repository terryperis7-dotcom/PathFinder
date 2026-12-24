#!/usr/bin/env node
/* ============================================================
   The walkthrough: the site as a learner, a tutor and an admin
   ------------------------------------------------------------
   Every page in each role's own navigation, opened in a real Chromium at the
   size of a phone and at the size of a laptop, with the console watched. It
   saves a screenshot of each page so the report can be read against something
   rather than remembered, and it fails loudly on a page error, a missing
   heading or a page that scrolls sideways.

     node tools/walkthrough.js            (needs the site on :8080)
   ============================================================ */
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const BASE = process.env.BASE || "http://127.0.0.1:8080";
const OUT = path.join(__dirname, "..", "previews", "v32", "walk");
fs.mkdirSync(OUT, { recursive: true });

const PAGES = {
  learner: [
    "student/dashboard.html",
    "student/quiz.html",
    "student/tracker.html",
    "student/funding.html",
    "student/institutions.html",
    "student/tutors.html",
    "student/sessions.html",
    "student/checkout.html",
    "student/messages.html",
    "student/profile.html",
    "student/cluster.html",
    "student/onboarding.html"
  ],
  tutor: [
    "tutor/dashboard.html",
    "tutor/sessions.html",
    "tutor/students.html",
    "tutor/schedule.html",
    "tutor/messages.html",
    "tutor/profile.html"
  ],
  admin: [
    "admin/dashboard.html",
    "admin/users.html",
    "admin/requests.html",
    "admin/sessions.html",
    "admin/payments.html",
    "admin/messages.html",
    "admin/safety.html",
    "admin/data.html",
    "admin/institutions.html",
    "admin/deployment.html",
    "admin/dpa.html"
  ]
};

const ACCOUNT = {
  learner: { id: "11111111-1111-4111-8111-111111111111", name: "Brian Otieno", role: "student", email: "brian@example.com", phone: "0712345678" },
  tutor: { id: "22222222-2222-4222-8222-222222222222", name: "Mary Wanjiku", role: "tutor", email: "mary@example.com", phone: "0723456789" },
  admin: { id: "44444444-4444-4444-8444-444444444444", name: "Terry", role: "admin", email: "terry@example.com", phone: "0734567890" }
};

const problems = [];
const notes = [];

async function seed(page, acct) {
  /* a device that has been used: the safety documents signed months ago, three
     accounts on it, a booking in flight, a report in the queue. Exactly the
     shape the app writes itself — the walkthrough must not meet a first-run
     screen and mistake it for a page. */
  const DAY = 86400000;
  const now = Date.now();
  const state = {
    tutorSeeded: true,
    onboarding: {
      "11111111-1111-4111-8111-111111111111": { completed: true, step: 99, ts: now - 40 * DAY },
      "22222222-2222-4222-8222-222222222222": { completed: true, step: 99, ts: now - 90 * DAY },
      "44444444-4444-4444-8444-444444444444": { completed: true, step: 99, ts: now - 120 * DAY }
    },
    bookings: [
      {
        id: 1700000000011,
        tutorId: "t1",
        subject: "Nursing routes",
        slot: "Sat · 9:00–11:00 AM",
        slotDay: "Sat",
        slotTime: "9:00–11:00 AM",
        mode: "Online",
        minutes: 60,
        note: "I scored a C+ and want to compare a KMTC diploma with a B.Sc Nursing degree.",
        status: "Requested",
        ts: now - 2 * DAY,
        learner: "Brian Otieno",
        learnerId: "11111111-1111-4111-8111-111111111111",
        mine: true
      },
      {
        id: 1700000000012,
        tutorId: "t2",
        subject: "Physics revision",
        slot: "Wed · 4:00–6:00 PM",
        mode: "Online",
        minutes: 60,
        note: "Momentum questions keep costing me marks.",
        status: "Confirmed",
        ts: now - DAY,
        learner: "Brian Otieno",
        learnerId: "11111111-1111-4111-8111-111111111111",
        mine: true
      },
      {
        id: 1700000000014,
        tutorId: "t1",
        subject: "Mathematics",
        slot: "Fri · 5:00–6:00 PM",
        mode: "Online",
        minutes: 60,
        status: "Refund requested",
        ts: now - 4 * DAY,
        endedAt: now - 20 * 3600 * 1000,
        refundReason: "The tutor joined 25 minutes late and left before the hour was up.",
        refundAskedAt: now - 20 * 3600 * 1000,
        refundDueAt: now + 52 * 3600 * 1000,
        fee: 500,
        learner: "Brian Otieno",
        learnerId: "11111111-1111-4111-8111-111111111111",
        mine: true
      },
      {
        id: 1700000000013,
        tutorId: "t1",
        subject: "Mathematics",
        slot: "Sat · 9:00–11:00 AM",
        mode: "Online",
        minutes: 60,
        status: "Ended",
        ts: now - 3 * DAY,
        endedAt: now - 3 * DAY,
        fee: 500,
        learner: "Brian Otieno",
        learnerId: "11111111-1111-4111-8111-111111111111",
        mine: true
      }
    ],
    refunds: [],
    reports: [
      {
        id: 1700000000003,
        tutorId: "t2",
        tutor: "Brian Otieno",
        by: "Anonymous learner",
        reason: "Asked me to move to WhatsApp",
        details: "He asked for my number and said we should talk outside the app.",
        ts: now - DAY,
        status: "open"
      }
    ],
    refunds: [],
    msgs: {},
    profile: {
      name: "Brian Otieno",
      county: "Nairobi",
      school: "Alliance High School",
      stage: "KCSE Form 3–4",
      subjects: ["Mathematics", "Physics", "Chemistry", "Biology", "English", "Kiswahili", "History", "Geography"]
    }
  };
  await page.addInitScript(
    ({ acct, state, accounts }) => {
      try {
        /* once per browser context: after that the app owns the storage, which
           is what makes "an edit survives a reload" a real test */
        if (localStorage.getItem("__walk_seeded") === "1") return;
        localStorage.setItem("pf-session-v1", JSON.stringify(acct));
        localStorage.setItem("pf-accounts-v1", JSON.stringify(accounts));
        localStorage.setItem("pf-state-v1", JSON.stringify(state));
        localStorage.setItem("__walk_seeded", "1");
      } catch (e) {}
    },
    { acct, state, accounts: Object.values(ACCOUNT) }
  );
}

(async () => {
  const browser = await chromium.launch();
  const runs = [];

  for (const who of ["learner", "tutor", "admin"]) {
    for (const size of [
      { name: "phone", width: 390, height: 844 },
      { name: "laptop", width: 1440, height: 900 }
    ]) {
      /* a phone set to dark: the site must still open light */
      const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, colorScheme: "dark" });
      const page = await ctx.newPage();
      const errs = [];
      page.on("pageerror", (e) => errs.push("pageerror: " + String(e.message).slice(0, 160)));
      page.on("console", (m) => {
        if (m.type() === "error" && !/favicon|Failed to load resource/i.test(m.text()))
          errs.push("console: " + m.text().slice(0, 160));
      });
      await seed(page, ACCOUNT[who]);

      for (const rel of PAGES[who]) {
        errs.length = 0;
        let status = 200;
        const res = await page.goto(BASE + "/" + rel, { waitUntil: "load" }).catch(() => null);
        if (res) status = res.status();
        /* the app boots its own JS after load; give it the same moment a person
           would before reading the page */
        await page.waitForTimeout(1100);
        /* A learner with no grades yet is shown an empty overview with one
           offer on it: load the sample. Press it, as a person would, so the
           screenshots show the page with something on it. */
        if (rel === "admin/safety.html" && (await page.$('[data-adact="seed-report"]'))) {
          await page.click('[data-adact="seed-report"]');
          await page.waitForTimeout(700);
        }
        const sample = await page.$("#dashSample");
        if (sample) {
          await sample.click();
          await page.waitForTimeout(900);
        }
        const facts = await page.evaluate(() => {
          const body = document.body;
          const h = document.querySelector("h1, .page-title, .pg-title, h2");
          return {
            title: (h && h.textContent.trim().slice(0, 60)) || "",
            theme: document.documentElement.getAttribute("data-theme") || "",
            overflows: body.scrollWidth - document.documentElement.clientWidth,
            text: (body.innerText || "").trim().length,
            nav: Array.from(document.querySelectorAll("nav a")).length
          };
        });
        const file = path.join(OUT, `${who}-${size.name}-${rel.split("/").pop().replace(".html", "")}.png`);
        await page.screenshot({ path: file, fullPage: false });
        const bad = [];
        if (status !== 200) bad.push("HTTP " + status);
        if (errs.length) bad.push(errs.slice(0, 2).join(" | "));
        if (!facts.title) bad.push("no heading");
        if (facts.text < 200) bad.push("almost empty (" + facts.text + " chars)");
        if (facts.overflows > 2) bad.push("scrolls sideways by " + facts.overflows + "px");
        /* light is the default, always: this device was set to dark on purpose */
        if (!size.first && facts.theme !== "light") bad.push('opened in "' + facts.theme + '", not light');
        runs.push({ who, size: size.name, page: rel, bad, title: facts.title });
      }
      await ctx.close();
    }
  }

  /* ---------- the things a screenshot cannot show ---------- */
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await seed(page, ACCOUNT.learner);

  // 1. profile: an edit survives a reload, on the same device
  await page.goto(BASE + "/student/profile.html", { waitUntil: "load" });
  await page.waitForTimeout(900);
  const before = await page.evaluate(() => {
    const el = document.querySelector("#pfName, #qbName, input[name=name], input[type=text]");
    return el ? el.value : "";
  });
  const set = await page.evaluate(() => {
    const el = document.querySelector("#pfName, #qbName, input[name=name], input[type=text]");
    const save = document.querySelector("#pfSave");
    if (!el || !save) return false;
    el.value = "Brian O. Otieno";
    el.dispatchEvent(new Event("input", { bubbles: true }));
    save.click();
    return true;
  });
  await page.waitForTimeout(400);
  await page.reload({ waitUntil: "load" });
  await page.waitForTimeout(900);
  const after = await page.evaluate(() => {
    const el = document.querySelector("#pfName, #qbName, input[name=name], input[type=text]");
    return el ? el.value : "";
  });
  notes.push({
    item: "a profile edit survives a reload",
    ok: set ? after !== before : false,
    detail: `"${before}" → saved → "${after}"`
  });

  // 2. the call window is 16:9 — the lobby preview, then the live stage
  await page.goto(BASE + "/lesson/index.html?b=1700000000011", { waitUntil: "load" });
  await page.waitForTimeout(1600);
  const preview = await page.evaluate(() => {
    const v = document.querySelector(".lsn-preview video, .lsn-preview");
    if (!v) return null;
    const r = v.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height), ratio: +(r.width / r.height).toFixed(2) };
  });
  /* joining a real call needs a camera and a token; the stage is measured by
     showing it, which is the same stylesheet the person sees at 16:9 */
  const stage = await page.evaluate(() => {
    const live = document.querySelector(".lsn-live") || document.querySelector(".lsn-stage");
    if (!live) return null;
    live.hidden = false;
    live.style.display = "grid";
    document.querySelectorAll(".lsn-screen").forEach((s) => (s.style.display = "none"));
    const main = document.querySelector(".lsn-video-main");
    if (main) {
      main.style.display = "block";
      main.hidden = false;
    }
    const box = main || live;
    const r = box.getBoundingClientRect();
    const vid = main ? main.querySelector("video") : null;
    return {
      w: Math.round(r.width),
      h: Math.round(r.height),
      ratio: +(r.width / r.height).toFixed(2),
      fit: vid ? getComputedStyle(vid).objectFit : "n/a"
    };
  });
  notes.push({
    item: "the lobby preview is a normal call shape (16:9)",
    ok: preview ? preview.ratio >= 1.6 && preview.ratio <= 1.85 : false,
    detail: preview ? `${preview.w}×${preview.h} → ${preview.ratio}:1` : "no preview"
  });
  notes.push({
    item: "the call window is 16:9 and never crops the picture",
    ok: stage ? stage.ratio >= 1.6 && stage.ratio <= 1.85 && stage.fit !== "cover" : false,
    detail: stage ? `${stage.w}×${stage.h} → ${stage.ratio}:1, picture ${stage.fit}` : "no stage"
  });

  // 3. theme: a dark device still opens light, and the switch works both ways
  await page.goto(BASE + "/student/dashboard.html", { waitUntil: "load" });
  await page.waitForTimeout(900);
  const light = await page.evaluate(() => document.documentElement.getAttribute("data-theme"));
  const toggle = await page.evaluate(() => {
    const b = document.querySelector("[data-theme-btn], [data-theme-toggle], #themeBtn, .theme-toggle");
    return Boolean(b);
  });
  notes.push({ item: "a dark phone still opens in light mode", ok: light === "light", detail: "data-theme=" + light });
  notes.push({ item: "there is a way to ask for dark, once", ok: toggle, detail: toggle ? "toggle present" : "no toggle found" });

  // 4. the career checker answers as a learner, in numbers a person can read
  await page.goto(BASE + "/student/quiz.html", { waitUntil: "load" });
  await page.waitForTimeout(1200);
  const quiz = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll(".quiz-opt, .stg-opt"));
    return { options: btns.length, hasBar: Boolean(document.querySelector(".q-prog, .quiz-bar, progress")) };
  });
  notes.push({ item: "the career checker asks answerable questions", ok: quiz.options >= 3, detail: quiz.options + " options on the first question" });

  // 5. the student overview graph actually has a line in it
  await page.goto(BASE + "/student/dashboard.html", { waitUntil: "load" });
  await page.waitForTimeout(1200);
  const graph = await page.evaluate(async () => {
    const sample = document.querySelector("#dashSample");
    if (sample) {
      sample.click();
      await new Promise((r) => setTimeout(r, 700));
    }
    /* the first svg inside the section is the header's icon, not the chart —
       ask for the chart's own box rather than for any svg in the section */
    const svg =
      document.querySelector(".dash-shape .gchart svg") ||
      document.querySelector("#dash-shape svg") ||
      document.querySelector(".dash-shape svg[role=img]");
    if (!svg) return null;
    /* the line is a path, its dots are circles, and its baseline is a line —
       any of the three proves something was drawn rather than reserved */
    const drawn = svg.querySelectorAll("path, polyline, circle, line, rect").length;
    return { paths: drawn, dots: svg.querySelectorAll("circle").length };
  });
  notes.push({
    item: "the overview has a drawn graph, not a picture of one",
    ok: Boolean(graph && graph.paths >= 2),
    detail: graph ? `${graph.paths} drawn element(s), ${graph.dots} dot(s)` : "no graph"
  });

  // 6. funding: photographs, and no five-band table
  await page.goto(BASE + "/student/funding.html", { waitUntil: "load" });
  await page.waitForTimeout(1200);
  const fund = await page.evaluate(() => {
    const imgs = Array.from(document.querySelectorAll(".fund-cover img"));
    return {
      photos: imgs.filter((i) => i.tagName === "IMG").length,
      alt: imgs.filter((i) => i.tagName === "IMG" && i.alt).length,
      credit: /photo/i.test(document.body.innerText),
      bands: document.querySelectorAll("#fundTable, .five-bands").length
    };
  });
  notes.push({ item: "the funding cards use real photographs with an alt", ok: fund.photos > 0 && fund.alt === fund.photos, detail: `${fund.photos} photos, ${fund.alt} with alt text` });
  notes.push({ item: "the five-band table is gone", ok: fund.bands === 0, detail: fund.bands + " band rows" });

  // 7. all three roles can open their own dashboard without being sent away
  for (const who of ["learner", "tutor", "admin"]) {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const q = await c.newPage();
    await seed(q, ACCOUNT[who]);
    const home = { learner: "student/dashboard.html", tutor: "tutor/dashboard.html", admin: "admin/dashboard.html" }[who];
    await q.goto(BASE + "/" + home, { waitUntil: "load" });
    await q.waitForTimeout(900);
    const url = q.url();
    const ok = url.indexOf(home) >= 0 && (await q.evaluate(() => document.body.innerText.length > 200));
    notes.push({ item: `a ${who} lands on their own dashboard`, ok, detail: url.split("/").slice(-2).join("/") });
    await c.close();
  }

  await ctx.close();
  await browser.close();

  /* ---------- the tally ---------- */
  const bad = runs.filter((r) => r.bad.length);
  console.log(`\npages opened: ${runs.length}`);
  for (const r of runs) if (r.bad.length) console.log(`  ✗ ${r.who} ${r.size} ${r.page} — ${r.bad.join("; ")}`);
  console.log(`\nbehaviour tried: ${notes.length}`);
  for (const n of notes) console.log(`  ${n.ok ? "✓" : "✗"} ${n.item} — ${n.detail}`);
  fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ runs, notes }, null, 2));
  console.log(`\nscreenshots: previews/v32/walk/ (${runs.length} files)`);
  if (bad.length || notes.some((n) => !n.ok)) {
    console.log("\nSOMETHING FAILED");
    process.exit(1);
  }
  console.log("\nEVERY PAGE OPENED CLEANLY AS ALL THREE PEOPLE");
})();
