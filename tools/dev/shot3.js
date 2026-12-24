const { chromium } = require("playwright");
const target = process.argv[2], out = process.argv[3], scrollTo = process.argv[4];
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 950 } });
  p.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  const STU = { id: "11111111-1111-4111-8111-111111111111", role: "student", name: "Achieng Otieno", email: "achieng@pathfinder.test" };
  await p.addInitScript((sess) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("pf-session-v1", JSON.stringify(sess));
    localStorage.setItem("pf-accounts-v1", JSON.stringify([{ ...sess, demo: false, salt: "x", hash: "y" }]));
    localStorage.setItem("pf-state-v1", JSON.stringify({
      grades: { English: "B+", Kiswahili: "A-", Mathematics: "C+", Biology: "B", Chemistry: "C", Physics: "D+", "Business Studies:": "B-" },
      assessments: [{ subj: "Mathematics", score: 58, date: "2026-09-12" }, { subj: "Chemistry", score: 62, date: "2026-10-02" }]
    }));
  }, STU);
  await p.goto("http://localhost:8080/" + target);
  await p.waitForTimeout(1500);
  if (scrollTo) { await p.evaluate((s) => document.querySelector(s)?.scrollIntoView({ block: "start" }), scrollTo); await p.waitForTimeout(400); }
  await p.screenshot({ path: out, fullPage: !scrollTo });
  await b.close();
})();
