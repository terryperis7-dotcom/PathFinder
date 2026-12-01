/* Tutor workspace: dashboard, students, schedule, session log, verification. */
/* ---------- Tutor workspace ---------- */
function currentTutor() {
  if (!SESSION || SESSION.role !== "tutor") return null;
  return (
    PF_TUTORS.find((t) => t.id === SESSION.tutorId) || {
      /* one record per account: "tx" alone meant every unlinked tutor on one
         phone shared a set of uploaded papers */
      id: "tx-" + (SESSION.id || "anon"),
      name: SESSION.name,
      subjects: ["Mathematics"],
      area: SESSION.county || "Kenya",
      mode: "both",
      rate: S.tutorRate || 450,
      rating: 4.5,
      sessions: 0,
      resp: "~3 hrs",
      bio: "",
      checks: {},
      grid: [],
      slots: [],
      c1: "#7c5cff",
      c2: "#a78bfa"
    }
  );
}
/* The five sections of the workspace, in the order a tutor works through them.
   They share one page, so they get one visible strip instead of five sidebar
   rows that look the same. */
const TS_SECTIONS = [
  ["dash", "Overview", "i-home", "tspace", null],
  ["requests", "Requests", "i-cal", "tspace", { tab: "requests" }],
  ["students", "My students", "i-users", "tutor-students", null],
  ["schedule", "Availability", "i-clock", "tutor-schedule", null],
  ["sessions", "Session log", "i-file", "tutor-sessions", null]
];
function renderTsTabs() {
  const host = $("#tsTabs");
  if (!host) return;
  const t = currentTutor();
  const pending = S.bookings.filter((b) => b.tutorId === t.id && b.status === "Requested").length;
  host.innerHTML = TS_SECTIONS.map(([k, label, icon, view, params]) => {
    /* every section is a real page, so the URL, the sidebar highlight and the
       heading all agree instead of one page pretending to be five */
    /* the active pill follows the tab actually rendered, not the file — three
       sections share one page script, and a pill that disagrees with the
       heading below it is the sort of detail that reads as a bug */
    const on = S.tsTab === k;
    return `<a class="btn btn-sm ${on ? "btn-dark" : "btn-ghost"}" href="${urlFor(view, params)}" data-nav="${view}"${
      params ? ` data-tab="${params.tab}"` : ""
    } style="text-decoration:none">${ic(icon, "sm")} ${label}${
      k === "requests" && pending ? ` <span class="chip amber tiny">${pending}</span>` : ""
    }</a>`;
  }).join("");
}
function renderTspace() {
  const box = $("#tsBox");
  if (!SESSION || SESSION.role !== "tutor") {
    box.innerHTML = lockedHTML("tutor");
    return;
  }
  if (SESSION.demo) seedDemoTutorData();
  const t = currentTutor();
  renderTsTabs();
  $("#tsTitle").textContent =
    {
      dash: "Overview",
      requests: "Requests",
      students: "My students",
      schedule: "Availability",
      sessions: "Session log & earnings",
      profile: "Verification"
    }[S.tsTab] || "Overview";
  $("#tsSub").textContent = t.subjects.join(" · ") + " · " + t.area;
  const mine = S.bookings.filter((b) => b.tutorId === t.id),
    pending = mine.filter((b) => b.status === "Requested"),
    confirmed = mine.filter((b) => b.status === "Confirmed");
  const vc = checksOf(t).filter(Boolean).length;
  const availSlots =
    S.tutorSlots[t.id] && S.tutorSlots[t.id].length ? S.tutorSlots[t.id].length : (t.grid || []).length;
  const est = (S.tutorRate || t.rate) * (S.tutorHours || 4) * 4;
  if (S.tsTab === "dash") {
    box.innerHTML = `<div class="alert-violet" style="margin-bottom:18px">${ic("i-shield", "sm")} <b>Safeguarding first.</b> When sessions go fully live, every start and completion is notified to the registered guardian, and contact with a learner outside PathFinder is impossible — the chat filter already blocks phone numbers and socials.</div>
    <div class="grid g4" style="margin-bottom:18px">
      <div class="card kpi" style="padding:20px"><div class="kpi-num">${confirmed.length + t.sessions}</div><div class="kpi-lab" style="margin-top:6px">Sessions logged</div></div>
      <div class="card kpi" style="padding:20px"><div class="kpi-num">${availSlots}</div><div class="kpi-lab" style="margin-top:6px">Weekly slots</div></div>
      <div class="card kpi" style="padding:20px"><div class="kpi-num" style="font-size:24px">KES ${est.toLocaleString()}</div><div class="kpi-lab" style="margin-top:6px">Est. monthly</div></div>
      <div class="card kpi" style="padding:20px"><div class="kpi-num">${vc}/4</div><div class="kpi-lab" style="margin-top:6px">Verification</div></div>
    </div>
    <div class="grid g2" style="align-items:start">
      <div class="card"><h3 style="font-size:17px;margin-bottom:6px">Incoming requests</h3>${pending.length ? pending.map((b) => `<div style="border:1.5px solid var(--line);border-radius:16px;padding:16px;margin-top:12px"><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><div class="avatar" style="width:38px;height:38px;flex-basis:38px;font-size:12px;background:linear-gradient(135deg,#ff7a59,#ffb020)">${esc(initials(b.learner))}</div><b style="font-family:var(--font-d)">${esc(b.learner)}</b><span class="status-pill req">Requested</span></div><p class="small muted" style="margin-top:8px"><b style="color:var(--pine3)">${esc(b.subject)}</b> · ${esc(b.slot)}</p>${b.note ? `<p class="tiny muted">“${esc(b.note)}”</p>` : ""}<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap"><button class="btn btn-dark btn-sm" data-accept="${b.id}">${ic("i-check", "sm")} Accept</button><button class="btn btn-danger btn-sm" data-decline="${b.id}">Decline</button><button class="btn btn-ghost btn-sm" data-chat="${b.id}" data-side="tutor">${ic("i-chat", "sm")}</button><button class="btn btn-ghost btn-sm" data-report-learner="${esc(b.learner || "Learner")}" aria-label="Report this learner">${ic("i-flag", "sm")}</button></div></div>`).join("") : `<div class="empty" style="margin-top:12px;padding:26px">${ic("i-check")}<b style="display:block;color:var(--pine3);font-family:var(--font-d)">Queue clear</b>No pending requests right now.</div>`}</div>
      <div class="card"><h3 style="font-size:17px;margin-bottom:14px">Rate estimator</h3><p class="small muted" style="margin-bottom:14px">Based on your hourly rate and published availability. <b>No money moves through PathFinder yet.</b></p>
        <div class="grid g2" style="gap:12px"><div><label class="flab" for="estRate">Hourly rate (KES)</label><input class="input" id="estRate" type="number" min="350" max="600" value="${S.tutorRate || t.rate}"></div><div><label class="flab" for="estHrs">Hours / week</label><input class="input" id="estHrs" type="number" min="1" max="40" value="${S.tutorHours || 4}"></div></div>
        <div class="pine-panel" style="padding:18px;border-radius:16px;margin-top:14px"><div class="kpi-lab" style="color:#e9e2ff">Monthly estimate (4 wks)</div><div style="font-family:var(--font-d);font-weight:800;font-size:30px;margin-top:4px" id="estOut">KES ${est.toLocaleString()}</div></div>
      </div>
    </div>`;
    wireTutor(box);
    const upd = () => {
      const r = Math.min(600, Math.max(350, +$("#estRate").value || 0)),
        h = Math.max(1, +$("#estHrs").value || 1);
      S.tutorRate = r;
      S.tutorHours = h;
      save();
      $("#estOut").textContent = "KES " + (r * h * 4).toLocaleString();
    };
    $("#estRate").addEventListener("input", upd);
    $("#estHrs").addEventListener("input", upd);
  } else if (S.tsTab === "requests") {
    box.innerHTML = pending.length
      ? `<div style="display:flex;flex-direction:column;gap:12px">` +
        pending
          .map(
            (b) =>
              `<div class="card" style="display:flex;gap:14px;align-items:flex-start;padding:20px"><div class="avatar" style="background:linear-gradient(135deg,#ff7a59,#ffb020)">${esc(initials(b.learner))}</div><div style="flex:1;min-width:0"><h3 style="font-size:16px">${esc(b.subject)} <span class="status-pill req">Requested</span></h3><div class="tutor-stats" style="margin-top:6px"><span>${ic("i-user", "sm")} ${esc(b.learner)}</span><span>${ic("i-cal", "sm")} ${esc(b.slot)}</span><span>${esc(b.mode)}</span></div>${b.note ? `<p class="small muted" style="margin-top:6px">“${esc(b.note)}”</p>` : ""}<div class="tutor-actions"><button class="btn btn-dark btn-sm" data-accept="${b.id}">${ic("i-check", "sm")} Accept</button><button class="btn btn-danger btn-sm" data-decline="${b.id}">Decline</button><button class="btn btn-ghost btn-sm" data-chat="${b.id}" data-side="tutor">${ic("i-chat", "sm")} Chat</button><button class="btn btn-ghost btn-sm" data-report-learner="${esc(b.learner || "Learner")}" aria-label="Report this learner">${ic("i-flag", "sm")}</button></div></div></div>`
          )
          .join("") +
        `</div>`
      : `<div class="empty">${ic("i-cal")}<b style="display:block;color:var(--pine3);font-family:var(--font-d);margin-bottom:4px">No pending requests</b>New learner requests appear here instantly.</div>`;
    wireTutor(box);
  } else if (S.tsTab === "students") {
    const by = {};
    mine.forEach((b) => {
      (by[b.learner] = by[b.learner] || []).push(b);
    });
    const names = Object.keys(by);
    box.innerHTML = names.length
      ? `<div style="display:flex;flex-direction:column;gap:12px">` +
        names
          .map((n) => {
            const bs = by[n],
              last = bs[0];
            return `<div class="card" style="display:flex;gap:14px;align-items:flex-start;padding:20px"><div class="avatar" style="background:linear-gradient(135deg,#ff7a59,#ffb020)">${esc(initials(n))}</div><div style="flex:1;min-width:0"><h3 style="font-size:16px">${esc(n)}</h3><div class="tutor-stats" style="margin-top:6px"><span><b>${bs.length}</b> sessions</span><span>${esc([...new Set(bs.map((b) => b.subject))].join(", "))}</span><span>Next: ${esc(last.slot)}</span></div><div class="tutor-actions"><button class="btn btn-dark btn-sm" data-chat="${last.id}" data-side="tutor">${ic("i-chat", "sm")} Message</button><button class="btn btn-ghost btn-sm" data-report-learner="${esc(n)}" aria-label="Report this learner" title="Report">${ic("i-flag", "sm")}</button><span class="chip ${last.status === "Confirmed" ? "green" : last.status === "Declined" ? "red" : "amber"}">${esc(last.status)}</span></div></div></div>`;
          })
          .join("") +
        `</div>`
      : `<div class="empty">${ic("i-users")}<b style="display:block;color:var(--pine3);font-family:var(--font-d);margin-bottom:4px">No students yet</b>They appear after their first booking.</div>`;
    wireTutor(box);
  } else if (S.tsTab === "schedule") {
    /* The availability engine: the week as a grid, the bookings that already sit
       in it, and the two rules that fill it in one click. Turning a cell on is
       what publishes that window to learners — nothing else does. */
    const slots = new Set(S.tutorSlots[t.id] || t.grid || []);
    const mine = S.bookings.filter((x) => x.tutorId === t.id && x.status === "Confirmed");
    const dayOf = (slot) => (SCHED_DAYS.find((d) => new RegExp("\\b" + d).test(slot || "")) || "").trim();
    const bandOf = (slot) => {
      const m = String(slot || "").match(/(\d{1,2})[:.]\d{2}\s*(AM|PM)?/i);
      if (!m) return -1;
      let h = +m[1];
      const ap = (m[2] || "").toUpperCase();
      if (ap === "PM" && h < 12) h += 12;
      if (ap === "AM" && h === 12) h = 0;
      return h < 10 ? 0 : h < 14 ? 1 : h < 16 ? 2 : h < 18 ? 3 : 4;
    };
    const grid = {};
    mine.forEach((b) => {
      const d = dayOf(b.slot),
        i = bandOf(b.slot);
      if (d && i >= 0) grid[d + "|" + SCHED_BANDS[i]] = b;
    });
    const cellCount = SCHED_DAYS.length * SCHED_BANDS.length;
    const open = slots.size;
    const booked = mine.length;
    const fill = Math.min(100, Math.round((booked / Math.max(1, booked + open)) * 100));
    const rules = S.tutorRules || (S.tutorRules = { evenings: false, weekends: false });
    const ruleCells = {
      evenings: SCHED_DAYS.slice(0, 5).flatMap((d) => [SCHED_BANDS[3], SCHED_BANDS[4]].map((b2) => d + "|" + b2)),
      weekends: ["Sat", "Sun"].flatMap((d) => SCHED_BANDS.map((b2) => d + "|" + b2))
    };
    const cellHTML = (d, band) => {
      const k = d + "|" + band;
      const b2 = grid[k];
      if (b2)
        return `<button class="avail-cell booked" data-open="${b2.id}" title="Open the room"><span class="avail-tag">Confirmed</span><b>${esc(
          (b2.learner || "Learner").split(" ")[0]
        )}</b><small>${esc(b2.subject || "Session")}</small></button>`;
      if (slots.has(k))
        return `<button class="avail-cell open" data-cell="${k}"><span class="avail-tag">Open</span><b>Bookable</b><small>tap to close</small></button>`;
      return `<button class="avail-cell" data-cell="${k}"><span>Closed</span></button>`;
    };
    box.innerHTML = `<div class="grid g4" style="margin-bottom:16px">
        <div class="card kpi"><div class="kpi-lab">Booked this week</div><div class="kpi-num">${booked}</div><div class="kpi-foot">${mine.length ? "Confirmed sessions" : "Nothing confirmed yet"}</div></div>
        <div class="card kpi"><div class="kpi-lab">Open slots</div><div class="kpi-num">${open}</div><div class="kpi-foot">of ${cellCount} windows</div></div>
        <div class="card kpi"><div class="kpi-lab">Fill rate</div><div class="kpi-num">${fill}%</div><div class="kpi-foot">${booked} booked · ${open} open</div></div>
        <div class="card kpi"><div class="kpi-lab">Published rate</div><div class="kpi-num" style="font-size:24px">KES ${(S.tutorRate || t.rate).toLocaleString()}</div><div class="kpi-foot">per slot · no payment in-app</div></div>
      </div>
      <div class="card" style="padding:14px 14px 8px;margin-bottom:16px">
        <div class="sec-head" style="margin-bottom:10px"><div><h3>Week grid</h3><p class="tiny muted">Tap a closed window to publish it, an open one to close it, a confirmed one to open the room.<span class="avail-swipe"> Swipe the grid sideways for the rest of the week.</span></p></div>
          <span class="chip ${open ? "green" : "amber"}">${open ? open + " windows published" : "No windows published"}</span></div>
        <div class="avail-grid">
          <div class="avail-corner">Hour</div>
          ${SCHED_DAYS.map((d) => `<div class="avail-day"><b>${d}</b><small>${[...Array(SCHED_DAYS.length)].length ? "" : ""}</small></div>`).join("")}
          ${SCHED_BANDS.map(
            (band) => `<div class="avail-band">${esc(band)}</div>${SCHED_DAYS.map((d) => cellHTML(d, band)).join("")}`
          ).join("")}
        </div>
        <div class="avail-legend">
          <span><i class="lg booked"></i> Confirmed &amp; room open</span>
          <span><i class="lg open"></i> Open &amp; bookable</span>
          <span><i class="lg"></i> Closed</span>
        </div>
      </div>
      <div class="grid g2" style="align-items:start">
        <div class="card"><div class="sec-head"><div><h3>Recurring availability rules</h3><p class="tiny muted">One switch publishes a whole block; every window stays editable above.</p></div></div>
          <label class="rule-row"><span><b>Weekday evenings</b><small>Mon–Fri · 4–8 PM</small></span><input type="checkbox" data-rule="evenings"${rules.evenings ? " checked" : ""}></label>
          <label class="rule-row"><span><b>Weekend intensives</b><small>Sat &amp; Sun · 8 AM–8 PM</small></span><input type="checkbox" data-rule="weekends"${rules.weekends ? " checked" : ""}></label>
          <p class="tiny muted" style="margin-top:10px">${ic("i-info", "sm")} A rule only writes the grid — nothing is promised to a learner until they request a slot and you confirm it.</p>
        </div>
        <div class="card"><div class="sec-head"><div><h3>Booking rules</h3><p class="tiny muted">The same four on every session.</p></div></div>
          <div class="ac-list">
            ${[
              ["i-clock", "15-minute buffer", "Standing rule between calls — the grid leaves the gap."],
              ["i-shield", "Guardian notice", "Under-18 learners need a guardian aware of the slot."],
              ["i-lock", "No contact details", "Requests and chat block numbers, handles and links."],
              ["i-coins", "No money in-app", "No fee is taken or held; the rate is published only."]
            ]
              .map(
                ([i2, ttl, txt]) =>
                  `<div class="ac-li"><span class="ac-dot green">${ic(i2)}</span><div class="ac-mid"><b>${esc(ttl)}</b><span>${esc(txt)}</span></div></div>`
              )
              .join("")}
          </div>
        </div>
      </div>`;
    const rerender = () => renderTspace();
    $$("[data-cell]", box).forEach((cell) =>
      cell.addEventListener("click", () => {
        const k = cell.dataset.cell;
        const cur = new Set(S.tutorSlots[t.id] || t.grid || []);
        if (cur.has(k)) cur.delete(k);
        else cur.add(k);
        S.tutorSlots[t.id] = [...cur];
        save();
        toast(cur.has(k) ? "Published " + k.replace("|", " · ") : "Closed " + k.replace("|", " · "), "i-cal");
        rerender();
      })
    );
    $$("[data-open]", box).forEach((cell) =>
      cell.addEventListener("click", () => go("room", { b: cell.dataset.open }))
    );
    $$("[data-rule]", box).forEach((sw) =>
      sw.addEventListener("change", () => {
        const on = sw.checked;
        S.tutorRules[sw.dataset.rule] = on;
        const cur = new Set(S.tutorSlots[t.id] || t.grid || []);
        ruleCells[sw.dataset.rule].forEach((k) => (on ? cur.add(k) : cur.delete(k)));
        S.tutorSlots[t.id] = [...cur];
        save();
        toast(on ? "Block published — every window is editable" : "Block cleared", "i-cal");
        rerender();
      })
    );
  } else if (S.tsTab === "sessions") {
    const done = mine.filter((b) => b.status === "Completed");
    const earned = done.reduce((sum, b) => sum + sessionFee(b, t), 0);
    const weekStart = Date.now() - 7 * 864e5;
    const thisWeek = done.filter((b) => (b.completedAt || 0) >= weekStart);
    box.innerHTML = `<div class="grid g4" style="margin-bottom:16px">
      <div class="card kpi" style="padding:18px"><div class="kpi-num">${done.length}</div><div class="kpi-lab" style="margin-top:6px">Sessions completed</div></div>
      <div class="card kpi" style="padding:18px"><div class="kpi-num" style="font-size:24px">KES ${earned.toLocaleString()}</div><div class="kpi-lab" style="margin-top:6px">Logged value (pilot rate)</div></div>
      <div class="card kpi" style="padding:18px"><div class="kpi-num">${thisWeek.length}</div><div class="kpi-lab" style="margin-top:6px">Last 7 days</div></div>
      <div class="card kpi" style="padding:18px"><div class="kpi-num">${mine.length - done.length}</div><div class="kpi-lab" style="margin-top:6px">Still open</div></div>
    </div>
    <div class="card" style="padding:8px 6px"><div class="table-scroll"><table class="tbl" style="min-width:600px"><thead><tr><th>Student</th><th>Subject</th><th>Slot</th><th>Status</th><th style="text-align:right">Fee</th><th></th></tr></thead><tbody>
    ${mine.length ? mine.map((b) => `<tr><td><b style="color:var(--pine3)">${esc(b.learner)}</b></td><td>${esc(b.subject)}</td><td class="tiny muted">${esc(b.slot)}</td><td><span class="chip ${b.status === "Completed" ? "green" : b.status === "Confirmed" ? "green" : b.status === "Declined" ? "red" : "amber"}">${esc(b.status)}</span></td><td style="text-align:right;font-family:var(--font-d);font-weight:800">KES ${b.status === "Confirmed" || b.status === "Completed" ? sessionFee(b, t).toLocaleString() : 0}</td><td style="text-align:right">${b.status === "Confirmed" ? `<button class="btn btn-lime btn-sm" data-complete="${b.id}">${ic("i-check", "sm")} Mark done</button>` : b.status === "Completed" ? `<span class="tiny muted">${esc(new Date(b.completedAt || Date.now()).toLocaleDateString("en-KE", { day: "numeric", month: "short" }))}</span>` : ""}</td></tr>`).join("") : `<tr><td colspan="6" class="small muted" style="padding:20px;text-align:center">No sessions yet. Accept a request and it appears here.</td></tr>`}
    </tbody></table></div></div>
    ${
      mine.length
        ? `<div class="sec-head" style="margin-top:18px"><div><h3>Session dossiers</h3>
             <p class="tiny muted">What was asked for, what was covered and what was written down — the record the learner keeps too.</p></div></div>
           <div class="grid g2">${mine
             .slice(0, 4)
             .map((b) => {
               const total = Number(b.focusTotal) || 0;
               const ticked = Array.isArray(b.done) ? b.done.length : 0;
               const pct = total ? Math.round((ticked / total) * 100) : 0;
               return `<div class="card dossier-card">
                 <div class="dossier-top"><b>${esc(b.learner || "Learner")}</b>
                   <span class="chip ${b.status === "Completed" ? "green" : b.status === "Confirmed" ? "green" : "amber"}">${esc(b.status || "Requested")}</span></div>
                 <p class="tiny muted">${esc(b.subject || "")}${b.slot ? " · " + esc(b.slot) : ""}</p>
                 <div class="dossier-ask"><span class="tiny muted">Asked for</span><p>${esc(b.note || "No focus note was left.")}</p></div>
                 <div class="dossier-cov"><span class="tiny muted">Focus covered</span>
                   <div class="bar"><i style="width:${pct}%"></i></div>
                   <small>${total ? ticked + " of " + total + " (" + pct + "%)" : "the learner has not opened the room yet"}</small></div>
                 <div class="dossier-foot">${b.notes ? `<span class="chip green">${ic("i-file", "sm")} notes written</span>` : `<span class="chip">no notes yet</span>`}
                   <button class="btn btn-ghost btn-sm" data-open-room="${b.id}">${ic("i-chat", "sm")} Open dossier</button></div>
               </div>`;
             })
             .join("")}</div>`
        : ""
    }
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
      <button class="btn btn-ghost btn-sm" id="tsExport">${ic("i-download", "sm")} Export ledger</button>
      <span class="chip" style="font-size:10.5px">${done.length} completed · ${mine.length} total</span>
    </div>
    <div class="alert-mock" style="margin-top:14px">${ic("i-info", "sm")} This is a planning ledger — <b>payments are not live</b>. Fees use your published rate, and marking a session done tells the learner to leave a review.</div>`;
    $$("[data-open-room]", box).forEach((btn) =>
      btn.addEventListener("click", () => go("room", { b: btn.dataset.openRoom }))
    );
    const ex = $("#tsExport", box);
    if (ex)
      ex.addEventListener("click", () => {
        const rows = [["Date", "Student", "Subject", "Slot", "Status", "Fee KES"]].concat(
          mine.map((b) => [
            new Date(b.completedAt || b.ts || Date.now()).toISOString().slice(0, 10),
            b.learner || "",
            b.subject || "",
            b.slot || "",
            b.status || "",
            String(b.status === "Confirmed" || b.status === "Completed" ? sessionFee(b, t) : 0)
          ])
        );
        if (saveFile("pathfinder-session-ledger.csv", toCSV(rows))) toast("Ledger exported", "i-download");
      });
    wireTutor(box);
  } else {
    const sub = (S.verifySub || {})[t.id] || {};
    box.innerHTML = `<div class="grid g2" style="align-items:start"><div class="card" style="display:flex;gap:16px;align-items:flex-start">${tutorAvatar(t, 64)}<div style="min-width:0;flex:1"><h3 style="font-size:19px">${esc(t.name)}${SESSION.demo ? ' <span class="chip demo">DEMO</span>' : ""}</h3><div class="prog-chips">${t.subjects.map((s) => `<span class="chip lime">${esc(s)}</span>`).join("")}</div><p class="small muted" style="margin-top:10px">${esc(t.bio) || "Add a bio so learners know how you teach."}</p><div class="tutor-stats" style="margin-top:10px"><span class="rate-tag">KES ${S.tutorRate || t.rate}/hr</span><span><span class="star">★</span> <b>${t.rating}</b></span><span>${esc(t.area)}</span></div></div></div><div class="card"><span class="eyebrow">Verification record</span><h3 style="font-size:18px;margin:8px 0 4px">What learners see</h3>${[
      ["tsc", "TSC registration"],
      ["id", "National ID"],
      ["conduct", "Certificate of good conduct"],
      ["safe", "Safeguarding training"]
    ]
      .map(([k, ttl]) => {
        const v = checksOf(t)[["tsc", "id", "conduct", "safe"].indexOf(k)];
        const doc = docOf(t.id, k);
        const state = v
          ? '<span class="chip green">Verified</span>'
          : doc
            ? '<span class="chip amber">With the reviewer</span>'
            : '<span class="chip amber">Awaiting reviewer</span>';
        return `<div class="checkrow"><span class="ck ${v ? "done" : doc ? "sent" : "wait"}">${v ? "✓" : doc ? "↑" : "…"}</span>
          <div style="min-width:0;flex:1"><b style="font-size:14.5px;color:var(--pine3)">${ttl}</b>
            <p class="tiny muted">${doc ? `${ic("i-file", "sm")} ${esc(doc.name)} · ${docSize(doc.size)} · uploaded ${esc(new Date(doc.ts).toLocaleDateString("en-KE", { day: "numeric", month: "short" }))}${doc.data ? "" : " (details only)"}` : v ? "Recorded by the reviewer." : "Upload a photo or PDF of the document."}</p>
          </div>${state}
          ${v ? "" : `<button class="btn btn-ghost btn-sm" data-vsub="${k}:${esc(ttl)}">${ic(doc ? "i-refresh" : "i-file", "sm")} ${doc ? "Replace" : "Upload"}</button>`}</div>`;
      })
      .join("")}
      ${Object.keys(sub || {}).length ? `<div class="ac-note" style="margin-top:12px">${ic("i-check", "sm")} ${Object.keys(sub).length} record${Object.keys(sub).length > 1 ? "s" : ""} submitted — an admin reviewer still has to record the check before the badge shows.</div>` : ""}<p class="tiny muted" style="margin-top:12px">${ic("i-info", "sm")} Only an admin records a check — nothing is claimed as verified until a reviewer confirms it.</p></div></div>`;
    wireTutor(box);
  }
}
/* A session's fee is derived, never typed in: the published hourly rate for a
   2-hour slot, capped to the pilot band. */
function sessionFee(b, t) {
  const rate = Math.min(600, Math.max(350, Number(S.tutorRate) || (t && t.rate) || 450));
  return Math.round(rate * 2);
}
function completeSession(id) {
  const bk = S.bookings.find((x) => x.id === id);
  if (!bk) return;
  if (bk.status !== "Confirmed") {
    toast("Only a confirmed session can be completed", "i-info");
    return;
  }
  bk.status = "Completed";
  bk.completedAt = Date.now();
  if (typeof push === "function") push("booking", bk);
  S.sessionLog = S.sessionLog || [];
  S.sessionLog.unshift({
    id: "s" + Date.now(),
    bookingId: bk.id,
    learner: bk.learner,
    subject: bk.subject,
    slot: bk.slot,
    fee: sessionFee(bk, currentTutor()),
    ts: Date.now()
  });
  save();
  if (typeof addNote === "function")
    addNote({
      to: "student",
      kind: "request",
      from: "Tutor · " + (SESSION ? SESSION.name.split(" ")[0] : "Tutor"),
      title: "Session completed",
      body: `${bk.subject} · ${bk.slot}. Leave a review so other learners know how it went.`,
      link: "tutors"
    });
  renderTspace();
  toast("Session marked complete — the learner can review it", "i-check");
}

function wireTutor(scope) {
  $$("[data-accept]", scope).forEach((b) =>
    b.addEventListener("click", () => {
      const bk = S.bookings.find((x) => x.id === +b.dataset.accept);
      if (!bk) return;
      bk.status = "Confirmed";
      S.msgs[bk.id] = S.msgs[bk.id] || [];
      S.msgs[bk.id].push({
        from: "tutor",
        text: `Hi ${String(bk.learner).split(" ")[0]}! Confirmed your ${bk.subject} session — ${bk.slot}. Karibu!`,
        ts: Date.now()
      });
      if (typeof addNote === "function")
        addNote({
          to: "student",
          kind: "request",
          from: "Tutor · " + (SESSION ? SESSION.name.split(" ")[0] : "Tutor"),
          title: "Session confirmed",
          body: `${bk.subject} · ${bk.slot} is confirmed. Mesazeni ndani ya app.`,
          link: "tutors"
        });
      if (typeof push === "function") push("booking", bk);
      save();
      renderTspace();
      toast("Session confirmed — learner notified", "i-check");
    })
  );
  $$("[data-decline]", scope).forEach((b) =>
    b.addEventListener("click", () => {
      const bk = S.bookings.find((x) => x.id === +b.dataset.decline);
      if (!bk) return;
      bk.status = "Declined";
      S.msgs[bk.id] = S.msgs[bk.id] || [];
      S.msgs[bk.id].push({
        from: "tutor",
        text: `Hi — I can't make ${bk.slot}. Please pick another slot. Asante!`,
        ts: Date.now()
      });
      if (typeof push === "function") push("booking", bk);
      save();
      renderTspace();
      toast("Declined — learner notified", "i-info");
    })
  );
  $$("[data-complete]", scope).forEach((b) => b.addEventListener("click", () => completeSession(+b.dataset.complete)));
  $$("[data-report-learner]", scope).forEach((r) =>
    r.addEventListener("click", () => reportPersonModal({ kind: "learner", name: r.dataset.reportLearner }))
  );
  $$("[data-chat]", scope).forEach((b) =>
    b.addEventListener("click", () => openChat(+b.dataset.chat, b.dataset.side || "tutor"))
  );
  $$("[data-vsub]", scope).forEach((b) =>
    b.addEventListener("click", () => {
      const [k, ...rest] = b.dataset.vsub.split(":");
      const label = rest.join(":");
      const t = currentTutor();
      if (!t) return;
      openModal(`<div style="display:flex;gap:12px;align-items:center;margin-bottom:8px"><span class="tile lav">${ic("i-file", "lg")}</span>
      <div style="flex:1;min-width:0"><h3 style="font-size:18px">${esc(label)}</h3><p class="tiny muted">Reference only — the admin reviewer records the check. Nothing is published until they do.</p></div>
      <button class="modal-x" data-close>${ic("i-x")}</button></div><div class="divider"></div>
      <label class="flab" for="vRef">Reference or certificate number</label>
      <input class="input" id="vRef" maxlength="60" placeholder="e.g. TSC/2019/004321 or certificate serial">
      <label class="flab" style="margin-top:12px">The document itself</label>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" class="btn btn-line btn-sm" id="vCamBtn">${ic("i-camera", "sm")} Take a photo</button>
        <input type="file" id="vCam" accept="image/*" capture="environment" hidden aria-describedby="vFileHelp">
        <label class="btn btn-ghost btn-sm" for="vFile">${ic("i-upload", "sm")} Choose a file</label>
        <input type="file" id="vFile" accept="image/*,application/pdf" hidden aria-describedby="vFileHelp">
      </div>
      <p class="tiny muted" id="vFileHelp" style="margin-top:6px">A clear photo or a PDF up to 1.6&nbsp;MB. Photos are shrunk before they are stored, and the file stays on this device — the admin reviewer opens it from the console.</p>
      <div id="vFileState" style="margin-top:8px"></div>
      <label class="flab" for="vNote" style="margin-top:12px">Note for the reviewer (optional)</label>
      <textarea class="input" id="vNote" rows="2" maxlength="160" placeholder="Where to confirm it, or when it expires."></textarea>
      <div class="alert-violet" style="margin-top:12px;font-size:13px">${ic("i-lock", "sm")} Never type a password, PIN or full ID number here. A reference is enough to start the check.</div>
      <div style="display:flex;gap:10px;margin-top:16px"><button class="btn btn-ghost" data-close>Cancel</button>
        <button class="btn btn-lime" id="vSend" style="margin-left:auto">${ic("i-send", "sm")} Submit to reviewer</button></div>`);
      let picked = null;
      if ($("#vCamBtn"))
        $("#vCamBtn").addEventListener("click", async () => {
          if (typeof pfCameraSupported !== "function" || !pfCameraSupported()) {
            $("#vCam").click();
            return;
          }
          const opened = await pfOpenCamera({
            facing: "environment",
            square: false,
            maxSide: 1200,
            title: "Photograph the document",
            hint: "Lay it flat and fill the frame. Shrink it on screen if it is a whole page.",
            onShot: (url) => {
              picked = photoToDoc(url, "camera photo");
              $("#vFileState").innerHTML =
                `<div class="alert-green" style="font-size:12.5px">${ic("i-check", "sm")} <b>Camera photo</b> · ${docSize(picked.size)} attached</div>`;
            }
          });
          if (!opened) $("#vCam").click();
        });
      ["#vFile", "#vCam"].forEach((sel) =>
        $(sel).addEventListener("change", (ev) => {
          const f = ev.target.files && ev.target.files[0];
          picked = null;
          $("#vFileState").innerHTML = "";
          if (!f) return;
          $("#vFileState").innerHTML = `<span class="chip">${ic("i-clock", "sm")} Reading ${esc(f.name)}…</span>`;
          readDocFile(f, (doc) => {
            picked = doc;
            $("#vFileState").innerHTML =
              `<div class="alert-green" style="font-size:12.5px">${ic("i-check", "sm")} <b>${esc(doc.name)}</b> · ${docSize(doc.size)}${doc.data ? " attached" : " — " + esc(doc.note || "details only")}</div>`;
          });
        })
      );
      $("#vSend").addEventListener("click", () => {
        const ref = $("#vRef").value.trim();
        if (ref.length < 4) {
          toast("Add a reference the reviewer can check", "i-info");
          return;
        }
        S.verifySub = S.verifySub || {};
        S.verifySub[t.id] = S.verifySub[t.id] || {};
        S.verifySub[t.id][k] = { ref, note: $("#vNote").value.trim(), ts: Date.now(), doc: picked ? picked.name : "" };
        if (picked) {
          S.verifyDocs = S.verifyDocs || {};
          S.verifyDocs[t.id] = S.verifyDocs[t.id] || {};
          S.verifyDocs[t.id][k] = Object.assign({}, picked, { ts: Date.now(), status: "pending", ref });
        }
        save();
        closeModal();
        renderTspace();
        if (typeof addNote === "function")
          addNote({
            to: "admin",
            kind: "system",
            from: "Tutor · " + (SESSION ? SESSION.name.split(" ")[0] : "Tutor"),
            title: "Evidence submitted: " + label,
            body:
              ref +
              (picked ? " · " + picked.name + " (" + docSize(picked.size) + ") attached" : " · no file attached") +
              " — open Users & roles to review it.",
            link: "admin-users"
          });
        toast("Sent to the reviewer — the badge appears once they record it", "i-send");
      });
    })
  );
}

/* ---------- page boot ---------- */
const TSTAB = document.body.dataset.tstab;
if (TSTAB) S.tsTab = TSTAB;
/* ?tab=requests from a sidebar row or a dashboard link */
const TSQ = new URLSearchParams(location.search).get("tab");
if (TSQ && TS_SECTIONS.some(([k]) => k === TSQ)) S.tsTab = TSQ;
if (guard("tutor")) {
  renderTspace();
  reveal();
}
