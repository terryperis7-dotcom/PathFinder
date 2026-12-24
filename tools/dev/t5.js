const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  const TUT = { id: "22222222-2222-4222-8222-222222222222", role: "tutor", name: "Terry Kimani", email: "terry@pathfinder.test" };
  await p.addInitScript((sess) => {
    localStorage.setItem("pf-session-v1", JSON.stringify(sess));
    localStorage.setItem("pf-state-v1", JSON.stringify({ tutorApp: "approved", tutorSlots: {} }));
    localStorage.setItem("pf-accounts-v1", JSON.stringify([{ ...sess, demo: false, salt: "x", hash: "y" }]));
  }, TUT);
  await p.goto("http://localhost:8080/tutor/schedule.html");
  await p.waitForTimeout(1000);
  const k = "Mon|10 AM–12";
  await p.click(`[data-cell="${k}"]`);
  await p.waitForTimeout(500);
  console.log("on :", await p.getAttribute(`[data-cell="${k}"]`, "class"), await p.textContent(`[data-cell="${k}"]`));
  await p.reload();
  await p.waitForTimeout(1000);
  console.log("reload:", await p.getAttribute(`[data-cell="${k}"]`, "class"));
  await p.click(`[data-cell="${k}"]`);
  await p.waitForTimeout(400);
  console.log("off:", await p.getAttribute(`[data-cell="${k}"]`, "class"));
  // does the learner side see it? learner tutors page uses t.grid only, so check checkout slots
  console.log("learner-visible api:", await p.evaluate(() => {
    const t = (typeof PF_TUTORS !== "undefined" ? PF_TUTORS : []).find((x) => x.id.indexOf("tx-") === 0);
    return { gridOnTutor: !!t, openFromState: (window.S && window.S.tutorSlots) || null };
  }));
  await b.close();
})();
