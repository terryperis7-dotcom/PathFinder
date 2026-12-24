const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 950 } });
  const errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  const TUT = { id: "22222222-2222-4222-8222-222222222222", role: "tutor", name: "Terry Kimani", email: "terry@pathfinder.test" };
  await p.addInitScript((sess) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("pf-session-v1", JSON.stringify(sess));
    localStorage.setItem("pf-accounts-v1", JSON.stringify([{ ...sess, demo: false, salt: "x", hash: "y" }]));
    localStorage.setItem("pf-state-v1", JSON.stringify({
      tutorApp: "approved",
      bookings: [{ id: 501, tutorId: "tx-22222222-2222-4222-8222-222222222222", learner: "Achieng A.", subject: "Mathematics", slot: "Sat 9:00–11:00 AM", status: "Confirmed", ts: Date.now() }]
    }));
  }, TUT);
  await p.goto("http://localhost:8080/tutor/sessions.html");
  await p.waitForTimeout(1000);
  const feeBtns = await p.$$("[data-feefor]");
  console.log("fee buttons:", feeBtns.length);
  if (feeBtns.length) {
    await feeBtns[0].click();
    await p.waitForTimeout(400);
    console.log("sheet open:", await p.isVisible("#sessFee"), "preview:", (await p.textContent("#feePreview")).replace(/\s+/g, " ").slice(0, 90));
    await p.fill("#sessFee", "1200");
    await p.waitForTimeout(150);
    console.log("preview after:", (await p.textContent("#feePreview")).replace(/\s+/g, " ").slice(0, 90));
    await p.click("#feeSave");
    await p.waitForTimeout(500);
    console.log("stored fee:", await p.evaluate(() => JSON.parse(localStorage.getItem("pf-state-v1")).bookings[0].sessionFee));
  }
  console.log("errors:", errs);
  await b.close();
})();
