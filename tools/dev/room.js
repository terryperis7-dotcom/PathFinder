const { chromium } = require("playwright");
const VIEW = process.env.VIEW || "gallery";
const PANEL = process.env.PANEL !== "0";
(async () => {
  const b = await chromium.launch();
  const W = Number(process.env.W) || 1568;
  const H = Number(process.env.H) || 900;
  const p = await b.newPage({ viewport: { width: W, height: H } });
  p.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  const STU = { id: "demo-stu", name: "Wanjiku Muthoni", role: "student", county: "Nakuru", demo: true };
  await p.addInitScript((arg) => {
    const sess = arg.sess;
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("pf-session-v1", JSON.stringify(sess));
    if (arg.dark) localStorage.setItem("pf-theme-v1", "dark");
    localStorage.setItem("pf-state-v1", JSON.stringify({
      onboarding: { "demo-stu": { done: true, completed: true, signed: { name: "Wanjiku Muthoni", ts: Date.now(), version: 1 }, docsRead: ["a","b","c"], dob: "2009-04-02" } },
      bookings: [{ id: 7, tutorId: "t1", subject: "Chemistry", slot: "Sat 9–11", mode: "Online", note: "Organic reaction schemes", status: "Confirmed", ts: Date.now() - 2e6, learner: "Wanjiku Muthoni", mine: true }]
    }));
  }, { sess: STU, dark: !!process.env.DARK });
  await p.goto("http://localhost:8080/lesson/index.html?b=7");
  await p.waitForTimeout(1800);
  // enter the room if there's a join button
  const hasJoin = await p.evaluate(() => {
    const b = document.querySelector("#joinBtn");
    if (!b) return false;
    if (!b.getBoundingClientRect().height) return false;
    b.click();
    return true;
  });
  if (hasJoin) await p.waitForTimeout(1500);
  const hasView = await p.evaluate((v) => {
    const b = document.querySelector(`#viewSwitch [data-view="${v}"]`);
    if (!b) return false;
    b.click();
    return true;
  }, VIEW);
  if (hasView) await p.waitForTimeout(700);
  if (!PANEL) {
    const x = await p.$("#panelClose");
    if (x) { await x.click(); await p.waitForTimeout(400); }
  }
  const boxes = await p.evaluate(() => {
    const g = (s) => { const el = document.querySelector(s); if (!el) return null; const r = el.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; };
    return {
      live: g("#liveRoom") || g(".lsn-live"),
      stage: g("#liveStage"),
      canvas: g("#liveCanvas"),
      video: g("#mainVideoBox"),
      boardWrap: g(".lsn-board-wrap"),
      board: g("#boardWrap"),
      canvasEl: g("#boardCanvas"),
      rail: g(".lsn-rail"),
      panel: g("#lessonPanel"),
      dock: g(".lsn-dock"),
      view: (document.querySelector(".lsn-live") || {}).getAttribute ? document.querySelector(".lsn-live").getAttribute("data-view") : null,
      cls: (document.querySelector(".lsn-live") || {}).className || null
    };
  });
  console.log(VIEW, PANEL ? "panel" : "nopanel", JSON.stringify(boxes, null, 1));
  await p.screenshot({ path: `previews/room-${VIEW}-${PANEL ? "p" : "n"}.png` });
  await b.close();
})();
