const { chromium } = require("playwright");
const W = Number(process.env.W) || 1546, H = Number(process.env.H) || 643;
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: W, height: H } });
  await p.addInitScript(() => {
    if (sessionStorage.getItem("s")) return;
    sessionStorage.setItem("s", "1");
    localStorage.setItem("pf-session-v1", JSON.stringify({ id: "demo-stu", name: "Wanjiku", role: "student", county: "Nakuru", demo: true }));
    localStorage.setItem("pf-state-v1", JSON.stringify({
      bookings: [{ id: 7, tutorId: "t1", subject: "Chemistry", slot: "Sat 9–11", status: "Confirmed", ts: Date.now(), learner: "Wanjiku", mine: true }],
      onboarding: { "demo-stu": { done: true, completed: true, signed: { name: "W", ts: 1, version: 1 }, docsRead: ["a"] } }
    }));
  });
  await p.goto("http://localhost:8080/lesson/index.html?b=7");
  await p.waitForTimeout(1500);
  const join = await p.$("#joinBtn"); if (join) { await join.click(); await p.waitForTimeout(1200); }
  const out = await p.evaluate(() => {
    const g = (s) => { const el = document.querySelector(s); if (!el) return null; const r = el.getBoundingClientRect(); return { y: Math.round(r.y), h: Math.round(r.height), bottom: Math.round(r.bottom) }; };
    const cs = getComputedStyle(document.querySelector(".lsn-live"));
    return {
      vh: window.innerHeight,
      body: g("body"),
      live: g(".lsn-live"),
      liveHeight: cs.height,
      liveRows: cs.gridTemplateRows,
      stage: g("#liveStage"),
      dock: g(".lsn-dock"),
      notice: g(".lsn-notice"),
      roomWrap: g(".lsn-room"),
      children: [...document.querySelector(".lsn-live").children].map((n) => ({ cls: n.className, ...g("." + (n.className || "").split(" ")[0]) }))
    };
  });
  console.log(JSON.stringify(out, null, 1));
  await p.screenshot({ path: "previews/room-short.png" });
  await b.close();
})();
