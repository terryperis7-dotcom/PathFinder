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
  const subs = mySubjects();
  const targetOpts = isCBC() ? CBC_LEVELS.map((l) => l.code) : GRADES.map((g) => g[0]);
  const rows = trackRows(subs);
  const known = rows.filter((r) => r.has);
  const entered = rows.filter((r) => S.grades[r.s]);
  const traj = trackTrajectory();
  const mean = traj.length ? traj[traj.length - 1] : 0;
  const prevMean = traj.length > 1 ? traj[traj.length - 2] : 0;
  const delta = traj.length > 1 ? Math.round((mean - prevMean) * 10) / 10 : 0;

  const agg = isKCSE() && known.length ? computeCluster(S.grades) : null;
  const clusters =
    isKCSE() && known.length ? PF_CLUSTERS.map((c) => ({ n: c.n, ...slotCluster(c.slots, S.grades) })) : [];
  const bestCluster = clusters.slice().sort((a, b) => b.weighted - a.weighted)[0] || null;
  const projected = bestCluster ? bestCluster.weighted : 0;
  const targetAgg = isKCSE() && known.length ? computeCluster(Object.assign({}, S.grades, S.targets)).t : 0;
  const maxAgg = 7 * 12;
  const nowPts = agg ? agg.t : 0;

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
  const chips = mySubjectChips();
  const ruleCheck = isKCSE() ? kcseSubjectCheck(mySubjects()) : { ok: true, problems: [] };

  /* ---- the three moves that matter, in the order a learner needs them ---- */
  const acts = [];
  if (!isCBC() && !ruleCheck.ok && (S.profile.subjects || []).length)
    acts.push({
      icon: "i-grid",
      tone: "rose",
      title: "Your subject mix needs fixing",
      body: ruleCheck.problems[0] + ".",
      label: "Fix subjects",
      act: "subjects"
    });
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
      body: `${unlogged.length} of your ${subs.length} subjects have no assessment yet, so the trend line cannot move.`,
      label: "Log a score",
      act: "log",
      subject: unlogged[0].s
    });
  const untargeted = rows.filter((r) => !r.target);
  if (untargeted.length)
    acts.push({
      icon: "i-compass",
      tone: "lav",
      title: `Set a target for ${untargeted[0].s}`,
      body: `${untargeted.length} subject${untargeted.length === 1 ? " has" : "s have"} no target, so there is nothing to measure the gap against.`,
      label: "Pick a target",
      act: "log",
      subject: untargeted[0].s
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

  /* ---- study split ---- */
  const budget = S.studyHours || 8;
  const weights = rows.map((r) => ({ r, w: r.gap > 0 ? r.gap : r.target ? 0.4 : 0.2 }));
  const wSum = weights.reduce((a, x) => a + x.w, 0) || 1;
  const hours = weights
    .map((x) => ({ s: x.r.s, h: Math.round((x.w / wSum) * budget * 10) / 10, gap: x.r.gap }))
    .sort((a, b) => b.h - a.h);

  const rowAction = (r) => (r.has && r.gap > 0 ? { label: "Book", act: "book:" + r.s } : null);

  /* the trajectory chart wants a point per logged score, labelled by date */
  const trendPts = rows
    .filter((r) => r.latest)
    .map((r) => ({ label: r.s.split(" ")[0], value: r.latest.score, note: r.s }));
  const onTarget = rows.filter((r) => r.target && r.gap <= 0).length;

  box.innerHTML = `
    <div class="page-head">
      <div><span class="eyebrow">${esc(s.label)}</span><h2 class="page-title">Progress tracker</h2>
        <p class="page-sub"><span class="chip">${isCBC() ? "CBC levels" : "KCSE grades 12–1"}</span><span class="chip">${esc(subs.length)} subject${subs.length === 1 ? "" : "s"}</span><span class="chip">${S.assessments.length} logged</span></p></div>
      <div class="page-acts"><button class="btn btn-ghost btn-sm" id="csvExport">${ic("i-download", "sm")} Export as PDF</button></div>
    </div>

    <!-- 1 · who and what they sit ------------------------------------------------ -->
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
        <div class="tr-stat"><span>Subjects entered</span><b>${entered.length}<small>/${subs.length}</small></b></div>
        <div class="tr-stat"><span>${isKCSE() ? "Best seven" : "Levels held"}</span><b>${isKCSE() ? (nowPts ? nowPts + "<small>/84</small>" : "—") : known.length + "<small> locked in</small>"}</b></div>
        <div class="tr-stat"><span>Mean score</span><b>${mean ? mean + "<small>%</small>" : "—"}</b></div>
        <div class="tr-stat accent"><span>${esc(trackExamLabel())}</span><b>${trackDaysToExam()}<small>days · est.</small></b></div>
      </div>
    </section>

    <!-- 2 · the subject bar: what this learner actually sits --------------------- -->
    <section class="card tr-subjects">
      <div class="sec-head">
        <div><h3>Your subjects</h3><p class="tiny muted">Only these appear on this page, in the career check and in your aggregate. ${isKCSE() ? "Nobody sits all twelve KCSE subjects." : esc(chips.note)}</p></div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          ${isKCSE() ? `<span class="chip ${ruleCheck.ok ? "green" : "amber"}">${ruleCheck.ok ? esc(subs.length) + " subjects · valid" : "needs a fix"}</span>` : `<span class="chip">${esc(subs.length)}</span>`}
          <button class="btn btn-line btn-sm" id="trPickSubjects">${ic("i-grid", "sm")} Edit subjects</button>
        </div>
      </div>
      <div class="tr-chipset">
        ${subs
          .map(
            (x) => `<span class="tr-subj${S.grades[x] ? " has" : ""}"><b>${esc(x)}</b><small>${esc(S.grades[x] ? gradeLabel(S.grades[x]) : "no grade")}</small></span>`
          )
          .join("")}
      </div>
      ${isKCSE() && !ruleCheck.ok ? `<p class="tiny tr-warnline">${ic("i-info", "sm")} ${esc(ruleCheck.problems.join(" · "))}</p>` : ""}
    </section>

    <!-- 3 · the four numbers, compact -------------------------------------------- -->
    <div class="kpi-row tr-kpis">
      <div class="card kpi">
        <div class="kpi-lab">Average score</div>
        <div class="kpi-num">${mean ? mean.toFixed(1) + "<small>%</small>" : "—"}</div>
        <div class="kpi-foot ${delta > 0 ? "good" : ""}">${traj.length > 1 ? `${delta >= 0 ? "+" : ""}${delta} on the score before it` : "starts with your second score"}</div>
      </div>
      <div class="card kpi">
        <div class="kpi-lab">${isKCSE() ? "Best cluster" : "On target"}</div>
        <div class="kpi-num">${isKCSE() ? (projected ? projected.toFixed(2) + "<small>/48</small>" : "—") : onTarget + "<small>subjects</small>"}</div>
        <div class="kpi-foot">${bestCluster ? esc(bestCluster.n) : isKCSE() ? "needs KCSE grades" : rows.filter((r) => r.target).length + " with a target"}</div>
      </div>
      <div class="card kpi ${bottleneck && bottleneck.gap > 0 ? "kpi-warn" : ""}">
        <div class="kpi-lab">${bottleneck && bottleneck.gap > 0 ? "Bottleneck" : "Weakest subject"}</div>
        <div class="kpi-num kpi-word">${bottleneck ? esc(bottleneck.s) : "—"}</div>
        <div class="kpi-foot">${bottleneck ? (bottleneck.gap > 0 ? `${esc(bottleneck.nowGrade || "no grade")} · ${bottleneck.gap} to ${esc(bottleneck.target)}` : `${esc(bottleneck.nowGrade || "no grade")} · nothing below target`) : "log a score"}</div>
      </div>
      <div class="card kpi">
        <div class="kpi-lab">Target aggregate</div>
        <div class="kpi-num">${isKCSE() ? (targetAgg ? targetAgg + "<small>/84</small>" : "—") : rows.filter((r) => r.target).length + "<small>/" + subs.length + "</small>"}</div>
        <div class="kpi-foot">${isKCSE() ? "if every target is met" : "targets set"}</div>
      </div>
    </div>

    <!-- 4 · the picture --------------------------------------------------------- -->
    <div class="grid tr-visual" style="margin-top:16px;align-items:start">
      <section class="card">
        <div class="sec-head"><div><h3>Where each subject sits</h3><p class="tiny muted">Your grade against the target you set. The tick is the target.</p></div>
          <span class="chip">${onTarget}/${rows.filter((r) => r.target).length || 0} on target</span></div>
        <div class="chart">
          ${rows
            .slice()
            .sort((a, b) => b.nowPts - a.nowPts)
            .map((r) => {
              const pct = r.nowGrade ? gradePctFor(r.nowGrade) : r.latest ? r.latest.score : 0;
              const tgt = r.target ? gradePctFor(r.target) : 0;
              return `<div class="chart-row"><span class="lab">${esc(r.s)}</span>
                <div class="chart-track"><i style="width:${pct}%" class="barAnim"></i>${tgt ? `<span class="tgt" style="left:${Math.min(100, tgt)}%"></span>` : ""}</div>
                <span class="val">${esc(r.nowGrade || "—")}</span></div>`;
            })
            .join("")}
        </div>
        ${trendPts.length > 1 ? `<div class="tr-mini"><b class="tiny muted">Latest score in each subject</b>${pfLineChart(trendPts, { max: 100, unit: "%", id: "tr-trend", series: "Latest score", alt: "Latest score per subject" })}</div>` : ""}
      </section>

      <div class="stack">
        <section class="card">
          <div class="sec-head"><div><h3>What to do this week</h3><p class="tiny muted">Derived from your own gaps — nothing here is bought or sponsored.</p></div>
            ${shownActs.length ? `<span class="chip lav">${shownActs.length}</span>` : ""}</div>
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
              : `<div class="empty" style="padding:16px">${ic("i-check")}<b style="display:block;color:var(--pine3);font-family:var(--font-d);margin-bottom:4px">Nothing is behind</b>
                <p class="small muted">Every subject you take has a target and is meeting it.</p></div>`
          }
        </section>

        <section class="card">
          <div class="sec-head"><div><h3>Study split</h3><p class="tiny muted">${budget} hours a week, weighted by the size of each gap.</p></div></div>
          <div class="chart">
            ${hours
              .map(
                (h) =>
                  `<div class="chart-row"><span class="lab">${esc(h.s)}</span><div class="chart-track"><i style="width:${Math.min(100, (h.h / budget) * 100)}%" class="barAnim"></i></div><span class="val">${h.h}h</span></div>`
              )
              .join("")}
          </div>
          <div class="range-row" style="margin-top:10px">
            <label class="flab" for="trBudget" style="margin:0">Hours a week</label>
            <input type="range" id="trBudget" min="2" max="20" step="1" value="${budget}" aria-label="Weekly study hours">
            <b id="trBudgetOut">${budget}h</b>
          </div>
        </section>
      </div>
    </div>

    <!-- 5 · the detail ---------------------------------------------------------- -->
    <section class="card" style="margin-top:16px">
      <div class="sec-head"><div><h3>Subject by subject</h3><p class="tiny muted">The last three rounds, the trend, and the gap between the grade you hold and the grade you want.</p></div></div>
      ${
        rows.length
          ? `<div class="table-scroll"><table class="tbl tr-tbl" style="min-width:720px">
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
              <td><span class="tr-trend ${r.trend > 0 ? "up" : r.trend < 0 ? "down" : ""}">${trendIcon}${r.trend ? " " + Math.abs(Math.round(r.trend)) : ""}</span></td>
              <td><b class="tr-grade">${esc(r.nowGrade || "—")}</b></td>
              <td><select class="input tr-target" data-target="${esc(r.s)}" aria-label="Target for ${esc(r.s)}"><option value="">No target</option>
                ${targetOpts.map((g) => `<option value="${g}"${r.target === g ? " selected" : ""}>${esc(isCBC() ? gradeLabel(g) : g)}</option>`).join("")}</select></td>
              <td>${
                !r.target
                  ? `<span class="tiny muted">—</span>`
                  : r.gap > 0
                    ? `<span class="chip amber">${r.gap} short</span>`
                    : `<span class="chip green">${r.gap === 0 ? "met" : "+" + Math.abs(r.gap)}</span>`
              }</td>
              <td style="text-align:right">${a ? `<button class="btn btn-ghost btn-sm" data-row-act="${esc(a.act)}">${esc(a.label)}</button>` : `<span class="tiny muted">—</span>`}</td>
            </tr>`;
          })
          .join("")}</tbody></table></div>`
          : `<p class="small muted">Pick your subjects first.</p>`
      }
      <p class="tiny muted" style="margin-top:10px">Grades are what you entered on the quiz; percentages come from the assessments you log below. A target is yours, not a prediction.</p>
    </section>

    <div class="grid g2" style="margin-top:16px;align-items:start">
      <section class="card">
        <div class="sec-head"><div><h3>Log an assessment</h3><p class="tiny muted">A mock, a CAT, an end-term paper or an SBA task.</p></div></div>
        <label class="flab" for="asSubj">Subject</label>
        <select class="input" id="asSubj">${subs.map((x) => `<option>${esc(x)}</option>`).join("")}</select>
        <div class="grid g2" style="margin-top:12px;gap:12px">
          <div><label class="flab" for="asScore">Score (%)</label><input class="input" id="asScore" type="number" min="0" max="100" inputmode="numeric" placeholder="e.g. 68"></div>
          <div><label class="flab" for="asDate">Date</label><input class="input" id="asDate" type="text" inputmode="numeric" maxlength="10" placeholder="dd/mm/yyyy" value="${pfDateFromISO(new Date().toISOString().slice(0, 10))}"></div>
        </div>
        <button class="btn btn-lime btn-block" id="asAdd" style="margin-top:14px">${ic("i-spark", "sm")} Log assessment</button>
        <p class="tiny muted" style="margin-top:10px">Scores feed the trend line and the average on this page. They stay on this device unless you export them.</p>
      </section>

      <section class="card">
        <div class="sec-head"><div><h3>Assessment log</h3><p class="tiny muted">Newest first.</p></div></div>
        ${
          S.assessments.length
            ? `<div class="table-scroll" style="max-height:400px"><table class="tbl" style="min-width:420px"><thead><tr><th>Date</th><th>Subject</th><th style="text-align:right">Score</th><th>vs target</th><th></th></tr></thead><tbody>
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
              <p class="small muted">Log your first score on the left and the trend, average and bottleneck all fill in.</p></div>`
        }
      </section>
    </div>

    <section class="card" style="margin-top:16px">
      <div class="sec-head"><div><h3>Share with a guardian</h3><p class="tiny muted">A plain summary of this page — the figures, no chat, no contact details.</p></div></div>
      <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;justify-content:space-between">
        <label class="rule-row" style="border:0;padding:0;margin:0">
          <div><b>Keep the summary shareable</b><span class="tiny muted">Remembered on this device only.</span></div>
          <input type="checkbox" id="trShareGuard"${S.shareGuardian ? " checked" : ""} aria-label="Keep the summary shareable">
        </label>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-line btn-sm" id="trSaveSummary">${ic("i-download", "sm")} Save summary</button>
          <button class="btn btn-ghost btn-sm" id="trCopySummary">${ic("i-file", "sm")} Copy</button>
        </div>
      </div>
    </section>`;

  wireTracker(box, subs, rows);
  wireSubjectPicker(box);
}

/* ============================================================
   The subject picker.
   A learner chooses what they sit, the page follows, and the rules are stated
   in the same words a teacher would use. On CBC the pathway decides the
   electives, so the sheet explains that instead of pretending to offer a choice
   that does not exist.
   ============================================================ */
function wireSubjectPicker(box) {
  const openBtn = $("#trPickSubjects", box);
  if (!openBtn) return;
  openBtn.addEventListener("click", () => {
    const s = stage();
    if (!isKCSE()) {
      openModal(
        `<div class="modal-head"><h3>Your subjects</h3><button class="btn btn-ghost btn-sm" data-close>${ic("i-x", "sm")}</button></div>
         <p class="small muted">${s.id === "senior" ? "Senior school is four core learning areas plus three electives from your pathway. Change the pathway on your profile and the electives change with it." : "This stage has one fixed list of learning areas set by the Ministry, so there is nothing to choose here."}</p>
         <div class="tr-chipset" style="margin-top:12px">${mySubjects().map((x) => `<span class="tr-subj has"><b>${esc(x)}</b></span>`).join("")}</div>
         <div style="display:flex;gap:8px;margin-top:16px"><button class="btn btn-line" data-close>${ic("i-check", "sm")} Got it</button>
         ${s.id === "senior" ? `<button class="btn btn-ghost" data-nav="profile">Change pathway</button>` : ""}</div>`
      );
      $$("#modalBox [data-close]").forEach((b) => b.addEventListener("click", closeModal));
      return;
    }
    const current = mySubjects();
    const draft = new Set(current);
    const sheet = () => {
      const check = kcseSubjectCheck([...draft]);
      return `<div class="modal-head"><h3>Which subjects do you sit?</h3><button class="btn btn-ghost btn-sm" data-close>${ic("i-x", "sm")}</button></div>
        <p class="small muted">KCSE candidates sit eight or nine subjects. Group 1 is compulsory, you need at least two sciences and at least one humanities or business subject. Everything else is your choice — pick only what appears on your exam entry.</p>
        ${KCSE_GROUPS.map(
          (g) => `<div class="subjgroup"><b class="subjgroup-h">${esc(g.label)}</b>
            ${g.note ? `<span class="tiny muted" style="display:block;margin:-2px 0 8px">${esc(g.note)}</span>` : ""}
            <div class="subjgrid">${g.subs
              .map((x) => {
                const on = draft.has(x) || g.locked;
                return `<button type="button" class="subjpick${on ? " on" : ""}${g.locked ? " locked" : ""}" data-subj="${esc(x)}"${g.locked ? " disabled aria-disabled=\"true\"" : ""}>${g.locked ? ic("i-lock", "sm") : ""}<span>${esc(x)}</span></button>`;
              })
              .join("")}</div></div>`
        ).join("")}
        <div class="subjfoot">
          <span class="chip ${check.ok ? "green" : "amber"}">${check.count} chosen</span>
          ${check.ok ? `<span class="tiny muted">That is a valid KCSE entry.</span>` : `<span class="tiny muted">${esc(check.problems[0])}</span>`}
        </div>
        <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap">
          <button class="btn btn-lime" id="subjSave"${check.ok ? "" : " disabled"}>${ic("i-check", "sm")} Save my subjects</button>
          <button class="btn btn-ghost" data-close>Cancel</button>
        </div>`;
    };
    const paint = () => {
      openModal(sheet());
      $$("#modalBox [data-close]").forEach((b) => b.addEventListener("click", closeModal));
      $$("#modalBox [data-subj]").forEach((b) =>
        b.addEventListener("click", () => {
          const v = b.dataset.subj;
          if (draft.has(v)) draft.delete(v);
          else draft.add(v);
          KCSE_CORE.forEach((c) => draft.add(c));
          paint();
        })
      );
      const save = $("#subjSave");
      if (save)
        save.addEventListener("click", () => {
          const list = allKcseSubjects().filter((x) => draft.has(x));
          const res = pfSaveProfile({ subjects: list });
          /* grades for a subject that is no longer taken must not linger and
             quietly count in the aggregate */
          Object.keys(S.grades || {}).forEach((k) => {
            if (!list.includes(k)) delete S.grades[k];
          });
          save();
          closeModal();
          renderTracker();
          toast(res.ok ? "Subjects saved — this page now follows them" : "Subjects saved, but the device refused to store them", "i-check", !res.ok);
        });
    };
    paint();
  });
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
  /* A learner's record, as a document they can hand over: the grades sheet
     first, then the assessment log with the target beside each score. */
  $("#csvExport", box).addEventListener("click", () => {
    const entries = Object.entries(S.grades || {});
    const logs = (S.assessments || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const mean = logs.length ? (logs.reduce((n, a) => n + Number(a.score || 0), 0) / logs.length).toFixed(1) : "—";
    return pfExportPDF({
      title: "My academic record",
      subtitle: ((S.profile && S.profile.name) || (SESSION && SESSION.name) || "Learner") + " · " + ((stage() || {}).label || ""),
      chips: [entries.length + " subjects", logs.length + " logged assessments"],
      sections: [
        { type: "kpis", items: [
          { value: String(entries.length), label: "subjects" },
          { value: mean + "%", label: "average logged" },
          { value: String(logs.length), label: "assessments" }
        ] },
        { type: "table", heading: "Grades", head: ["Subject", "Grade", "Target"], rows: entries.map(([k, v]) => [k, v, (S.targets || {})[k] || "—"]), empty: "No grades entered yet." },
        { type: "table", heading: "Assessment log", head: ["Date", "Subject", "Score", "Target"], rows: logs.map((a) => [a.date, a.subj, a.score, (S.targets || {})[a.subj] || "—"]), align: ["", "", "num", ""], empty: "Nothing logged yet." }
      ],
      note: "Grades and scores in this document are the ones you entered on this device. Your school's official results are the record that counts for placement.",
      sign: true
    });
  });
}

/* ---------- page boot ---------- */
renderTracker();
reveal();
