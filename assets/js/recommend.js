/* ============================================================
   Pathway recommender
   ------------------------------------------------------------
   Two questions decide a match, and both are visible to the learner:

     1. Interest  — the six answers, scored against each pathway's RIASEC
                    letters and normalised by how often each letter can appear.
     2. Feasibility — the grades in the subjects that pathway actually needs,
                    against the published cluster bar for that course family.

   What changed in v32, and why it matters to a real student:

     · Only subjects the learner SITS are counted. A Form 3 candidate who takes
       Agriculture and Business instead of Physics was being scored as if they
       had failed Physics; the slots now fall back to the next subject in the
       group, and a slot nobody takes is reported as "not checked" rather than
       silently scored as an E.

     · Coverage is part of the answer. "You match 78%" means nothing if two of
       the four required subjects were never entered, so the result carries the
       number of slot groups the learner has grades for, and the card says so.

     · Nothing is rounded up to sell a course: the floor is 10, the ceiling is
       99, and nobody is ever shown a 100% "perfect" match on six questions.

   The three numbers are returned separately (interest, feasibility, coverage)
   so the page can explain the score instead of asserting it.
   ============================================================ */
function pfPathTaken(grades) {
  const list = typeof mySubjects === "function" ? mySubjects() : SUBJECTS;
  const sat = list.filter((s) => grades && grades[s]);
  return sat.length ? sat : list;
}

/* The best grade the learner holds among a slot's alternatives, and whether any
   of them is a subject they actually sit. */
function pfSlotBest(slot, grades, taken) {
  const mine = slot.filter((s) => taken.includes(s));
  const pool = mine.length ? mine : slot;
  let best = null;
  pool.forEach((s) => {
    if (!best || gradePts(grades[s] || "") > gradePts(grades[best] || "")) best = s;
  });
  return { subj: best, grade: grades[best] || "", taken: mine.length > 0 };
}

function scorePaths(grades, answers) {
  const norm = interestNorm(answers || []);
  const taken = pfPathTaken(grades);
  const rows = PF_PATHS.map((p) => {
    /* 1 · interest */
    let fit = 0;
    for (const l in p.letters) fit += p.letters[l] * (norm[l] || 0);
    fit = Math.min(1, fit * 1.5);

    /* 2 · feasibility, slot by slot, using only subjects actually sat */
    const c = slotCluster(p.slots, grades);
    const perSlot = p.slots.map((slot) => pfSlotBest(slot, grades, taken));
    const covered = perSlot.filter((x) => x.taken).length;
    const coverage = perSlot.length ? covered / perSlot.length : 0;
    const graded = perSlot.filter((x) => x.taken && x.grade);
    const avgPts = graded.length ? graded.reduce((a, x) => a + gradePts(x.grade), 0) / graded.length : 0;

    /* the cluster number is only meaningful when the core three are there;
       otherwise fall back to the average of what the learner does hold */
    const hasCore = ["English", "Kiswahili", "Mathematics"].every((s) => grades && grades[s]);
    const strength = hasCore ? Math.min(1, c.weighted / p.target) : Math.min(1, avgPts / 10);
    const feas = 0.72 * strength + 0.18 * (c.ok / 4) + 0.1 * coverage;

    /* 3 · the answer */
    const match = Math.max(10, Math.min(99, Math.round(10 + 45 * fit + 45 * feas)));

    /* the subject doing the most work for this pathway, named honestly */
    const strongest = graded.slice().sort((a, b) => gradePts(b.grade) - gradePts(a.grade))[0] || null;
    const weakest = graded.slice().sort((a, b) => gradePts(a.grade) - gradePts(b.grade))[0] || null;

    return {
      ...p,
      c,
      interest: Math.round(fit * 100),
      feasibility: Math.round(feas * 100),
      coverage,
      covered,
      slots: p.slots,
      perSlot,
      strongest: strongest ? strongest.subj : null,
      weakest: weakest ? weakest.subj : null,
      missing: perSlot.filter((x) => !x.taken).map((x) => x.subj),
      match
    };
  });
  /* a stable order: equal matches keep the catalogue order rather than
     flickering between two pathways on every re-render */
  return rows.sort((a, b) => b.match - a.match || PF_PATHS.indexOf(a) - PF_PATHS.indexOf(b));
}
