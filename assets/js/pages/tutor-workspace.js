/* Tutor workspace: dashboard, students, schedule, session log, verification. */
/* ---------- Tutor workspace ---------- */
/* Which key this account's evidence is filed under. Registration leaves
   tutorId empty, so an unlinked tutor is "tx-<account>"; once the account has
   been given a tutor id that one wins. Both keys are read, because a paper
   filed before a link existed must not vanish after it — which is exactly how
   "verification does not work" happens. */
function pfTutorKeys() {
  if (!SESSION) return [];
  const out = [];
  if (SESSION.tutorId) out.push(String(SESSION.tutorId));
  if (SESSION.id) out.push("tx-" + SESSION.id);
  return out.filter((k, i, a) => k && a.indexOf(k) === i);
}
function pfTutorHasRecords(tid) {
  const rows = (obj) => Object.keys((obj || {})[tid] || {}).length > 0;
  return rows(S.verifySub) || rows(S.verifyDocs) || rows(S.verify);
}
/* A real deployment: the record is the row in tutor_profiles, and if there is
   no row the tutor is told so instead of being handed a made-up one. Nothing
   here invents a rating, a subject list or a session count. */
function pfLiveTutor() {
  return typeof pfLiveDeploy === "function" && pfLiveDeploy() && SESSION && SESSION.token && !SESSION.demo;
}
function pfPendingTutorRecord(key) {
  return {
    id: key,
    name: SESSION.name || "",
    /* what they told us when they signed up to teach, never an invention */
    subjects: Array.isArray(SESSION.subjects) ? SESSION.subjects.slice() : [],
    area: SESSION.county || "",
    mode: "both",
    rate: Math.round(Number((S.rates || {})[key]) || Number(SESSION.rate) || 450),
    rating: null,
    sessions: 0,
    bio: "",
    checks: {},
    grid: [],
    slots: [],
    c1: "#0e7490",
    c2: "#67e8f9",
    pending: true
  };
}
function currentTutor() {
  if (!SESSION || SESSION.role !== "tutor") return null;
  if (pfLiveTutor()) {
    const live = typeof PF_LIVE_SELF_TUTOR !== "undefined" ? PF_LIVE_SELF_TUTOR : null;
    if (live) return live;
    return pfPendingTutorRecord(SESSION.tutorId || "tx-" + SESSION.id);
  }
  const keys = pfTutorKeys();
  /* the key that actually holds a record wins; otherwise the account's own */
  const key = keys.find(pfTutorHasRecords) || keys[0] || "tx-anon";
  return (
    PF_TUTORS.find((t) => t.id === key) || {
      /* one record per account: "tx" alone meant every unlinked tutor on one
         phone shared a set of uploaded papers */
      id: key,
      name: SESSION.name,
      subjects: ["Mathematics"],
      area: SESSION.county || "Kenya",
      mode: "both",
      /* a tutor with no shipped record starts at 450, or at the rate they set */
      rate: Math.round(Number((S.rates || {})[key]) || 450),
      rating: 4.5,
      sessions: 0,
      resp: "~3 hrs",
      bio: "",
      checks: {},
      grid: [],
      slots: [],
      c1: "#0e7490",
      c2: "#67e8f9"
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
  ["sessions", "Session log", "i-file", "tutor-sessions", null],
  /* the fifth thing a tutor needs is their own record: the rate they charge,
     what they teach, and how a learner reaches them. It used to be settable
     once, during sign-up, and never again. */
  ["me", "My profile", "i-user", "tspace", { tab: "me" }]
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
/* What a session is worth in the ledger: nothing until the length is agreed, and
   the pinned figure once it has run — the same number the learner is asked for. */
function ledgerFee(b, t) {
  /* nothing is agreed while a request is open, so there is no figure yet */
  if (b.status === "Requested" || b.status === "Declined") return 0;
  if (typeof pfSessFee === "function") return pfSessFee(b);
  return sessionFee(b, t);
}

/* The ledger is a record, not a control room: it never starts or stops a session
   (the call does that) — it says where to go next, in the same words the learner
   reads. */
function tutorDoorHTML(b) {
  /* the row's id, not the device's: the room only knows the row */
  const call = urlFor("lesson", { b: typeof pfCallId === "function" ? pfCallId(b) : b.id });
  const day = (ts) => esc(new Date(ts || Date.now()).toLocaleDateString("en-KE", { day: "numeric", month: "short" }));
  if (typeof pfIsClosed === "function" && pfIsClosed(b)) return "";
  if (typeof pfSessRunning === "function" && pfSessRunning(b))
    return `<a class="btn btn-lime btn-sm" href="${call}">${ic("i-video", "sm")} Return to the call</a>`;
  if (typeof pfSessEnded === "function" && pfSessEnded(b) && typeof pfIsPaid === "function" && !pfIsPaid(b))
    return `<a class="btn btn-lime btn-sm" href="${call}">${ic("i-check", "sm")} Agree the fee</a>`;
  if (b.status === "Completed" || (typeof pfIsPaid === "function" && pfIsPaid(b)))
    return `<span class="tiny muted">${day(b.completedAt || b.endedAt)}</span>`;
  if (b.status === "Confirmed")
    return `<a class="btn btn-ghost btn-sm" href="${call}">${ic("i-video", "sm")} Join the call</a>`;
  return "";
}
/* A tutor sets the fee for one session.
   The published hourly rate is the default, and it stays the default. This is
   for the exceptions: two papers in one sitting, a slot the learner asked to
   extend, a family paying a different figure. The number is clamped to the
   platform's own range, the learner sees it on the session before they pay, and
   the tutor is told what they keep after commission — the same arithmetic the
   payout uses. */
function openSessionFee(id) {
  const b = (S.bookings || []).find((x) => String(x.id) === String(id));
  if (!b) return;
  const t = currentTutor();
  const cutPc = typeof pfCommissionPct === "function" ? pfCommissionPct() : 10;
  const suggested = Math.round((Number(t.rate) || 450));
  const now = Number(b.sessionFee) || "";
  const min = typeof PF_SESSION_FEE_MIN === "number" ? PF_SESSION_FEE_MIN : 100;
  const max = typeof PF_SESSION_FEE_MAX === "number" ? PF_SESSION_FEE_MAX : 20000;
  openModal(`<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
      <span class="tile lime">${ic("i-coins", "lg")}</span>
      <div style="flex:1;min-width:0"><h3 style="font-size:18px">Fee for this session</h3>
        <p class="tiny muted">${esc(b.learner || "Learner")} · ${esc(b.subject || "session")}${b.slot ? " · " + esc(b.slot) : ""}</p></div>
      <button class="modal-x" data-close>${ic("i-x")}</button></div>
    <label class="flab" for="sessFee">Total for this session (KES)</label>
    <input class="input" id="sessFee" type="number" inputmode="numeric" min="${min}" max="${max}" step="10" value="${now || suggested}" placeholder="${suggested}">
    <div class="fee-preview" id="feePreview"></div>
    <p class="tiny muted" style="margin-top:10px">${ic("i-info", "sm")} Your published rate is <b>KES ${suggested}/hr</b>, which is what a new booking will quote. This figure applies to this session only, and the learner sees it before they pay.</p>
    <div style="display:flex;gap:8px;margin-top:14px">
      ${now ? `<button class="btn btn-ghost" id="feeReset">Use my rate</button>` : ""}
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-lime" id="feeSave" style="margin-left:auto">${ic("i-check", "sm")} Save fee</button>
    </div>`);
  const input = $("#sessFee");
  const preview = () => {
    const v = Math.round(Number(input.value) || 0);
    const keep = Math.max(0, v - Math.round((v * cutPc) / 100));
    const box = $("#feePreview");
    if (box)
      box.innerHTML = `<div><span>Learner pays</span><b>KES ${v.toLocaleString()}</b></div>
        <div><span>PathFinder keeps ${cutPc}%</span><b>KES ${(v - keep).toLocaleString()}</b></div>
        <div class="strong"><span>You receive</span><b>KES ${keep.toLocaleString()}</b></div>`;
  };
  if (input) {
    input.addEventListener("input", preview);
    input.focus();
    preview();
  }
  /* named `commit`, not `save`: a local called `save` shadowed the state
     writer and called itself until the stack ran out */
  const commit = () => {
    const v = Math.round(Number(input.value) || 0);
    if (!Number.isFinite(v) || v < min || v > max)
      return toast("Enter a fee between KES " + min + " and " + max, "i-info");
    b.sessionFee = v;
    b.sessionFeeBy = "tutor";
    b.sessionFeeAt = Date.now();
    save();
    if (typeof sb !== "undefined" && sb.live && sb.live() && sb.patch && b.dbId)
      sb.patch("bookings", { id: b.dbId }, { fee_kes: v }).catch(() => {});
    closeModal();
    renderTspace();
    toast("Fee for this session set to KES " + v.toLocaleString(), "i-check");
  };
  if ($("#feeSave")) $("#feeSave").addEventListener("click", commit);
  if ($("#feeReset"))
    $("#feeReset").addEventListener("click", () => {
      delete b.sessionFee;
      delete b.sessionFeeBy;
      save();
      closeModal();
      renderTspace();
      toast("Back to your published rate", "i-check");
    });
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
  /* A real tutor whose record was never created: say so, and show the way to
     create it. Before this the page invented subjects and a 4.5 rating. */
  if (t && t.pending && S.tsTab !== "me") {
    if ($("#tsSub")) $("#tsSub").textContent = t.area || "No tutor record yet";
    box.innerHTML = `<div class="card" style="max-width:640px;margin:0 auto">
      <div class="sec-head"><div><h3>Your tutor record is not created yet</h3>
        <p class="tiny muted">Your account is a tutor account, but no directory record exists for it — so no learner can find you.</p></div></div>
      <p class="small muted">This is the record a learner sees: the subjects you teach, your area, your rate and your bio. Create it now and it appears in the directory straight away.</p>
      <div class="pp-acts" style="margin-top:16px"><button class="btn btn-lime" id="tsMakeRecord">${ic("i-user", "sm")} Create my tutor record</button>
      <button class="btn btn-ghost" data-tstab="me">Fill in my details first</button></div>
    </div>`;
    const mk = $("#tsMakeRecord");
    if (mk)
      mk.addEventListener("click", async () => {
        mk.disabled = true;
        const res = await tutorSelfSave({ area: SESSION.county || "", rate: Number((S.rates || {})[t.id]) || 450 });
        mk.disabled = false;
        if (!res || !res.ok) return toast("Could not create the record — try again", "i-info", true);
        toast("Record created — add your subjects so learners can find you", "i-check");
        S.tsTab = "me";
        renderTspace();
      });
    $$("[data-tstab]", box).forEach((b) => b.addEventListener("click", () => { S.tsTab = "me"; renderTspace(); }));
    return;
  }
  $("#tsTitle").textContent =
    {
      dash: "Overview",
      requests: "Requests",
      students: "My students",
      schedule: "Availability",
      sessions: "Session log & earnings",
      me: "My details",
      profile: "Verification"
    }[S.tsTab] || "Overview";
  $("#tsSub").textContent = t.subjects.join(" · ") + " · " + t.area;
  const mine = S.bookings.filter((b) => b.tutorId === t.id),
    pending = mine.filter((b) => b.status === "Requested"),
    confirmed = mine.filter((b) => b.status === "Confirmed");
  const vc = checksOf(t).filter(Boolean).length;
  const availSlots =
    S.tutorSlots[t.id] && S.tutorSlots[t.id].length ? S.tutorSlots[t.id].length : (t.grid || []).length;
  const cut = typeof pfCommissionPct === "function" ? pfCommissionPct() : 10;
  const gross = t.rate * (S.tutorHours || 4) * 4;
  const est = typeof pfTutorNet === "function" ? pfTutorNet(gross) : Math.round(gross * (1 - cut / 100));
  if (S.tsTab === "dash") {
    box.innerHTML = `<div class="alert-violet" style="margin-bottom:18px">${ic("i-shield", "sm")} <b>Safeguarding first.</b> Stay inside PathFinder: the chat filter blocks phone numbers, handles and links, every session is logged with its start and end time, and a report reaches a person. No guardian is notified — plan the lesson as if only the two of you are in it.</div>
    <div class="grid g4" style="margin-bottom:18px">
      <div class="card kpi" style="padding:20px"><div class="kpi-num">${confirmed.length + t.sessions}</div><div class="kpi-lab" style="margin-top:6px">Sessions logged</div></div>
      <div class="card kpi" style="padding:20px"><div class="kpi-num">${availSlots}</div><div class="kpi-lab" style="margin-top:6px">Weekly slots</div></div>
      <div class="card kpi" style="padding:20px"><div class="kpi-num" style="font-size:24px">KES ${est.toLocaleString()}</div><div class="kpi-lab" style="margin-top:6px">Est. monthly · after ${cut}%</div></div>
      <div class="card kpi" style="padding:20px"><div class="kpi-num">${vc}/4</div><div class="kpi-lab" style="margin-top:6px">Verification</div></div>
    </div>
    <div class="grid g2" style="align-items:start">
      <div class="card"><h3 style="font-size:17px;margin-bottom:6px">Incoming requests</h3>${pending.length ? pending.map((b) => `<div style="border:1.5px solid var(--line);border-radius:16px;padding:16px;margin-top:12px"><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><div class="avatar" style="width:38px;height:38px;flex-basis:38px;font-size:12px;background:linear-gradient(135deg,#ff7a59,#ffb020)">${esc(initials(b.learner))}</div><b style="font-family:var(--font-d)">${esc(b.learner)}</b><span class="status-pill req">Requested</span></div><p class="small muted" style="margin-top:8px"><b style="color:var(--pine3)">${esc(b.subject)}</b> · ${esc(b.slot)}</p>${b.note ? `<p class="tiny muted">“${esc(b.note)}”</p>` : ""}<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap"><button class="btn btn-dark btn-sm" data-accept="${b.id}">${ic("i-check", "sm")} Accept</button><button class="btn btn-danger btn-sm" data-decline="${b.id}">Decline</button><button class="btn btn-ghost btn-sm" data-chat="${b.id}" data-side="tutor">${ic("i-chat", "sm")}</button><button class="btn btn-ghost btn-sm" data-report-learner="${esc(b.learner || "Learner")}" aria-label="Report this learner">${ic("i-flag", "sm")}</button></div></div>`).join("") : `<div class="empty" style="margin-top:12px;padding:26px">${ic("i-check")}<b style="display:block;color:var(--pine3);font-family:var(--font-d)">Queue clear</b>No pending requests right now.</div>`}</div>
      <div class="card"><h3 style="font-size:17px;margin-bottom:6px">Your rate</h3>
        <p class="small muted" style="margin-bottom:14px">Learners see this on your card and it is what a lesson is priced at. PathFinder keeps <b>${cut}%</b> of each settled lesson; you receive <b id="rateNet">KES ${(typeof pfTutorNet === "function" ? pfTutorNet(t.rate) : Math.round(t.rate * (1 - cut / 100))).toLocaleString()}</b> an hour.</p>
        <div class="grid g2" style="gap:12px"><div><label class="flab" for="estRate">Hourly rate (KES)</label><input class="input" id="estRate" type="number" min="${typeof PF_RATE_MIN === "number" ? PF_RATE_MIN : 300}" max="${typeof PF_RATE_MAX === "number" ? PF_RATE_MAX : 2500}" step="50" value="${t.rate}"></div><div><label class="flab" for="estHrs">Hours / week</label><input class="input" id="estHrs" type="number" min="1" max="40" value="${S.tutorHours || 4}"></div></div>
        <div class="pine-panel" style="padding:18px;border-radius:16px;margin-top:14px"><div class="kpi-lab" style="color:#e4efe9">You keep, per month (4 wks, after ${cut}%)</div><div style="font-family:var(--font-d);font-weight:800;font-size:30px;margin-top:4px" id="estOut">KES ${est.toLocaleString()}</div><div class="tiny" style="color:#c9dcd2;margin-top:2px" id="estGross">Billed ${"KES " + gross.toLocaleString()} · PathFinder ${"KES " + Math.round(gross * (cut / 100)).toLocaleString()}</div></div>
      </div>
    </div>`;
    wireTutor(box);
    let rateTimer = null;
    const saveRate = (r) => {
      if (!pfLiveTutor() || typeof tutorSelfSave !== "function") return;
      clearTimeout(rateTimer);
      /* a keystroke per save would hammer the row; one write when they stop */
      rateTimer = setTimeout(() => {
        tutorSelfSave({ rate: r }).then((res) => {
          if (res && res.ok) toast("Rate published — learners see KES " + r + "/hr", "i-check");
        });
      }, 700);
    };
    const upd = () => {
      const raw = +$("#estRate").value || 0;
      const r = typeof pfSetRate === "function" ? pfSetRate(t.id, raw) : Math.max(300, Math.min(2500, raw));
      saveRate(r);
      const h = Math.max(1, Math.min(40, +$("#estHrs").value || 1));
      S.tutorHours = h;
      save();
      const billed = r * h * 4;
      const kept = typeof pfTutorNet === "function" ? pfTutorNet(billed) : Math.round(billed * (1 - cut / 100));
      $("#estOut").textContent = "KES " + kept.toLocaleString();
      if ($("#estGross"))
        $("#estGross").textContent =
          "Billed KES " + billed.toLocaleString() + " · PathFinder KES " + (billed - kept).toLocaleString();
      if ($("#rateNet")) $("#rateNet").textContent = "KES " + Math.round(r * (1 - cut / 100)).toLocaleString();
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
    /* Ask 7: the two counters overlapped. A confirmed session that sits on a
       published window was counted once in `booked` and again in `open`, so the
       capacity below was too big and the fill rate too small (and could pass
       for full on a week with empty windows). Booked cells inside the grid are
       taken out of `open` before the capacity is worked out, and the rate is
       booked ÷ (booked + free), capped at 100. */
    const bookedInGrid = Object.keys(grid).length;
    const busyOpen = Array.from(slots).filter((k) => grid[k]).length;
    const open = Math.max(0, slots.size - busyOpen);
    const booked = bookedInGrid;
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
        return `<button class="avail-cell booked" data-open="${b2.id}" title="Open the call"><span class="avail-tag">Confirmed</span><b>${esc(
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
        <div class="card kpi"><div class="kpi-lab">Published rate</div><div class="kpi-num" style="font-size:24px">KES ${t.rate.toLocaleString()}</div><div class="kpi-foot">per slot · no payment in-app</div></div>
      </div>
      <div class="card" style="padding:14px 14px 8px;margin-bottom:16px">
        <div class="sec-head" style="margin-bottom:10px"><div><h3>Week grid</h3><p class="tiny muted">Tap a closed window to publish it, an open one to close it, a confirmed one to open the call.<span class="avail-swipe"> Swipe the grid sideways for the rest of the week.</span></p></div>
          <span class="chip ${open ? "green" : "amber"}">${open ? open + " windows published" : "No windows published"}</span></div>
        <div class="avail-grid">
          <div class="avail-corner">Hour</div>
          ${SCHED_DAYS.map((d) => `<div class="avail-day"><b>${d}</b><small>${[...Array(SCHED_DAYS.length)].length ? "" : ""}</small></div>`).join("")}
          ${SCHED_BANDS.map(
            (band) => `<div class="avail-band">${esc(band)}</div>${SCHED_DAYS.map((d) => cellHTML(d, band)).join("")}`
          ).join("")}
        </div>
        <div class="avail-legend">
          <span><i class="lg booked"></i> Confirmed &amp; call ready</span>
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
        if (pfLiveTutor() && typeof pfAvailabilitySync === "function")
          pfAvailabilitySync(t.id, [...cur]).then((ok) => {
            if (!ok) toast("That window is saved here but did not reach the server", "i-info", true);
          });
        toast(cur.has(k) ? "Published " + k.replace("|", " · ") : "Closed " + k.replace("|", " · "), "i-cal");
        rerender();
      })
    );
    $$("[data-open]", box).forEach((cell) =>
      cell.addEventListener("click", () => go("lesson", { b: cell.dataset.open }))
    );
    $$("[data-rule]", box).forEach((sw) =>
      sw.addEventListener("change", () => {
        const on = sw.checked;
        S.tutorRules[sw.dataset.rule] = on;
        const cur = new Set(S.tutorSlots[t.id] || t.grid || []);
        ruleCells[sw.dataset.rule].forEach((k) => (on ? cur.add(k) : cur.delete(k)));
        S.tutorSlots[t.id] = [...cur];
        save();
        if (pfLiveTutor() && typeof pfAvailabilitySync === "function")
          pfAvailabilitySync(t.id, [...cur]).then((ok) => {
            if (!ok) toast("The block is saved here but did not reach the server", "i-info", true);
          });
        toast(on ? "Block published — every window is editable" : "Block cleared", "i-cal");
        rerender();
      })
    );
  } else if (S.tsTab === "me") {
    /* ---------- the tutor's own record ----------
       Everything on this screen is written by the tutor and read by learners:
       their price, their subjects, the phone an admin would ring, and the bio
       that sits under their name in the directory. Saving writes the profile,
       the per-tutor rate table and, when a token is live, the profiles row. */
    const p = S.profile || {};
    const teachable = (() => {
      const base = typeof allKcseSubjects === "function" ? allKcseSubjects() : [];
      const cbe = typeof CBE_CORE !== "undefined" ? CBE_CORE : [];
      const extra = ["Integrated Science", "Business Studies", "Computer Studies", "Home Science"];
      return [...new Set([].concat(base, cbe, extra))].sort();
    })();
    const mine = new Set((p.subjects && p.subjects.length ? p.subjects : t.subjects || []).filter(Boolean));
    /* the record wins over the old global: a live tutor's rate is the one in
       tutor_profiles, not a leftover from another account on this device */
    const rate = Math.round(Number((S.rates || {})[t.id]) || Number(t.rate) || Number(S.tutorRate) || 450);
    box.innerHTML = `
      <div class="grid g2" style="align-items:start">
        <section class="card">
          <div class="sec-head"><div><h3>How learners see you</h3>
            <p class="tiny muted">This is the card in the directory, the price on a session, and the bio under your name.</p></div></div>
          ${(() => "<div class=\"me-head\">" + tutorAvatar(t, 64) + "<div><b style=\"font-family:var(--font-d);font-size:18px;color:var(--pine3)\">" + esc(SESSION.name) + "</b><div class=\"tiny muted\">" + esc(mine.size ? [...mine].join(" · ") : "No subjects yet") + "</div></div>" + '<button class="btn btn-ghost btn-sm" data-me-photo>' + ic("i-camera", "sm") + " Change photo</button></div>")()}
          <label class="flab" for="meName">Full name</label>
          <input class="input" id="meName" maxlength="60" value="${esc(SESSION.name || p.name || "")}" autocomplete="name">
          <div class="pp-two" style="margin-top:10px">
            <div><label class="flab" for="mePhone">Phone (for calls and WhatsApp)</label>
              <input class="input" id="mePhone" inputmode="tel" value="${esc(p.phone || "")}" placeholder="07xx xxx xxx"></div>
            <div><label class="flab" for="meAlt">Alternative email</label>
              <input class="input" id="meAlt" type="email" value="${esc(p.altEmail || "")}" placeholder="backup@example.com"></div>
          </div>
          <div class="pp-two" style="margin-top:10px">
            <div><label class="flab" for="meCounty">Teaching area</label>
              <select class="input" id="meCounty">${COUNTIES.map((c) => `<option${(p.county || t.area) === c ? " selected" : ""}>${esc(c)}</option>`).join("")}</select></div>
            <div><label class="flab" for="meRate">Your rate per hour</label>
              <div class="rate-row"><span class="rate-cur">KES</span>
                <input class="input" id="meRate" type="number" min="300" max="2500" step="50" value="${rate}"><span class="rate-cur">/hr</span></div>
              <p class="tiny muted" style="margin-top:4px">You keep ${100 - cut}% — the platform's ${cut}% is the only cut, and it is shown on every session.</p></div>
          </div>
          <label class="flab" style="margin-top:10px" for="meBio">Short bio</label>
          <textarea class="input" id="meBio" rows="3" maxlength="220" placeholder="How you teach, and what you are strongest at.">${esc(p.bio || t.bio || "")}</textarea>
        </section>

        <section class="card">
          <div class="sec-head"><div><h3>What you teach</h3>
            <p class="tiny muted">Learners find you by subject. Pick every subject you can actually teach — the directory matches on these words.</p></div>
            <span class="chip lime" id="meSubCount">${mine.size} selected</span></div>
          <div class="subj-pick" id="meSubjects">
            ${teachable.map((sub) => `<button type="button" class="subj-chip${mine.has(sub) ? " on" : ""}" data-sub="${esc(sub)}" aria-pressed="${mine.has(sub)}">${esc(sub)}</button>`).join("")}
          </div>
          <div class="pp-acts pp-acts-edit">
            <button class="btn btn-lime" id="meSave">${ic("i-check", "sm")} Save my profile</button>
          </div>
          <p class="tiny muted" style="margin-top:8px">${ic("i-shield", "sm")} Your phone is used by the safety team and for session reminders. It is never shown on your public card.</p>
        </section>
      </div>`;

    const chosen = new Set(mine);
    const count = $("#meSubCount");
    $$("#meSubjects [data-sub]").forEach((b2) =>
      b2.addEventListener("click", () => {
        const sub = b2.dataset.sub;
        if (chosen.has(sub)) chosen.delete(sub);
        else chosen.add(sub);
        b2.classList.toggle("on", chosen.has(sub));
        b2.setAttribute("aria-pressed", String(chosen.has(sub)));
        if (count) count.textContent = chosen.size + " selected";
      })
    );
    const photo = $("[data-me-photo]");
    if (photo)
      photo.addEventListener("click", () => {
        if (typeof openAvatarPicker === "function") openAvatarPicker();
      });
    const saveBtn = $("#meSave");
    if (saveBtn)
      saveBtn.addEventListener("click", async () => {
        const name = ($("#meName") || {}).value ? $("#meName").value.trim() : SESSION.name;
        if (name.length < 2) return toast("Add your name", "i-info", true);
        const rateNow = Math.min(2500, Math.max(300, Math.round(Number(($("#meRate") || {}).value) || 450)));
        const patch = {
          name,
          phone: (" " + $("#mePhone").value).trim(),
          altEmail: $("#meAlt").value.trim(),
          county: $("#meCounty").value,
          bio: $("#meBio").value.trim(),
          subjects: [...chosen],
          rate: rateNow
        };
        const kept = pfSaveProfile(patch);
        SESSION.name = name;
        S.tutorRate = rateNow;
        S.rates = S.rates || {};
        S.rates[t.id] = rateNow;
        const acc = (ACCOUNTS || []).find((a) => a.id === SESSION.id);
        if (acc) {
          acc.name = name;
          acc.county = patch.county;
          acc.phone = patch.phone;
          saveAccounts();
        }
        store.set("pf-session-v1", SESSION);
        save();
        /* the directory row too, so a learner sees the new price immediately */
        const row = PF_TUTORS.find((x) => x.id === t.id);
        if (row) {
          row.rate = rateNow;
          row.subjects = [...chosen];
          row.bio = patch.bio;
          row.area = patch.county;
        }
        /* The tutor's own row, not just the profile: subjects, bio, area and the
           rate learners are charged all live in tutor_profiles. Saving only
           profiles is why a tutor could edit everything and change nothing. */
        let dbOk = true;
        if (typeof sb !== "undefined" && sb.live()) {
          try {
            await sb.patch("profiles", "id=eq." + encodeURIComponent(SESSION.id), { name, county: patch.county || null });
          } catch (e) {}
          const res = await tutorSelfSave({
            subjects: [...chosen],
            area: patch.county,
            mode: t.mode || "both",
            bio: patch.bio,
            rate: rateNow
          });
          dbOk = !!(res && res.ok);
        }
        toast(
          !dbOk
            ? "Could not reach your tutor record — saved on this device and it will not show in the directory yet"
            : kept.ok
            ? "Saved — learners see KES " + rateNow + "/hr"
            : "Saved on this device",
          dbOk ? "i-check" : "i-info",
          !dbOk
        );
        renderTspace();
        if (typeof renderShell === "function") renderShell();
      });
  } else if (S.tsTab === "sessions") {
    const done = mine.filter((b) => b.status === "Completed");
    const paidFor = mine.filter((b) => b.status === "Completed" || b.status === "Paid");
    const earned = paidFor.reduce((sum, b) => sum + ledgerFee(b, t), 0);
    const cutPc = typeof pfCommissionPct === "function" ? pfCommissionPct() : 10;
    const kept = typeof pfTutorNet === "function" ? pfTutorNet(earned) : Math.round(earned * (1 - cutPc / 100));
    const weekStart = Date.now() - 7 * 864e5;
    const thisWeek = done.filter((b) => (b.completedAt || 0) >= weekStart);
    box.innerHTML = `<div class="grid g4" style="margin-bottom:16px">
      <div class="card kpi" style="padding:18px"><div class="kpi-num">${done.length}</div><div class="kpi-lab" style="margin-top:6px">Sessions completed</div></div>
      <div class="card kpi" style="padding:18px"><div class="kpi-num" style="font-size:24px">KES ${kept.toLocaleString()}</div><div class="kpi-lab" style="margin-top:6px">You keep · after ${cutPc}%</div><div class="kpi-foot">billed KES ${earned.toLocaleString()}</div></div>
      <div class="card kpi" style="padding:18px"><div class="kpi-num">${thisWeek.length}</div><div class="kpi-lab" style="margin-top:6px">Last 7 days</div></div>
      <div class="card kpi" style="padding:18px"><div class="kpi-num">${mine.length - done.length}</div><div class="kpi-lab" style="margin-top:6px">Still open</div></div>
    </div>
    <div class="card" style="padding:8px 6px"><div class="table-scroll"><table class="tbl" style="min-width:600px"><thead><tr><th>Student</th><th>Subject</th><th>Slot</th><th>Status</th><th style="text-align:right">Fee</th><th></th></tr></thead><tbody>
    ${
      mine.length
        ? mine
            .map(
              (b) =>
                `<tr><td><b style="color:var(--pine3)">${esc(b.learner)}</b></td><td>${esc(b.subject)}</td><td class="tiny muted">${esc(b.slot)}</td><td><span class="chip ${b.status === "Completed" ? "green" : b.status === "Confirmed" ? "green" : b.status === "Declined" ? "red" : "amber"}">${esc(b.status)}</span></td><td style="text-align:right;font-family:var(--font-d);font-weight:800">${ledgerFee(b, t) ? "KES " + ledgerFee(b, t).toLocaleString() + `<span class="tiny muted" style="display:block;font-weight:600">you keep KES ${(typeof pfTutorNet === "function" ? pfTutorNet(ledgerFee(b, t)) : Math.round(ledgerFee(b, t) * (1 - cutPc / 100))).toLocaleString()}</span>` : "—"}</td><td style="text-align:right;white-space:nowrap">${
                  typeof pfSessChipHTML === "function" ? pfSessChipHTML(b) + " " : ""
                }${b.sessionFee ? `<span class="chip tiny" title="Fee you agreed for this session">agreed</span> ` : ""}<button class="btn btn-ghost btn-sm" data-feefor="${esc(String(b.id))}" type="button">${ic("i-coins", "sm")} Fee</button> ${tutorDoorHTML(b)}</td></tr>`
            )
            .join("")
        : `<tr><td colspan="6" class="small muted" style="padding:20px;text-align:center">No sessions yet. Accept a request and it appears here.</td></tr>`
    }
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
                   <small>${total ? ticked + " of " + total + " (" + pct + "%)" : "the learner has not opened the call yet"}</small></div>
                 <div class="dossier-foot">${b.notes ? `<span class="chip green">${ic("i-file", "sm")} notes written</span>` : `<span class="chip">no notes yet</span>`}
                   <button class="btn btn-ghost btn-sm" data-open-dossier="${b.id}">${ic("i-chat", "sm")} Open dossier</button></div>
               </div>`;
             })
             .join("")}</div>`
        : ""
    }
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
      <button class="btn btn-ghost btn-sm" id="tsExport">${ic("i-download", "sm")} Export ledger</button>
      <span class="chip" style="font-size:10.5px">${done.length} completed · ${mine.length} total</span>
    </div>
    <div class="alert-mock" style="margin-top:14px">${ic("i-info", "sm")} This is a planning ledger — <b>payments are not live</b>. The minutes come from the clock in the call, the fee is pinned when you both sign, and the learner pays it from their session.</div>`;
    $$("[data-open-dossier]", box).forEach((btn) =>
      btn.addEventListener("click", () => go("lesson", { b: btn.dataset.openDossier }))
    );
    /* the fee for one particular session, agreed by the tutor who is teaching it */
    $$("[data-feefor]", box).forEach((btn) =>
      btn.addEventListener("click", () => openSessionFee(btn.dataset.feefor))
    );
    const ex = $("#tsExport", box);
    if (ex)
      /* A tutor's ledger is a statement: what was taught, what it billed,
         what the platform kept, and what they are owed. A PDF, not a CSV. */
      ex.addEventListener("click", () => {
        const done = mine.filter((b) => b.status === "Completed" || b.status === "Paid");
        const gross = done.reduce((n, b) => n + ledgerFee(b, t), 0);
        const cut = typeof pfCommissionPct === "function" ? pfCommissionPct() : 10;
        const net = typeof pfTutorNet === "function" ? pfTutorNet(gross) : Math.round(gross * (1 - cut / 100));
        return pfExportPDF({
          title: "Session ledger",
          subtitle: esc(t.name) + " · " + esc(t.subjects.join(", ")),
          chips: [mine.length + " sessions", cut + "% commission"],
          sections: [
            { type: "kpis", items: [
              { value: String(done.length), label: "completed & paid" },
              { value: "KES " + gross.toLocaleString(), label: "billed" },
              { value: "KES " + net.toLocaleString(), label: "you keep", note: "after " + cut + "%" }
            ] },
            { type: "table", head: ["Date", "Student", "Subject", "Slot", "Status", "Fee (KES)"],
              rows: mine.map((b) => [
                new Date(b.completedAt || b.ts || Date.now()).toISOString().slice(0, 10),
                b.learner || "", b.subject || "", b.slot || "", b.status || "", String(ledgerFee(b, t))
              ]),
              align: ["", "", "", "", "", "num"], empty: "No sessions yet." }
          ],
          note: "The commission is set by PathFinder and shown to you on every session. Learners pay PathFinder before the room opens, and the admin sends you everything owed for a week at the end of that week, less the commission.",
          sign: true
        });
      });
    wireTutor(box);
  } else {
    const sub = (S.verifySub || {})[t.id] || {};
    box.innerHTML = `<div class="grid g2" style="align-items:start"><div class="card" style="display:flex;gap:16px;align-items:flex-start">${tutorAvatar(t, 64)}<div style="min-width:0;flex:1"><h3 style="font-size:19px">${esc(t.name)}${SESSION.demo ? ' <span class="chip demo">DEMO</span>' : ""}</h3><div class="prog-chips">${t.subjects.map((s) => `<span class="chip lime">${esc(s)}</span>`).join("")}</div><p class="small muted" style="margin-top:10px">${esc(t.bio) || "Add a bio so learners know how you teach."}</p><div class="tutor-stats" style="margin-top:10px"><span class="rate-tag">KES ${t.rate}/hr</span><span><span class="star">★</span> <b>${t.rating}</b></span><span>${esc(t.area)}</span></div></div></div><div class="card"><span class="eyebrow">Verification record</span>${(() => {
      /* the reviewer's own verdict: "Checked" is a state an admin set by
             finishing the review, not something this page guesses from files */
      const rv = (S.verifyReview || {})[t.id];
      const sent = Object.keys(sub || {}).length || Object.keys((S.verifyDocs || {})[t.id] || {}).length;
      const word = rv ? "Checked" : sent ? "In review" : "Awaiting review";
      const when = rv ? " · " + new Date(rv.at).toLocaleDateString("en-KE", { day: "numeric", month: "short" }) : "";
      return `<span class="chip ${rv ? "green" : "amber"}" style="margin-left:8px;font-size:10.5px">${word}${when}</span>`;
    })()}<h3 style="font-size:18px;margin:8px 0 4px">What learners see</h3>
      ${[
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
              : '<span class="chip amber">No document yet</span>';
          /* the document I sent, shown back to me: an image as a thumbnail I
             can open, a PDF as a file card I can open. Being unable to see your
             own upload is how "it did not work" becomes a support ticket. */
          const preview = doc
            ? `<div class="own-doc">
                 ${
                   doc.data && /^data:image\//.test(doc.data)
                     ? `<button class="own-doc-thumb" data-own-doc="${k}" aria-label="Open ${esc(ttl)} as you uploaded it"><img src="${doc.data}" alt="${esc(ttl)} you uploaded"></button>`
                     : `<button class="own-doc-thumb is-file" data-own-doc="${k}" aria-label="Open ${esc(ttl)} as you uploaded it">${ic("i-file", "lg")}</button>`
                 }
                 <div class="own-doc-mid">
                   <b>${esc(doc.name)}</b>
                   <span class="tiny muted">${docSize(doc.size)} · ${/pdf/i.test(doc.mime) ? "PDF" : "image"} · sent ${esc(new Date(doc.ts).toLocaleDateString("en-KE", { day: "numeric", month: "short" }))}${doc.data ? "" : " · " + esc(doc.note || "file not kept on this device")}</span>
                 </div>
                 ${doc.data ? `<button class="btn btn-ghost btn-sm" data-own-doc="${k}">${ic("i-search", "sm")} View</button>` : ""}
               </div>`
            : "";
          return `<div class="checkrow vrow-own"><span class="ck ${v ? "done" : doc ? "sent" : "wait"}">${v ? "✓" : doc ? "↑" : "…"}</span>
            <div style="min-width:0;flex:1"><b style="font-size:14.5px;color:var(--pine3)">${ttl}</b>
              <p class="tiny muted">${v ? "Recorded by the reviewer — learners see the badge." : doc ? "Sent to the reviewer. Only an admin can record the check." : "Upload a photo or PDF of the document."}</p>
              ${preview}
            </div>
            <div class="vrow-acts">${state}
              <button class="btn ${doc ? "btn-ghost" : "btn-line"} btn-sm" data-vsub="${k}:${esc(ttl)}">${ic(doc ? "i-refresh" : "i-upload", "sm")} ${doc ? "Replace" : v ? "Attach document" : "Upload"}</button>
            </div></div>`;
        })
        .join("")}
      ${(S.verifyReview || {})[t.id] ? `<div class="ac-note" style="margin-top:12px">${ic("i-check", "sm")} Your review was closed by an admin on ${esc(new Date(S.verifyReview[t.id].at).toLocaleDateString("en-KE", { day: "numeric", month: "long", year: "numeric" }))} — status <b>Checked</b>. Anything uploaded after that starts a new review.</div>` : Object.keys(sub || {}).length ? `<div class="ac-note" style="margin-top:12px">${ic("i-clock", "sm")} ${Object.keys(sub).length} record${Object.keys(sub).length > 1 ? "s" : ""} submitted — an admin reviewer still has to record the check before the badge shows.</div>` : ""}<p class="tiny muted" style="margin-top:12px">${ic("i-info", "sm")} Only an admin records a check — nothing is claimed as verified until a reviewer confirms it.</p></div></div>`;
    wireTutor(box);
  }
}
/* A session's fee is derived, never typed in: the published hourly rate applied
   to the minutes the session used, so the tutor's ledger and the learner's
   M-Pesa prompt always show the same figure (see pfSessFee in session.js). */
function sessionFee(b, t) {
  if (typeof pfSessFee === "function") return pfSessFee(b);
  const rate = Math.min(PF_RATE_MAX, Math.max(PF_RATE_MIN, Number(t && t.rate) || 450));
  const mins = Math.max(15, Math.round(Number(b && b.minutes) || 60));
  return Math.round((rate * mins) / 60);
}
function wireTutor(scope) {
  $$("[data-accept]", scope).forEach((b) =>
    b.addEventListener("click", () => {
      const bk = S.bookings.find((x) => x.id === +b.dataset.accept);
      if (bk) acceptRequestModal(bk);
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
      bk.declinedAt = Date.now();
      if (typeof push === "function") push("booking", bk);
      save();
      renderTspace();
      if (typeof renderMySessions === "function") renderMySessions();
      toast("Declined — learner notified", "i-info");
    })
  );
  $$("[data-report-learner]", scope).forEach((r) =>
    r.addEventListener("click", () => reportPersonModal({ kind: "learner", name: r.dataset.reportLearner }))
  );
  $$("[data-chat]", scope).forEach((b) =>
    b.addEventListener("click", () => openChat(+b.dataset.chat, b.dataset.side || "tutor"))
  );
  /* my own document, at full size */
  $$("[data-own-doc]", scope).forEach((b) =>
    b.addEventListener("click", () => {
      const t = currentTutor();
      const k = b.dataset.ownDoc;
      const doc = t && docOf(t.id, k);
      if (!doc) return;
      const label =
        {
          tsc: "TSC registration",
          id: "National ID",
          conduct: "Certificate of good conduct",
          safe: "Safeguarding training"
        }[k] || k;
      const isPdf = /pdf/i.test(doc.mime);
      openModal(`<div style="display:flex;gap:12px;align-items:center;margin-bottom:10px">
          <span class="tile lav">${ic("i-file", "lg")}</span>
          <div style="flex:1;min-width:0"><h3 style="font-size:17px">${esc(label)}</h3>
            <p class="tiny muted">${esc(doc.name)} · ${docSize(doc.size)} · sent ${esc(new Date(doc.ts).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" }))}</p></div>
          <button class="modal-x" data-close>${ic("i-x")}</button></div>
        <div class="alert-green" style="margin-bottom:10px">${ic("i-check", "sm")} This is exactly what the reviewer sees. Only they can record the check.</div>
        ${
          doc.data
            ? isPdf
              ? `<object data="${doc.data}" type="application/pdf" class="docframe"><p class="small muted">This browser cannot show PDFs inline. <a href="${doc.data}" download="${esc(doc.name)}">Download ${esc(doc.name)}</a>.</p></object>`
              : `<img src="${doc.data}" alt="${esc(label)} you uploaded" class="docimg">`
            : `<div class="alert-mock">${ic("i-info", "sm")} ${esc(doc.note || "The file itself is not stored on this device — only its details were kept.")}</div>`
        }
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
          ${doc.data ? `<a class="btn btn-line btn-sm" href="${doc.data}" download="${esc(doc.name)}">${ic("i-download", "sm")} Download</a>` : ""}
          <button class="btn btn-ghost btn-sm" data-vsub="${esc(k)}:${esc(label)}">${ic("i-refresh", "sm")} Replace</button>
          <button class="btn btn-dark btn-sm" data-close style="margin-left:auto">Done</button>
        </div>`);
      const again = $("#modalBox [data-vsub]");
      if (again)
        again.addEventListener("click", () => {
          closeModal();
          setTimeout(() => {
            const btn = $(`[data-vsub^="${k}:"]`);
            if (btn) btn.click();
          }, 40);
        });
    })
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
        S.verifySub[t.id][k] = {
          ref,
          note: $("#vNote").value.trim(),
          ts: Date.now(),
          doc: picked ? picked.name : "",
          /* who sent it: a tutor who signed up here has no row in the demo
             directory, and the reviewer needs a name, not "tx-abc123" */
          ownerId: t.id,
          ownerName: SESSION ? SESSION.name : t.name,
          ownerEmail: SESSION ? SESSION.email : ""
        };
        let saved = { ok: true, full: false };
        if (picked) {
          saved = writeDoc(
            t.id,
            k,
            Object.assign({}, picked, {
              ts: Date.now(),
              status: "pending",
              ref,
              owner: t.id,
              ownerName: SESSION ? SESSION.name : t.name
            })
          );
        } else {
          save();
        }
        closeModal();
        renderTspace();
        if (!saved.ok) {
          toast(
            "This device is full — the reference was saved but the file was not. Free some space and upload again.",
            "i-info",
            true
          );
          return;
        }
        if (saved.full)
          toast(
            "Saved, but this device is nearly full: an older document lost its file (its details are kept).",
            "i-info",
            true
          );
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
        /* changing the page does not lose it: it is in its own storage key */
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
  if (pfLiveTutor() && typeof tutorSelfLoad === "function") {
    /* one read, then paint: the workspace must not flash invented numbers */
    tutorSelfLoad()
      .catch(() => null)
      .then(() => {
        renderTspace();
        reveal();
      });
  } else {
    renderTspace();
    reveal();
  }
}
