const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  p.on("console", (m) => { if (m.type() === "error") console.log("CONSOLE", m.text()); });
  const TUT = { id: "22222222-2222-4222-8222-222222222222", role: "tutor", name: "Terry Kimani", email: "terry@pathfinder.test" };
  await p.addInitScript((sess) => {
    localStorage.setItem("pf-session-v1", JSON.stringify(sess));
    localStorage.setItem("pf-state-v1", JSON.stringify({ tutorApp: "approved", tutorSlots: {} }));
    localStorage.setItem("pf-accounts-v1", JSON.stringify([{ ...sess, demo: false, salt: "x", hash: "y" }]));
  }, TUT);
  await p.goto("http://localhost:8080/tutor/schedule.html");
  await p.waitForTimeout(1200);
  const cells = await p.$$("[data-cell]");
  console.log("cells", cells.length, "title", await p.textContent("#tsTitle").catch(() => "?"));
  if (!cells.length) { await b.close(); return; }
  const k = await cells[7].getAttribute("data-cell");
  console.log("target", k, await cells[7].getAttribute("class"));
  await cells[7].click();
  await p.waitForTimeout(700);
  console.log("after", await p.evaluate((kk) => {
    const el = document.querySelector(`[data-cell="${kk}"]`);
    return { cls: el && el.className, slots: JSON.parse(localStorage.getItem("pf-state-v1")).tutorSlots };
  }, k));
  await b.close();
})();
