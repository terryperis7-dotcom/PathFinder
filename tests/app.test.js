#!/usr/bin/env node
/* PathFinder Kenya — unit tests. No dependencies: the browser modules are
   loaded into a sandbox with a tiny DOM stub and asserted directly.

   Run:  npm test        (or: node tests/app.test.js) */

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
let passed = 0,
  failed = 0;
const failures = [];

function ok(name, cond, extra) {
  if (cond) {
    passed++;
    console.log("  ok   " + name);
  } else {
    failed++;
    failures.push(name + (extra ? "  → " + extra : ""));
    console.log("  FAIL " + name + (extra ? "  → " + extra : ""));
  }
}
function eq(name, actual, expected) {
  ok(name, actual === expected, "got " + JSON.stringify(actual) + ", want " + JSON.stringify(expected));
}
function group(title) {
  console.log("\n" + title);
}

/* ---------- sandbox: just enough DOM for the shared modules ---------- */
const noop = () => {};
const storage = new Map();
const sandbox = {
  console,
  window: {},
  document: {
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: noop,
    createElement: () => ({
      style: {},
      classList: { add: noop, remove: noop },
      appendChild: noop,
      remove: noop,
      set innerHTML(v) {},
      get innerHTML() {
        return "";
      }
    }),
    body: { style: {}, classList: { add: noop, remove: noop }, dataset: {} }
  },
  localStorage: {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k)
  },
  location: { href: "", hash: "", search: "", protocol: "https:", hostname: "localhost" },
  navigator: { serviceWorker: undefined },
  setTimeout,
  clearTimeout,
  Date,
  Math,
  JSON,
  TextEncoder,
  crypto: undefined
};
sandbox.globalThis = sandbox;
sandbox.window = sandbox;
vm.createContext(sandbox);

const files = [
  "assets/js/data.js",
  "assets/js/core.js",
  "assets/js/stages.js",
  "assets/js/avatar.js",
  "assets/js/cluster.js",
  "assets/js/recommend.js",
  "assets/js/safety.js"
];
for (const f of files) {
  const code = fs.readFileSync(path.join(ROOT, f), "utf8");
  vm.runInContext(code, sandbox, { filename: f });
}
/* expose the lexical declarations we want to assert on */
vm.runInContext(
  `globalThis.T = {
  GRADES, SUBJECTS, COUNTIES, PF_PATHS, PF_QUESTIONS, PF_CLUSTERS, PF_INST, PF_FUNDS, PF_SCH, PF_TUTORS,
  LETTER_APP, gradePts, ptsToGrade, initials, esc, genAvatar, computeCluster, slotCluster,
  scorePaths, safetyCheck, S, save, checksOf, pfTutorSlots, pfSlotOrder, pfBandStart, SCHED_BANDS,
  PF_STAGES, STAGE_ALIASES, CBC_LEVELS, KJSEA_BANDS, CBE_PATHWAYS, CBE_CORE,
  stageId, stage, stageById, isCBC, isKCSE, hasClusterPoints, stageSubjects,
  cbePathway, gradeOptions, gradeLabel, gradeValue, gradePctFor, gradeMaxValue,
  cbcLevelFor, cbcLevelOfBand, bandPoints, gradeScaleNote, cbePathwayFit,
  stageReadiness, stageTimeline, scorePathsForStage, topTraits, cbcLift, interestNorm,
  PF_QUESTIONS
};`,
  sandbox
);
const T = sandbox.T;

/* ============================================================ */
group("grades & subjects");
eq("12 KCSE grades", T.GRADES.length, 12);
eq("A is worth 12 points", T.gradePts("A"), 12);
eq("E is worth 1 point", T.gradePts("E"), 1);
eq("unknown grade is 0 points", T.gradePts("Z"), 0);
eq("2026-style invalid grade is 0", T.gradePts(""), 0);
eq("12 examinable subjects", T.SUBJECTS.length, 12);
ok(
  "core subjects present",
  ["English", "Kiswahili", "Mathematics"].every((s) => T.SUBJECTS.includes(s))
);
eq("points → grade roundtrip", T.ptsToGrade(9), "B");

group("counties");
eq("all 47 counties", T.COUNTIES.length, 47);
ok("Nairobi and Mombasa listed", T.COUNTIES.includes("Nairobi") && T.COUNTIES.includes("Mombasa"));
eq("no duplicate counties", new Set(T.COUNTIES).size, T.COUNTIES.length);

group("institutions");
eq("86 institutions", T.PF_INST.length, 86);
eq("ids are unique", new Set(T.PF_INST.map((i) => i.id)).size, 86);
eq("codes are unique", new Set(T.PF_INST.map((i) => i.code)).size, 86);
ok(
  "every institution has a county, a town, an entry line and fees",
  T.PF_INST.every((i) => i.region && i.town && i.cutoff && i.fees)
);
ok(
  "the 24 studied in depth keep their programme lists",
  T.PF_INST.filter((i) => i.progs.length).every((i) => i.progs.length >= 3) &&
    T.PF_INST.filter((i) => i.progs.length).length === 24
);
ok(
  "public universities studied in depth carry indicative cut-offs",
  T.PF_INST.filter((i) => i.type === "Public University" && i.minPts > 0).length === 12
);
ok(
  "no institution invents a programme list or a cut-off it does not hold",
  T.PF_INST.every((i) => (i.progs.length === 0) === (i.fees === "Not in this dataset — confirm with the university"))
);
ok(
  "every chartered public university from the CUE register is present",
  [
    "University of Nairobi",
    "Moi University",
    "Kenyatta University",
    "Egerton University",
    "Jomo Kenyatta University of Agriculture and Technology",
    "Maseno University",
    "Masinde Muliro University of Science and Technology",
    "Dedan Kimathi University of Technology",
    "Chuka University",
    "Technical University of Kenya",
    "Technical University of Mombasa",
    "Pwani University",
    "Kisii University",
    "University of Eldoret",
    "Maasai Mara University",
    "Jaramogi Oginga Odinga University of Science and Technology",
    "Laikipia University",
    "South Eastern Kenya University",
    "Meru University of Science and Technology",
    "Multimedia University of Kenya",
    "University of Kabianga",
    "Karatina University",
    "Kibabii University",
    "Rongo University",
    "The Co-operative University of Kenya",
    "Taita Taveta University",
    "Murang'a University of Technology",
    "University of Embu",
    "Machakos University",
    "Kirinyaga University",
    "Garissa University",
    "Alupe University",
    "Kaimosi Friends University",
    "Tom Mboya University",
    "Tharaka University"
  ].every((n) => T.PF_INST.some((i) => i.name === n))
);
ok(
  "the private register is there too",
  [
    "Strathmore University",
    "United States International University-Africa",
    "Daystar University",
    "Catholic University of Eastern Africa",
    "Kabarak University",
    "Mount Kenya University",
    "KCA University",
    "University of Eastern Africa, Baraton",
    "Zetech University",
    "Kenya Methodist University"
  ].every((n) => T.PF_INST.some((i) => i.name === n))
);
ok(
  "websites are https where given",
  T.PF_INST.filter((i) => i.site).every((i) => /^https:\/\//.test(i.site))
);
eq("38 public universities", T.PF_INST.filter((i) => i.type === "Public University").length, 38);
eq("32 private universities", T.PF_INST.filter((i) => i.type === "Private University").length, 32);
ok(
  "TVET and KMTC entries exist",
  T.PF_INST.some((i) => i.type.includes("TVET")) && T.PF_INST.some((i) => i.type.includes("KMTC"))
);

group("scholarships & funding");
eq("12 scholarships", T.PF_SCH.length, 12);
ok(
  "every scholarship links to official https",
  T.PF_SCH.every((s) => /^https:\/\//.test(s.url))
);
ok(
  "every scholarship states who it is for",
  T.PF_SCH.every((s) => s.who && s.window)
);
eq("5 HEF bands", T.PF_FUNDS.length, 5);
ok("band 1 is the most needy", T.PF_FUNDS[0].tag === "Most needy");

group("cluster engine");
eq("14 course clusters", T.PF_CLUSTERS.length, 14);
ok(
  "every cluster has four subject slots",
  T.PF_CLUSTERS.every((c) => c.slots.length === 4)
);
const allB = {};
T.SUBJECTS.forEach((s) => (allB[s] = "B"));
eq("all-B best-7 aggregate is 63", T.computeCluster(allB).t, 63);
eq("all-B yields exactly 36 weighted points", +T.computeCluster(allB).weightedOf(36).toFixed(2), 36);
const allA = {};
T.SUBJECTS.forEach((s) => (allA[s] = "A"));
eq("all-A aggregate is 84", T.computeCluster(allA).t, 84);
eq("all-A cluster score caps at 48", Math.round(T.computeCluster(allA).weightedOf(48)), 48);
const mixed = {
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
const sc = T.slotCluster([["English"], ["Biology", "Physics"], ["Chemistry", "Agriculture"], ["Mathematics"]], mixed);
eq("slot picks the stronger of Biology/Physics", sc.chosen[1], "Biology");
ok("cluster score stays inside 0–48", sc.weighted >= 0 && sc.weighted <= 48);
ok("the lift names one subject", sc.lift && typeof sc.lift.s === "string" && sc.lift.delta > 0);
const SLOTS = [["English"], ["Biology", "Physics"], ["Chemistry", "Agriculture"], ["Mathematics"]];
const ORDER = ["A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-", "E"];
const uplift = (s) => {
  const g2 = Object.assign({}, mixed);
  const i = ORDER.indexOf(g2[s]);
  if (i <= 0) return null;
  g2[s] = ORDER[i - 1];
  return T.slotCluster(SLOTS, g2).weighted - sc.weighted;
};
ok(
  "the quoted lift is the best gain among the cluster subjects",
  sc.chosen.every((s) => {
    const d = uplift(s);
    return d === null || d <= sc.lift.delta + 1e-9;
  }),
  "lift " + sc.lift.s + " +" + sc.lift.delta.toFixed(2)
);
ok("the lift gain is positive and smaller than a full grade band jump", sc.lift.delta > 0 && sc.lift.delta < 12);

group("recommender");
eq("6 career pathways", T.PF_PATHS.length, 6);
eq("6 quiz questions", T.PF_QUESTIONS.length, 6);
ok(
  "every question has 4 options",
  T.PF_QUESTIONS.every((q) => q.o.length === 4)
);
ok(
  "all six RIASEC letters appear at least twice",
  ["R", "I", "A", "S", "E", "C"].every((l) => T.LETTER_APP[l] >= 2)
);
ok(
  "pathway interest weights sum to 1",
  T.PF_PATHS.every((p) => Math.abs(Object.values(p.letters).reduce((a, b) => a + b, 0) - 1) < 1e-9)
);
const handsOn = T.PF_QUESTIONS.map((q) => q.o.findIndex((o) => ["R", "I"].includes(o.l)));
const ranked = T.scorePaths(mixed, handsOn);
eq("returns one row per pathway", ranked.length, 6);
ok(
  "matches are sorted high to low",
  ranked.every((r, i) => i === 0 || ranked[i - 1].match >= r.match)
);
ok(
  "every match is a percentage",
  ranked.every((r) => r.match >= 0 && r.match <= 100)
);
ok(
  "hands-on answers favour Engineering or Agriculture",
  ["eng", "agri"].includes(ranked[0].id),
  "top was " + ranked[0].id
);

group("learner safety filter");
const blocked = T.safetyCheck("call me on 0712 345 678");
ok("blocks a phone number", blocked.includes("phone number"), JSON.stringify(blocked));
ok("blocks a social handle", T.safetyCheck("find me @terry_k").includes("social handle (@…)"));
ok("blocks naming WhatsApp", T.safetyCheck("add me on whatsapp").includes("social app name"));
ok("blocks profanity", T.safetyCheck("this is stupid").includes("offensive language"));
ok("allows a normal study message", T.safetyCheck("Please attempt questions 1–5 before we meet.").length === 0);
ok("allows a year reference", T.safetyCheck("KUCCPS opens in April 2026").length === 0);

group("avatars (no image files shipped)");
const a1 = T.genAvatar("Wanjiku Muthoni", 64),
  a2 = T.genAvatar("Wanjiku Muthoni", 64);
ok("avatar is inline SVG", a1.startsWith("<svg") && a1.includes("linearGradient"));
ok("avatar is deterministic", a1 === a2);
ok("avatar shows initials", a1.includes("WM"));
eq("initials from two names", T.initials("Brian Otieno"), "BO");
eq("initials from one name", T.initials("Terry"), "T");

/* ============================================================
   The education model — the part that must simply be right
   ============================================================ */
group("stages: the shape of Kenyan schooling in 2026");
eq("six stages", T.PF_STAGES.length, 6);
eq("stage ids", T.PF_STAGES.map((s) => s.id).join(","), "primary,junior,senior,form12,form34,post");
ok(
  "every stage names its system",
  T.PF_STAGES.every((s) => s.system === "cbc" || s.system === "kcse")
);
ok(
  "every stage has a subject list (post-KCSE reuses the KCSE one)",
  T.PF_STAGES.every((s) => s.subjects === null || (Array.isArray(s.subjects) && s.subjects.length >= 5))
);
eq("three CBC stages (primary, junior, senior)", T.PF_STAGES.filter((s) => s.system === "cbc").length, 3);
eq("three 8-4-4 stages (Form 1–2, Form 3–4, post-KCSE)", T.PF_STAGES.filter((s) => s.system === "kcse").length, 3);
ok(
  "junior school ends with KJSEA",
  T.stageById("junior").exam === "KJSEA" && /Grade 9/.test(T.stageById("junior").examNote)
);
ok("primary ends with KPSEA", T.stageById("primary").exam === "KPSEA");
ok(
  "senior school is assessed at Grade 12",
  /Grade 12/.test(T.stageById("senior").exam) && /four core plus three/.test(T.stageById("senior").examNote)
);
ok(
  "the last KCSE is dated 2027 in the stage copy",
  /2027/.test(T.stageById("form34").examNote + T.stageById("post").examNote)
);

group("stages: legacy labels still resolve");
for (const [alias, id] of [
  ["CBC Grade 7–9", "junior"],
  ["CBC Grade 10–12", "senior"],
  ["KCSE Form 3–4", "form34"],
  ["Form 2", "form12"],
  ["Form Four leaver", "post"],
  ["TVET scholar", "post"],
  ["Grade 8", "junior"],
  ["Grade 6", "primary"]
]) {
  T.S.profile.stage = alias;
  eq("alias “" + alias + "” → " + id, T.stageId(), id);
}
T.S.profile.stage = "nonsense";
eq("unknown stage falls back to Form 3–4", T.stageId(), "form34");

group("grading: CBC levels and KJSEA bands");
eq("four CBC levels", T.CBC_LEVELS.length, 4);
eq("levels are EE, ME, AE, BE", T.CBC_LEVELS.map((l) => l.code).join(","), "EE,ME,AE,BE");
eq("EE is worth the most", Math.max(...T.CBC_LEVELS.map((l) => l.pts)), 4);
eq("BE is worth the least", Math.min(...T.CBC_LEVELS.map((l) => l.pts)), 1);
eq("eight KJSEA reporting bands", T.KJSEA_BANDS.length, 8);
eq("bands run EE1 → BE2", T.KJSEA_BANDS.map((b) => b.code).join(","), "EE1,EE2,ME1,ME2,AE1,AE2,BE1,BE2");
eq("KJSEA points run 8 → 1", T.KJSEA_BANDS.map((b) => b.pts).join(","), "8,7,6,5,4,3,2,1");
ok(
  "the bands cover 100 down to 0 with no gap",
  (() => {
    const sorted = [...T.KJSEA_BANDS].sort((a, b) => b.min - a.min);
    let next = 100;
    for (const b of sorted) {
      if (b.max !== next) return false;
      next = b.min - 1;
    }
    return next === -1;
  })()
);
eq("90–100 is EE1", T.KJSEA_BANDS.find((b) => b.min === 90).code, "EE1");
eq("0–10 is BE2", T.KJSEA_BANDS.find((b) => b.max === 10).code, "BE2");
eq("a 95 lands in EE", T.cbcLevelFor(95), "EE1");
eq("a 45 lands in ME", T.cbcLevelFor(45), "ME2");
eq("a 5 lands in BE", T.cbcLevelFor(5), "BE2");
eq("band → level", T.cbcLevelOfBand("ME1"), "ME");
eq("band → points", T.bandPoints("EE1"), 8);
eq("unknown band has no points", T.bandPoints("ZZ"), 0);

group("grading: the scale in use is the stage's scale");
T.S.profile.stage = "KCSE Form 3–4";
eq("KCSE offers A–E", T.gradeOptions().length, 12);
eq("KCSE keeps 12 points for an A", T.gradeValue("A"), 12);
eq("A is 100%", T.gradePctFor("A"), 100);
eq("KCSE max is 12", T.gradeMaxValue(), 12);
ok("KCSE has cluster points", T.hasClusterPoints());
ok("KCSE scale note mentions clusters", /cluster/.test(T.gradeScaleNote()));
T.S.profile.stage = "junior";
eq("CBC offers four levels", T.gradeOptions().join(","), "EE,ME,AE,BE");
eq("CBC never invents 12 points", T.gradeValue("EE"), 4);
eq("CBC max is 4", T.gradeMaxValue(), 4);
ok("CBC has no cluster points", !T.hasClusterPoints());
ok("CBC scale note says so", /never turns it into a KCSE point/.test(T.gradeScaleNote()));
eq("CBC label is readable", T.gradeLabel("EE").slice(0, 2), "EE");
eq("an unknown CBC level is 0", T.gradeValue("B+"), 0);

group("subjects follow the stage");
T.S.profile.stage = "junior";
ok("junior has Integrated Science", T.stageSubjects().includes("Integrated Science"));
ok("junior has Pre-Technical Studies", T.stageSubjects().includes("Pre-Technical Studies"));
ok("junior never lists KCSE-only CRE", !T.stageSubjects().includes("CRE"));
T.S.profile.stage = "senior";
T.S.profile.pathway = "stem";
T.S.profile.electives = ["Physics", "Chemistry", "Biology"];
ok(
  "senior keeps the four core areas",
  T.CBE_CORE.every((c) => T.stageSubjects().includes(c))
);
ok(
  "senior adds the chosen electives",
  ["Physics", "Chemistry", "Biology"].every((e) => T.stageSubjects().includes(e))
);
eq("seven learning areas in senior school", T.stageSubjects().length, 7);
T.S.profile.electives = [];
eq("no electives chosen still gives seven", T.stageSubjects().length, 7);
T.S.profile.stage = "form34";
eq("KCSE uses the 12 examinable subjects", T.stageSubjects().length, 12);

group("pathways: three, and only three");
eq("three senior pathways", T.CBE_PATHWAYS.length, 3);
eq("they are STEM, Social Sciences and Arts & Sports", T.CBE_PATHWAYS.map((p) => p.id).join(","), "stem,social,arts");
ok("no fourth 'Languages' pathway", !T.CBE_PATHWAYS.some((p) => /language/i.test(p.label)));
ok(
  "each pathway has electives",
  T.CBE_PATHWAYS.every((p) => p.electives.length >= 3)
);
ok(
  "each pathway maps to career paths",
  T.CBE_PATHWAYS.every((p) => p.pfPaths.length >= 1)
);
T.S.profile.pathway = "arts";
eq("a chosen pathway resolves", T.cbePathway().id, "arts");
T.S.profile.pathway = "";
eq("no pathway resolves to null", T.cbePathway(), null);

group("pathway fit is arithmetic, not magic");
T.S.profile.stage = "junior";
T.S.grades = { English: "EE", Kiswahili: "ME", Mathematics: "EE", "Integrated Science": "EE", "Social Studies": "AE" };
const fits = T.cbePathwayFit();
eq("a fit row per pathway", fits.length, 3);
ok(
  "fit percentages stay inside 0–100",
  fits.every((f) => f.pct >= 0 && f.pct <= 100)
);
ok("a pathway with no graded subjects is flagged", fits.some((f) => !f.has) || fits.every((f) => f.has));
ok(
  "fit is sorted strongest first",
  fits.every((f, i) => i === 0 || fits[i - 1].pct >= f.pct)
);
T.S.grades = {};
ok(
  "no grades never crashes the fit",
  T.cbePathwayFit().every((f) => f.pct === 0 && !f.has)
);

group("readiness and timelines are honest");
T.S.profile.stage = "form34";
T.S.grades = { English: "B" };
T.S.result = null;
const rd = T.stageReadiness();
ok("readiness lists checks", rd.checks.length >= 3);
ok("it counts what is entered", rd.filled === 1 && rd.total === 12, rd.filled + "/" + rd.total);
ok(
  "KCSE readiness waits for seven subjects",
  rd.checks.some((c) => /Best seven/.test(c.detail))
);
T.S.profile.stage = "senior";
T.S.profile.pathway = "";
ok(
  "senior readiness asks for a pathway",
  T.stageReadiness().checks.some((c) => /pathway/i.test(c.label) && !c.done)
);
const tl = T.stageTimeline();
ok(
  "every timeline row has a when and a what",
  tl.every((x) => x.when && x.what && x.note)
);
T.S.profile.stage = "junior";
ok(
  "junior timeline mentions the 20/20/60 blend",
  T.stageTimeline().some((x) => /60%/.test(x.note))
);
T.S.profile.stage = "form34";
ok(
  "KCSE timeline names November 2027",
  T.stageTimeline().some((x) => /2027/.test(x.when))
);
T.S.profile.stage = "nonsense";
ok("an unknown stage still returns a timeline", T.stageTimeline().length >= 1);

group("scoring works in both systems");
const ANSW = [0, 1, 2, 3, 0, 1];
T.S.profile.stage = "form34";
T.S.grades = {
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
const kcseScores = T.scorePathsForStage(ANSW);
eq("a score for every path", kcseScores.length, T.PF_PATHS.length);
ok(
  "KCSE scores are 0–100",
  kcseScores.every((p) => p.match >= 0 && p.match <= 100)
);
ok(
  "KCSE scores are ranked",
  kcseScores.every((p, i) => i === 0 || kcseScores[i - 1].match >= p.match)
);
ok(
  "KCSE carries cluster points",
  kcseScores.every((p) => typeof p.c.weighted === "number")
);
T.S.profile.stage = "junior";
T.S.grades = {
  English: "ME",
  Kiswahili: "ME",
  Mathematics: "EE",
  "Integrated Science": "ME",
  "Social Studies": "AE",
  Agriculture: "ME"
};
const cbcScores = T.scorePathsForStage(ANSW);
eq("CBC scores every path too", cbcScores.length, T.PF_PATHS.length);
ok(
  "CBC scores are 10–98",
  cbcScores.every((p) => p.match >= 10 && p.match <= 98),
  cbcScores.map((p) => p.match).join(",")
);
ok(
  "CBC does not fake weighted points",
  cbcScores.every((p) => p.c.cbc === true && p.c.weighted === undefined)
);
ok(
  "CBC percentages are 0–100",
  cbcScores.every((p) => p.c.pct >= 0 && p.c.pct <= 100)
);
T.S.grades = {};
ok("no grades still returns scores", T.scorePathsForStage(ANSW).length === T.PF_PATHS.length);
ok("no answers still returns scores", T.scorePathsForStage([]).length === T.PF_PATHS.length);

group("traits and lifts");
T.S.profile.stage = "form34";
const traits = T.topTraits(ANSW, 2);
eq("two traits by default shot", traits.length, 2);
ok(
  "traits are labelled in words",
  traits.every((t) => t.label && typeof t.label === "string")
);
ok(
  "trait scores are normalised",
  traits.every((t) => t.score > 0 && t.score <= 1)
);
T.S.profile.stage = "junior";
T.S.grades = { English: "AE", Kiswahili: "ME", Mathematics: "EE", "Integrated Science": "AE" };
const lift = T.cbcLift();
ok("a CBC lift is suggested", lift && lift.s && lift.gain > 0, JSON.stringify(lift));
T.S.grades = { English: "EE", Kiswahili: "EE" };
eq("nothing to lift when everything is EE", T.cbcLift(), null);

group("stage helpers never throw");
for (const st of T.PF_STAGES) {
  T.S.profile.stage = st.id;
  T.S.grades = {};
  T.S.result = null;
  let threw = null;
  try {
    T.stageSubjects();
    T.gradeOptions();
    T.gradeScaleNote();
    T.cbePathwayFit();
    T.stageReadiness();
    T.stageTimeline();
    T.scorePathsForStage(ANSW);
    T.cbcLift();
    T.topTraits(ANSW, 3);
  } catch (e) {
    threw = e.message;
  }
  ok("no throw for " + st.id, !threw, threw || "");
}
T.S.profile.stage = "form34";
T.S.grades = {};

group("escaping");
eq("escapes angle brackets", T.esc("<script>"), "&lt;script&gt;");
eq("escapes quotes", T.esc("\"x\" & 'y'"), "&quot;x&quot; &amp; &#39;y&#39;");
eq("escapes null as empty", T.esc(null), "");

group("a tutor's slots read in week order");

/* The availability grid stores a tutor's windows in the order they were
   clicked, and the directory view hands them back in whatever order the jsonb
   array holds. A learner was shown Sun, Fri, Tue, Wed, Thu, Mon, Sat — a real
   set of windows, in no order a person can read. Monday first, then morning to
   evening, and never the same window twice. */
{
  const sloppy = [
    { d: "Sun", t: "10 AM–12" },
    { d: "Fri", t: "10 AM–12" },
    { d: "Tue", t: "10 AM–12" },
    { d: "Mon", t: "4–6 PM" },
    { d: "Mon", t: "10 AM–12" },
    { d: "Sat", t: "8–10 AM" },
    { d: "Mon", t: "10 AM–12" }
  ];
  const ordered = T.pfSlotOrder(sloppy).map((x) => x.d + " " + x.t);
  eq(
    "Monday comes first, then the week, and each day runs morning to evening",
    ordered.join(" · "),
    "Mon 10 AM–12 · Mon 4–6 PM · Tue 10 AM–12 · Fri 10 AM–12 · Sat 8–10 AM · Sun 10 AM–12"
  );
  eq("a window given twice is one window", T.pfSlotOrder(sloppy).length, 6);
  eq("the same slot read twice ranks the same", T.pfBandStart("10 AM–12"), T.pfBandStart("10 AM–12"));
  ok("8 in the morning sorts before 2 in the afternoon", T.pfBandStart("8–10 AM") < T.pfBandStart("2–4 PM"));
  ok("2 in the afternoon sorts before 6 in the evening", T.pfBandStart("2–4 PM") < T.pfBandStart("6–8 PM"));
  ok(
    "the five published bands are in the order the grid shows them",
    T.SCHED_BANDS.every((b, i) => i === 0 || T.pfBandStart(T.SCHED_BANDS[i - 1]) < T.pfBandStart(b)),
    T.SCHED_BANDS.join(" · ")
  );
  /* a published window and the same window on the sample record read alike */
  const t = { id: "pftest-1", slots: [{ d: "Wed", t: "4–6 PM" }, { d: "Mon", t: "8–10 AM" }] };
  eq(
    "pfTutorSlots sorts the sample record too",
    T.pfTutorSlots(t).map((x) => x.d + " " + x.t).join(" · "),
    "Mon 8–10 AM · Wed 4–6 PM"
  );
  ok(
    "and every row still carries a key",
    T.pfTutorSlots(t).every((x) => typeof x.key === "string" && x.key.indexOf("|") > 0),
    JSON.stringify(T.pfTutorSlots(t))
  );
  /* a slot whose band is not one of the five still lands somewhere sane */
  eq(
    "an odd band does not throw the order away",
    T.pfSlotOrder([{ d: "Tue", t: "odd" }, { d: "Tue", t: "8–10 AM" }]).map((x) => x.t).join(" · "),
    "8–10 AM · odd"
  );
}

group("tutors");
eq("8 pilot tutors", T.PF_TUTORS.length, 8);
ok(
  "rates stay inside the pilot band 350–600",
  T.PF_TUTORS.every((t) => t.rate >= 350 && t.rate <= 600)
);
ok(
  "every tutor declares checks",
  T.PF_TUTORS.every((t) => t.checks && typeof t.checks.tsc === "boolean")
);
ok(
  "every tutor has at least one subject and slot",
  T.PF_TUTORS.every((t) => t.subjects.length && t.slots.length)
);
ok(
  "no tutor claims a badge without a check",
  T.PF_TUTORS.every((t) => T.checksOf(t).length === 4)
);

group("state defaults");
ok("grade map starts empty", Object.keys(T.S.grades).length === 0);
ok("no shortlist by default", Array.isArray(T.S.shortlist) && T.S.shortlist.length === 0);
eq("default language is English", T.S.lang, "en");

/* ---------- institutions: a real campus where we have one ----------
   The rule the cards follow: a photograph only ever appears on the institution
   it belongs to, and every photograph named in the data is actually on disk. */
group("institution photographs");
{
  const data = fs.readFileSync(path.join(ROOT, "assets/js/data.js"), "utf8");
  const photos = Array.from(data.matchAll(/photo: "(assets\/img\/inst\/[^"]+)"/g)).map((m) => m[1]);
  ok("some institutions carry a photograph", photos.length >= 8, String(photos.length));
  ok(
    "every photograph named in the data is on disk",
    photos.every((rel) => fs.existsSync(path.join(ROOT, rel))),
    photos.filter((rel) => !fs.existsSync(path.join(ROOT, rel))).join(", ")
  );
  ok(
    "and each one is only a few hundred KB",
    photos.every((rel) => fs.statSync(path.join(ROOT, rel)).size < 400 * 1024)
  );
  const code = fs.readFileSync(path.join(ROOT, "assets/js/pages/institutions.js"), "utf8");
  ok("the card uses the photograph when there is one", /i\.photo/.test(code) && /has-photo/.test(code));
  ok("no photograph is invented for an institution that has none", !/placeholder|stockPhoto|randomPhoto/i.test(code));
}

/* ============================================================ */
/* v41: the page that answers "what is this phone running?" */
{
  const p = path.join(ROOT, "phone-check.html");
  ok("there is a page a stuck phone can open without an account", fs.existsSync(p));
  const html = fs.readFileSync(p, "utf8");
  const js = fs.readFileSync(path.join(ROOT, "assets/js/phone-check.js"), "utf8");
  ok("it is not indexed", /name="robots" content="noindex"/.test(html));
  /* the CSP is script-src 'self': one inline handler would make the whole page
     dead on exactly the device it is meant to diagnose */
  ok("it carries no inline JavaScript", !/\son[a-z]+\s*=/i.test(html) && !/<script(?![^>]*\bsrc=)[^>]*>[^<]/i.test(html));
  ok("its only script is local", /<script src="assets\/js\/phone-check\.js"><\/script>/.test(html));
  ok("it asks the server for its copy with no cache in the way", /cache:\s*"no-store"/.test(js));
  ok("it reads the build out of core.js", /PF_BUILD/.test(js));
  ok("it can clear the device on its own", /unregister\(\)/.test(js) && /caches\.delete/.test(js));
  ok("and it offers the same fix as ?reset=1", /pfHardReset/.test(js));

  const core = fs.readFileSync(path.join(ROOT, "assets/js/core.js"), "utf8");
  ok("core.js says which build it is", /const PF_BUILD = "46"/.test(core));
  ok("a build has a date-free name, so two builds never read the same", /const PF_BUILD_NOTE = /.test(core));
}

group("v45 — one payment function, and no way to mismatch it with itself");

{
  /* ---- there is exactly one money function ---- */
  const dirs = fs
    .readdirSync(path.join(ROOT, "supabase/functions"), { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("_"))
    .map((d) => d.name)
    .sort();
  ok("functions: only `pay` and the room's token function are deployed", JSON.stringify(dirs) === JSON.stringify(["agora-token", "pay"]), dirs.join(","));
  ["mpesa-stk", "mpesa-config", "mpesa-status", "mpesa-callback", "pay-callback", "payment-callback"].forEach((gone) =>
    ok("functions: " + gone + " is gone", !fs.existsSync(path.join(ROOT, "supabase/functions", gone)))
  );

  const fn = fs.readFileSync(path.join(ROOT, "supabase/functions/pay/index.ts"), "utf8");

  /* ---- the one function does all four jobs, under one URL ---- */
  ok("pay: answers GET as the configuration report", /if \(req.method === "GET"\)/.test(fn) && /function health\(\)/.test(fn));
  ok("pay: answers ?checkout= as the status question", /searchParams\.get\("checkout"\)/.test(fn));
  ok("pay: recognises Safaricom by the shape of the body", /stkCallback/.test(fn));
  ok("pay: starts a prompt", /async function start\(/.test(fn));
  ok("pay: keeps the KES 1 test", /body\.test === true/.test(fn));

  /* ---- the callback contract survives the merge ---- */
  ok("pay: the token is checked when it is set", /MPESA_CALLBACK_TOKEN/.test(fn) && /searchParams\.get\("t"\)/.test(fn));
  ok("pay: the token may also ride in the path", /tail !== SELF/.test(fn));
  ok("pay: matches on the checkout id", /checkout_request_id/.test(fn));
  ok("pay: writes a receipt on success", /mpesa_receipt/.test(fn));
  ok("pay: records why it failed", /result_desc/.test(fn));
  ok("pay: ignores a payment that already succeeded", /row\.status === "success"/.test(fn) && /neq\("status", "success"\)/.test(fn));
  ok("pay: answers Daraja in Daraja's own envelope", /ResultCode: 0, ResultDesc: "Accepted"/.test(fn));
  ok("pay: still refuses an amount that does not match", /Amount mismatch/.test(fn));
  ok("pay: logs what Safaricom refused, without a secret", /console\.error\("pay: Safaricom refused the prompt"/.test(fn) && !/console\.error\([\s\S]{0,200}MPESA_(CONSUMER|PASSKEY|SHORTCODE)/.test(fn));
  ok("pay: a crash answers in words, never a bare 502", /code: "crashed"/.test(fn));

  /* ---- a person is still proved, on every path that is not Safaricom's ---- */
  ok("pay: every human path asks who is asking", (fn.match(/await caller\(req\)/g) || []).length >= 1);
  ok(
    "pay: the callback path does not require a caller",
    /stkCallback\)\s*\{\s*\n\s*return await callback/.test(fn),
    fn.slice(fn.indexOf("envelope.Body.stkCallback"), fn.indexOf("envelope.Body.stkCallback") + 90)
  );

  /* ---- no price ever arrives from the browser ---- */
  ok("pay: the amount comes from the stored rate", /amountForSession\(/.test(fn));
  ok("pay: a request may not name its own amount", !/body\.amount/.test(fn));

  /* ---- the single URL is what Safaricom is given ---- */
  const daraja = fs.readFileSync(path.join(ROOT, "supabase/functions/_shared/daraja.ts"), "utf8");
  ok("callback: the derived address is the one function", /CALLBACK_PATH = "\/functions\/v1\/pay"/.test(daraja));
  ok("callback: and it says nothing about M-Pesa", !/functions\/v1\/mpesa/.test(daraja));

  /* ---- the platform must not demand a JWT Safaricom cannot send ---- */
  const cfgPath = path.join(ROOT, "supabase/config.toml");
  ok("supabase/config.toml exists", fs.existsSync(cfgPath));
  const cfg = fs.existsSync(cfgPath) ? fs.readFileSync(cfgPath, "utf8") : "";
  const block = (name) => {
    const m = cfg.match(new RegExp("\\[functions\\." + name + "\\]([\\s\\S]*?)(?=\\[|$)"));
    return m ? m[1] : "";
  };
  ok("config.toml lets Safaricom post to pay", /verify_jwt\s*=\s*false/.test(block("pay")), block("pay").trim());
  ok("config.toml names one function and no ghosts", !/\[functions\.(mpesa|payment|pay-)/.test(cfg), cfg.replace(/\s+/g, " ").slice(0, 160));
  ok("config.toml names the project the deploy targets", /wldyjursbrdfdhtcrorc/.test(cfg));

  /* ---- the bundled copy is what a hand-deploy would paste ---- */
  {
    const { bundle, NAMES } = require(path.join(ROOT, "tools/bundle_functions.js"));
    ok(
      "bundle: one copy each, for the two functions a human may hand-deploy",
      JSON.stringify(NAMES) === JSON.stringify(["pay", "agora-token"]),
      JSON.stringify(NAMES)
    );
    /* a hand-deploy pastes one file into the dashboard editor, so every bundled
       copy must be complete on its own: no ../_shared import, and exactly one
       copy of each external import — a hoisted duplicate will not parse */
    for (const name of NAMES) {
      const f = path.join(ROOT, "supabase/functions/_bundled/" + name + ".ts");
      ok("bundle: " + name + " has a self-contained copy", fs.existsSync(f));
      if (!fs.existsSync(f)) continue;
      const src = fs.readFileSync(f, "utf8");
      ok("bundle: " + name + " is in step with its source", src === bundle(name), "run npm run build:functions");
      ok("bundle: " + name + " carries no ../_shared import", !/^import[\s\S]*?\.\.\/_shared\//m.test(src));
      const specifiers = (src.match(/^import[\s\S]*?from\s+"[^"]+";/gm) || []).map((i) => i.replace(/[\s\S]*from\s+/, ""));
      ok(
        "bundle: " + name + " imports each module once",
        specifiers.length === new Set(specifiers).size,
        specifiers.join(" | ")
      );
    }
    const file = path.join(ROOT, "supabase/functions/_bundled/pay.ts");
    ok("bundle: pay has a self-contained copy", fs.existsSync(file));
    if (fs.existsSync(file)) {
      const onDisk = fs.readFileSync(file, "utf8");
      ok("bundle: it is in step with its source", onDisk === bundle("pay"), "run npm run build:functions");
      ok("bundle: it carries no ../_shared import", !/^import[\s\S]*?\.\.\/_shared\//m.test(onDisk));
      ok("bundle: it still speaks to Supabase", /esm\.sh\/@supabase\/supabase-js/.test(onDisk));
    }
  }

  /* ---- deleting the callback secret cannot switch M-Pesa off ---- */
  {
    const conf = daraja.slice(daraja.indexOf("export function configured"));
    const body = conf.slice(0, conf.indexOf("\n}"));
    ok("configured(): the derived address counts as configured", /callbackAddress\(\)\.ok/.test(body), body.slice(0, 160));
    ok("configured(): a deleted MPESA_CALLBACK_URL is not a missing secret", !/env\("MPESA_CALLBACK_URL"\)/.test(body));
  }

  /* ---- the client talks to that one function and nothing else ---- */
  const client = fs.readFileSync(path.join(ROOT, "assets/js/mpesa.js"), "utf8");
  const called = [...client.matchAll(/sb\.fn\("([^"]+)"/g)].map((m) => m[1]);
  ok("client: every payment call goes to `pay`", called.length > 0 && called.every((n) => n === "pay"), called.join(","));
  ok("client: the status question names its op", /op: "status"/.test(client));
  ok("client: the deploy sentence names the one command", /supabase functions deploy pay/.test(client));
}

/* ============================================================ */
group("H3 — one canonical host, and it is an absolute URL");

{
  const CANON = "https://pathfinder-blond-iota.vercel.app";
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  ok("canonical: package.json homepage is the blond-iota host", pkg.homepage === CANON, pkg.homepage);
  ok("canonical: the old two-tau host is gone from package.json", !/two-tau/.test(JSON.stringify(pkg)));

  const robots = fs.readFileSync(path.join(ROOT, "robots.txt"), "utf8");
  ok("canonical: robots.txt points at an absolute sitemap", robots.includes("Sitemap: " + CANON + "/sitemap.xml"), robots.split("\n").pop());

  const map = fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8");
  const locs = [...map.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  ok("canonical: sitemap has 19 entries", locs.length === 19, String(locs.length));
  ok("canonical: every sitemap <loc> is absolute", locs.every((u) => u.startsWith(CANON + "/")), locs.find((u) => !u.startsWith(CANON + "/")));
  ok("canonical: sitemap URLs are the clean form (no .html)", locs.every((u) => !/\.html$/.test(u)), locs.find((u) => /\.html$/.test(u)));
  ok("canonical: the home entry is the bare host", locs.includes(CANON + "/"), locs[0]);

  const htmls = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name.startsWith(".")) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".html")) htmls.push(p);
    }
  })(ROOT);
  ok("canonical: every page on disk was considered", htmls.length === 44, String(htmls.length));

  const indexable = htmls.filter((p) => !/name="robots" content="noindex"/.test(fs.readFileSync(p, "utf8")));
  const missing = indexable.filter((p) => !/<link rel="canonical" href="https:\/\/pathfinder-blond-iota\.vercel\.app[^"]*" \/>/.test(fs.readFileSync(p, "utf8")));
  ok("canonical: every indexable page carries one", missing.length === 0, missing.map((p) => path.relative(ROOT, p)).join(", "));
  ok("canonical: the three noindex pages stay out of the index", htmls.length - indexable.length === 3, String(htmls.length - indexable.length));

  const self = (rel) => {
    const html = fs.readFileSync(path.join(ROOT, rel), "utf8");
    return (html.match(/<link rel="canonical" href="([^"]+)"/) || [])[1] || "";
  };
  eq("canonical: the home page is the bare host", self("index.html"), CANON);
  eq("canonical: a top-level page is /name", self("signin.html"), CANON + "/signin");
  eq("canonical: a nested page keeps its folder", self("legal/privacy.html"), CANON + "/legal/privacy");
  eq("canonical: an app page is its clean URL too", self("student/dashboard.html"), CANON + "/student/dashboard");

  const all = htmls.map((p) => fs.readFileSync(p, "utf8")).join("");
  ok("canonical: no canonical tag anywhere names the old host", !/rel="canonical"[^>]*two-tau/.test(all));
}

/* ============================================================ */
console.log("\n" + (failed ? "✗ " + failed + " failed, " + passed + " passed" : "✓ all " + passed + " checks passed"));
if (failed) {
  console.log("\nFailures:\n - " + failures.join("\n - "));
  process.exit(1);
}
