const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1440, height: 1100 } });
  p.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  const AD = { id: "99999999-9999-4999-8999-999999999999", role: "admin", name: "Terry P.", email: "terry@pathfinder.test" };
  await p.addInitScript((sess) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("pf-session-v1", JSON.stringify(sess));
    localStorage.setItem("pf-accounts-v1", JSON.stringify([{ ...sess, demo: false, salt: "x", hash: "y" }]));
    localStorage.setItem("pf-state-v1", JSON.stringify({
      bookings: [{ id: 101, tutorId: "t1", learner: "Wanjiku Muthoni", subject: "Chemistry", slot: "Sat 9:00–11:00 AM", status: "Requested", ts: Date.now() - 864e5, fee: 900, mine: false }],
      reports: [{ id: 201, tutor: "Bramwel Kiptoo", reason: "Shared a phone number in chat", status: "open", ts: Date.now() - 36e5 }]
    }));
  }, AD);
  await p.goto("http://localhost:8080/admin/dashboard.html");
  await p.waitForTimeout(1500);
  await p.screenshot({ path: "previews/v33-admin.png", fullPage: true });
  await b.close();
})();
