/* Academic tracker (/student/tracker.html).

   Three jobs in one page, in the order a learner needs them:

     1. Where am I right now — mean, projected cluster points, and the one
        subject that is holding the aggregate back.
     2. What does the subject-by-subject history say — the last three rounds,
        the trend, the gap to target, and the action that closes it.
     3. What do I do this week — actions derived from those gaps, a suggested
        study split, and a summary a guardian can actually read.

   Every number is computed from what the learner entered (grades, targets,
   assessments). Nothing is seeded, and an empty account sees an empty state
   that says what to do first rather than a table of zeros. */
const TRACK_BANDS = [
  ["A", 80],
  ["A-", 75],
  ["B+", 70],
  ["B", 65],
  ["B-", 60],
  ["C+", 55],
  ["C", 50],
  ["C-", 45],
  ["D+", 40],
  ["D", 35],
  ["D-", 30],
  ["E", 0]
];
/* An indicative band only — KNEC grades a paper, not a percentage average. */
function trackGrade(pct) {
  const b = TRACK_BANDS.find((x) => pct >= x[1]);
  return b ? b[0] : "E";
}
/* Section colours the reference uses, kept for the "one grade lifted" lines. */
const TRACK_UP = "#22c58b";
const TRACK_DOWN = "#ff7a59";

/* One row per learning area: the last three scores, the trend, and the gap
   between the grade held and the grade the learner is aiming at. */
function trackRows(subs) {
  return subs.map((s) => {
    const list = (S.assessments || []).filter((a) => a.subj === s).sort((a, b) => b.ts - a.ts);
    const last3 = list.slice(0, 3);
    const latest = last3[0] || null;
    const prev = last3[1] || null;
    const target = S.targets[s] || "";
    const nowGrade = S.grades[s] || "";
    const nowPts = nowGrade ? gradeValue(nowGrade) : latest ? gradePts(trackGrade(latest.score)) : 0;
    const targetPts = target ? gradeValue(target) : 0;
    return {
      s,
      last3,
      latest,
      target,
      nowGrade: nowGrade || (latest ? trackGrade(latest.score) : ""),
      nowPts,
      targetPts,
      gap: targetPts ? targetPts - nowPts : 0,
      trend: latest && prev ? latest.score - prev.score : 0,
      has: !!(nowGrade || latest)
    };
  });
}

/* A quiet sparkline for a KPI: the shape of the running mean, no axes. */
function trackSpark(vals, colour) {
  const rows = (vals || []).filter((v) => isFinite(v));
  if (rows.length < 2) return "";
  const w = 96,
    h = 26,
    min = Math.min(...rows),
    max = Math.max(...rows),
    span = max - min || 1;
  const x = (i) => (i * (w - 4)) / (rows.length - 1) + 2;
  const y = (v) => h - 3 - ((v - min) / span) * (h - 6);
  const d = rows.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  return `<svg class="tr-spark" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="${d}" fill="none" stroke="${colour}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

/* The running mean of every score logged so far, in date order. This is the
   trajectory line: it moves when a score is added, and it stays flat when
   nothing is. */
function trackTrajectory() {
  const all = [...(S.assessments || [])].sort((a, b) => a.ts - b.ts);
  let sum = 0;
  return all.map((a, i) => {
    sum += a.score;
    return Math.round((sum / (i + 1)) * 10) / 10;
  });
}

/* Days to the exam window. An estimate from the national calendar, labelled as
   one on the page — the app does not know the learner's sitting date. */
function trackDaysToExam() {
  const now = new Date();
  const s = stage();
  const month = s.system === "kcse" ? 10 : 9;
  let d = new Date(now.getFullYear(), month, 1);
  if (d < now) d = new Date(now.getFullYear() + 1, month, 1);
  return Math.max(0, Math.round((d - now) / 86400000));
}

function trackExamLabel() {
  const s = stage();
  if (s.system === "kcse") return "Days to KCSE window";
  if (s.system === "cbc" && s.id === "jss") return "Days to KJSEA";
  return "Exam window";
}

function renderTracker() {
  const box = $("#trackerBox");
  if (!box) return;
  const subs = stageSubjects();
  const targetOpts = isCBC() ? CBC_LEVELS.map((l) => l.code) : GRADES.map((g) => g[0]);
  const rows = trackRows(subs);
  const known = rows.filter((r) => r.has);
  const traj = trackTrajectory();
  const mean = traj.length ? traj[traj.length - 1] : 0;
  const prevMean = traj.length > 1 ? traj[traj.length - 2] : 0;
  const delta = traj.length > 1 ? Math.round((mean - prevMean) * 10) / 10 : 0;

  /* Cluster points need KCSE grades; under CBC the honest equivalent is the
     best-seven aggregate of level points, which is a different number. */
  const agg = isKCSE() && known.length ? computeCluster(S.grades) : null;
  /* A cluster point figure is per cluster — w = √((r/48)(t/84))×48 needs the
     four required subjects, not the best-seven aggregate. So the headline is
     the learner's strongest cluster, named, and never the aggregate plugged in
     as `r` (which would score above 48 and mean nothing). */
  const clusters =
    isKCSE() && known.length ? PF_CLUSTERS.map((c) => ({ n: c.n, ...slotCluster(c.slots, S.grades) })) : [];
  const bestCluster = clusters.slice().sort((a, b) => b.weighted - a.weighted)[0] || null;
  const projected = bestCluster ? bestCluster.weighted : 0;
  /* The same figure for the targets: fill the untargeted subjects with the grade
     held, then read the best-seven aggregate off it. */
  const targetAgg = isKCSE() && known.length ? computeCluster(Object.assign({}, S.grades, S.targets)).t : 0;
  const maxAgg = 7 * 12;
  const targetPts = targetAgg;
  const nowPts = agg ? agg.t : 0;

  /* The bottleneck is the biggest shortfall against a target the learner set.
     Without targets, the weakest grade held is the honest stand-in. */
  const withTarget = rows.filter((r) => r.target && r.gap > 0).sort((a, b) => b.gap - a.gap);
  const bottleneck =
    withTarget[0] ||
    known
      .slice()
      .sort((a, b) => a.nowPts - b.nowPts)
      .filter((r) => r.nowGrade)[0] ||
    null;

  const career =
    (S.result && S.result.paths && S.result.paths[0] && PF_PATHS.find((p) => p.id === S.result.paths[0].id)) || null;
  const pathway = cbePathway();
  const who = (S.profile && S.profile.name) || sessionName() || "Guest";
  const s = stage();

  /* Actions are rules over the rows, not a hand-written list: a gap produces a
     booking, a missing assessment produces a log prompt, a missing target
     produces a target prompt. Each one can be empty, and then it is not shown. */
  const acts = [];
  if (bottleneck && bottleneck.gap > 0)
    acts.push({
      icon: "i-target",
      tone: "rose",
      title: `Close the ${bottleneck.s} gap`,
      body: `${bottleneck.nowGrade} now, ${bottleneck.target} target — ${bottleneck.gap} grade point${bottleneck.gap === 1 ? "" : "s"} to find.`,
      label: "Book a session",
      act: "tutors",
      subject: bottleneck.s
    });
  const unlogged = rows.filter((r) => !r.latest);
  if (unlogged.length)
    acts.push({
      icon: "i-file",
      tone: "amber",
      title: `Log a score for ${unlogged[0].s}`,
      body: `${unlogged.length} of ${subs.length} learning areas have no assessment yet, so the trend line cannot move.`,
      label: "Log a score",
      act: "log"
    });
  const untargeted = rows.filter((r) => !r.target);
  if (untargeted.length)
    acts.push({
      icon: "i-compass",
      tone: "lav",
      title: `Set a target for ${untargeted[0].s}`,
      body: `${untargeted.length} learning area${untargeted.length === 1 ? " has" : "s have"} no target, so there is nothing to measure the gap against.`,
      label: "Pick a target",
      act: "log"
    });
  if (!S.result && !pathway)
    acts.push({
      icon: "i-spark",
      tone: "mint",
      title: "Find the pathway before the points",
      body: "Six questions, about two minutes. The career check sets the target this page measures you against.",
      label: "Career check",
      act: "quiz"
    });
  const shownActs = acts.slice(0, 3);

  /* Suggested weekly split: proportional to the gap, with a small maintenance
     share for subjects that are already on target so nothing is dropped. */
  const budget = S.studyHours || 8;
  const weights = rows.map((r) => ({ r, w: r.gap > 0 ? r.gap : r.target ? 0.4 : 0.2 }));
  const wSum = weights.reduce((a, x) => a + x.w, 0) || 1;
  const hours = weights
    .map((x) => ({ s: x.r.s, h: Math.round((x.w / wSum) * budget * 10) / 10, gap: x.r.gap }))
    .sort((a, b) => b.h - a.h)
    .slice(0, 5);

  /* The last column of the trajectory table. A row with a gap offers the one
     thing that closes it; a row on target offers the next rung up. */
  const rowAction = (r) => {
    if (r.has && r.gap > 0) return { label: `Book ${r.s.split(" ")[0]}`, act: "book:" + r.s };
    /* nothing to fix from this row: the target picker is right there, so the
       column does not repeat a button twelve times */
    return null;
  };

  box.innerHTML = `
    <div class="page-head">
      <div><span class="eyebrow">${esc(s.label)}</span><h2 class="page-title">Academic tracker</h2>
        <p class="page-sub"><span class="chip">${isCBC() ? "CBC levels" : "KCSE grades 12–1"}</span><span class="chip">${esc(subs.length)} learning areas</span><span class="chip">${S.assessments.length} logged</span></p></div>
      <div class="page-acts"><button class="btn btn-ghost btn-sm" id="csvExport">${ic("i-download", "sm")} Export CSV</button></div>
    </div>

    <section class="card tr-strip">
      <div class="tr-who">
        <span class="tr-av">${genAvatar(who, 52)}</span>
        <div style="min-width:0">
          <b class="tr-name">${esc(who)}</b>
          <p class="tiny muted">${esc(s.label)}${S.profile && S.profile.school ? " · " + esc(S.profile.school) : ""}</p>
          <div class="prog-chips" style="margin-top:6px">
            <span class="chip lav">${ic(career ? "i-compass" : "i-spark", "sm")} ${esc(career ? career.name : pathway ? pathway.label : "No career target yet")}</span>
            ${S.profile && S.profile.county ? `<span class="chip">${ic("i-pin", "sm")} ${esc(S.profile.county)}</span>` : ""}
          </div>
        </div>
      </div>
      <div class="tr-stats">
        <div class="tr-stat"><span>Target aggregate</span><b>${targetPts ? targetPts : "—"}<small>${targetPts ? "/" + maxAgg : "no targets"}</small></b></div>
        <div class="tr-stat"><span>Aggregate held</span><b>${nowPts ? nowPts : "—"}<small>${nowPts ? "/" + maxAgg : "no grades"}</small></b></div>
        <div class="tr-stat"><span>Mean score</span><b>${mean ? mean + "%" : "—"}</b></div>
        <div class="tr-stat accent"><span>${esc(trackExamLabel())}</span><b>${trackDaysToExam()}<small>days · est.</small></b></div>
      </div>
    </section>

    <div class="kpi-row tr-kpis">
      <div class="card kpi">
        <div class="kpi-lab">Aggregate mean</div>
        <div class="kpi-num">${mean ? mean.toFixed(1) + "<small>%</small>" : "—"}</div>
        <div class="kpi-foot ${delta > 0 ? "good" : ""}">${traj.length > 1 ? `${delta >= 0 ? "+" : ""}${delta} pts against the score before it` : "The trend starts with your second score"}</div>
        ${trackSpark(traj, "#7c5cff")}
      </div>
      <div class="card kpi">
        <div class="kpi-lab">${isKCSE() ? "Strongest cluster" : "Best-seven aggregate"}</div>
        <div class="kpi-num">${projected ? projected.toFixed(2) : agg ? agg.t : "—"}<small>${projected ? "/48" : agg ? "/84 pts" : ""}</small></div>
        <div class="kpi-foot">${bestCluster ? `${esc(bestCluster.n)} · best seven ${agg.t}/84` : "Cluster points need KCSE grades"}</div>
        <div class="bar" style="margin-top:10px"><i style="width:${projected ? (projected / 48) * 100 : 0}%"></i></div>
      </div>
      <div class="card kpi ${bottleneck && bottleneck.gap > 0 ? "kpi-warn" : ""}">
        <div class="kpi-lab">${bottleneck && bottleneck.gap > 0 ? "Bottleneck subject" : "Weakest link"}</div>
        <div class="kpi-num" style="font-size:22px">${bottleneck ? esc(bottleneck.s) : "—"}</div>
        <div class="kpi-foot">${
          bottleneck
            ? bottleneck.gap > 0
              ? `${esc(bottleneck.nowGrade || "no grade")} now · ${esc(bottleneck.target)} target · action required`
              : `${esc(bottleneck.nowGrade || "no grade")} — nothing below target yet`
            : "Log a score and this fills in"
        }</div>
        ${bottleneck && bottleneck.gap > 0 ? `<button class="btn btn-ghost btn-sm" data-go="tutors" data-subj="${esc(bottleneck.s)}" style="margin-top:10px">${ic("i-cal", "sm")} Find a ${esc(bottleneck.s)} tutor</button>` : ""}
      </div>
    </div>

    <section class="card" style="margin-top:16px">
      <div class="sec-head"><div><h3>Subject trajectory</h3><p class="tiny muted">The last three rounds, the trend, and the gap between the grade held and the grade you want.</p></div>
        <span class="chip">${rows.filter((r) => r.target && r.gap <= 0).length}/${rows.filter((r) => r.target).length} on target</span></div>
      ${
        rows.length
          ? `<div class="table-scroll"><table class="tbl tr-tbl" style="min-width:760px">
        <thead><tr><th>Subject</th><th>Last three</th><th>Trend</th><th>Now</th><th>Target</th><th>Gap</th><th></th></tr></thead>
        <tbody>${rows
          .map((r) => {
            const a = rowAction(r);
            const trendIcon = !r.trend ? "→" : r.trend > 0 ? "↑" : "↓";
            return `<tr>
              <td><b style="color:var(--pine3)">${esc(r.s)}</b></td>
              <td><div class="tr-mocks">${
                r.last3.length
                  ? r.last3
                      .slice()
                      .reverse()
                      .map(
                        (m) =>
                          `<span class="tr-mock" title="${esc(m.date)}"><b>${esc(isCBC() ? cbcLevelFor(m.score) : trackGrade(m.score))}</b><small>${m.score}%</small></span>`
                      )
                      .join("")
                  : `<span class="tiny muted">no scores yet</span>`
              }</div></td>
              <td><span class="tr-trend ${r.trend > 0 ? "up" : r.trend < 0 ? "down" : ""}" title="${r.trend ? (r.trend > 0 ? "+" : "") + r.trend + " points on the previous round" : "no change"}">${trendIcon}${r.trend ? " " + Math.abs(Math.round(r.trend)) : ""}</span></td>
              <td><b class="tr-grade">${esc(r.nowGrade || "—")}</b></td>
              <td><select class="input tr-target" data-target="${esc(r.s)}" aria-label="Target for ${esc(r.s)}"><option value="">No target</option>
                ${targetOpts.map((g) => `<option value="${g}"${r.target === g ? " selected" : ""}>${esc(isCBC() ? gradeLabel(g) : g)}</option>`).join("")}</select></td>
              <td>${
                !r.target
                  ? `<span class="chip">none</span>`
                  : r.gap > 0
                    ? `<span class="chip amber">${r.gap} pt${r.gap === 1 ? "" : "s"} short</span>`
                    : `<span class="chip green">${r.gap === 0 ? "met" : "+" + Math.abs(r.gap) + " above"}</span>`
              }</td>
              <td style="text-align:right">${a ? `<button class="btn btn-ghost btn-sm" data-row-act="${esc(a.act)}">${esc(a.label)}</button>` : `<span class="tiny muted">—</span>`}</td>
            </tr>`;
          })
          .join("")}</tbody></table></div>`
          : `<p class="small muted">No learning areas for this stage yet.</p>`
      }
      <p class="tiny muted" style="margin-top:10px">Grades are the ones you entered on the quiz; the percentages come from the assessments you log below. A target is yours, not a prediction.</p>
    </section>

    <div class="grid g2" style="margin-top:16px;align-items:start">
      <section class="card">
        <div class="sec-head"><div><h3>Recommended this month</h3><p class="tiny muted">Derived from the gaps above — nothing here is bought or sponsored.</p></div>
          ${shownActs.length ? `<span class="chip lav">${shownActs.length} move${shownActs.length === 1 ? "" : "s"}</span>` : ""}</div>
        ${
          shownActs.length
            ? `<div class="act-list">${shownActs
                .map(
                  (a) => `<div class="act-row">
              <span class="act-ic tone-${a.tone}">${ic(a.icon, "sm")}</span>
              <div class="act-body"><b>${esc(a.title)}</b><p class="tiny muted">${esc(a.body)}</p></div>
              <button class="btn btn-line btn-sm" data-act="${esc(a.act)}"${a.subject ? ` data-subj="${esc(a.subject)}"` : ""}>${esc(a.label)}</button>
            </div>`
                )
                .join("")}</div>`
            : `<div class="empty" style="padding:18px">${ic("i-check")}<b style="display:block;color:var(--pine3);font-family:var(--font-d);margin-bottom:4px">Nothing is behind</b>
              <p class="small muted">Every learning area you entered has a target and is meeting it. Add a stretch target to keep moving.</p></div>`
        }
      </section>

      <div class="stack">
        <section class="card">
          <div class="sec-head"><div><h3>Suggested study split</h3><p class="tiny muted">${budget} hours a week, weighted by the size of each gap.</p></div></div>
          <div class="chart">
            ${hours
              .map(
                (h) =>
                  `<div class="chart-row"><span class="lab">${esc(h.s)}</span><div class="chart-track"><i style="width:${Math.min(100, (h.h / budget) * 100)}%"></i></div><span class="val">${h.h}h</span></div>`
              )
              .join("")}
          </div>
          <p class="tiny muted" style="margin-top:10px">A suggestion from your own gaps, not a timetable. Change the weekly budget and the split follows.</p>
          <div class="range-row" style="margin-top:10px">
            <label class="flab" for="trBudget" style="margin:0">Hours a week</label>
            <input type="range" id="trBudget" min="2" max="20" step="1" value="${budget}" aria-label="Weekly study hours">
            <b id="trBudgetOut">${budget}h</b>
          </div>
        </section>

        <section class="card">
          <div class="sec-head"><div><h3>Share with a guardian</h3><p class="tiny muted">A plain summary of this page — the figures, no chat, no contact details.</p></div></div>
          <label class="rule-row" style="border:0;padding:0 0 10px">
            <div><b>Keep the summary shareable</b><span class="tiny muted">Remembered on this device only.</span></div>
            <input type="checkbox" id="trShareGuard"${S.shareGuardian ? " checked" : ""} aria-label="Keep the summary shareable">
          </label>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn btn-line btn-sm" id="trSaveSummary">${ic("i-download", "sm")} Save summary</button>
            <button class="btn btn-ghost btn-sm" id="trCopySummary">${ic("i-file", "sm")} Copy</button>
          </div>
          <p class="tiny muted" style="margin-top:10px">This build has no SMS gateway, so nothing is sent anywhere. You hand the file over yourself.</p>
        </section>
      </div>
    </div>

    <div class="grid g2" style="margin-top:16px;align-items:start">
      <section class="card">
        <div class="sec-head"><div><h3>Log an assessment</h3><p class="tiny muted">A mock, a CAT, an end-term paper or an SBA task.</p></div></div>
        <label class="flab" for="asSubj">Learning area</label>
        <select class="input" id="asSubj">${subs.map((x) => `<option>${esc(x)}</option>`).join("")}</select>
        <div class="grid g2" style="margin-top:12px;gap:12px">
          <div><label class="flab" for="asScore">Score (%)</label><input class="input" id="asScore" type="number" min="0" max="100" inputmode="numeric" placeholder="e.g. 68"></div>
          <div><label class="flab" for="asDate">Date</label><input class="input" id="asDate" type="text" inputmode="numeric" maxlength="10" placeholder="dd/mm/yyyy" value="${pfDateFromISO(new Date().toISOString().slice(0, 10))}"></div>
        </div>
        <button class="btn btn-lime btn-block" id="asAdd" style="margin-top:14px">${ic("i-spark", "sm")} Log assessment</button>
        <p class="tiny muted" style="margin-top:10px">Scores feed the trend line and the mean on this page. They never leave this device unless you export them.</p>
      </section>

      <section class="card">
        <div class="sec-head"><div><h3>Assessment log</h3><p class="tiny muted">Newest first. Delete a row with the ✕.</p></div></div>
        ${
          S.assessments.length
            ? `<div class="table-scroll" style="max-height:420px"><table class="tbl" style="min-width:420px"><thead><tr><th>Date</th><th>Learning area</th><th style="text-align:right">Score</th><th>vs target</th><th></th></tr></thead><tbody>
            ${[...S.assessments]
              .sort((a, b) => b.ts - a.ts)
              .map((a) => {
                const tgt = S.targets[a.subj] || "";
                const tgtPct = tgt ? gradePctFor(tgt) : 0;
                const ok = !tgtPct || a.score >= tgtPct;
                return `<tr><td class="tiny muted">${esc(a.date)}</td><td><b style="color:var(--pine3)">${esc(a.subj)}</b></td>
                  <td style="text-align:right;font-family:var(--font-d);font-weight:800">${a.score}%</td>
                  <td><span class="chip ${ok ? "green" : "amber"}">${tgtPct ? (ok ? "on track" : "below") : "no target"}</span></td>
                  <td style="text-align:right"><button class="btn btn-ghost btn-sm" data-del-as="${a.id}" aria-label="Delete this assessment">${ic("i-x", "sm")}</button></td></tr>`;
              })
              .join("")}
          </tbody></table></div>`
            : `<div class="empty" style="padding:18px">${ic("i-file")}<b style="display:block;color:var(--pine3);font-family:var(--font-d);margin-bottom:4px">No assessments yet</b>
              <p class="small muted">Log your first score on the left and the trend line, mean and bottleneck all fill in.</p></div>`
        }
      </section>
    </div>`;

  wireTracker(box, subs, rows);
}

/* ---------- wiring ---------- */
function trackerSummaryText(rows, mean, projected) {
  const who = (S.profile && S.profile.name) || sessionName() || "Learner";
  const lines = [
    "PathFinder — academic summary",
    `${who} · ${stage().label}${S.profile && S.profile.school ? " · " + S.profile.school : ""}`,
    `Generated ${pfDateFromISO(new Date().toISOString().slice(0, 10))}`,
    "",
    `Mean score: ${mean ? mean.toFixed(1) + "%" : "no scores yet"}`,
    isKCSE() ? `Projected cluster points: ${projected ? projected.toFixed(2) + " / 48" : "not enough grades"}` : "",
    "",
    "Subject · grade now · target · gap",
    ...rows.map(
      (r) =>
        `- ${r.s}: ${r.nowGrade || "—"} now, ${r.target || "no target"}, ${r.target ? (r.gap > 0 ? r.gap + " below" : "met") : "—"}`
    ),
    "",
    "This summary is a local record from PathFinder. No payment, booking or school record is attached to it."
  ];
  return lines.filter((l) => l !== "").join("\n");
}

function wireTracker(box, subs, rows) {
  $$("[data-target]", box).forEach((sel) =>
    sel.addEventListener("change", () => {
      if (sel.value) S._focusTarget = sel.dataset.target;
      if (sel.value) S.targets[sel.dataset.target] = sel.value;
      else delete S.targets[sel.dataset.target];
      save();
      renderTracker();
      if (sel.value) toast("Target set for " + sel.dataset.target, "i-check");
    })
  );

  /* Row actions: a subject-scoped action carries the subject after the colon. */
  $$("[data-row-act]", box).forEach((b) =>
    b.addEventListener("click", () => {
      const [kind, subj] = b.dataset.rowAct.split(":");
      if (kind === "book") go("tutors", { subject: subj });
      else if (kind === "target") {
        const sel = $(`[data-target="${subj}"]`, box);
        if (sel) {
          sel.focus();
          if (sel.scrollIntoView) sel.scrollIntoView({ block: "center", behavior: "smooth" });
        }
      } else if (kind === "log") {
        if ($("#asSubj", box)) {
          $("#asSubj", box).value = subj || subs[0];
          $("#asScore", box).focus();
          if ($("#asScore", box).scrollIntoView)
            $("#asScore", box).scrollIntoView({ block: "center", behavior: "smooth" });
        }
      }
    })
  );

  $$("[data-go]", box).forEach((b) =>
    b.addEventListener("click", () => go(b.dataset.go, b.dataset.subj ? { subject: b.dataset.subj } : null))
  );

  $$("[data-act]", box).forEach((b) =>
    b.addEventListener("click", () => {
      const act = b.dataset.act;
      if (act === "tutors") go("tutors", b.dataset.subj ? { subject: b.dataset.subj } : null);
      else if (act === "quiz") go("quiz");
      else if (act === "log") {
        const sc = $("#asScore", box);
        if (sc) {
          sc.focus();
          if (sc.scrollIntoView) sc.scrollIntoView({ block: "center", behavior: "smooth" });
        }
      }
    })
  );

  const budget = $("#trBudget", box);
  if (budget)
    budget.addEventListener("input", () => {
      $("#trBudgetOut", box).textContent = budget.value + "h";
    });
  if (budget)
    budget.addEventListener("change", () => {
      S.studyHours = +budget.value;
      save();
      renderTracker();
    });

  const share = $("#trShareGuard", box);
  if (share)
    share.addEventListener("change", () => {
      S.shareGuardian = !!share.checked;
      save();
      toast(S.shareGuardian ? "Summary kept shareable" : "Summary marked private", "i-shield");
    });

  const summary = () =>
    trackerSummaryText(
      rows,
      trackTrajectory().slice(-1)[0] || 0,
      isKCSE() && rows.some((r) => r.has) ? computeCluster(S.grades).weightedOf(computeCluster(S.grades).t) : 0
    );

  const saveBtn = $("#trSaveSummary", box);
  if (saveBtn)
    saveBtn.addEventListener("click", () => {
      if (saveFile("pathfinder-academic-summary.txt", summary(), "text/plain")) toast("Summary saved", "i-download");
    });

  const copyBtn = $("#trCopySummary", box);
  if (copyBtn)
    copyBtn.addEventListener("click", () => {
      const text = summary();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(
          () => toast("Summary copied", "i-file"),
          () => toast("This browser blocked the clipboard — use Save summary", "i-info", true)
        );
      } else toast("This browser has no clipboard — use Save summary", "i-info", true);
    });

  if ($("#asDate", box)) pfDateWire($("#asDate", box));
  $("#asAdd", box).addEventListener("click", () => {
    const score = +$("#asScore", box).value;
    if (!(score >= 0 && score <= 100)) {
      toast("Enter a score between 0 and 100", "i-info");
      return;
    }
    S.assessments.push({
      id: Date.now(),
      subj: $("#asSubj", box).value,
      score,
      date: pfDateToISO($("#asDate", box).value) || new Date().toISOString().slice(0, 10),
      ts: Date.now()
    });
    save();
    if (typeof push === "function") push("assessment", S.assessments[S.assessments.length - 1]);
    if (typeof pfEvent === "function")
      pfEvent("assessment_saved", { subject: S.assessments[S.assessments.length - 1].subj });
    renderTracker();
    toast("Assessment logged", "i-check");
  });
  $$("[data-del-as]", box).forEach((b) =>
    b.addEventListener("click", () => {
      S.assessments = S.assessments.filter((a) => a.id !== +b.dataset.delAs);
      save();
      renderTracker();
    })
  );
  $("#csvExport", box).addEventListener("click", () => {
    const table = [
      ["date", "subject", "score", "target"],
      ...S.assessments.map((a) => [a.date, a.subj, a.score, S.targets[a.subj] || ""])
    ];
    if (saveFile("pathfinder-tracker.csv", toCSV(table))) toast("CSV exported", "i-download");
  });
}

/* ---------- page boot ---------- */
renderTracker();
reveal();
