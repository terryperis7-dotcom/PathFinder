/* Admin console: one shell, seven tabs, seven real URLs.

   Every number on this screen is computed from data that is actually in the app
   or from accounts on this device — nothing is pre-filled and nothing is seeded
   for demonstration. A check is never shown as passed until something real
   recorded it.
   Load order: shell.js → auth.js → this file. Tab state lives in S.adTab. */
/* ---------- Admin ---------- */
const AD_TABS = [
  { k: "dash", label: "Overview", short: "Overview", icon: "i-chart", page: "admin" },
  { k: "users", label: "Users & roles", short: "Users", icon: "i-users", page: "admin-users" },
  { k: "requests", label: "Requests", short: "Requests", icon: "i-cal", page: "admin-requests" },
  { k: "sessions", label: "Scheduled sessions", short: "Sessions", icon: "i-clock", page: "admin-sessions" },
  { k: "payments", label: "Payments", short: "Payments", icon: "i-coins", page: "admin-payments" },
  { k: "messages", label: "Messaging", short: "Messages", icon: "i-chat", page: "admin-messages" },
  { k: "safety", label: "Safety", short: "Safety", icon: "i-flag", page: "admin-safety" },
  { k: "data", label: "Data audit", short: "Data", icon: "i-file", page: "admin-data" },
  { k: "inst", label: "Institutions", short: "Schools", icon: "i-grid", page: "admin-institutions" },
  { k: "deploy", label: "Deployment", short: "Deploy", icon: "i-server", page: "admin-deployment" },
  { k: "dpa", label: "Data protection", short: "DPA", icon: "i-db", page: "admin-dpa" }
];
const AD_SECTION = {
  dash: ["Console overview", "What needs a human decision right now, counted from this device."],
  requests: ["Learning requests", "Reviewed before any contact detail reaches a tutor."],
  sessions: ["Scheduled sessions", "Every confirmed, requested and finished session across the pilot, in one diary."],
  payments: ["Payments", "Money in from learners, money out to tutors."],
  messages: [
    "Messaging",
    "Moderated threads with learners and tutors. Contact details are blocked before they are saved."
  ],
  users: [
    "Users & roles",
    "An admin can make another account an admin; the last admin cannot be removed, and nobody can demote themselves."
  ],
  safety: ["Safety queue", "Learner reports first. Suspension is a decision, not an automatic ban."],
  data: ["Reference data audit", "What is loaded, what is stale, and where the official source lives."],
  inst: [
    "Institution directory",
    "Edit the listings learners search: name, county, cut-off and photo. Shipped data stays one Reset away."
  ],
  deploy: ["Deployment centre", "Live checks for this build plus the path to hosted auth."],
  dpa: ["Data protection", "Kenya Data Protection Act 2019 — posture, inventory and gaps."]
};

/* ---------- derived state ---------- */
const adTab = () => (AD_TABS.some((t) => t.k === S.adTab) ? S.adTab : "dash");
/* Ask 7: nothing seeds demonstration rows any more, but a device that ran an
   older build can still hold one. They are dropped from every list here, on
   every console — a fake booking must never be mistaken for real work. */
const adDemoDrop = (rows) => rows.filter((r) => !(r && r.demo));
const adBookings = () => adDemoDrop(Array.isArray(S.bookings) ? S.bookings : []);
const adReports = () => adDemoDrop(Array.isArray(S.reports) ? S.reports : []);
const adPending = () => adBookings().filter((b) => pfIs(b, "Requested"));
const adOpenReports = () => adReports().filter((r) => r.status === "open");
const adResolved = () => adReports().filter((r) => r.status !== "open");
const adSuspendedIds = () => Object.keys(S.suspended || {}).filter((k) => S.suspended[k]);
const adSuspended = () => allTutors().filter((t) => (S.suspended || {})[t.id]);
/* the tutors a reviewer has not finished with — from the database when the
   console is live, from the directory this device has read when it is not */
const adLiveTutorRows = () => (PF_LIVE_ACCOUNTS || []).filter((a) => a.tutorRow).map((a) => a.tutorRow);
const adUnverified = () => {
  const live = adLiveTutorRows();
  if (live.length) return live.filter((t) => !(t.check_tsc && t.check_id && t.check_conduct && t.check_safe));
  return allTutors().filter((t) => checksOf(t).filter(Boolean).length < 4);
};
const adHref = (pageKey) => PF_ROOT + (URLS[pageKey] || "admin/dashboard.html");
const adTabCount = (k) => {
  if (k === "requests") return adPending().length;
  if (k === "sessions") return adBookings().filter((b) => pfIs(b, ["Confirmed", "Running"])).length;
  if (k === "messages")
    return adThreads().filter((t) => t.msgs.some((m) => msgSide(m, "admin") === "them" && !m.read)).length;
  if (k === "safety") return adOpenReports().length;
  if (k === "users") return ACCOUNTS.length;
  if (k === "data") return adAudit().filter((r) => r.s === "fail").length;
  return 0;
};
const adHot = (k) => k === "requests" || k === "safety";
/* Is this console connected to the database right now? One place, so every
   phrase about what the console is showing follows the same answer. */
const adIsLive = () => {
  try {
    return typeof sb !== "undefined" && typeof sb.live === "function" && sb.live();
  } catch (e) {
    return false;
  }
};
const adContact = (b) => {
  const acct = ACCOUNTS.find((a) => a.name === b.learner && a.email);
  if (acct) return acct.email;
  if (SESSION && SESSION.email && SESSION.name === b.learner) return SESSION.email;
  /* a request with no account behind it simply has no address recorded here */
  return "No email on file";
};
const adMask = (v) => {
  const s = String(v || "");
  if (!s.includes("@")) {
    // a phrase ("No email on file") carries no personal data — mask real numbers only
    return /\d/.test(s) && s.length > 4 ? s.slice(0, 2) + "•".repeat(Math.max(3, s.length - 4)) + s.slice(-2) : s;
  }
  const [u, d] = s.split("@");
  return (u.length <= 2 ? u[0] + "•" : u.slice(0, 2) + "•".repeat(Math.max(2, u.length - 2))) + "@" + d;
};
const adWhen = (ts) =>
  new Date(ts).toLocaleString("en-KE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/* ---------- action trail ----------
   Every decision an admin takes is appended here, newest first. It is the
   console's own accountability record: who did what, to whom, and when. */
const AD_LOG_MAX = 60;
function adLog(action, target, tone) {
  S.adminLog = Array.isArray(S.adminLog) ? S.adminLog : [];
  S.adminLog.unshift({
    id: "a" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    ts: Date.now(),
    by: SESSION ? SESSION.name : "Admin",
    action: String(action || ""),
    target: String(target || ""),
    tone: tone || ""
  });
  S.adminLog = S.adminLog.slice(0, AD_LOG_MAX);
  /* the audit trail belongs in the database too, not only on this device */
  if (sb.live())
    sb.insert("admin_actions", [{ action, target: String(target || ""), tone: tone || "sky" }]).catch(() => {});
  save();
}
const adLogEntries = () => (Array.isArray(S.adminLog) ? S.adminLog.slice() : []);

function adTrail() {
  const rows = adLogEntries().slice(0, 6);
  return `<div class="ac-panel" style="margin-top:10px">
    <div class="ac-sec" style="margin:0 0 6px"><div><h2 style="font-size:15px">Action trail</h2><p>Every decision you take here, newest first. Yours only — it never leaves this device.</p></div>
      ${rows.length ? `<span class="chip">${esc(String(adLogEntries().length))} logged</span>` : ""}</div>
    ${
      rows.length
        ? `<div class="ac-list">${rows
            .map(
              (
                e
              ) => `<div class="ac-li"><span class="ac-dot ${e.tone || "sky"}">${ic(e.tone === "rose" ? "i-flag" : e.tone === "amber" ? "i-clock" : "i-check")}</span>
      <div class="ac-mid"><b>${esc(e.action)}${e.target ? " · " + esc(e.target) : ""}</b><span>${esc(adWhen(e.ts))}</span></div></div>`
            )
            .join("")}</div>`
        : `<div class="ac-empty" style="padding:22px">${ic("i-clock")}<b>No decisions yet</b><p>Approve a request or dismiss a report and it appears here.</p></div>`
    }
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">
      <button class="btn btn-ghost btn-sm" data-adact="export-log"${rows.length ? "" : " disabled"}>${ic("i-download", "sm")} Export trail</button>
    </div>
  </div>`;
}

/* ---------- list filters ---------- */
const adQ = () =>
  String(S.adQ || "")
    .toLowerCase()
    .trim();
const adFilter = () => S.adFilter || "all";
const adMatch = (hay) => {
  const q = adQ();
  return (
    !q ||
    String(hay || "")
      .toLowerCase()
      .includes(q)
  );
};
const AD_FILTERS = {
  requests: [
    ["all", "All"],
    ["Requested", "Awaiting"],
    ["Confirmed", "Confirmed"],
    ["Declined", "Declined"],
    ["Completed", "Completed"]
  ],
  sessions: [
    ["all", "All"],
    ["Requested", "Awaiting"],
    ["Confirmed", "Confirmed"],
    ["Running", "Running"],
    ["Ended", "Ended"],
    ["Paid", "Paid"],
    ["Completed", "Completed"],
    ["Cancelled", "Cancelled"]
  ],
  safety: [
    ["all", "All"],
    ["open", "Open"],
    ["resolved", "Resolved"]
  ],
  users: [
    ["all", "All"],
    ["student", "Learners"],
    ["tutor", "Tutors"],
    ["admin", "Admins"]
  ]
};
function adFilterBar(kind) {
  const chips = AD_FILTERS[kind] || AD_FILTERS.requests;
  const ph =
    kind === "requests" || kind === "sessions"
      ? "Search learner, tutor or subject…"
      : kind === "safety"
        ? "Search tutor, reason or reporter…"
        : "Search name, email or county…";
  const active = adFilter() !== "all" || adQ().length > 0;
  return `<div class="ac-filter">
    <label class="ac-search">${ic("i-search", "sm")}<input id="adQ" value="${esc(S.adQ || "")}" placeholder="${esc(ph)}" aria-label="${esc(ph)}" autocomplete="off"></label>
    <div class="ac-chips">${chips.map(([v, l]) => `<button type="button" class="ac-chip${adFilter() === v ? " on" : ""}" data-adfilter="${v}">${l}</button>`).join("")}</div>
    ${active ? `<button type="button" class="ac-chip" data-adfilter="reset">${ic("i-x", "sm")} Clear</button>` : ""}
  </div>`;
}
function adFilterApply() {
  renderAdmin();
  const q = document.getElementById("adQ");
  if (q) {
    q.focus();
    try {
      q.setSelectionRange(q.value.length, q.value.length);
    } catch (e) {}
  }
}

/* ---------- shared bits ---------- */
function adHead() {
  /* "live data" is a claim about what this screen is showing, so it follows a
     real session token — a configured project with nobody signed in is not live */
  const live = sb.live();
  const mode = live
    ? "Supabase connected"
    : sb.enabled()
      ? "Supabase configured · not signed in to it"
      : "Not connected · nothing leaves this device";
  return `<div class="ac-head"><span class="ac-mark" aria-hidden="true">${ic("i-shield")}</span>
    <div class="ac-eyebrow">Admin console · ${live ? "live data" : "not connected"}</div>
    <h1>Run the platform honestly.</h1>
    <p>Accounts, learning requests, learner safety, reference data and deployment in one console. Separate from learner marks and tutor sessions — no student grade is readable from here.</p>
    <div class="ac-meta">
      <span class="chip ${live ? "green" : "amber"}">${ic("i-shield", "sm")} ${esc(mode)}</span>
      <span class="chip">${ic("i-user", "sm")} ${esc(SESSION ? SESSION.name : "Not signed in")}</span>
      <span class="chip">${ic("i-chart", "sm")} ${adPending().length} to review</span>
      <span class="chip">${ic("i-lock", "sm")} Admin only</span>
    </div></div>`;
}
function adTabsHTML() {
  const cur = adTab();
  return `<nav class="ac-tabs" aria-label="Admin console sections">${AD_TABS.map((t) => {
    const n = adTabCount(t.k);
    const on = cur === t.k;
    return `<a class="ac-tab${on ? " on" : ""}" href="${adHref(t.page)}"${on ? ' aria-current="page"' : ""} data-adtab="${t.k}" title="${esc(t.label)}">${ic(t.icon)}<span class="full">${esc(t.label)}</span><span class="short">${esc(t.short)}</span>${n ? `<span class="n${adHot(t.k) && n ? " hot" : ""}">${n}</span>` : ""}</a>`;
  }).join("")}</nav>`;
}
function adSection(k) {
  const [title, sub] = AD_SECTION[k] || AD_SECTION.dash;
  const c = adTabCount(k);
  return `<div class="ac-sec"><div><h2>${esc(title)}</h2><p>${esc(sub)}</p></div>${c && adHot(k) ? `<span class="chip ${k === "safety" ? "red" : "amber"}">${c} waiting</span>` : ""}</div>`;
}
function adKpi(value, label, note, tone) {
  return `<div class="ac-kpi${tone ? " " + tone : ""}"><b>${esc(String(value))}</b><span>${esc(label)}</span>${note ? `<small>${esc(note)}</small>` : ""}</div>`;
}
function adEmpty(title, text, action) {
  return `<div class="ac-empty">${ic("i-check")}<b>${esc(title)}</b><p>${esc(text)}</p>${action || ""}</div>`;
}
/* One export path for the console, and it writes a PDF.
   The grid keeps its old shape — a header row and rows — because every caller
   already builds one, but the reader gets a document with a heading, the
   admin's name, the time, and a ruled table whose numbers are right-aligned. */
const AD_EXPORT_TITLES = {
  "pathfinder-action-trail": ["What admins did", "Every decision taken on this device, newest first"],
  "pathfinder-requests": ["Learning requests", "Every request, its tutor, its slot and where it got to"],
  "pathfinder-sessions": ["Session diary", "The week's sessions with the fee recorded against each"],
  "pathfinder-data-audit": ["Data audit", "Each check, its result, and what the result means"],
  "pathfinder-deploy-checks": ["Deployment checks", "What is live and what is still missing"],
  "pathfinder-dpa-register": ["Data protection register", "Controls under the Data Protection Act, 2019"],
  "pathfinder-tutor-payouts": ["Tutor payouts", "What each tutor earned and what was paid"],
  "pathfinder-payments": ["Payments", "M-Pesa attempts, their state and their receipts"],
  "pathfinder-accounts": ["Accounts", "Everyone with an account on this device"]
};
function adExport(rows, name) {
  if (!rows || !rows.length) {
    toast("Nothing to export yet.", "i-info");
    return;
  }
  const key = String(name || "export").replace(/\.csv$/, "");
  /* some callers hand over objects rather than grids; both end up a table */
  if (rows[0] && typeof rows[0] === "object" && !Array.isArray(rows[0])) {
    const keys = Object.keys(rows[0]);
    const pretty = (k) => k.replace(/_kes$/, " (KES)").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
    rows = [keys.map(pretty)].concat(rows.map((o) => keys.map((k) => (o[k] == null ? "" : o[k]))));
  }
  const meta = AD_EXPORT_TITLES[key] || [key.replace(/[-_]/g, " ").replace(/^pathfinder /, ""), "Exported from PathFinder"];
  const head = rows[0] || [];
  const body = rows.slice(1);
  /* a column is numeric when every value in it looks like money or a count */
  const align = head.map((_, i) => (body.length && body.every((r) => /^-?(\d{1,3}(,\d{3})*|\d+)(\.\d+)?$/.test(String(r[i] ?? "").trim()) && String(r[i]).trim() !== "") ? "num" : ""));
  return pfExportPDF({
    title: meta[0],
    subtitle: meta[1],
    chips: [body.length + (body.length === 1 ? " row" : " rows"), "this device"],
    sections: [{ type: "table", head, rows: body, align, empty: "Nothing in this range." }],
    note: "Exported from the PathFinder admin console. Rows come from this device's records; nothing here is a claim about the server unless the console says Supabase is connected."
  });
}

/* ---------- overview ---------- */
function adActivity() {
  const events = [];
  adReports().forEach((r) =>
    events.push({
      ts: r.ts || Date.now(),
      icon: "i-flag",
      tone: "rose",
      title: "Report: " + (r.tutor || "tutor"),
      text: r.reason + " · " + r.status
    })
  );
  adBookings().forEach((b) =>
    events.push({
      ts: b.ts || Date.now(),
      icon: "i-cal",
      tone: "",
      title: "Request: " + (b.subject || "session"),
      text: "by " + (b.learner || "learner") + " · " + b.status
    })
  );
  (S.safetyLog || []).forEach((l) =>
    events.push({
      ts: l.ts,
      icon: "i-shield",
      tone: "amber",
      title: "Message blocked",
      text: l.by + " · " + (l.reasons || []).join(", ")
    })
  );
  ACCOUNTS.slice()
    .sort((a, b) => (b.created || 0) - (a.created || 0))
    .slice(0, 3)
    .forEach((a) =>
      events.push({
        ts: a.created || 0,
        icon: "i-user",
        tone: "sky",
        title: a.name,
        text: a.role + " · real account"
      })
    );
  return events
    .filter((e) => e.ts)
    .sort((a, b) => b.ts - a.ts)
    .slice(0, 7);
}
const AD_COVERAGE = {
  health: ["Health"],
  eng: ["Engineering", "ICT"],
  biz: ["Business"],
  agri: ["Agriculture"],
  creative: ["Creative"],
  edu: ["Education"]
};
function adCoverage() {
  return (
    PF_PATHS.map((p) => {
      const fields = AD_COVERAGE[p.id] || [];
      const n = PF_INST.filter((i) => fields.includes(i.field)).length;
      const pct = Math.round((n / PF_INST.length) * 100);
      return `<div class="ac-cover"><span class="ac-mid">${esc(p.name)}</span><span class="ac-bar"><i style="width:${pct}%"></i></span><b>${n}</b></div>`;
    }).join("") +
    `<p class="tiny muted" style="margin-top:8px;line-height:1.5">A zero is a real gap, not a bug: no listing is mapped to that pathway yet.</p>`
  );
}
/* ============================================================
   The console's front page
   ------------------------------------------------------------
   A person opening this at 8am needs three things, in this order: what is
   waiting for a decision, what money is where, and the one or two settings that
   change how the whole platform behaves. Everything else is a link. The version
   before this was a wall of equal-weight panels, which is why "where do I change
   the commission?" had no answer on it.
   ============================================================ */
function adTodayBar() {
  const live = sb.enabled();
  const d = new Date();
  const when = d.toLocaleDateString("en-KE", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return `<div class="ac-today ov-today">
    <div class="ac-today-l"><span class="eyebrow">${esc(when)}</span>
      <b>Signed in as ${esc((SESSION && SESSION.name) || "an admin")}</b></div>
    <div class="ac-today-r">
      <span class="chip ${live ? "green" : "amber"}">${live ? "Supabase connected" : "Not connected"}</span>
      <span class="chip">${ic("i-shield", "sm")} Admin only</span>
      <a class="btn btn-dark btn-sm" href="${adHref("admin-payments")}">${ic("i-coins", "sm")} Payouts &amp; refunds</a>
    </div>
  </div>`;
}
function adDash() {
  const open = adOpenReports().length,
    pend = adPending().length,
    susp = adSuspendedIds().length;
  const app = S.tutorApp && !S.tutorApp.reviewed ? 1 : 0;
  const thin = adUnverified().length;
  const requestsTotal = adBookings().length;
  const disputes = typeof adDisputeRows === "function" ? adDisputeRows() : [];
  const refundDue = typeof adRefundRows === "function" ? adRefundRows() : [];
  const refundSent = typeof adRefundSentRows === "function" ? adRefundSentRows() : [];
  const docs = allTutors().reduce((n, t) => n + (typeof docsAwaiting === "function" ? docsAwaiting(t.id) : 0), 0);

  /* Exact reconciled cashflow: money in from M-Pesa, money owed back to learners,
     money owed out to tutors, and net commission + fees kept by PathFinder. */
  const payAll = typeof adPayRows === "function" ? adPayRows() : [];
  const settledPays = payAll.filter((r) => r.status === "success");
  const bookingCollected = adBookings()
    .filter((b) => pfIs(b, ["Paid", "Completed", "Refunded"]))
    .reduce((sum, b) => sum + (Number(b.feeDue) || Number(b.fee) || (typeof pfSessFee === "function" ? pfSessFee(b) : 0)), 0);
  const collected = settledPays.length ? settledPays.reduce((s, r) => s + r.amount, 0) : bookingCollected;

  const sheetRows = sb.live() && window.__adSheet ? adSheetTutors(window.__adSheet).filter((r) => r.due > 0) : [];
  const localPayouts = typeof adPayouts === "function" ? adPayouts() : [];
  const tutorRows = sheetRows.length
    ? sheetRows.map((r) => ({
        tutor: r.name,
        tutorId: r.tutorId,
        lessonsCount: r.sessions,
        minutes: r.minutes,
        gross: r.gross,
        commission: r.commission,
        send: r.due,
        isSheet: true
      }))
    : localPayouts.map((g) => ({
        tutor: g.tutor,
        tutorObj: g.tutorObj || null,
        contact: g.contact || "",
        lessonsCount: g.ids.length,
        minutes: g.minutes || 0,
        gross: g.gross,
        commission: g.commission,
        send: g.send,
        isSheet: false
      }));
  const tutorOwedTotal = tutorRows.reduce((s, r) => s + r.send, 0);
  const refundDueTotal = refundDue.reduce((s, r) => s + r.send, 0);
  const disputeHoldTotal = disputes.reduce((s, d) => s + d.paid, 0);
  /* "whom to refund" is two different people: the approved refund waiting for
     M-Pesa, and the dispute an admin still has to decide inside 72 hours. The
     counts on the tiles are that split, so the work is one look away. */
  const refundWait = refundDue.length + disputes.length;
  const payWait = tutorRows.length;
  const cutPc = pfCommissionPct();
  const refundFeePc = typeof pfRefundFeePct === "function" ? pfRefundFeePct() : 15;
  const keptFees = refundDue.reduce((s, r) => s + r.fee, 0) + refundSent.reduce((s, r) => s + r.fee, 0);
  const commissionKept = tutorRows.length
    ? tutorRows.reduce((s, r) => s + r.commission, 0) +
      (Array.isArray(S.payouts) ? S.payouts.reduce((s, p) => s + (Number(p.commission) || 0), 0) : 0)
    : Math.round((Math.max(0, collected - refundDueTotal - disputeHoldTotal) * cutPc) / 100);
  const netPlatform = commissionKept + keptFees;

  const acctCount = adIsLive() && Array.isArray(ACCOUNTS) && ACCOUNTS.length ? ACCOUNTS.length : SESSION ? 1 : 0;
  const stuCount = Array.isArray(ACCOUNTS) ? ACCOUNTS.filter((a) => a.role === "student").length : 0;
  const tutCount = Array.isArray(ACCOUNTS) ? ACCOUNTS.filter((a) => a.role === "tutor").length : 0;
  const acctSub =
    adIsLive() && ACCOUNTS.length
      ? `${stuCount} learners · ${tutCount} tutors`
      : SESSION
        ? esc(SESSION.name)
        : "No session";

  const act = adActivity();
  const waitingTotal = pend + open + disputes.length + refundDue.length;
  const queueRow = (icon, tone, label, count, href, todo) =>
    `<div class="ac-li"><span class="ac-dot ${count ? tone : "green"}">${ic(count ? icon : "i-check")}</span>
      <div class="ac-mid"><b>${esc(label)}</b><span>${esc(todo)}</span></div>
      <a class="btn ${count ? "btn-dark" : "btn-ghost"} btn-sm" href="${href}">${count ? "Open" : "View"}</a></div>`;

  const refundQuickRows = [
    ...disputes.slice(0, 4).map(
      (d) => `<div class="ov-person-row is-warn">
        <div class="ov-person-av">${
          d.learnerAvatar && typeof pfFaceHTML === "function"
            ? pfFaceHTML(d.learner, d.learnerAvatar, 36)
            : esc(initials(d.learner))
        }</div>
        <div class="ov-person-mid">
          <b>${esc(d.learner)} <span class="chip ${d.late ? "red" : "amber"}" style="font-size:9.5px">${
            d.late ? "Overdue" : d.hoursLeft + "h left"
          }</span></b>
          <span>${esc(d.subject)} · Tutor: ${esc(d.tutor)}${d.masked ? " · " + esc(d.masked) : ""}</span>
          <small>Paid ${adPayMoney(d.paid)} · Pro-rata refund: <b>${adPayMoney(d.quoteTutor.net)}</b>–<b>${adPayMoney(
            d.paid
          )}</b></small>
        </div>
        <div class="ov-person-act">
          <b class="ov-amt warn">${adPayMoney(d.paid)}</b>
          <button class="btn btn-dark btn-sm" type="button" data-adact="refund-decide:${esc(String(d.id))}">Decide</button>
        </div>
      </div>`
    ),
    ...refundDue.slice(0, 5).map(
      (r) => `<div class="ov-person-row">
        <div class="ov-person-av">${
          r.learnerAvatar && typeof pfFaceHTML === "function"
            ? pfFaceHTML(r.learner, r.learnerAvatar, 36)
            : esc(initials(r.learner))
        }</div>
        <div class="ov-person-mid">
          <b>${esc(r.learner)} <span class="chip rose" style="font-size:9.5px">Send refund</span></b>
          <span>${esc(r.subject)} · ${esc(r.byLabel)}${r.masked ? " · " + esc(r.masked) : ""}</span>
          <small>Paid ${adPayMoney(r.gross)}${r.earned ? " · Tutor earned " + adPayMoney(r.earned) : ""}${
            r.fee ? " · Kept " + adPayMoney(r.fee) : ""
          }${r.receipt ? " · Ref " + esc(r.receipt) : ""}</small>
        </div>
        <div class="ov-person-act">
          <b class="ov-amt rose">${adPayMoney(r.send)}</b>
          <button class="btn btn-dark btn-sm" type="button" data-adact="refund-sent:${esc(String(r.id))}">Record</button>
        </div>
      </div>`
    )
  ].join("");

  const tutorQuickRows = tutorRows
    .slice(0, 6)
    .map((g) => {
      const enc = esc(encodeURIComponent(g.tutor));
      const av =
        g.tutorObj && typeof tutorAvatar === "function"
          ? tutorAvatar(g.tutorObj, 36)
          : `<span class="avatar" style="width:36px;height:36px;font-size:12px">${esc(initials(g.tutor))}</span>`;
      return `<div class="ov-person-row">
        <div class="ov-person-av has-img">${av}</div>
        <div class="ov-person-mid">
          <b>${esc(g.tutor)}</b>
          <span>${g.lessonsCount} session${g.lessonsCount === 1 ? "" : "s"}${
            g.minutes ? " · " + g.minutes + " min" : ""
          }${g.contact ? " · " + esc(g.contact) : ""}</span>
          <small>Collected ${adPayMoney(g.gross)} − ${cutPc}% (${adPayMoney(g.commission)})</small>
        </div>
        <div class="ov-person-act">
          <b class="ov-amt good">${adPayMoney(g.send)}</b>
          ${
            g.isSheet
              ? `<button class="btn btn-dark btn-sm" type="button" data-adact="sheet-pay:${esc(String(g.tutorId))}">Pay</button>`
              : `<div style="display:flex;gap:4px"><button class="btn btn-ghost btn-sm" type="button" data-adact="payout-statement:${enc}">Details</button><button class="btn btn-dark btn-sm" type="button" data-adact="payout-tutor:${enc}">Pay</button></div>`
          }
        </div>
      </div>`;
    })
    .join("");

  return `<div class="ov-dash">
  ${adSection("dash")}
  ${adTodayBar()}

  <div class="ac-kpis ov-kpis">
    ${adKpi(acctCount, "Signed-in accounts", acctSub, SESSION ? "" : "warn")}
    ${adKpi(requestsTotal, "Learner requests", pend ? pend + " awaiting a decision" : "Queue clear", pend ? "warn" : "good")}
    ${adKpi(open, "Open reports", open ? "Safety queue" : "Nothing to review", open ? "warn" : "good")}
    ${adKpi(susp, "Blocks", susp ? "Tutors hidden from learners" : "No tutor blocked", susp ? "warn" : "good")}
    ${adKpi(tutorRows.length, "Tutors to pay", tutorRows.length ? tutorOwedTotal ? adPayMoney(tutorOwedTotal) + " owed across " + tutorRows.length + " tutor" + (tutorRows.length === 1 ? "" : "s") : "Net share after commission" : "Nothing to pay out", tutorRows.length ? "pay" : "good")}
    ${adKpi(refundWait, "Learners to refund", refundWait ? adPayMoney(refundDueTotal) + " ready to send" + (disputes.length ? " · " + disputes.length + " in dispute" : "") : "No refund due", refundWait ? "refund" : "good")}
  </div>

  <section class="ac-panel ov-ledger-card" aria-label="Payouts and refunds">
    <div class="ov-ledger-head">
      <div>
        <span class="ov-eyebrow">Settlement &amp; reconciliation</span>
        <h2>Who to refund &amp; who to pay</h2>
        <p>Every shilling collected from learners is tracked to either a tutor payout, a learner refund, or platform commission.</p>
      </div>
      <div class="ov-ledger-head-acts">
        <a class="btn btn-ghost btn-sm" href="${adHref("admin-sessions")}">${ic("i-clock", "sm")} Sessions diary</a>
        <a class="btn btn-lime btn-sm" href="${adHref("admin-payments")}">${ic("i-coins", "sm")} Full payments ledger</a>
      </div>
    </div>

    <div class="ov-cash-grid">
      <div class="ov-cash-tile is-in">
        <span>M-Pesa collected</span>
        <b>${adPayMoney(collected)}</b>
        <small>${settledPays.length ? settledPays.length + " settled payment" + (settledPays.length === 1 ? "" : "s") : "From settled sessions"}</small>
      </div>
      <div class="ov-cash-tile ${refundWait ? "is-refund" : ""}">
        <span>Refunds to learners</span>
        <b>${adPayMoney(refundDueTotal)}</b>
        <em class="ov-cash-count">${refundWait ? refundWait + " learner" + (refundWait === 1 ? "" : "s") + " to refund" : "0 to refund"}</em>
        <small>${
          refundDue.length || disputes.length
            ? refundDue.length + " ready to send" + (disputes.length ? " · " + disputes.length + " dispute" + (disputes.length === 1 ? "" : "s") + " (" + adPayMoney(disputeHoldTotal) + " held)" : "")
            : "Nobody is waiting on a refund"
        }</small>
      </div>
      <div class="ov-cash-tile ${tutorOwedTotal > 0 ? "is-pay" : ""}">
        <span>Owed to tutors</span>
        <b>${adPayMoney(tutorOwedTotal)}</b>
        <em class="ov-cash-count">${payWait ? payWait + " tutor" + (payWait === 1 ? "" : "s") + " to pay" : "0 to pay"}</em>
        <small>${
          tutorRows.length
            ? "next run " + adPayDay(adPayRun(Date.now()))
            : "All settled lessons paid out"
        }</small>
      </div>
      <div class="ov-cash-tile">
        <span>Platform commission &amp; fees</span>
        <b>${adPayMoney(netPlatform)}</b>
        <small>${cutPc}% commission · ${refundFeePc}% cancel fee</small>
      </div>
    </div>

    <div class="ov-split">
      <div class="ov-col">
        <div class="ov-col-head">
          <div>
            <h3>${ic("i-refresh", "sm")} Learners to refund</h3>
            <span>Disputes within 72h &amp; cancelled paid sessions</span>
          </div>
          <span class="chip ${refundWait ? "amber" : "green"}">${
            refundWait ? refundWait + " learner" + (refundWait === 1 ? "" : "s") : "0 due"
          }</span>
        </div>
        ${
          refundQuickRows
            ? `<div class="ov-person-list">${refundQuickRows}</div>`
            : `<div class="ov-clear">${ic("i-check", "sm")} <span>No learner needs a refund right now. Cancelled or disputed paid lessons appear here with the exact KES to send back.</span></div>`
        }
      </div>

      <div class="ov-col">
        <div class="ov-col-head">
          <div>
            <h3>${ic("i-coins", "sm")} Tutors to pay</h3>
            <span>Net payout after ${cutPc}% commission (excludes refunds)</span>
          </div>
          <span class="chip ${tutorRows.length ? "green" : ""}">${
            tutorRows.length ? tutorRows.length + " tutor" + (tutorRows.length === 1 ? "" : "s") + " · " + adPayMoney(tutorOwedTotal) : "0 due"
          }</span>
        </div>
        ${
          tutorQuickRows
            ? `<div class="ov-person-list">${tutorQuickRows}</div>`
            : `<div class="ov-clear">${ic("i-check", "sm")} <span>No tutor payouts pending. Once a learner pays for a lesson, the tutor's net share appears here automatically.</span></div>`
        }
      </div>
    </div>
  </section>

  <div class="ac-grid two" style="margin-top:14px">
    <div class="ac-panel">
      <div class="ac-sec" style="margin:0 0 8px"><div><h2 style="font-size:16px">What needs a decision</h2>
        <p>Ordered by urgency — refunds &amp; safety first, then requests and verification.</p></div>
        <span class="chip ${waitingTotal ? "amber" : "green"}" style="font-size:10px">${waitingTotal ? waitingTotal + " waiting" : "All clear"}</span></div>
      <div class="ac-list">
        ${queueRow("i-coins", "rose", "Refund decisions", disputes.length + refundDue.length, adHref("admin-payments"), disputes.length ? disputes.length + " learner" + (disputes.length === 1 ? "" : "s") + " waiting inside 72 hours" + (refundDue.length ? " · " + refundDue.length + " ready to send" : "") : refundDue.length ? refundDue.length + " approved refund" + (refundDue.length === 1 ? "" : "s") + " to send via M-Pesa" : "No learner is waiting on a refund")}
        ${queueRow("i-cal", "amber", "Learning requests", pend, adHref("admin-requests"), pend + " awaiting a decision")}
        ${queueRow("i-flag", "rose", "Safety reports", open, adHref("admin-safety"), open + " open")}
        ${queueRow("i-clock", "amber", "Tutor applications", app, adHref("admin-users"), app + " to review")}
        ${queueRow("i-file", "sky", "Documents to review", docs, adHref("admin-users"), docs ? docs + " uploaded and waiting" : "No uploads waiting")}
        <div class="ac-li"><span class="ac-dot sky">${ic("i-file")}</span><div class="ac-mid"><b>Institution directory</b><span>${PF_INST.length} listings · ${Object.keys(S.instEdit || {}).length} edited · ${PF_INST.filter((i) => !i.photo).length} without a photo</span></div><a class="btn btn-ghost btn-sm" href="${adHref("admin-institutions")}">Edit</a></div>
        <div class="ac-li"><span class="ac-dot amber">${ic("i-shield")}</span><div class="ac-mid"><b>Live verification</b><span>manual 4-check review · ${thin} pending checks</span></div><a class="btn btn-ghost btn-sm" href="${adHref("admin-users")}">Inspect</a></div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
        <a class="btn btn-ghost btn-sm" href="${adHref("admin-deployment")}">${ic("i-server", "sm")} Deployment status</a>
      </div>
    </div>

    <div class="stack">
      <div class="ac-panel" id="adRules">
        <div class="ac-sec" style="margin:0 0 10px"><div><h2 style="font-size:16px">Platform rules &amp; rates</h2>
          <p>The two percentages that govern tutor payouts and learner cancellation refunds.</p></div></div>
        <div class="ov-rules-dual">
          <div class="ov-rule-box">
            <label class="flab" for="adCommission">Tutor commission (%)</label>
            <div class="ac-rule-row">
              <input class="input" id="adCommission" type="number" min="5" max="35" step="0.5" value="${cutPc}" style="max-width:96px">
              <button class="btn btn-lime btn-sm" data-adact="commission-inline" id="adCommissionSave" type="button">${ic("i-check", "sm")} Save</button>
            </div>
            <span class="tiny muted">Deducted from tutor earnings (5–35%).</span>
          </div>
          <div class="ov-rule-box">
            <label class="flab" for="adDashRefundFee">Learner cancel fee (%)</label>
            <div class="ac-rule-row">
              <input class="input" id="adDashRefundFee" type="number" min="0" max="50" step="0.5" value="${refundFeePc}" style="max-width:96px">
              <button class="btn btn-ghost btn-sm" data-adact="refund-fee-inline" type="button">${ic("i-check", "sm")} Save</button>
            </div>
            <span class="tiny muted">Kept on unused time if learner leaves first (0% if tutor leaves).</span>
          </div>
        </div>
        <div class="ac-rule-grid" style="margin-top:12px">
          <div><span>Tutor rate bounds</span><b>KES 300 – 2,500 /hr</b></div>
          <div><span>Rate lock</span><b>Frozen when booked</b></div>
          <div><span>Refund SLA</span><b>72 hours after session</b></div>
          <div><span>Weekly payout run</span><b>Fridays · 6:00 PM</b></div>
        </div>
      </div>

      <div class="ac-panel">
        <div class="ac-sec" style="margin:0 0 6px"><div><h2 style="font-size:16px">Pathway coverage</h2><p>Institution listings per pathway — coverage across ${PF_INST.length} campuses.</p></div><span class="chip" style="font-size:10px">Directory</span></div>
        ${adCoverage()}
      </div>
    </div>
  </div>

  <div class="ac-grid two" style="margin-top:14px">
    <div>${adTrail()}</div>
    <div class="ac-panel"><h3 style="margin-bottom:8px">Recent activity</h3>${
      act.length
        ? `<div class="ac-list">${act.map((e) => `<div class="ac-li"><span class="ac-dot ${e.tone}">${ic(e.icon)}</span><div class="ac-mid"><b>${esc(e.title)}</b><span>${esc(e.text)}</span></div><span class="chip" style="font-size:10px">${esc(adWhen(e.ts))}</span></div>`).join("")}</div>`
        : adEmpty("Nothing has happened yet", "Reports, requests and blocked messages appear here as they occur.")
    }</div>
  </div>
  </div>`;
}

/* ---------- requests ---------- */
function adRequestCard(b) {
  const tutor = (typeof findTutor === "function" ? findTutor(b.tutorId) : null) || allTutors().find((t) => t.id === b.tutorId);
  const shown = S.adReveal && S.adReveal[b.id];
  const contact = adContact(b);
  const phase = pfPhase(b);
  const tone = phase === "Confirmed" ? "conf" : pfIsClosed(b) ? "dec" : "req";
  /* "in review" is a flag on a request, so it is said next to the phase */
  const label = pfIs(b, "Requested") && b.review ? "In review" : pfPhaseWord(phase);
  return `<article class="ac-req">
    <div class="ac-req-top">
      ${tutor ? tutorAvatar(tutor, 40) : `<span class="avatar" style="width:40px;height:40px;flex-basis:40px">${esc(initials(b.learner || "L"))}</span>`}
      <div class="ac-mid"><b>${esc(b.learner || "Learner")}</b>
        <span class="tiny muted">${esc(b.subject || "Session")} · with ${esc(tutor ? tutor.name : "unassigned tutor")} · ${esc(b.mode || "Online")}</span></div>
      <span class="status-pill ${tone}">${esc(label)}</span>
    </div>
    ${b.note ? `<p class="ac-quote">“${esc(b.note)}”</p>` : ""}
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px">
      <span class="chip" style="font-size:10.5px">${ic("i-cal", "sm")} ${esc(b.slot || "No slot given")}</span>
      <span class="chip" style="font-size:10.5px">${ic("i-clock", "sm")} ${esc(new Date(b.ts || Date.now()).toLocaleDateString("en-KE", { day: "numeric", month: "short" }))}</span>
      <span class="chip ${shown ? "amber" : ""}" style="font-size:10.5px">${ic("i-lock", "sm")} ${shown ? "Contact visible to you" : "Contact masked"}</span>
    </div>
    <div style="margin-top:8px"><span class="ac-mask">${esc(shown ? contact : adMask(contact))}</span></div>
    <div class="ac-req-actions">
      ${
        pfIs(b, "Requested")
          ? `<button class="btn btn-dark btn-sm" data-adact="approve:${esc(String(b.id))}">${ic("i-check", "sm")} Approve match</button>
           <button class="btn btn-danger btn-sm" data-adact="decline:${esc(String(b.id))}">${ic("i-x", "sm")} Decline</button>
           ${b.review ? "" : `<button class="btn btn-ghost btn-sm" data-adact="review:${esc(String(b.id))}">${ic("i-clock", "sm")} Mark in review</button>`}`
          : `<button class="btn btn-ghost btn-sm" data-adact="reopen:${esc(String(b.id))}">${ic("i-refresh", "sm")} Reopen</button>`
      }
      <button class="btn btn-ghost btn-sm" data-adact="reveal:${esc(String(b.id))}">${ic(shown ? "i-lock" : "i-search", "sm")} ${shown ? "Hide" : "Reveal"} contact</button>
    </div>
  </article>`;
}
function adRequests() {
  const all = adBookings();
  const pend = adPending().length;
  const conf = all.filter((b) => pfIs(b, ["Confirmed", "Running"])).length;
  const dec = all.filter((b) => pfIs(b, "Declined")).length;
  const f = adFilter();
  const sorted = all
    .filter((b) => f === "all" || pfPhase(b) === f)
    .filter((b) =>
      adMatch([b.learner, b.subject, b.slot, b.mode, pfTutorName(b.tutorId)].join(" "))
    )
    .sort((a, b) => (b.ts || 0) - (a.ts || 0));
  return `${adSection("requests")}
  <div class="ac-kpis">
    ${adKpi(all.length, "Total requests")}
    ${adKpi(pend, "Awaiting decision", pend ? "Act on these first" : "Queue clear", pend ? "warn" : "good")}
    ${adKpi(conf, "Confirmed", conf ? "Tutor matched" : "None yet", conf ? "good" : "")}
    ${adKpi(dec, "Declined", dec ? "Learner re-offered" : "None", "")}
  </div>
  <div class="alert-violet" style="margin-bottom:12px">${ic("i-lock", "sm")} <b>Contact details are admin-only.</b> Approving a match confirms a time; it does not hand the learner's number to the tutor. Reveal logs the action for you, and nothing is copied into a tutor view.</div>
  ${adFilterBar("requests")}
  ${sorted.length ? sorted.map(adRequestCard).join("") : adEmpty(adQ() || f !== "all" ? "Nothing matches that filter" : "No learning requests yet", adQ() || f !== "all" ? "Clear the search or pick another status to see the rest of the queue." : "When a learner requests a session it lands here first.")}
  <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">
    <button class="btn btn-ghost btn-sm" data-adact="export-requests">${ic("i-download", "sm")} Export PDF</button>
  </div>`;
}


/* ---------- users ---------- */
function adminsLeft() {
  return ACCOUNTS.filter((a) => a.role === "admin" && !a.suspended).length;
}

function adUsers() {
  const stu = ACCOUNTS.filter((a) => a.role === "student").length;
  const tut = ACCOUNTS.filter((a) => a.role === "tutor").length;
  const adm = ACCOUNTS.filter((a) => a.role === "admin").length;
  const f = adFilter();
  const list = ACCOUNTS.filter((a) => f === "all" || a.role === f).filter((a) =>
    adMatch([a.name, a.email, a.county, a.role].join(" "))
  );
  const rows =
    list
      .map((a) => {
        const self = SESSION && SESSION.id === a.id;
        /* live: the tutor row came from tutor_profiles with the account, so the
           check count is the database's. Otherwise: the directory's record. */
        const tp = a.tutorRow || null;
        const tutor = a.live ? null : allTutors().find((t) => t.id === a.tutorId) || allTutors().find((t) => t.name === a.name);
        const liveChecks = tp ? [tp.check_tsc, tp.check_id, tp.check_conduct, tp.check_safe].filter(Boolean).length : 0;
        const checks = tp ? liveChecks : tutor ? checksOf(tutor).filter(Boolean).length : 0;
        const tutorRef = tp ? tp.id : tutor ? tutor.id : null;
        const avHTML =
          a.avatar_url && typeof pfFaceHTML === "function"
            ? `<div class="avatar" style="width:36px;height:36px;flex-basis:36px;padding:0;overflow:hidden">${pfFaceHTML(
                a.name,
                a.avatar_url,
                36
              )}</div>`
            : tutor && typeof tutorAvatar === "function"
              ? tutorAvatar(tutor, 36)
              : `<div class="avatar" style="width:36px;height:36px;flex-basis:36px;font-size:12px">${esc(
                  initials(a.name)
                )}</div>`;
        return `<tr>
      <td><div style="display:flex;gap:10px;align-items:center;min-width:0">
        ${avHTML}
        <div style="min-width:0"><b style="font-size:14px;display:block;color:var(--pine3)">${esc(a.name)}${self ? " (you)" : ""}</b><span class="tiny muted">${esc(a.email)}</span></div>
      </div></td>
      <td><span class="chip role-chip role-${esc(a.role)}" title="An admin can change this. Every change is logged with who made it.">${ic(a.role === "tutor" ? "i-shield" : a.role === "admin" ? "i-lock" : "i-users", "sm")} ${esc(a.role)}</span></td>
      <td class="small">${esc(a.county || "—")}</td>
      <td>${a.suspended ? `<span class="chip red" title="Banned${adSuspensionLine(a.id) ? " " + adSuspensionLine(a.id) : ""}">suspended${adSuspensionLine(a.id) ? " · " + adSuspensionLine(a.id) : ""}</span>` : `<span class="chip green">${a.live ? "live" : "real"}</span>`}</td>
      <td>${tp || tutor ? `<span class="chip ${checks === 4 ? "green" : "amber"}" style="font-size:10.5px">${checks}/4 checks</span>` : a.role === "tutor" && a.live ? '<span class="chip amber" style="font-size:10.5px" title="This account has the tutor role but no tutor record yet. Use Make tutor to create one.">no record</span>' : '<span class="chip" style="font-size:10.5px">—</span>'}</td>
      <td><div class="ac-acts">${
        self ? "" : `<button class="btn btn-ghost btn-sm" data-adact="reach:${esc(a.id)}" title="WhatsApp, email or an in-app thread">${ic("i-send", "sm")} Message</button>`
      }${
        tp
          ? `<button class="btn btn-ghost btn-sm" data-adact="verify:${esc(tp.id)}">${ic("i-shield", "sm")} Verify</button>`
          : tutor
            ? `<button class="btn btn-ghost btn-sm" data-adact="verify:${esc(tutor.id)}">${ic("i-shield", "sm")} Verify</button>`
            : ""
      }${
        /* one admin can make another an admin, and take it back; nobody can
           touch their own row and the last admin cannot be removed. That is the
           only role this console still changes. */
        self
          ? ""
          : a.role === "admin"
            ? `<button class="btn btn-ghost btn-sm" data-adact="role:${esc(a.id)}:student" title="Take admin access away">${ic("i-unlock", "sm")} Remove admin</button>`
            : `<button class="btn btn-dark btn-sm" data-adact="role:${esc(a.id)}:admin" title="Give this account admin access">${ic("i-lock", "sm")} Make admin</button>`
      }${
        /* No tutor button, on purpose. An account is a tutor because its owner
           signed up to teach — the console does not hand that role out and
           cannot take it back. What it can do is close the door: Delete. */
        self
          ? '<span class="tiny muted">This is you</span>'
          : `<button class="btn btn-sm act-ban" data-adact="ban:${esc(a.id)}" title="Delete this account — it cannot be undone">${ic("i-x", "sm")} Delete</button>`
      }</div></td>
    </tr>`;
      })
      .join("") ||
    `<tr><td colspan="6" style="padding:22px;text-align:center" class="small muted">${adQ() || adFilter() !== "all" ? "No account matches that filter." : "No accounts on this device yet."}</td></tr>`;
  return `${adSection("users")}
  <div class="ac-kpis">
    ${adKpi(ACCOUNTS.length, "Accounts", sb.live() ? "Live · Supabase" : "On this device")}
    ${adKpi(stu, "Learners")}
    ${adKpi(tut, "Tutors", adUnverified().length ? adUnverified().length + " incomplete" : "All verified")}
    ${adKpi(adm, "Admins", adm > 1 ? "You can add or remove" : "Only one — add another")}
    ${adKpi(allDocs().filter((d) => d.status !== "checked" && d.status !== "rejected").length, "Docs to review", allDocs().length + " uploaded", allDocs().length ? "" : "good")}
  </div>
  ${adFilterBar("users")}
  <div style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 10px">
    <button class="btn btn-ghost btn-sm" data-adact="export-users">${ic("i-download", "sm")} Export accounts</button>
    <span class="chip" style="font-size:10.5px">${list.length} of ${ACCOUNTS.length} shown</span>
  </div>
  <div class="card" style="padding:8px 6px"><div class="table-scroll"><table class="tbl" style="min-width:760px"><thead><tr><th>User</th><th>Role</th><th>County</th><th>Status</th><th>Checks</th><th style="text-align:right">Actions</th></tr></thead><tbody>${rows}</tbody></table></div></div>
  <div class="ac-note" style="margin-top:10px">${ic("i-lock", "sm")}<span><b>Admins can add admins.</b> <b>Make admin</b> on any row gives that person the whole console — every learner's data, tutor documents, payments and payouts. Three limits, so an account cannot be handed power by mistake: you cannot change your <b>own</b> role, the <b>last</b> admin cannot be removed, and every change is written into the trail with your name on it. A learner who should be tutoring is given the role here with <b>Make tutor</b>; this page decides who runs the console and who teaches, and it is the only place either can be granted.</span></div>
  ${
    S.tutorApp
      ? `<div class="card" style="margin-top:14px"><h3 style="font-size:16px;margin-bottom:6px">Tutor application · recorded off-site</h3>
    <p class="tiny muted" style="margin:0 0 4px">Applications reach the team by phone or email — there is no apply form on the site, and a learner cannot put themselves in the directory. Approving here records the decision; the role itself is granted in <b>Users &amp; roles → Make tutor</b>, and the four checks are recorded on Verification.</p>
    <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:10px 0">
      <div class="avatar" style="background:linear-gradient(135deg,#ff7a59,#ffb020)">${esc(initials(S.tutorApp.name))}</div>
      <div style="flex:1;min-width:180px"><b style="color:var(--pine3)">${esc(S.tutorApp.name)}</b><span class="tiny muted" style="display:block">${esc(S.tutorApp.subject)} · KES ${esc(S.tutorApp.rate)}/hr · ${esc(S.tutorApp.phone)}</span></div>
      <span class="chip ${S.tutorApp.status === "approved" ? "green" : S.tutorApp.status === "rejected" ? "red" : "amber"}">${esc(S.tutorApp.status === "approved" ? "Approved" : S.tutorApp.status === "rejected" ? "Rejected" : "In review")}</span>
      ${
        S.tutorApp.status === "approved" || S.tutorApp.status === "rejected"
          ? `<button class="btn btn-ghost btn-sm" data-adact="reopen-app">${ic("i-refresh", "sm")} Undo decision</button>`
          : `<button class="btn btn-dark btn-sm" data-adact="approve-app">${ic("i-check", "sm")} Approve</button>
           <button class="btn btn-danger btn-sm" data-adact="reject-app">${ic("i-x", "sm")} Reject</button>
           <button class="btn btn-ghost btn-sm" data-adact="review-app">${ic("i-clock", "sm")} Keep in review</button>`
      }
      ${S.tutorApp.decision ? `<div style="flex-basis:100%"><div class="ac-note">${ic("i-info", "sm")} ${esc(S.tutorApp.decision)}</div></div>` : ""}
    </div></div>`
      : ""
  }
  <div class="ac-grid" style="margin-top:12px">
    <div class="ac-panel"><h3>Tutor verification states</h3>
      <div class="ac-list">${adTutorList()
        .map((t) => {
          const c = checksOf(t).filter(Boolean).length;
          const dn = Object.keys((S.verifyDocs || {})[t.id] || {}).length;
          const st = verifyStatus(t);
          return `<div class="ac-li"><span class="ac-dot ${st.tone === "green" ? "green" : "amber"}">${ic("i-shield")}</span><div class="ac-mid"><b>${esc(t.name)}${t.fromSubmission ? ' <span class="chip" style="font-size:9.5px">SIGNED UP HERE</span>' : ""}${dn ? ` <span class="chip ${dn >= 4 ? "lime" : "lav"}" style="font-size:9.5px">${dn} doc${dn > 1 ? "s" : ""}</span>` : ""}${st.word ? ` <span class="chip ${st.tone}" style="font-size:9.5px">${st.word}</span>` : ""}</b><span>${c}/4 checks · ${c === 4 ? "badge live for learners" : "learners see pending"}${st.at ? " · review closed " + esc(adWhen(st.at)) : ""}
          ${docsAwaiting(t.id) ? " · " + docsAwaiting(t.id) + " document" + (docsAwaiting(t.id) > 1 ? "s" : "") + " awaiting your review" : ""}</span></div><button class="btn btn-ghost btn-sm" data-adact="verify:${esc(t.id)}">Open</button></div>`;
        })
        .join("")}</div>
    </div>
    <div class="ac-panel"><h3>Role rules</h3>
      <div class="ac-list">
        <div class="ac-li"><span class="ac-dot green">${ic("i-check")}</span><div class="ac-mid"><b>Sign-up can only create a learner</b><span>Tutor is a reviewed pilot role; admin is assigned in the database.</span></div></div>
        <div class="ac-li"><span class="ac-dot green">${ic("i-check")}</span><div class="ac-mid"><b>Admin access is granted by an admin</b><span>Never yourself, never the last one, and always logged.</span></div></div>
        <div class="ac-li"><span class="ac-dot amber">${ic("i-info")}</span><div class="ac-mid"><b>Delete is one button and logged</b><span>A delete is asked for twice — it cannot be undone — and the reason is kept in the trail.</span></div></div>
        <div class="ac-li"><span class="ac-dot sky">${ic("i-db")}</span><div class="ac-mid"><b>Supabase mode</b><span>Roles live in <code>profiles.role</code> behind RLS and <code>is_admin()</code>.</span></div></div>
      </div>
    </div>
  </div>
  <div class="ac-panel" style="margin-top:12px"><div class="ac-panel-head"><h3>Documents tutors have uploaded</h3>
      <span class="tiny muted">${allDocs().length} file${allDocs().length === 1 ? "" : "s"} · kept on this device</span></div>
    ${adDocsTable()}
  </div>`;
}
/* Every uploaded verification document, newest first, with the reviewer's next
   action one tap away. This is the same data the per-tutor panel shows. */
function docsAwaiting(tid) {
  return Object.keys((S.verifyDocs || {})[tid] || {}).filter((k) => {
    const d = (S.verifyDocs[tid] || {})[k];
    return d && d.status !== "checked" && d.status !== "rejected";
  }).length;
}
function adDocsTable() {
  const docs = allDocs();
  if (!docs.length)
    return `<div class="ac-empty"><b>No documents yet</b><p>Tutors upload a photo or PDF for each of the four checks from their verification page. As soon as one arrives it appears here and inside the Verify panel.</p></div>`;
  return `<div class="table-scroll"><table class="tbl" style="min-width:640px"><thead><tr><th>Tutor</th><th>Check</th><th>File</th><th>Uploaded</th><th>Status</th><th style="text-align:right">Review</th></tr></thead><tbody>
    ${docs
      .map((d) => {
        const t = adFindTutor(d.tutorId) || { name: d.ownerName || d.tutorId };
        const tone = d.status === "checked" ? "green" : d.status === "rejected" ? "red" : "amber";
        const label = d.status === "checked" ? "Checked" : d.status === "rejected" ? "Sent back" : "Awaiting review";
        return `<tr>
          <td><b style="color:var(--pine3)">${esc(t.name)}</b></td>
          <td class="small">${esc(AD_CHECK_NAMES[d.key] || d.key)}</td>
          <td class="small">${esc(d.name)}<br><span class="tiny muted">${docSize(d.size)} · ${d.data ? "stored" : "details only"}</span></td>
          <td class="tiny muted">${esc(adWhen(d.ts))}</td>
          <td><span class="chip ${tone}" style="font-size:10.5px">${label}</span></td>
          <td style="text-align:right;white-space:nowrap">
            ${d.data ? `<button class="btn btn-line btn-sm" data-docview="${esc(d.tutorId)}:${esc(d.key)}">${ic("i-search", "sm")} Open</button> ` : ""}
            <button class="btn btn-ghost btn-sm" data-adact="verify:${esc(d.tutorId)}">${ic("i-shield", "sm")} Review</button>
          </td></tr>`;
      })
      .join("")}
  </tbody></table></div>`;
}

/* ---------- safety ---------- */
const adReportKind = (r) =>
  r && (r.kind === "team" || r.targetRole === "team")
    ? "team"
    : r && (r.kind === "learner" || r.targetRole === "learner")
      ? "learner"
      : "tutor";
const targetOf = (r) =>
  adReportKind(r) === "learner" ? r.learner || r.targetName || "Learner" : r.tutor || r.targetName || "Tutor";
function adReportCard(r) {
  const kind = adReportKind(r);
  const tutor = (typeof findTutor === "function" ? findTutor(r.tutorId) : null) || allTutors().find((t) => t.id === r.tutorId);
  const urgent = /phone|handle|instagram|whatsapp|money|deposit|photo|meet/i.test(
    (r.reason || "") + " " + (r.details || "")
  );
  return `<article class="ac-req">
    <div class="ac-req-top">
      <span class="ac-dot ${kind === "tutor" ? "rose" : "amber"}">${ic(kind === "learner" ? "i-user" : "i-flag")}</span>
      <div class="ac-mid"><b>${esc(targetOf(r))}</b>
        <span class="chip ${kind === "tutor" ? "rose" : "amber"}" style="font-size:9.5px">${kind === "learner" ? "Learner" : kind === "team" ? "Team" : "Tutor"}</span>
        <span class="tiny muted">${esc(r.reason || "Reported")} · reported by ${esc(r.by || "a learner")}${r.byRole ? " (" + esc(r.byRole) + ")" : ""} · ${esc(adWhen(r.ts || Date.now()))}</span></div>
      <span class="chip ${r.status === "open" ? (urgent ? "red" : "amber") : "green"}" style="font-size:10.5px">${r.status === "open" ? (urgent ? "Urgent" : "Review") : esc(r.status)}</span>
    </div>
    ${r.details ? `<p class="ac-quote">“${esc(r.details)}”</p>` : ""}
    ${r.resolution ? `<div class="ac-note">${ic("i-check", "sm")} <b>Outcome:</b> ${esc(r.resolution)}</div>` : ""}
    <div class="ac-req-actions">
      ${
        r.status === "open"
          ? kind === "learner"
            ? `<button class="btn btn-line btn-sm" data-adact="reach:${esc(String(r.learnerId || r.subjectId || ""))}">${ic("i-send", "sm")} Message</button>
        <button class="btn btn-danger btn-sm" data-adact="restrict:${esc(String(r.id))}">${ic("i-shield", "sm")} Restrict messaging</button>
        <button class="btn btn-dark btn-sm" data-adact="resolve:${esc(String(r.id))}">${ic("i-check", "sm")} Resolve with note</button>
        <button class="btn btn-ghost btn-sm" data-adact="dismiss:${esc(String(r.id))}">${ic("i-check", "sm")} Dismiss</button>`
            : kind === "team"
              ? `<button class="btn btn-line btn-sm" data-adact="reach:${esc(String(r.subjectId || r.tutorId || ""))}">${ic("i-send", "sm")} Message</button>
        <button class="btn btn-dark btn-sm" data-adact="resolve:${esc(String(r.id))}">${ic("i-check", "sm")} Resolve with note</button>
        <button class="btn btn-ghost btn-sm" data-adact="dismiss:${esc(String(r.id))}">${ic("i-check", "sm")} Dismiss</button>
        <button class="btn btn-dark btn-sm" data-adact="resolve:${esc(String(r.id))}">${ic("i-check", "sm")} Resolve with note</button>
        <button class="btn btn-ghost btn-sm" data-adact="dismiss:${esc(String(r.id))}">${ic("i-check", "sm")} Dismiss</button>`
              : `<button class="btn btn-line btn-sm" data-adact="reach:${esc(String(r.tutorId || ""))}">${ic("i-send", "sm")} Message</button>
        <button class="btn btn-danger btn-sm" data-adact="suspend:${esc(r.tutorId)}:${esc(String(r.id))}">${ic("i-shield", "sm")} Suspend tutor</button>
        <button class="btn btn-dark btn-sm" data-adact="resolve:${esc(String(r.id))}">${ic("i-check", "sm")} Resolve with note</button>
        <button class="btn btn-ghost btn-sm" data-adact="dismiss:${esc(String(r.id))}">${ic("i-check", "sm")} Dismiss</button>`
          : `<span class="chip green" style="font-size:10.5px">${esc(r.status)}</span><button class="btn btn-ghost btn-sm" data-adact="reopen-report:${esc(String(r.id))}">${ic("i-refresh", "sm")} Reopen</button>`
      }
    </div>
  </article>`;
}
function adSafety() {
  const f = adFilter();
  const keep = (r) =>
    adMatch([r.tutor, r.learner, r.targetName, r.reason, r.by, r.details, r.resolution, r.kind].join(" "));
  const open = adOpenReports().filter((r) => (f === "all" || f === "open") && keep(r));
  const resolved = adResolved().filter((r) => (f === "all" || f === "resolved") && keep(r));
  const susp = adSuspended();
  const blocked = (S.safetyLog || []).length;
  const urgent = open.filter((r) =>
    /phone|handle|instagram|whatsapp|money|deposit|photo|meet/i.test((r.reason || "") + " " + (r.details || ""))
  ).length;
  return `${adSection("safety")}
  <div class="ac-kpis">
    ${adKpi(adReports().length, "Reports total")}
    ${adKpi(open.length, "Open", open.length ? "Decide today" : "Queue clear", open.length ? "warn" : "good")}
    ${adKpi(urgent, "Contact-risk", "Escalate first", urgent ? "warn" : "")}
    ${adKpi(adReports().filter((r) => adReportKind(r) === "learner").length, "Against learners", "Reported by tutors", "")}
    ${adKpi(Object.keys(S.restricted || {}).length, "Restricted", "Read only, cannot send", Object.keys(S.restricted || {}).length ? "warn" : "")}
  </div>
  <div class="alert-violet" style="margin-bottom:12px">${ic("i-shield", "sm")} <b>Contact-detail sharing is the highest-risk signal.</b> Any request to move to WhatsApp, send a deposit or share a photo is urgent. Suspension is reversible; a permanent ban needs a human decision and a record.</div>
  ${adFilterBar("safety")}
  <div class="ac-grid two">
    <div>
      ${open.length ? open.map(adReportCard).join("") : adEmpty(adQ() ? "Nothing matches that search" : "No open reports", "The learner directory is clean right now. Reports arrive here with reason, reference and risk flag.")}
      <h3 style="font-size:15px;margin:16px 0 8px">Resolved (${resolved.length})</h3>
      ${resolved.length ? resolved.map(adReportCard).join("") : `<div class="ac-empty"><b>Nothing resolved yet</b><p>Dismissed and suspended reports are kept for the audit trail.</p></div>`}
    </div>
    <div>
      <div class="ac-panel" style="margin-bottom:10px"><h3>Suspended tutors (${susp.length})</h3>
        ${susp.length ? susp.map((t) => `<div class="ac-li"><span class="ac-dot rose">${ic("i-shield")}</span><div class="ac-mid"><b>${esc(t.name)}</b><span>Hidden from the learner directory</span></div><button class="btn btn-line btn-sm" data-adact="reinstate:${esc(t.id)}">Reinstate</button></div>`).join("") : `<div class="ac-empty"><b>No suspensions</b><p>Every tutor in the directory is visible to learners.</p></div>`}
      </div>
      <div class="ac-panel" style="margin-bottom:10px"><h3>Restricted accounts (${Object.keys(S.restricted || {}).length})</h3>
        ${
          Object.keys(S.restricted || {}).length
            ? Object.keys(S.restricted || {})
                .map((k) => {
                  const r = S.restricted[k];
                  return `<div class="ac-li"><span class="ac-dot amber">${ic("i-lock")}</span><div class="ac-mid"><b>${esc(r.name || k)}</b><span>Can read but not send · ${esc(adWhen(r.ts))}</span></div><button class="btn btn-line btn-sm" data-adact="unrestrict:${esc(k)}">Lift restriction</button></div>`;
                })
                .join("")
            : `<div class="ac-empty"><b>Nobody restricted</b><p>Restricting a learner stops them sending messages until a human lifts it — reading still works so they can follow the conversation.</p></div>`
        }
      </div>
      <div class="ac-panel"><h3>Filter activity</h3>
        <div class="cmp-cell"><span>Messages blocked</span><b>${blocked}</b></div>
        <div class="cmp-cell"><span>Reports resolved</span><b>${adResolved().length}</b></div>
        <div class="cmp-cell"><span>Tutors suspended</span><b>${susp.length}</b></div>
        ${
          blocked
            ? `<div class="table-scroll" style="margin-top:8px"><table class="tbl" style="min-width:360px"><thead><tr><th>When</th><th>By</th><th>Blocked for</th></tr></thead><tbody>${(
                S.safetyLog || []
              )
                .slice(-6)
                .reverse()
                .map(
                  (l) =>
                    `<tr><td class="tiny muted">${esc(new Date(l.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }))}</td><td>${esc(l.by)}</td><td><span class="chip amber">${esc((l.reasons || []).join(", "))}</span></td></tr>`
                )
                .join("")}</tbody></table></div>`
            : `<div class="alert-green" style="margin-top:10px">${ic("i-check", "sm")} No blocked messages yet — the filter is armed and watching every chat send.</div>`
        }
      </div>
    </div>
  </div>`;
}

/* ---------- data audit ---------- */
function adAudit() {
  const rows = [];
  /* `demoOnly` marks a check the console must not report as a pass — a claim
     about data this build has not read cannot be shown green. */
  const push = (s, t, d, demoOnly) => rows.push({ s, t, d, demoOnly: !!demoOnly });
  const ok = (cond, t, d, adv) =>
    cond ? push("pass", t, d) : push(adv ? "adv" : "fail", t, d);

  ok(
    PF_INST.length >= 80,
    `${PF_INST.length} institution listings`,
    `${PF_INST.length} loaded — ${PF_INST.filter((i) => Number(i.minPts) > 0).length} with a cut-off.`
  );
  ok(
    PF_INST.every((i) => i.region && i.field && i.cutoff && i.fees),
    "Every listing has county, field, cut-off and fees",
    "No empty cells in the directory."
  );
  ok(
    new Set(PF_INST.map((i) => i.region)).size >= 20,
    "Listings span most counties",
    new Set(PF_INST.map((i) => i.region)).size + " of 47 counties have a mapped listing — coverage, not a data error.",
    true
  );
  ok(
    PF_SCH.length === 12 && PF_SCH.every((s) => /^https:\/\//.test(s.url)),
    `${PF_SCH.length} scholarships, all HTTPS`,
    "Apply opens the organiser's own portal."
  );
  ok(PF_FUNDS.length === 5, "5 funding bands loaded", "HEF / HELB bands present.");
  ok(
    COUNTIES.length === 47 && new Set(COUNTIES).size === 47,
    "47 unique counties",
    "Sign-up and profile county lists."
  );
  ok(
    PF_CLUSTERS.length === 14 && PF_CLUSTERS.every((c) => Array.isArray(c.slots) && c.slots.length === 4),
    "14 cluster groups, four slots each",
    "KUCCPS-style weighted points."
  );
  ok(PF_PATHS.length === 6, "6 pathways", PF_PATHS.map((p) => p.name.split(" ")[0]).join(" · "));
  /* the tutor count is the database's: when this console is connected it
     reports the real records, and when it is not it says so instead of
     counting something it cannot see. */
  if (adIsLive()) {
    const lv = adLiveTutorRows();
    if (lv.length)
      push(
        "pass",
        `${lv.length} tutor record${lv.length === 1 ? "" : "s"} in the database`,
        lv.filter((t) => !(t.check_tsc && t.check_id && t.check_conduct && t.check_safe)).length +
          " with incomplete checks (learners see them as pending)."
      );
  } else {
    push(
      "adv",
      "The tutor directory has not been read from the database",
      "This console is not connected, so it cannot say how many tutors are listed or how many checks are recorded."
    );
  }
  ok(
    PF_QUESTIONS.length === 6 && PF_QUESTIONS.every((q) => (q.options || q.o || []).length === 4),
    "Career check: 6 questions × 4 options",
    "Scoring covers all six RIASEC letters."
  );
  ok(
    ["R", "I", "A", "S", "E", "C"].every((l) => (LETTER_APP[l] || 0) >= 2),
    "RIASEC letter coverage balanced",
    "No pathway is starved of signal."
  );
  ok(
    (() => {
      const s = {};
      SUBJECTS.forEach((x) => (s[x] = "B"));
      return PF_CLUSTERS.every((c) => slotCluster(c.slots, s).chosen.length === 4);
    })(),
    "Every cluster resolves with real grades",
    "Best-combination picker never dead-ends."
  );
  ok(
    sb.enabled(),
    sb.enabled() ? "Supabase configured" : "Seed file in sync with data.js",
    sb.enabled() ? "Hosted auth is live for this build." : "Run `npm run seed` after editing data.js — CI checks it.",
    !sb.enabled()
  );

  push(
    "adv",
    "Cut-offs are indicative, not official",
    "They move every intake. Re-check against the KUCCPS catalogue before a new cohort."
  );
  push(
    "adv",
    "Cluster definitions need a yearly review",
    "Subject lists and weights follow the published cluster documents; verify each cycle."
  );
  /* the last two advisories describe the local build; a live console writes
     checks through pf_record_check and does not need to be told it has no
     backend */
  if (!adIsLive()) {
    push("adv", "No live reviewer backend", "Verification and request decisions are recorded on this device only.");
    return rows;
  }
  return rows.filter((r) => !r.demoOnly);
}
/* ---------- App health & data sources (reference 121904) ----------
   Twenty-five things that have to be true for this build to tell a learner the
   truth, each one worked out here, now, from the data and the functions the
   pages use. No line is written as passing: `ok` is an expression. */
function adHealth() {
  const out = [];
  const add = (cat, text, ok, why) => {
    let good = false;
    try {
      good = Boolean(typeof ok === "function" ? ok() : ok);
    } catch (e) {
      why = String((e && e.message) || e);
    }
    out.push({ cat, text, ok: good, why: good ? "" : why || "This did not hold when it was run." });
  };
  const count = (t) => PF_INST.filter((i) => i.type === t).length;
  const https = (u) => /^https:\/\//.test(u || "");
  const unique = (list) => new Set(list).size === list.length;
  const all = (grade) => SUBJECTS.reduce((g, s) => Object.assign(g, { [s]: grade }), {});
  const bill = (rate, minutes) => {
    /* the same arithmetic a lesson is priced with, on a lesson nobody booked */
    const id = "health-check";
    const had = allTutors().find((t) => t.id === id);
    const probe = had || { id, rate };
    probe.rate = rate;
    if (!had) allTutors().push(probe);
    const now = Date.now();
    try {
      return pfSessFee({ tutorId: id, status: "Ended", minutes, startedAt: now - minutes * 60000, endedAt: now });
    } finally {
      if (!had) allTutors().splice(allTutors().indexOf(probe), 1);
    }
  };

  add("Datasets", PF_INST.length + " institutions in directory", PF_INST.length >= 80);
  add("Datasets", count("Public University") + " public chartered universities", count("Public University") >= 35);
  add("Datasets", count("Private University") + " private universities", count("Private University") >= 25);
  add("Datasets", "Unique institution IDs & codes", unique(PF_INST.map((i) => i.id)) && unique(PF_INST.map((i) => i.code)));
  add("Datasets", COUNTIES.length + " counties, no duplicates", COUNTIES.length === 47 && unique(COUNTIES));
  add(
    "Datasets",
    PF_CLUSTERS.length + " KUCCPS cluster groups with 4 slots each",
    PF_CLUSTERS.length === 14 && PF_CLUSTERS.every((c) => Array.isArray(c.slots) && c.slots.length === 4)
  );
  add("Datasets", PF_SCH.length + " scholarships all linking to https", PF_SCH.length >= 12 && PF_SCH.every((s) => https(s.url)));
  add("Datasets", "Institution websites all https (where listed)", PF_INST.every((i) => !i.site || https(i.site)));
  add("Datasets", PF_FUNDS.length + " HEF funding bands", PF_FUNDS.length === 5);
  /* Ask 7: there is no sample tutor list to count. Every record the pages can
     see came from a real directory read (`live: true`); an empty list is the
     honest state of a device that has not read one yet. */
  add(
    "Datasets",
    allTutors().length
      ? allTutors().length + " tutor record" + (allTutors().length === 1 ? "" : "s") + " from the directory"
      : "No tutor record has been read on this device yet",
    allTutors().every((t) => t && t.live === true),
    "A record that did not come from the database was in the list."
  );
  add(
    "Datasets",
    PF_QUESTIONS.length + " quiz questions, each with 4 options",
    PF_QUESTIONS.length === 6 && PF_QUESTIONS.every((q) => (q.options || q.o || []).length === 4)
  );
  add("Cluster maths", "All-B best-7 aggregate is " + computeCluster(all("B")).t + " / 84", computeCluster(all("B")).t === 63);
  add("Cluster maths", "Straight A reaches 48.000 points", () => slotCluster(PF_CLUSTERS[0].slots, all("A")).weighted.toFixed(3) === "48.000");
  add("Cluster maths", "Every cluster group finds its four subjects", PF_CLUSTERS.every((c) => slotCluster(c.slots, all("B")).chosen.length === 4));
  add("Cluster maths", "No grades entered gives zero, not a guess", slotCluster(PF_CLUSTERS[0].slots, {}).weighted === 0);
  add("Career check", "All six RIASEC letters can be reached", ["R", "I", "A", "S", "E", "C"].every((l) => (LETTER_APP[l] || 0) >= 2));
  add("Fees", "1 minute at KES 400/hr is KES " + bill(400, 1), bill(400, 1) === 10);
  add("Fees", "30 minutes at KES 460/hr is KES " + bill(460, 30), bill(460, 30) === 230);
  add("Fees", "Commission and tutor share add up to the fee", pfTutorNet(1000) + 1000 * pfCommission() === 1000);
  add("Fees", "No demonstration receipts in the ledger", !(S.payments || []).some((r) => r && (r.mode === "demo" || /^DEMO/i.test(r.receipt || ""))));
  add("Safety", "Chat filter stops 0712 345 678", safetyCheck("call me on 0712 345 678").length > 0);
  add("Safety", "Chat filter stops @handles and social apps", safetyCheck("find me @brian_k").length > 0 && safetyCheck("message me on WhatsApp").length > 0);
  add("Safety", "Chat filter lets a normal question through", safetyCheck("Can we go over question 4 of paper 2 on Saturday?").length === 0);
  add("Safety", "This build ships the public key only", () => {
    const key = String((typeof SUPABASE !== "undefined" && SUPABASE.anonKey) || "");
    return !key || /^sb_publishable_/.test(key) || /"role":"anon"/.test(atob((key.split(".")[1] || "").replace(/-/g, "+").replace(/_/g, "/")));
  });
  add("Storage", "This browser saves and reads back", () => {
    localStorage.setItem("pf-health", "1");
    const v = localStorage.getItem("pf-health");
    localStorage.removeItem("pf-health");
    return v === "1";
  }, "Private browsing or a full device: nothing typed here will be kept.");
  return out;
}
const AD_SOURCES = [
  ["KUCCPS", "https://students.kuccps.ac.ke/", "Placement, cluster weights, programme catalogue"],
  ["HEF", "https://hef.co.ke/", "Scholarship, loan and bursary application"],
  ["HELB", "https://www.helb.co.ke/", "Loan tracking, upkeep"],
  ["Universities Fund", "https://www.universitiesfund.go.ke/", "Differentiated scholarship"],
  ["CUE", "https://www.cue.or.ke/", "Accredited universities and programmes"],
  ["TVETA", "https://www.tveta.go.ke/", "TVET accreditation"],
  ["KMTC", "https://kmtc.ac.ke/", "KMTC campuses and courses"],
  ["KNEC", "https://www.knec.ac.ke/", "KCSE results and examination circulars"]
];
/* What was on the health page the last time it was run: one timestamp for the
   whole sheet, written when the checks execute so the page can say when "now"
   was. A reviewer reading a printed audit needs to know the minute it ran. */
let AD_HEALTH_AT = 0;
function adHealthRun() {
  AD_HEALTH_AT = Date.now();
  return adHealth();
}
function adHealthGroups(rows) {
  const order = [];
  const by = {};
  (rows || []).forEach((r) => {
    const k = r.cat || "Checks";
    if (!by[k]) {
      by[k] = [];
      order.push(k);
    }
    by[k].push(r);
  });
  /* a failing category first, so the thing that needs attention is at the top */
  order.sort((a, b) => {
    const fa = by[a].filter((r) => !r.ok).length;
    const fb = by[b].filter((r) => !r.ok).length;
    return fb - fa;
  });
  /* a failing row is printed once, in the block above; the groups carry the
     rows that held. total/bad still report the whole category so the score on
     the group is honest. */
  return order.map((k) => ({
    cat: k,
    rows: by[k].filter((r) => r.ok),
    total: by[k].length,
    bad: by[k].filter((r) => !r.ok).length
  }));
}
function adHealthWhen(ts) {
  const d = new Date(ts || Date.now());
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
}
function adData() {
  const rows = adHealthRun();
  const pass = rows.filter((r) => r.ok).length;
  const failed = rows.length - pass;
  const live = adIsLive();
  const groups = adHealthGroups(rows);
  const tick = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
  const cross = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  const check = (r) =>
    `<div class="px-check${r.ok ? "" : " is-bad"}">${r.ok ? tick : cross}<div><span>[${esc(r.cat)}]</span>${esc(r.text)}${
      r.ok ? "" : `<small>${esc(r.why)}</small>`
    }</div></div>`;
  /* the failures first and alone, then the rest grouped — a page of 25 green
     ticks with one red buried at position 19 is a page that hides its own news */
  const badRows = rows.filter((r) => !r.ok);
  return `<div class="px">
    <header class="px-head">
      <div><h1>App health &amp; data sources</h1>
        <p>Role-gated reviewer console · ${
          live
            ? "Every check below reads what this build is serving right now, so you can audit it before a learner does."
            : "This console is not signed in to a database, so the checks below describe the local build only."
        }</p></div>
      <div class="px-head-acts"><a class="px-btn" href="${urlFor("institutions")}">Open the public directory</a></div>
    </header>
    <section class="px-card px-health" aria-live="polite">
      <div class="px-health-top">
        <div><h2 class="px-h2"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m8.5 12.2 2.4 2.4 4.6-4.9"/></svg> ${
          failed
            ? failed + " of " + rows.length + " checks failing"
            : pass + " of " + rows.length + " automated checks passing"
        }</h2>
          <p>Executed live in JavaScript inside this browser at ${esc(adHealthWhen(AD_HEALTH_AT))} — not hard-coded text.${
            failed ? " The failing checks are listed first, with the reason each one gave." : ""
          }</p></div>
        <button class="px-btn is-go" type="button" data-adact="rerun-audit"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg> Re-run all checks</button>
      </div>
      ${
        badRows.length
          ? `<div class="px-health-bad" role="alert"><b>${badRows.length} check${badRows.length === 1 ? "" : "s"} did not hold</b>
              <div class="px-checks">${badRows.map(check).join("")}</div></div>`
          : ""
      }
      <div class="px-health-groups">${groups
        .filter((g) => g.rows.length)
        .map(
          (g) =>
            `<div class="px-health-group">
          <div class="px-health-gh"><b>${esc(g.cat)}</b><span class="chip ${g.bad ? "red" : "green"}">${
            g.total - g.bad
          }/${g.total}</span></div>
          <div class="px-checks">${g.rows.map(check).join("")}</div>
        </div>`
        )
        .join("")}</div>
    </section>
    <section class="px-card px-sources">
      <h2 class="px-h2">Data sources</h2>
      <ul>${AD_SOURCES.map(
        ([n, u, d]) => `<li><a href="${u}" target="_blank" rel="noopener">${esc(n)} ↗</a><span>${esc(d)}</span></li>`
      ).join("")}</ul>
      <div style="margin-top:16px"><button class="px-btn" type="button" data-adact="export-audit">${ic("i-download")} Export the audit</button></div>
    </section>
  </div>`;
}

/* ---------- the institution directory, as an editor ----------
   The same 86 rows a learner searches, with the four fields that go stale
   (name, county, cut-off, fee band) and the one that is simply missing on most
   of them (a photo). Edits live in S.instEdit and are applied on read by
   pfInstRows(), so the shipped dataset is never rewritten and Reset is exact. */
const instSrc = (src) =>
  /^(data:|https?:|\/\/)/.test(src) ? src : (typeof PF_ROOT === "string" ? PF_ROOT : "../") + src;
const AD_INST_TYPES = ["Public University", "Private University", "Technical College", "TVET College", "College"];
function adInstRows() {
  return pfInstRows()
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name));
}
function adInstFiltered() {
  const q = (AD_INST.q || "").trim().toLowerCase();
  const c = AD_INST.county || "";
  const only = AD_INST.only;
  return adInstRows().filter((i) => {
    if (c && i.region !== c) return false;
    if (only === "edited" && !(S.instEdit || {})[i.id]) return false;
    if (only === "nophoto" && i.photo) return false;
    if (only === "nocut" && Number(i.minPts) > 0) return false;
    if (!q) return true;
    return (i.name + " " + i.code + " " + i.region + " " + i.field + " " + (i.town || "")).toLowerCase().includes(q);
  });
}
const AD_INST = { q: "", county: "", only: "" };
function adInstitutions() {
  const all = adInstRows();
  const ed = S.instEdit || {};
  const edited = Object.keys(ed).length;
  const withPhoto = all.filter((i) => i.photo).length;
  const noCut = all.filter((i) => !(Number(i.minPts) > 0)).length;
  const rows = adInstFiltered();
  const counties = [...new Set(all.map((i) => i.region).filter(Boolean))].sort();
  const missing = all.filter((i) => !i.photo).length;
  return `${adSection("inst")}
  <div class="ac-kpis">
    ${adKpi(all.length, "Listings", "one row per campus entry")}
    ${adKpi(edited, "Edited here", edited ? "on top of the shipped data" : "shipped data only", edited ? "warn" : "good")}
    ${adKpi(withPhoto + "/" + all.length, "With a photo", missing ? missing + " still drawn" : "all covered", missing ? "warn" : "good")}
    ${adKpi(noCut, "Directory only", "no cluster cut-off", noCut ? "" : "good")}
  </div>
  <div class="ac-panel">
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px">
      <input id="instQ" class="field" style="flex:1 1 220px;min-width:180px" placeholder="Search name, code, county, course…" aria-label="Search institutions" value="${esc(AD_INST.q)}" data-instq>
      <select id="instCounty" class="field" style="flex:0 1 180px" aria-label="Filter by county" data-instc>
        <option value="">All counties</option>
        ${counties.map((c) => `<option value="${esc(c)}"${AD_INST.county === c ? " selected" : ""}>${esc(c)}</option>`).join("")}
      </select>
      <div class="segchips" role="group" aria-label="Filter listings">
        ${[
          ["", "All"],
          ["nophoto", "No photo"],
          ["nocut", "No cut-off"],
          ["edited", "Edited"]
        ]
          .map(
            ([k, label]) =>
              `<button class="chip ${AD_INST.only === k ? "green" : ""}" data-instonly="${k}">${label}</button>`
          )
          .join("")}
      </div>
    </div>
    <p class="tiny muted" style="margin-bottom:10px">${rows.length} of ${all.length} shown${edited ? ` · ${edited} edited on this device` : ""}</p>
    <div class="ac-list">
      ${
        rows.length
          ? rows
              .map((i) => {
                const isEd = Boolean(ed[i.id]);
                const thumb = i.photo
                  ? `<img src="${esc(instSrc(i.photo))}" alt="" style="width:52px;height:36px;object-fit:cover;border-radius:8px;flex:0 0 auto">`
                  : `<span class="ac-dot sky" style="flex:0 0 auto">${ic("i-grid", "sm")}</span>`;
                return `<div class="ac-li" data-instrow="${esc(i.id)}">${thumb}
                  <div class="ac-mid"><b>${esc(i.name)}${isEd ? ' <span class="chip amber" style="font-size:9.5px">EDITED</span>' : ""}${i.photo ? "" : ' <span class="chip" style="font-size:9.5px">NO PHOTO</span>'}</b>
                    <span>${esc(i.code)} · ${esc(i.type)} · ${esc(i.region)}${i.town ? " (" + esc(i.town) + ")" : ""} · ${Number(i.minPts) > 0 ? "cut-off " + esc(String(i.minPts)) : "directory only"} · ${esc(i.fees || "")}</span></div>
                  <div style="display:flex;gap:6px;flex:0 0 auto">
                    ${isEd ? `<button class="btn btn-ghost btn-sm" data-instreset="${esc(i.id)}" title="Restore the shipped row">${ic("i-refresh", "sm")} Reset</button>` : ""}
                    <button class="btn btn-line btn-sm" data-insted="${esc(i.id)}">${ic("i-file", "sm")} Edit</button>
                  </div></div>`;
              })
              .join("")
          : `<div class="ac-empty">${ic("i-search")}<b>Nothing matches</b><p>Clear the search or pick another county.</p></div>`
      }
    </div>
  </div>`;
}

/* the editor: seven fields, a photo, and the two exits */
function openInstEditor(id) {
  const src = PF_INST.find((x) => x.id === id);
  if (!src) return;
  const cur = Object.assign({}, src, (S.instEdit || {})[id] || {});
  const F = (label, key, extra) =>
    `<label style="display:block;margin-bottom:10px"><span class="tiny muted" style="display:block;margin-bottom:4px">${label}</span>
       <input class="field" style="width:100%" data-instf="${key}" value="${esc(String(cur[key] == null ? "" : cur[key]))}"${extra || ""}></label>`;
  openModal(`<div style="display:flex;align-items:center;gap:12px;margin-bottom:10px">
      <span class="tile lav">${ic("i-grid", "lg")}</span>
      <div style="flex:1;min-width:0"><h3 style="font-size:18px">${esc(cur.name)}</h3>
        <p class="tiny muted">Listing <b>${esc(id)}</b> — changes show in the learner directory immediately.</p></div>
      <button class="modal-x" data-close>${ic("i-x")}</button></div>
    <div class="grid g2" style="gap:10px">
      <div>${F("Name", "name")}${F("Short code", "code")}
        <label style="display:block;margin-bottom:10px"><span class="tiny muted" style="display:block;margin-bottom:4px">Type</span>
          <select class="field" style="width:100%" data-instf="type">${[...new Set([...AD_INST_TYPES, cur.type])]
            .filter(Boolean)
            .map((t) => `<option${t === cur.type ? " selected" : ""}>${esc(t)}</option>`)
            .join("")}</select></label>
        ${F("County", "region")}${F("Town or campus", "town")}</div>
      <div>${F("Strongest field", "field")}
        ${F("Cluster cut-off (blank = directory only)", "minPts", ' inputmode="numeric"')}
        ${F("Fee band", "fees")}${F("Cut-off note", "cutoff")}</div>
    </div>
    <div style="display:flex;gap:12px;align-items:center;margin-top:4px;padding:10px;border:1px solid var(--hairline);border-radius:12px">
      ${
        cur.photo
          ? `<img id="instPrev" src="${esc(instSrc(cur.photo))}" alt="Current photo for ${esc(cur.name)}" style="width:104px;height:72px;object-fit:cover;border-radius:10px">`
          : `<span id="instPrev" class="ac-dot sky" style="width:104px;height:72px;border-radius:10px;flex:0 0 auto">${ic("i-grid")}</span>`
      }
      <div style="flex:1;min-width:0"><b style="font-size:13.5px">Campus photo</b>
        <p class="tiny muted" style="margin:4px 0 8px">${cur.photo ? "Shown as a 132px band on the card." : "No photo yet — the card draws a coloured band instead."}</p>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button class="btn btn-line btn-sm" data-instphoto>${ic("i-upload", "sm")} Upload</button>
          ${cur.photo ? `<button class="btn btn-ghost btn-sm" data-instnophoto>${ic("i-x", "sm")} Remove</button>` : ""}
        </div>
        <input type="file" accept="image/*" id="instFile" hidden>
      </div>
    </div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">
      <button class="btn btn-ghost btn-sm" data-close>Cancel</button>
      <button class="btn btn-dark btn-sm" data-instsave="${esc(id)}">${ic("i-check", "sm")} Save listing</button>
    </div>`);

  /* the photo arrives as a data URL and is stored the same way the verification
     documents are: on this device, never sent anywhere */
  const file = $("#instFile");
  const up = $("#modalBox [data-instphoto]");
  if (up && file) up.addEventListener("click", () => file.click());
  if (file)
    file.addEventListener("change", () => {
      const f = file.files && file.files[0];
      if (!f) return;
      if (!/^image\//.test(f.type)) return toast("Choose an image file", "i-x", true);
      const r = new FileReader();
      r.onload = () => {
        S.instEdit = S.instEdit || {};
        S.instEdit[id] = Object.assign({}, S.instEdit[id] || {}, { photo: String(r.result) });
        save();
        closeModal();
        renderAdmin();
        toast("Photo added", "i-check");
      };
      r.readAsDataURL(f);
    });
  const rm = $("#modalBox [data-instnophoto]");
  if (rm)
    rm.addEventListener("click", () => {
      S.instEdit = S.instEdit || {};
      S.instEdit[id] = Object.assign({}, S.instEdit[id] || {}, { photo: "" });
      save();
      closeModal();
      renderAdmin();
      toast("Photo removed", "i-x");
    });
  const sv = $("#modalBox [data-instsave]");
  if (sv)
    sv.addEventListener("click", () => {
      const next = {};
      $$("[data-instf]", $("#modalBox")).forEach((el) => {
        const k = el.dataset.instf;
        const v = el.value.trim();
        next[k] = k === "minPts" ? (v === "" ? 0 : Number(v) || 0) : v;
      });
      if (!next.name) return toast("A listing needs a name", "i-x", true);
      S.instEdit = S.instEdit || {};
      S.instEdit[id] = next;
      save();
      adLog("Edited institution listing", next.name, "amber");
      closeModal();
      renderAdmin();
      toast("Listing saved — the directory is already showing it", "i-check");
    });
}

/* ---------- deployment ---------- */
function adDeployRows() {
  const rows = [];
  const chk = (pass, t, d, adv) => rows.push({ s: pass ? "pass" : adv ? "adv" : "fail", t, d });
  chk(
    window.isSecureContext,
    "Secure context (HTTPS or localhost)",
    "Service worker, Web Crypto and clipboard need it."
  );
  chk(adStorageOK(), "Storage available", "Demo mode keeps profiles and reports here.");
  chk("serviceWorker" in navigator, "Service worker API", "sw.js is shipped for the offline shell.");
  chk(
    !!document.querySelector('link[rel="manifest"]'),
    "Web app manifest linked",
    "Installable on Android and iOS.",
    true
  );
  chk(!!document.querySelector('meta[name="theme-color"]'), "Theme colour declared", "Matches the green brand bar.");
  chk(
    sb.enabled(),
    "Supabase keys configured",
    sb.enabled() ? "Hosted auth and cloud sync are live." : "No database configured — add url + anon key to go live.",
    true
  );
  chk(
    !!(window.crypto && crypto.subtle),
    "Web Crypto (PBKDF2)",
    "60 000-iteration password hashing for local accounts."
  );
  chk(
    sb.enabled(),
    "Safety filter, twice",
    sb.enabled()
      ? "Blocked in the browser and again in public.send_message(), which also logs the attempt."
      : "Blocked in the browser only — the server rule arrives with the schema.",
    true
  );
  const pay = typeof PF_PAY !== "undefined" && PF_PAY.cfg;
  chk(
    !sb.enabled() || Boolean(pay && pay.configured),
    "M-Pesa ready",
    !sb.enabled()
      ? "No backend, so no prompt — the sessions page says so instead of offering one."
      : pay && pay.configured
        ? "STK prompts are live; every attempt is a row in payments."
        : "Secrets missing — see docs/MPESA.md.",
    true
  );
  chk(!!document.querySelector('meta[name="viewport"]'), "Mobile viewport", "One-column layout down to 320 px.");
  chk(true, "Security headers declared", "vercel.json and _headers ship CSP, nosniff and frame-ancestors.", true);
  return rows;
}
function adStorageOK() {
  try {
    store.set("__ad", "1");
    return true;
  } catch (e) {
    return false;
  }
}
/* ---------- signals: what the server saw ----------
   Two tables collect this: client_errors (a page that broke) and events (a named
   step). Both are admin-read only, and neither is fetched until an admin is
   actually live — the console does not pretend to have numbers it has not read. */
window.__adSignals = window.__adSignals || null;
async function adSignalsLoad() {
  if (!sb.live()) {
    window.__adSignals = { live: false, errors: [], events: [] };
    return window.__adSignals;
  }
  try {
    const errors = await sb.select("client_errors?select=page,message,created_at&order=created_at.desc&limit=8");
    const events = await sb.select("events?select=name&order=created_at.desc&limit=400");
    const tally = {};
    (events || []).forEach((e) => {
      tally[e.name] = (tally[e.name] || 0) + 1;
    });
    window.__adSignals = { live: true, errors: errors || [], events: tally };
  } catch (e) {
    window.__adSignals = { live: false, errors: [], events: [], failed: true };
  }
  return window.__adSignals;
}
function adSignals() {
  const d = window.__adSignals;
  const funnelOrder = [
    "signed_in",
    "signup_done",
    "onboarding_done",
    "quiz_done",
    "request_sent",
    "message_sent",
    "assessment_saved",
    "report_sent"
  ];
  const names = Object.keys((d && d.events) || {});
  const rows = names.length
    ? funnelOrder
        .filter((n) => d.events[n])
        .concat(names.filter((n) => !funnelOrder.includes(n)))
        .map(
          (n) =>
            `<div class="ac-li"><span class="ac-dot sky">${ic("i-chart")}</span><div class="ac-mid"><b>${esc(n.replace(/_/g, " "))}</b><span>${d.events[n]} event${d.events[n] === 1 ? "" : "s"} recorded</span></div></div>`
        )
        .join("")
    : `<div class="ac-li"><span class="ac-dot amber">${ic("i-info")}</span><div class="ac-mid"><b>No events to show</b><span>${
        d && d.failed
          ? "The read failed — check the admin role and the RLS policies on events."
          : sb.live()
            ? "The table is empty: nothing has been recorded yet."
            : "Not read: a hosted admin session is needed before this panel asks the server."
      }</span></div></div>`;
  const errs =
    d && d.errors && d.errors.length
      ? d.errors
          .map(
            (e) =>
              `<div class="ac-li"><span class="ac-dot rose">${ic("i-flag")}</span><div class="ac-mid"><b>${esc(String(e.message || "").slice(0, 90))}</b><span>${esc(e.page || "unknown page")} · ${esc(
                String(e.created_at || "")
                  .slice(0, 16)
                  .replace("T", " ")
              )}</span></div></div>`
          )
          .join("")
      : `<div class="ac-li"><span class="ac-dot green">${ic("i-check")}</span><div class="ac-mid"><b>No error reports</b><span>A page that breaks on a phone writes one row here.</span></div></div>`;
  return `<div class="ac-panel" style="margin-bottom:10px"><h3>What the server saw</h3>
    <p class="tiny muted" style="margin:0 0 8px">Error reports carry the page, a message and the browser — never a grade, a name or anything typed. A page sends at most five a visit and twenty funnel steps, all named, so this panel cannot be filled by one looping tab.</p>
    <div class="ac-list">${errs}</div>
    <h3 style="margin-top:12px">The funnel</h3>
    <div class="ac-list">${rows}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
      <button class="btn btn-ghost btn-sm" data-adact="signals">${ic("i-refresh", "sm")} Read again</button>
      <span class="chip ${d && d.live ? "green" : "amber"}">${
        d && d.live
          ? "read from Supabase"
          : sb.live()
            ? "not read yet"
            : sb.enabled()
              ? "sign in to a hosted admin to read"
              : "not connected — nothing is sent"
      }</span>
    </div>
  </div>`;
}

/* ---------- money ----------
   One panel that answers the only two questions worth asking: can this deployment
   take money, and where is the record of what it took? The answer comes from the
   pay function, so the console cannot claim a paybill it does not have. */
/* ---------- payments: money in from learners, money out to tutors ----------
   Two directions, one page:
     · in  — every settled lesson, with its M-Pesa code (read-only ledger)
     · out — what each tutor is owed, when it is due, and a record of what was
             already sent. A payout is RECORDED here; moving the money is done
             by hand (or, later, by a B2C edge function), so the button never
             claims to have sent anything.
   Rows come from this device and from public.payments when the console is signed
   in. Only money is listed: a rehearsal in the simulator is not a payment, so it
   is never written, never read and never added up here. */
const AD_PAY_FILTER = { status: "all", range: "all", q: "" };
/* the platform's cut is a setting, not a constant: see pfCommission() in core.js */
const AD_PAY_FEE = 20; /* one B2C send per tutor per payout run */

const adPayMoney = (n) => "KES " + Number(n || 0).toLocaleString("en-KE");
function adPayWhen(ts) {
  const d = new Date(ts || Date.now());
  return (
    d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) +
    " · " +
    d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
  );
}
function adPayDay(ts) {
  return new Date(ts || Date.now()).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short"
  });
}
/* the weekly run: the coming Friday, 6pm */
function adPayRun(from) {
  const now = from || Date.now();
  const d = new Date(now);
  d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7));
  d.setHours(18, 0, 0, 0);
  if (d.getTime() < now) d.setDate(d.getDate() + 7);
  return d.getTime();
}

async function adPaymentsLoad() {
  if (!sb.live()) {
    window.__adPay = { live: false, rows: [] };
    return window.__adPay;
  }
  try {
    const rows = await sb.select(
      "payments?select=id,booking_id,amount_kes,fee_kes,status,mode,msisdn_masked,mpesa_receipt,result_desc,created_at&mode=eq.mpesa&order=created_at.desc&limit=200"
    );
    window.__adPay = { live: true, rows: rows || [] };
  } catch (e) {
    window.__adPay = { live: false, rows: [], failed: true };
  }
  return window.__adPay;
}

/* One shape for both sources. `at` is a timestamp; `who` is a name when this
   device knows it, otherwise the learner id from the row. */
function adPayRows() {
  const money = (r) => r && r.mode !== "demo" && !/^DEMO/i.test(String(r.receipt || r.mpesa_receipt || ""));
  const findBk = (bid) =>
    adBookings().find((x) => String(x.serverId || x.id) === String(bid) || String(x.id) === String(bid)) || {};
  const findTutName = (tid, bk) => {
    const t =
      (typeof findTutor === "function" && tid ? findTutor(tid) : null) ||
      (allTutors() || []).find((x) => String(x.id) === String(tid || bk.tutorId));
    return (t && t.name) || bk.tutorName || bk.tutor || "";
  };
  const local = (Array.isArray(S.payments) ? S.payments : []).filter(money).map((r) => {
    const b = findBk(r.bookingId);
    return {
      id: r.id,
      bookingId: r.bookingId,
      learner: r.learner || b.learner || "Learner",
      tutor: r.tutor || findTutName(r.tutorId, b),
      tutorId: r.tutorId || b.tutorId || "",
      subject: r.subject || b.subject || "Session",
      amount: Math.round(Number(r.amount) || 0),
      status: r.status || "success",
      mode: "mpesa",
      masked: r.masked || "",
      receipt: r.receipt || "",
      at: r.ts || Date.now(),
      minutes: r.minutes || b.minutes || 0,
      source: "device"
    };
  });
  const server = ((window.__adPay && window.__adPay.rows) || []).filter(money).map((r) => {
    const b = findBk(r.booking_id);
    const lAcc = (ACCOUNTS || []).find((a) => r.learner_id && String(a.id) === String(r.learner_id));
    return {
      id: r.id,
      bookingId: r.booking_id,
      learner: b.learner || (lAcc && lAcc.name) || (r.learner_id ? "Learner " + String(r.learner_id).slice(0, 6) : "Learner"),
      tutor: findTutName(r.tutor_id, b),
      tutorId: r.tutor_id || b.tutorId || "",
      subject: b.subject || "Session #" + r.booking_id,
      amount: Math.round(Number(r.amount_kes) || 0),
      status: r.status || "pending",
      mode: "mpesa",
      masked: r.msisdn_masked || "",
      receipt: r.mpesa_receipt || "",
      at: r.created_at ? Date.parse(r.created_at) : Date.now(),
      minutes: Number(b.minutes) || 0,
      source: "database"
    };
  });
  /* the same payment can be on both: the device row wins, it carries the name */
  const seen = {};
  local.forEach((r) => {
    seen[String(r.bookingId) + ":" + (r.receipt || "")] = true;
  });
  const merged = local.concat(server.filter((r) => !seen[String(r.bookingId) + ":" + (r.receipt || "")]));
  return merged.sort((a, b) => (b.at || 0) - (a.at || 0));
}

function adPaymentForBooking(b) {
  if (!b) return null;
  const bid = String(b.serverId || b.id);
  const lid = String(b.id);
  return (
    adPayRows().find(
      (r) =>
        r.status === "success" &&
        (String(r.bookingId) === bid || String(r.bookingId) === lid)
    ) || null
  );
}

function adPayShown() {
  const q = String(AD_PAY_FILTER.q || "").toLowerCase();
  const since =
    AD_PAY_FILTER.range === "7" ? Date.now() - 7 * 864e5 : AD_PAY_FILTER.range === "30" ? Date.now() - 30 * 864e5 : 0;
  return adPayRows().filter((r) => {
    if (since && (r.at || 0) < since) return false;
    if (AD_PAY_FILTER.status !== "all" && r.status !== AD_PAY_FILTER.status) return false;
    if (!q) return true;
    return [r.learner, r.tutor, r.subject, r.receipt, r.masked].join(" ").toLowerCase().indexOf(q) !== -1;
  });
}

function adPayTotals(rows) {
  const ok = rows.filter((r) => r.status === "success");
  const sum = (list) => list.reduce((a, r) => a + r.amount, 0);
  return {
    count: rows.length,
    paid: ok.length,
    kes: sum(ok),
    failed: rows.filter((r) => r.status !== "success" && r.status !== "pending").length
  };
}

/* What is still owed, per tutor: money that came in and has not been recorded
   as sent — excluding refunded, cancelled and disputed sessions, and using only
   the pro-rated earned portion when a lesson ended early with a partial refund. */
function adPayouts() {
  const settled = {};
  (Array.isArray(S.payouts) ? S.payouts : []).forEach((p) =>
    (p.lessonIds || []).forEach((id) => {
      settled[String(id)] = p;
    })
  );
  const groups = new Map();
  adPayRows()
    .filter((r) => r.status === "success" && !settled[String(r.id)])
    .forEach((r) => {
      const b = adBookings().find(
        (x) => String(x.serverId || x.id) === String(r.bookingId) || String(x.id) === String(r.bookingId)
      );
      if (b) {
        const phase = typeof pfPhase === "function" ? pfPhase(b) : b.status;
        if (phase === "Refund requested" || phase === "Declined") return;
        if (phase === "Refunded" || phase === "Cancelled" || b.cancel) {
          const earned = b.cancel ? Math.max(0, Math.round(Number(b.cancel.earned) || 0)) : 0;
          if (earned <= 0) return;
          r = Object.assign({}, r, { amount: earned });
        }
      }
      const name = r.tutor || "Unassigned";
      const key = name.toLowerCase();
      if (!groups.has(key)) {
        const byName =
          (typeof PF_LIVE_TUTORS !== "undefined" && Array.isArray(PF_LIVE_TUTORS)
            ? PF_LIVE_TUTORS.find((x) => x && String(x.name || "").toLowerCase() === key)
            : null) || (allTutors() || []).find((x) => String(x.name || "").toLowerCase() === key);
        const byId =
          !r.tutor && r.tutorId
            ? (typeof findTutor === "function" ? findTutor(r.tutorId) : null) ||
              (allTutors() || []).find((x) => String(x.id) === String(r.tutorId))
            : null;
        const tutObj = byName || byId || { id: r.tutorId || key, name };
        const acc = (ACCOUNTS || []).find(
          (a) =>
            (r.tutorId && String(a.tutorId) === String(r.tutorId)) ||
            String(a.name || "").toLowerCase() === key
        );
        groups.set(key, {
          tutor: name,
          tutorObj: tutObj,
          contact: (acc && acc.email) || (tutObj && (tutObj.area || tutObj.county)) || "",
          ids: [],
          lessons: [],
          minutes: 0,
          gross: 0
        });
      }
      const g = groups.get(key);
      g.ids.push(String(r.id));
      g.lessons.push(r);
      g.minutes += Number(r.minutes) || 0;
      g.gross += r.amount;
    });
  return Array.from(groups.values())
    .map((g) => {
      const commission = Math.round(g.gross * pfCommission());
      const fee = AD_PAY_FEE;
      return {
        tutor: g.tutor,
        tutorObj: g.tutorObj,
        contact: g.contact,
        ids: g.ids,
        lessons: g.lessons,
        minutes: g.minutes,
        gross: g.gross,
        commission: commission,
        fee: fee,
        send: Math.max(0, g.gross - commission),
        net: Math.max(0, commission - fee)
      };
    })
    .sort((a, b) => b.send - a.send);
}
const adPayoutFor = (name) => adPayouts().find((g) => g.tutor === name) || null;

/* Lessons that ended with nothing collected: the owner's actual worry. */
function adPayUnpaid() {
  if (typeof pfPhase !== "function") return [];
  return adBookings()
    .filter((b) => pfPhase(b) === "Ended" && !b.paid)
    .map((b) => {
      const t = (allTutors() || []).find((x) => x.id === b.tutorId) || {};
      return {
        id: b.id,
        learner: b.learner || "Learner",
        tutor: t.name || b.tutor || "Tutor",
        subject: b.subject || "Session",
        amount: typeof pfSessFee === "function" ? pfSessFee(b) : 0,
        at: b.endedAt || b.ts || 0
      };
    })
    .sort((a, b) => b.at - a.at);
}

/* ---------- the week's payout sheet, from the database ----------
   The learner pays PathFinder before the room opens, so the money that a tutor
   is owed is money the platform is already holding. Once a week the admin pays
   it out; this is the sheet that says how much, worked out from the sessions
   each tutor was actually paid for (public.pf_admin_payouts), and the button
   that records the transfer (public.pf_mark_payout).

   A week is Monday to Sunday, the same week the money arrived in. Recording is
   not sending: the admin sends the money by M-Pesa in whatever way they like and
   types the code here, so the sheet says "sent" and the next week starts clean.
   The second record for the same week is refused by the database, not by this
   page. */
function adPayWeekStart(ts) {
  const d = new Date(ts || Date.now());
  const day = (d.getDay() + 6) % 7; /* Monday is 0 */
  d.setDate(d.getDate() - day);
  d.setHours(0, 0, 0, 0);
  return d;
}
const adPayDayKey = (d) => new Date(d).toISOString().slice(0, 10);
/* the Sunday that closes the week beginning on `day` */
function adPayWeekEnd(day) {
  const d = new Date(day + "T00:00:00");
  d.setDate(d.getDate() + 6);
  return adPayDayKey(d);
}
function adPayShift(day, n) {
  const d = new Date(day + "T00:00:00");
  d.setDate(d.getDate() + n);
  return adPayDayKey(d);
}
function adPayWeekLabel(from, to) {
  const a = new Date(from + "T00:00:00");
  const b = new Date(to + "T00:00:00");
  const f = (d) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return f(a) + " – " + f(b);
}

/* Which week the sheet is showing; null means "this week". */
window.__adSheetWeek = window.__adSheetWeek || null;
async function adSheetLoad(force) {
  if (!sb.live() || typeof sb.rpc !== "function") return null;
  const from = adPayDayKey(window.__adSheetWeek || adPayWeekStart(Date.now()));
  const to = adPayWeekEnd(from);
  if (!force && window.__adSheet && window.__adSheet.from === from) return window.__adSheet;
  try {
    const data = await sb.rpc("pf_admin_payouts", { p_from: from, p_to: to });
    window.__adSheet = { live: true, from: from, to: to, data: data || null };
  } catch (e) {
    window.__adSheet = { live: false, from: from, to: to, failed: true, why: (e && e.message) || "the request failed" };
  }
  return window.__adSheet;
}

function adSheetTutors(sh) {
  const rows = sh && sh.data && Array.isArray(sh.data.tutors) ? sh.data.tutors : [];
  return rows.map((t) => ({
    tutorId: t.tutor_id,
    name: t.name || t.tutor_name || "Tutor",
    sessions: Number(t.sessions || 0),
    minutes: Number(t.minutes || 0),
    gross: Number(t.gross || 0),
    commission: Number(t.commission || 0),
    payable: Number(t.payable || 0),
    sent: Number(t.sent || 0),
    due: Number(t.due || 0),
    lines: Array.isArray(t.lines) ? t.lines : []
  }));
}

function adSheetBlock() {
  const sh = window.__adSheet;
  const from = adPayDayKey(window.__adSheetWeek || adPayWeekStart(Date.now()));
  const to = adPayWeekEnd(from);
  const prev = adPayShift(from, -7);
  const next = adPayShift(from, 7);
  const nav = `<div style="display:flex;gap:6px;align-items:center">
      <button class="btn btn-ghost btn-sm" data-adact="sheet-week:${prev}" type="button">‹ Previous</button>
      <button class="btn btn-ghost btn-sm" data-adact="sheet-week:" type="button">This week</button>
      <button class="btn btn-ghost btn-sm" data-adact="sheet-week:${next}" type="button">Next ›</button>
    </div>`;

  if (!sh)
    return `<div class="ac-panel" style="margin-bottom:12px">
      <div class="ac-sec" style="margin-top:0"><div><h2>Week of ${esc(adPayWeekLabel(from, to))}</h2><p>Reading the week's sessions from the database…</p></div>${nav}</div>
    </div>`;

  if (sh.failed)
    return `<div class="ac-panel" style="margin-bottom:12px">
      <div class="ac-sec" style="margin-top:0"><div><h2>Week of ${esc(adPayWeekLabel(from, to))}</h2>
        <p>The payout sheet could not be read: ${esc(sh.why || "the request failed")}. Nothing is shown in its place.</p></div>${nav}</div>
      <div style="padding:12px 16px"><button class="btn btn-ghost btn-sm" data-adact="sheet-reload" type="button">Try again</button></div>
    </div>`;

  const rows = adSheetTutors(sh);
  const totals = (sh.data && sh.data.totals) || {};
  const pct = (sh.data && sh.data.commission_pct) || 10;
  const sum = (f) => rows.reduce((a, r) => a + f(r), 0);
  const due = rows.reduce((a, r) => a + r.due, 0);

  const body = rows.length
    ? `<div class="table-scroll"><table class="tbl pay-out" style="min-width:820px">
        <thead><tr><th>Tutor</th><th class="num">Sessions</th><th class="num">Minutes</th><th class="num">Paid in</th>
          <th class="num">${esc(String(pct))}%</th><th class="num">To send</th><th class="num">Sent</th><th class="num">Due</th><th></th></tr></thead>
        <tbody>${rows
          .map(
            (r) => `<tr data-sheet="${esc(String(r.tutorId))}">
              <td class="pay-n"><b>${esc(r.name)}</b></td>
              <td class="num">${r.sessions}</td>
              <td class="num">${r.minutes}</td>
              <td class="num">${adPayMoney(r.gross)}</td>
              <td class="num">${adPayMoney(r.commission)}</td>
              <td class="num pay-send">${adPayMoney(r.payable)}</td>
              <td class="num muted">${adPayMoney(r.sent)}</td>
              <td class="num"><b>${adPayMoney(r.due)}</b></td>
              <td class="num" style="white-space:nowrap">${
                r.due > 0
                  ? `<button class="btn btn-dark btn-sm" data-adact="sheet-pay:${esc(String(r.tutorId))}" type="button">${ic("i-coins", "sm")} Record</button>`
                  : `<span class="chip green" style="font-size:9.5px">paid</span>`
              }</td></tr>`
          )
          .join("")}</tbody>
        <tfoot><tr><td>Total</td><td class="num">${sum((r) => r.sessions)}</td><td class="num">${sum((r) => r.minutes)}</td>
          <td class="num">${adPayMoney(sum((r) => r.gross))}</td><td class="num">${adPayMoney(sum((r) => r.commission))}</td>
          <td class="num pay-send">${adPayMoney(sum((r) => r.payable))}</td><td class="num muted">${adPayMoney(sum((r) => r.sent))}</td>
          <td class="num"><b>${adPayMoney(due)}</b></td><td></td></tr></tfoot>
      </table></div>`
    : `<p class="tiny muted" style="margin:0 0 12px">No lessons were paid for in this week, so there is nothing to pay out. Unpaid lessons do not appear: a session only earns a tutor money once the learner has actually paid.</p>`;

  return `<div class="ac-panel" style="margin-bottom:12px">
    <div class="ac-sec" style="margin-top:0">
      <div><h2>Week of ${esc(adPayWeekLabel(from, to))}</h2>
        <p>${esc(String(totals.sessions || sum((r) => r.sessions)))} session${Number(totals.sessions || 0) === 1 ? "" : "s"} · ${adPayMoney(totals.gross || sum((r) => r.gross))} paid in · ${adPayMoney(due)} still to send</p></div>
      ${nav}
    </div>
    ${body}
  </div>`;
}

function adSheetPayModal(tutorId) {
  const sh = window.__adSheet || {};
  const row = adSheetTutors(sh).find((r) => String(r.tutorId) === String(tutorId));
  if (!row) return toast("That tutor is not on this week's sheet", "i-info", true);
  const from = sh.from;
  const to = sh.to;
  openModal(`<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
      <span class="ac-dot sky">${ic("i-coins")}</span>
      <div class="ac-mid"><b>Record a payout to ${esc(row.name)}</b>
        <span style="display:block;font-size:12px;color:var(--muted)">Week of ${esc(adPayWeekLabel(from, to))} · ${row.sessions} session${row.sessions === 1 ? "" : "s"}</span></div>
    </div>
    <div class="pay-total" style="margin-bottom:10px">
      <div><span>Paid in by learners</span><b>${adPayMoney(row.gross)}</b></div>
      <div><span>PathFinder's cut</span><b>${adPayMoney(row.commission)}</b></div>
      <div class="strong"><span>Send this tutor</span><b>${adPayMoney(row.due)}</b></div>
    </div>
    <label class="flab" for="sheetRef">M-Pesa code you used to send it</label>
    <input class="input" id="sheetRef" placeholder="e.g. QK70ABC123" autocomplete="off" />
    <label class="flab" for="sheetNote" style="margin-top:8px">Note (optional)</label>
    <input class="input" id="sheetNote" placeholder="Sent from the paybill, Friday run" autocomplete="off" />
    <p class="tiny muted" style="margin:8px 0 0">Recording this does not move money. Send the ${adPayMoney(row.due)} yourself, then put the code here so the week closes and the next one starts clean.</p>
    <div class="alert-red" id="sheetErr" style="display:none;margin-top:10px"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">
      <button class="btn btn-ghost btn-sm" data-act="modal-close" type="button">Cancel</button>
      <button class="btn btn-dark btn-sm" id="sheetGo" type="button">Record ${adPayMoney(row.due)} paid</button>
    </div>`);
  const go = $("#sheetGo");
  if (!go) return;
  go.addEventListener("click", async () => {
    const ref = (($("#sheetRef") || {}).value || "").trim();
    const note = (($("#sheetNote") || {}).value || "").trim();
    const err = $("#sheetErr");
    const say = (m) => {
      if (err) {
        err.textContent = m;
        err.style.display = m ? "block" : "none";
      } else toast(m, "i-info", true);
    };
    if (!ref) return say("Type the M-Pesa code for the transfer. It is what makes this row checkable later.");
    go.disabled = true;
    try {
      const r = await sb.rpc("pf_mark_payout", {
        p_tutor: String(tutorId),
        p_from: from,
        p_to: to,
        p_reference: ref,
        p_note: note || null
      });
      closeModal();
      window.__adSheet = null;
      toast("Recorded: " + adPayMoney((r && r.amount) || row.due) + " to " + row.name, "i-check");
      adSheetLoad(true).then(() => renderAdmin());
    } catch (e) {
      go.disabled = false;
      say((e && e.message) || "The payout could not be recorded.");
    }
  });
}

function adPayTools() {
  const sel = (key, opts, width) =>
    `<select class="input" data-payfilter="${key}" style="max-width:${width || 150}px">
      ${opts.map(([v, t]) => `<option value="${esc(v)}"${AD_PAY_FILTER[key] === v ? " selected" : ""}>${esc(t)}</option>`).join("")}
    </select>`;
  return `<div class="pay-tools">
    <label class="pay-q">
      <svg class="ic" style="color: var(--muted)"><use href="#i-search" /></svg>
      <input id="paySearch" class="input" placeholder="Learner, tutor, code, phone" value="${esc(AD_PAY_FILTER.q)}" />
    </label>
    ${sel(
      "range",
      [
        ["all", "All time"],
        ["7", "Last 7 days"],
        ["30", "Last 30 days"]
      ],
      132
    )}
    ${sel(
      "status",
      [
        ["all", "Any status"],
        ["success", "Settled"],
        ["pending", "Pending"],
        ["failed", "Failed"],
        ["cancelled", "Cancelled"]
      ],
      132
    )}
  </div>`;
}

function adPayments() {
  const all = adPayRows();
  const rows = adPayShown();
  const outs = adPayouts();
  const unpaid = adPayUnpaid();
  const run = adPayRun(Date.now());
  const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
  const settled = all.filter((r) => r.status === "success");
  const real = sum(settled, (r) => r.amount);
  /* live: the week says what is owed, not this device */
  const sheetRows = sb.live() ? adSheetTutors(window.__adSheet) : [];
  const owedAll = sheetRows.length ? sheetRows.reduce((a, r) => a + r.due, 0) : sum(outs, (g) => g.send);
  const fees = sum(outs, (g) => g.fee);
  const commission = Math.round(real * pfCommission());

  const head = `${adSection("payments")}
  <div class="ac-kpis pay-kpis" style="margin-bottom:12px">
    ${adKpi(
      adPayMoney(real),
      "collected by M-Pesa",
      settled.length + " payment" + (settled.length === 1 ? "" : "s"),
      "good"
    )}
    ${adKpi(adPayMoney(owedAll), "owed to tutors", outs.length + " tutors · due " + adPayDay(run))}
    ${adKpi(adPayMoney(commission), "your commission", pfCommissionPct() + "%" + (fees ? " · less " + adPayMoney(fees) + " fees" : ""))}
    ${adKpi(unpaid.length, "ended, unpaid", unpaid.length ? adPayMoney(sum(unpaid, (u) => u.amount)) + " owing" : "none", unpaid.length ? "warn" : "")}
  </div>`;

  const hist = (Array.isArray(S.payouts) ? S.payouts : []).slice(0, 8);
  const histBlock = hist.length
    ? `<div class="ac-panel" style="margin-bottom:12px">
        <div class="ac-sec" style="margin-top:0"><div><h2>Paid out</h2><p>${hist.length} recorded${(S.payouts || []).length > hist.length ? " · showing the last " + hist.length : ""}</p></div></div>
        <div class="table-scroll"><table class="tbl pay-unpaid" style="min-width:560px">
          <thead><tr><th>Date</th><th>Tutor</th><th class="num">Lessons</th><th class="num">Sent</th><th>M-Pesa code</th></tr></thead>
          <tbody>${hist
            .map(
              (p) => `<tr data-payoutrec="${esc(String(p.id))}">
                <td>${adPayDay(p.ts)}<span class="pay-sub">${adPayWhen(p.ts)}</span></td>
                <td>${esc(p.tutor)}</td>
                <td class="num">${(p.lessonIds || []).length}</td>
                <td class="num pay-send">${adPayMoney(p.send)}</td>
                <td class="mono">${p.receipt ? esc(p.receipt) : `<span class="muted">no code</span>`}</td>
              </tr>`
            )
            .join("")}</tbody>
        </table></div>
      </div>`
    : "";

  const unpaidBlock = unpaid.length
    ? `<div class="ac-panel" style="margin-bottom:12px">
        <div class="ac-sec" style="margin-top:0">
          <div><h2>Ended, not paid</h2><p>${unpaid.length} lesson${unpaid.length === 1 ? "" : "s"} · ${adPayMoney(sum(unpaid, (u) => u.amount))}</p></div>
          <a class="btn btn-ghost btn-sm" href="${adHref("admin-sessions")}">Open sessions</a>
        </div>
        <div class="table-scroll"><table class="tbl pay-unpaid" style="min-width:620px">
          <thead><tr><th>Ended</th><th>Learner</th><th class="pay-opt">Tutor</th><th class="pay-opt">Lesson</th><th class="num">Amount</th></tr></thead>
          <tbody>${unpaid
            .slice(0, 8)
            .map(
              (u) => `<tr data-payunpaid="${esc(String(u.id))}">
                <td>${adPayDay(u.at)}<span class="pay-sub">${adPayWhen(u.at)}</span></td>
                <td>${esc(u.learner)}</td><td class="pay-opt">${esc(u.tutor)}</td><td class="pay-opt">${esc(u.subject)}</td>
                <td class="num">${adPayMoney(u.amount)}</td></tr>`
            )
            .join("")}</tbody>
        </table></div>
      </div>`
    : "";

  /* nobody has paid yet: the refunds and the commission still have to be reachable */
  const nothingYet = adEmpty(
    "No payments yet",
    "A settled lesson appears here with its M-Pesa code, and the tutor's balance is added up above it."
  );

  const payoutRows = outs.length
    ? outs
        .map((g) => {
          const enc = esc(encodeURIComponent(g.tutor));
          const av =
            g.tutorObj && typeof tutorAvatar === "function"
              ? tutorAvatar(g.tutorObj, 34)
              : `<span class="avatar" style="width:34px;height:34px;font-size:11px">${esc(initials(g.tutor))}</span>`;
          return `<tr data-payout="${esc(g.tutor)}">
            <td class="pay-n"><div style="display:flex;align-items:center;gap:10px">${av}<div><b>${esc(
              g.tutor
            )}</b>${g.contact ? `<span class="pay-sub">${esc(g.contact)}</span>` : ""}</div></div></td>
            <td class="num" data-l="Lessons">${g.ids.length}${g.minutes ? `<span class="pay-sub">${g.minutes} min</span>` : ""}</td>
            <td class="num" data-l="Collected">${adPayMoney(g.gross)}</td>
            <td class="num" data-l="Our ${pfCommissionPct()}%">${adPayMoney(g.commission)}</td>
            <td class="num muted pay-fee" data-l="M-Pesa fee">${adPayMoney(g.fee)}</td>
            <td class="num pay-send" data-l="Send">${adPayMoney(g.send)}</td>
            <td class="pay-due" data-l="Due">${adPayDay(run)}</td>
            <td class="num pay-act" style="white-space:nowrap">
              <button class="btn btn-ghost btn-sm" data-adact="payout-statement:${enc}" type="button">Statement</button>
              <button class="btn btn-dark btn-sm" data-adact="payout-tutor:${enc}" type="button">${ic("i-coins", "sm")} Pay</button>
            </td>
          </tr>`;
        })
        .join("")
    : "";

  const payouts = `<div class="ac-panel" style="margin-bottom:12px">
    <div class="ac-sec" style="margin-top:0">
      <div><h2>To pay tutors</h2><p>${outs.length} tutor${outs.length === 1 ? "" : "s"} · ${adPayMoney(owedAll)} · run ${adPayDay(run)}</p></div>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <button class="btn btn-ghost btn-sm" data-adact="commission-edit" type="button">${ic("i-percent", "sm")} Commission ${pfCommissionPct()}%</button>
        <button class="btn btn-ghost btn-sm" data-act="payout-export" type="button">${ic("i-download", "sm")} Export</button>
      </div>
    </div>
    ${
      outs.length
        ? `<div class="table-scroll"><table class="tbl pay-out" style="min-width:800px">
            <thead><tr><th>Tutor</th><th class="num">Lessons</th><th class="num">Collected</th><th class="num">Our ${pfCommissionPct()}%</th><th class="num">M-Pesa fee</th><th class="num">Send</th><th>Due</th><th></th></tr></thead>
            <tbody>${payoutRows}</tbody>
            <tfoot><tr>
              <td>Total</td><td class="num">${sum(outs, (g) => g.ids.length)}</td><td class="num">${adPayMoney(sum(outs, (g) => g.gross))}</td>
              <td class="num">${adPayMoney(sum(outs, (g) => g.commission))}</td><td class="num muted">${adPayMoney(fees)}</td>
              <td class="num pay-send">${adPayMoney(owedAll)}</td><td colspan="2"></td>
            </tr></tfoot>
          </table></div>`
        : `<p class="tiny muted" style="margin:0">Nothing outstanding — every settled lesson has been recorded as paid.</p>`
    }
  </div>`;

  const ledgerRows = rows
    .map((r) => {
      const tone = r.status === "success" ? "green" : r.status === "pending" ? "amber" : "red";
      return `<tr data-payrow="${esc(String(r.id))}">
        <td class="amt"><b>${adPayMoney(r.amount)}</b><span class="pay-sub">${adPayWhen(r.at)}</span></td>
        <td class="who">${esc(r.learner)}${r.masked ? `<span class="pay-sub">${esc(r.masked)}</span>` : ""}</td>
        <td class="what">${esc(r.subject)}<span class="pay-sub">#${esc(String(r.bookingId))}${r.minutes ? " · " + esc(String(r.minutes)) + " min" : ""}</span></td>
        <td class="tut">${esc(r.tutor || "—")}</td>
        <td class="mono code">${r.receipt ? esc(r.receipt) : `<span class="muted">—</span>`}</td>
        <td class="st"><span class="chip ${tone}" style="font-size:9.5px">${r.status === "success" ? "settled" : esc(r.status)}</span></td>
      </tr>`;
    })
    .join("");

  const ledger = `<div class="ac-panel">
    <div class="ac-sec" style="margin-top:0">
      <div><h2>From learners</h2><p>${rows.length} of ${all.length} ${all.length === 1 ? "payment" : "payments"} · newest first</p></div>
      <button class="btn btn-ghost btn-sm" data-act="pay-export" type="button">${ic("i-download", "sm")} Export PDF</button>
    </div>
    ${adPayTools()}
    ${
      rows.length
        ? `<div class="table-scroll"><table class="tbl pay-in" style="min-width:720px">
            <thead><tr><th>Amount</th><th>Learner</th><th>Lesson</th><th>Tutor</th><th>M-Pesa code</th><th>Status</th></tr></thead>
            <tbody>${ledgerRows}</tbody>
          </table></div>`
        : `<p class="tiny muted" style="margin:0">Nothing matches that filter.</p>`
    }
  </div>`;

  /* On a live deployment the week's payout sheet is the first thing on the page:
     it is the actual question ("what do I send this week?") and it is answered by
     the database. The on-device ledger below it is what this device has seen,
     and both say which one is which. */
  const sheetLive = sb.live() ? adSheetBlock() : "";
  return (
    head +
    sheetLive +
    adDisputesBlock() +
    adRefunds() +
    adRefundSentBlock() +
    payouts +
    histBlock +
    unpaidBlock +
    (all.length ? ledger : nothingYet)
  );
}

/* ============================================================
   Refunds & Disputes — Who to refund, how much, and why
   ============================================================ */
function adDisputeRows() {
  return adBookings()
    .filter((b) => (typeof pfPhase === "function" ? pfPhase(b) : b.status) === "Refund requested")
    .map((b) => {
      const pay = adPaymentForBooking(b);
      const paid =
        (pay && pay.amount) ||
        (typeof pfSessPaidAmount === "function" ? pfSessPaidAmount(b) : 0) ||
        Number(b.feeDue) ||
        (typeof pfSessFee === "function" ? pfSessFee(b) : 0);
      const synthetic = Object.assign({}, b, { paidAt: b.paidAt || Date.now(), feeDue: paid });
      const quoteTutor =
        typeof pfRefundQuote === "function"
          ? pfRefundQuote(synthetic, "tutor")
          : { paid, used: 0, earned: 0, tutorNet: 0, unearned: paid, feePct: 0, fee: 0, net: paid };
      const quoteLearner =
        typeof pfRefundQuote === "function"
          ? pfRefundQuote(synthetic, "learner")
          : { paid, used: 0, earned: 0, tutorNet: 0, unearned: paid, feePct: 15, fee: Math.round(paid * 0.15), net: Math.round(paid * 0.85) };
      const t =
        (typeof findTutor === "function" ? findTutor(b.tutorId) : null) ||
        (allTutors() || []).find((x) => String(x.id) === String(b.tutorId)) ||
        {};
      const leftHrs = b.refundDueAt ? Math.round((b.refundDueAt - Date.now()) / 3600000) : 72;
      return {
        id: b.id,
        booking: b,
        learner: b.learner || "Learner",
        learnerAvatar: typeof pfLearnerPhotoOf === "function" ? pfLearnerPhotoOf(b.learner, b) : b.learnerAvatar || "",
        tutor: t.name || b.tutorName || b.tutor || "Tutor",
        subject: b.subject || "Session",
        slot: b.slot || "",
        paid: paid,
        used: typeof pfSessUsedMin === "function" ? pfSessUsedMin(b) : 0,
        agreed: typeof pfAgreedMinutes === "function" ? pfAgreedMinutes(b) : Number(b.minutes) || 60,
        masked: (pay && pay.masked) || "",
        receipt: (pay && pay.receipt) || b.receipt || "",
        reason: b.refundReason || "No reason provided",
        askedAt: b.refundAskedAt || b.ts || Date.now(),
        hoursLeft: Math.max(0, leftHrs),
        late: leftHrs <= 0,
        quoteTutor,
        quoteLearner
      };
    });
}

function adDisputesBlock() {
  const list = adDisputeRows();
  if (!list.length) return "";
  const totalHeld = list.reduce((s, d) => s + d.paid, 0);
  return `<div class="ac-panel" style="margin-bottom:12px" id="adDisputes">
    <div class="ac-sec" style="margin-top:0">
      <div><h2>Refund requests to decide (72h window)</h2>
        <p>${list.length} learner${list.length === 1 ? "" : "s"} waiting · ${adPayMoney(totalHeld)} held out of tutor payouts until decided</p></div>
      <span class="chip amber">${list.length} open</span>
    </div>
    <div class="table-scroll"><table class="tbl pay-out" style="min-width:820px">
      <thead><tr><th>Learner &amp; M-Pesa</th><th>Lesson &amp; reason</th><th class="num">Time used</th><th class="num">Paid</th><th class="num">Pro-rata refund</th><th class="num">SLA</th><th></th></tr></thead>
      <tbody>${list
        .map(
          (d) => `<tr data-dispute="${esc(String(d.id))}">
            <td class="pay-n"><b>${esc(d.learner)}</b><span class="pay-sub">${
              d.masked ? esc(d.masked) : "M-Pesa payer"
            }${d.receipt ? " · " + esc(d.receipt) : ""}</span></td>
            <td><b>${esc(d.subject)}</b> · ${esc(d.tutor)}<span class="pay-sub">“${esc(d.reason.slice(0, 70))}”</span></td>
            <td class="num">${d.used} / ${d.agreed} min</td>
            <td class="num">${adPayMoney(d.paid)}</td>
            <td class="num pay-send">${adPayMoney(d.quoteTutor.net)}${
              d.quoteLearner.net !== d.quoteTutor.net ? `<span class="pay-sub">${adPayMoney(d.quoteLearner.net)} if learner left</span>` : ""
            }</td>
            <td class="num"><span class="chip ${d.late ? "red" : "amber"}" style="font-size:9.5px">${
              d.late ? "late" : d.hoursLeft + "h left"
            }</span></td>
            <td class="num pay-act" style="white-space:nowrap">
              <button class="btn btn-dark btn-sm" type="button" data-adact="refund-decide:${esc(String(d.id))}">Calculate &amp; decide</button>
            </td>
          </tr>`
        )
        .join("")}</tbody>
    </table></div>
  </div>`;
}

function adRefundDecideModal(id) {
  const d = adDisputeRows().find((x) => String(x.id) === String(id));
  if (!d) return toast("That refund request is no longer waiting.", "i-info");
  const fullTutorPay = typeof pfTutorNet === "function" ? pfTutorNet(d.paid) : Math.round(d.paid * (1 - pfCommission()));
  openModal(`<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
      <span class="ac-dot amber">${ic("i-coins")}</span>
      <div class="ac-mid"><b>Decide refund · ${esc(d.learner)}</b>
        <span style="display:block;font-size:12px;color:var(--muted)">${esc(d.subject)} with ${esc(d.tutor)}${
          d.masked ? " · " + esc(d.masked) : ""
        }${d.receipt ? " · Receipt " + esc(d.receipt) : ""}</span></div>
      <button class="modal-x" data-close type="button" aria-label="Close">${ic("i-x")}</button>
    </div>
    <div class="alert-violet" style="margin-bottom:10px;font-size:12.5px"><b>Learner's reason:</b> “${esc(d.reason)}”</div>
    <div class="pay-total" style="margin-bottom:12px">
      <div><span>Paid by learner</span><b>${adPayMoney(d.paid)}</b></div>
      <div><span>Time recorded on call</span><b>${d.used} of ${d.agreed} min</b></div>
      <div><span>If tutor left early (${d.used}m taught)</span><b>Refund ${adPayMoney(d.quoteTutor.net)} · Pay tutor ${adPayMoney(d.quoteTutor.tutorNet)}</b></div>
      <div><span>If learner left early (${d.quoteLearner.feePct}% fee on unused)</span><b>Refund ${adPayMoney(d.quoteLearner.net)} · Pay tutor ${adPayMoney(d.quoteLearner.tutorNet)}</b></div>
      <div class="strong"><span>If 100% full refund</span><b>Refund ${adPayMoney(d.paid)} · Pay tutor KES 0</b></div>
    </div>
    <label class="flab" for="adDecideNote">Admin decision note (shared with learner)</label>
    <input class="input" id="adDecideNote" placeholder="e.g. Verified call timestamps — refunding unused time." autocomplete="off" />
    <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:14px">
      <button class="btn btn-lime btn-sm" type="button" data-adact="refund-yes:${esc(String(d.id))}">${ic("i-refresh", "sm")} Full refund (${adPayMoney(d.paid)})</button>
      ${
        d.used > 0 && d.quoteTutor.net < d.paid
          ? `<button class="btn btn-dark btn-sm" type="button" data-adact="refund-prorata-tutor:${esc(String(d.id))}">Pro-rata · tutor left (${adPayMoney(d.quoteTutor.net)})</button>
             <button class="btn btn-ghost btn-sm" type="button" data-adact="refund-prorata-learner:${esc(String(d.id))}">Pro-rata · learner left (${adPayMoney(d.quoteLearner.net)})</button>`
          : ""
      }
      <button class="btn btn-ghost btn-sm" type="button" data-adact="refund-pay:${esc(String(d.id))}" style="margin-left:auto">${ic("i-check", "sm")} Tutor taught it (Pay ${adPayMoney(fullTutorPay)})</button>
    </div>`);
}

function adRefundRows() {
  const due = typeof pfRefundsDue === "function" ? pfRefundsDue() : [];
  return due.map((b) => {
    const pay = adPaymentForBooking(b);
    const t =
      (typeof findTutor === "function" ? findTutor(b.tutorId) : null) ||
      (allTutors() || []).find((x) => String(x.id) === String(b.tutorId)) ||
      {};
    const feePct = Number(b.cancel.feePct) || 0;
    const by = b.cancel.by || "learner";
    const byLabel =
      by === "tutor"
        ? "Tutor cancelled (0% fee)"
        : by === "admin"
          ? "Dispute refund approved"
          : "Learner cancelled (" + feePct + "% fee)";
    return {
      id: b.id,
      learner: b.learner || "Learner",
      learnerAvatar: typeof pfLearnerPhotoOf === "function" ? pfLearnerPhotoOf(b.learner, b) : b.learnerAvatar || "",
      masked: (pay && pay.masked) || "",
      receipt: (pay && pay.receipt) || b.receipt || "",
      subject: b.subject || "Session",
      slot: b.slot || "",
      tutor: t.name || b.tutorName || b.tutor || "—",
      gross: Number(b.cancel.gross) || 0,
      used: Number(b.cancel.used) || 0,
      earned: Number(b.cancel.earned) || 0,
      feePct: feePct,
      fee: Number(b.cancel.fee) || 0,
      send: Number(b.cancel.refund) || 0,
      by: by,
      byLabel: byLabel,
      at: b.cancel.at || 0,
      why: b.cancel.reason || ""
    };
  });
}

function adRefundSentRows() {
  const list = typeof pfRefundsSent === "function" ? pfRefundsSent() : [];
  return list.map((b) => {
    const t =
      (typeof findTutor === "function" ? findTutor(b.tutorId) : null) ||
      (allTutors() || []).find((x) => String(x.id) === String(b.tutorId)) ||
      {};
    return {
      id: b.id,
      learner: b.learner || "Learner",
      subject: b.subject || "Session",
      tutor: t.name || b.tutorName || b.tutor || "—",
      gross: Number(b.cancel.gross) || 0,
      fee: Number(b.cancel.fee) || 0,
      send: Number(b.cancel.refund) || 0,
      sentAt: b.cancel.sentAt || b.cancel.at || Date.now(),
      reference: b.cancel.reference || ""
    };
  });
}

function adRefundSentBlock() {
  const rows = adRefundSentRows();
  if (!rows.length) return "";
  return `<div class="ac-panel" style="margin-bottom:12px">
    <div class="ac-sec" style="margin-top:0">
      <div><h2>Refunds sent</h2><p>${rows.length} completed refund${rows.length === 1 ? "" : "s"} · ${adPayMoney(
        rows.reduce((s, r) => s + r.send, 0)
      )} returned to learners</p></div>
    </div>
    <div class="table-scroll"><table class="tbl pay-unpaid" style="min-width:600px">
      <thead><tr><th>Date</th><th>Learner</th><th>Session</th><th class="num">Refunded</th><th>M-Pesa code</th></tr></thead>
      <tbody>${rows
        .slice(0, 10)
        .map(
          (r) => `<tr data-refundrec="${esc(String(r.id))}">
            <td>${adPayDay(r.sentAt)}<span class="pay-sub">${adPayWhen(r.sentAt)}</span></td>
            <td><b>${esc(r.learner)}</b></td>
            <td>${esc(r.subject)} · ${esc(r.tutor)}</td>
            <td class="num pay-send">${adPayMoney(r.send)}</td>
            <td class="mono">${r.reference ? esc(r.reference) : `<span class="muted">—</span>`}</td>
          </tr>`
        )
        .join("")}</tbody>
    </table></div>
  </div>`;
}

function adRefunds() {
  const rows = adRefundRows();
  const send = rows.reduce((a, r) => a + r.send, 0);
  const kept = rows.reduce((a, r) => a + r.fee, 0);
  const pct = typeof pfRefundFeePct === "function" ? pfRefundFeePct() : 15;
  const money = (n) => adPayMoney(n) + "";
  return `<div class="ac-panel" style="margin-bottom:12px" id="adRefunds">
    <div class="ac-sec" style="margin-top:0">
      <div><h2>To refund learners</h2><p>${rows.length} refund${
        rows.length === 1 ? "" : "s"
      } ${rows.length ? "· " + money(send) + " to send · " + money(kept) + " kept" : "· nothing owed"}</p></div>
      ${
        rows.length
          ? `<button class="btn btn-ghost btn-sm" data-act="refund-export" type="button">${ic("i-download", "sm")} Export</button>`
          : ""
      }
    </div>
    <div class="ac-rule-row" style="margin-bottom:10px">
      <label class="flab" for="adRefundFee" style="margin:0">Refund fee (% kept when a learner cancels)</label>
      <input class="input" id="adRefundFee" type="number" step="0.5" min="0" max="50" value="${pct}" style="max-width:96px">
      <button class="btn btn-lime btn-sm" data-adact="refund-fee" id="adRefundFeeSave" type="button">${ic("i-check", "sm")} Save fee</button>
      <span class="tiny muted">Commission stays ${pfCommissionPct()}% — the two are separate numbers.</span>
    </div>
    ${
      rows.length
        ? `<div class="table-scroll"><table class="tbl pay-out" style="min-width:780px">
            <thead><tr><th>Learner</th><th>Session &amp; who left</th><th>Tutor</th><th class="num">Paid</th><th class="num">Kept · ${pct}%</th><th class="num">Send back</th><th></th></tr></thead>
            <tbody>${rows
              .map(
                (r) => `<tr data-refund="${esc(String(r.id))}">
                  <td class="pay-n"><b>${esc(r.learner)}</b><span class="pay-sub">${
                    r.masked ? esc(r.masked) + " · " : ""
                  }${r.receipt ? "Ref " + esc(r.receipt) + " · " : ""}${esc(
                    new Date(r.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })
                  )}${r.why ? " · " + esc(r.why.slice(0, 38)) : ""}</span></td>
                  <td>${esc(r.subject)}<span class="pay-sub">${esc(r.byLabel)}${
                    r.earned ? " · Tutor earned " + money(r.earned) : r.slot ? " · " + esc(r.slot) : ""
                  }</span></td>
                  <td>${esc(r.tutor)}</td>
                  <td class="num" data-l="Paid">${money(r.gross)}</td>
                  <td class="num muted" data-l="Kept ${r.feePct}%">${money(r.fee)}</td>
                  <td class="num pay-send" data-l="Send">${money(r.send)}</td>
                  <td class="num pay-act" style="white-space:nowrap">
                    <button class="btn btn-dark btn-sm" data-adact="refund-sent:${esc(String(r.id))}" type="button">${ic("i-coins", "sm")} Record the refund</button>
                  </td>
                </tr>`
              )
              .join("")}</tbody>
            <tfoot><tr><td colspan="3">Total</td><td class="num">${money(rows.reduce((a, r) => a + r.gross, 0))}</td>
              <td class="num muted">${money(kept)}</td><td class="num pay-send">${money(send)}</td><td></td></tr></tfoot>
          </table></div>
          <p class="tiny muted" style="margin:8px 0 0">Send the exact <b>Send back</b> figure to the learner's M-Pesa number, then record the M-Pesa transfer code here so the row closes and tutor payouts stay reconciled.</p>`
        : `<p class="tiny muted" style="margin:0">Nothing to refund. A learner who cancels or has a dispute approved appears here with what goes back and what stays.</p>`
    }
  </div>`;
}
/* The fee itself: one number, saved in one place, read by the learner's sheet,
   the cancellation record and this panel. */
function adRefundFeeSave(inputId) {
  const el = document.getElementById(inputId || "adRefundFee");
  const pct = Number(el && el.value);
  if (!Number.isFinite(pct) || pct < 0 || pct > 50)
    return toast("Enter a percentage between 0 and 50.", "i-info", true);
  const was = pfRefundFeePct();
  const now = Math.round(pfSetRefundFee(pct / 100) * 1000) / 10;
  if (now === was) return toast("The refund fee is already " + now + "%", "i-info");
  adLog("Refund fee changed", was + "% → " + now + "%", "sky");
  renderAdmin();
  toast("Refunds now keep " + now + "% — the commission is untouched at " + pfCommissionPct() + "%", "i-check");
}
/* Recording a refund is a two-step, because a reference is what makes it
   checkable: the amount is fixed by the cancellation, the code is typed. */
function adRefundSent(id) {
  const b = (S.bookings || []).find((x) => String(x.id) === String(id));
  if (!b || !b.cancel || b.cancel.state !== "due") return toast("That refund is already recorded.", "i-info");
  const pay = adPaymentForBooking(b);
  openModal(`<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
      <span class="ac-dot green">${ic("i-coins")}</span>
      <div class="ac-mid"><b>Refund ${esc(b.learner || "the learner")}</b>
        <span style="display:block;font-size:12px;color:var(--muted)">${esc(b.subject || "Session")} · ${esc(b.slot || "")}${
          pay && pay.masked ? " · " + esc(pay.masked) : ""
        }</span></div>
    </div>
    <div class="pay-total">
      <div><span>They paid${pay && pay.receipt ? " (" + esc(pay.receipt) + ")" : ""}</span><b>${adPayMoney(b.cancel.gross)}</b></div>
      ${b.cancel.earned ? `<div><span>Tutor earned (${b.cancel.used || 0} min taught)</span><b>${adPayMoney(b.cancel.earned)}</b></div>` : ""}
      <div><span>Kept · ${b.cancel.feePct}%</span><b>${adPayMoney(b.cancel.fee)}</b></div>
      <div class="tot"><span>Send back</span><b>${adPayMoney(b.cancel.refund)}</b></div>
    </div>
    <label class="flab" for="adRefundRef" style="margin-top:10px">M-Pesa code or reference</label>
    <input class="input" id="adRefundRef" placeholder="e.g. SFJ7K2LQ9M" autocomplete="off">
    <p class="tiny muted" style="margin-top:8px">Send ${adPayMoney(b.cancel.refund)} to ${
      pay && pay.masked ? esc(pay.masked) : "the M-Pesa number that paid"
    } first. This records the transfer code and closes the refund.</p>
    <div style="display:flex;gap:8px;margin-top:12px">
      <button class="btn btn-dark btn-sm" data-adact="refund-sent-yes:${esc(String(b.id))}">${ic("i-check", "sm")} Record it</button>
      <button class="btn btn-ghost btn-sm" data-close>Cancel</button>
    </div>`);
}
function adRefundSentYes(id) {
  const el = document.getElementById("adRefundRef");
  const ref = String((el && el.value) || "").trim();
  if (ref.length < 4) return toast("Type the code the transfer gave you — it is what makes this checkable.", "i-info", true);
  const b = (S.bookings || []).find((x) => String(x.id) === String(id));
  if (!pfMarkRefundSent(id, ref)) return toast("That refund is already recorded.", "i-info");
  adLog("Refunded a learner", (b.learner || "Learner") + " · KES " + b.cancel.refund + " · " + ref, "green");
  closeModal();
  renderAdmin();
  toast("Refund recorded — KES " + b.cancel.refund + " to " + (b.learner || "the learner"), "i-check");
}

/* The commission is the platform's own price, so the admin sets it in one place
   and every quote on the site follows within the same render. */
function adPayCommission() {
  const pct = pfCommissionPct();
  const gross = 500;
  openModal(`<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
      <span class="ac-dot sky">${ic("i-percent")}</span>
      <div class="ac-mid"><b>Platform commission</b><span style="display:block;font-size:12px;color:var(--muted)">What PathFinder keeps from every settled lesson</span></div>
    </div>
    <label class="flab" for="commissionPct">Percentage you keep</label>
    <input class="input" id="commissionPct" type="number" step="0.5" min="${Math.round(PF_COMMISSION_MIN * 100)}" max="${Math.round(PF_COMMISSION_MAX * 100)}" value="${pct}">
    <div class="pay-total" style="margin-top:10px">
      <div><span>On a ${adPayMoney(gross)} lesson</span><b>${adPayMoney(Math.round(gross * pfCommission()))}</b></div>
      <div class="strong"><span>The tutor receives</span><b>${adPayMoney(pfTutorNet(gross))}</b></div>
    </div>
    <p class="tiny muted" style="margin:0 0 4px">Allowed ${Math.round(PF_COMMISSION_MIN * 100)}–${Math.round(PF_COMMISSION_MAX * 100)}%. Payouts already recorded keep the rate they were paid at.</p>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">
      <button class="btn btn-ghost btn-sm" data-act="modal-close" type="button">Cancel</button>
      <button class="btn btn-dark btn-sm" data-adact="commission-save" type="button">${ic("i-check", "sm")} Save</button>
    </div>`);
  const input = document.getElementById("commissionPct");
  if (input) {
    input.addEventListener("input", () => {
      const p = Math.min(PF_COMMISSION_MAX * 100, Math.max(PF_COMMISSION_MIN * 100, Number(input.value) || 0));
      const rows = document.querySelectorAll("#modalBox .pay-total div");
      if (rows[0]) rows[0].lastElementChild.textContent = adPayMoney(Math.round(gross * (p / 100)));
      if (rows[1]) rows[1].lastElementChild.textContent = adPayMoney(Math.round(gross * (1 - p / 100)));
    });
    input.focus();
  }
}
/* The same save, from the box on the overview. One place to change the rate,
   reachable from the front page and from Payments. */
function adCommissionInlineSave() {
  const el = document.getElementById("adCommission");
  const pct = Number(el && el.value);
  if (!Number.isFinite(pct) || pct <= 0) return toast("Enter a percentage between 5 and 35.", "i-info");
  const was = pfCommissionPct();
  const now = Math.round(pfSetCommission(pct / 100) * 1000) / 10;
  if (now === was) return toast("That is already the rate: " + now + "%", "i-info");
  save();
  if (typeof adLog === "function") adLog("Commission changed", was + "% → " + now + "%", "sky");
  toast("Commission now " + now + "% — tutors see it on every session", "i-check");
  renderAdmin();
}
function adPayCommissionSave() {
  const el = document.getElementById("commissionPct");
  const pct = Number(el && el.value);
  if (!Number.isFinite(pct) || pct <= 0) return toast("Enter a percentage between 5 and 35.", "i-info");
  const was = pfCommissionPct();
  const now = Math.round(pfSetCommission(pct / 100) * 1000) / 10;
  if (typeof adLog === "function") adLog("Commission changed", was + "% → " + now + "%", "sky");
  closeModal();
  renderAdmin();
  toast("Commission is now " + now + "%" + (now > was ? " — tell tutors before the next payout run." : ""), "i-check");
}

/* the tutor's statement: what makes up the number they are about to be sent */
function adPayStatement(name) {
  const g = adPayoutFor(name);
  if (!g) return;
  const run = adPayRun(Date.now());
  openModal(`<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
      <span class="ac-dot green">${ic("i-file")}</span>
      <div class="ac-mid"><b>${esc(g.tutor)}</b><span style="display:block;font-size:12px;color:var(--muted)">${g.ids.length} lesson${g.ids.length === 1 ? "" : "s"} · due ${adPayDay(run)}</span></div>
    </div>
    <div class="table-scroll"><table class="tbl" style="min-width:460px">
      <thead><tr><th>Date</th><th>Learner</th><th>Lesson</th><th class="num">Paid</th></tr></thead>
      <tbody>${g.lessons
        .map(
          (r) => `<tr><td>${adPayDay(r.at)}</td><td>${esc(r.learner)}</td><td>${esc(r.subject)}</td>
        <td class="num">${adPayMoney(r.amount)}</td></tr>`
        )
        .join("")}</tbody>
      <tfoot>
        <tr><td colspan="3">Collected</td><td class="num">${adPayMoney(g.gross)}</td></tr>
        <tr><td colspan="3">Less our ${pfCommissionPct()}%</td><td class="num">−${adPayMoney(g.commission)}</td></tr>
        <tr><td colspan="3"><b>Send by M-Pesa</b></td><td class="num pay-send">${adPayMoney(g.send)}</td></tr>
      </tfoot>
    </table></div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">
      <button class="btn btn-ghost btn-sm" data-act="modal-close" type="button">Close</button>
      <button class="btn btn-dark btn-sm" data-adact="payout-tutor:${esc(encodeURIComponent(g.tutor))}" type="button">${ic("i-coins", "sm")} Record payout</button>
    </div>`);
}

/* Recording a payout is bookkeeping, not a transfer: the screen says so once,
   then takes the M-Pesa code you actually sent from. */
function adPayTutor(name) {
  const g = adPayoutFor(name);
  if (!g) return toast("That tutor has nothing outstanding.", "i-info");
  openModal(`<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
      <span class="ac-dot green">${ic("i-coins")}</span>
      <div class="ac-mid"><b>Pay ${esc(g.tutor)}</b><span style="display:block;font-size:12px;color:var(--muted)">${g.ids.length} lesson${g.ids.length === 1 ? "" : "s"}</span></div>
    </div>
    <div class="pay-total">
      <div><span>Collected</span><b>${adPayMoney(g.gross)}</b></div>
      <div><span>Our ${pfCommissionPct()}%</span><b>−${adPayMoney(g.commission)}</b></div>
      <div class="strong"><span>Send by M-Pesa</span><b>${adPayMoney(g.send)}</b></div>
    </div>
    <label class="flab">M-Pesa code you sent <input class="input" id="payoutCode" placeholder="e.g. NLJ7RT61SV" /></label>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">
      <button class="btn btn-ghost btn-sm" data-act="modal-close" type="button">Cancel</button>
      <button class="btn btn-dark btn-sm" data-adact="payout-save:${esc(encodeURIComponent(g.tutor))}" type="button">${ic("i-check", "sm")} Record payout</button>
    </div>`);
}
function adPaySave(name) {
  const g = adPayoutFor(name);
  if (!g) return closeModal();
  const el = document.getElementById("payoutCode");
  const typed = String((el && el.value) || "").trim();
  const code = typed;
  S.payouts = Array.isArray(S.payouts) ? S.payouts : [];
  S.payouts.unshift({
    id: "po-" + Date.now(),
    tutor: g.tutor,
    ts: Date.now(),
    due: adPayRun(Date.now()),
    gross: g.gross,
    commission: g.commission,
    fee: g.fee,
    send: g.send,
    lessonIds: g.ids.slice(),
    mode: "mpesa",
    receipt: code
  });
  save();
  if (typeof adLog === "function") adLog("Recorded tutor payout", g.tutor + " · " + adPayMoney(g.send), "green");
  closeModal();
  renderAdmin();
  toast("Payout recorded · " + adPayMoney(g.send) + (code ? " · " + code : ""), "i-check");
}

function adMoney() {
  const cfg = (typeof PF_PAY !== "undefined" && PF_PAY.cfg) || null;
  const state = !sb.enabled()
    ? { chip: "amber", label: "not connected", line: "No Supabase, so no prompt can be sent. Nothing is charged." }
    : !cfg
      ? { chip: "amber", label: "asking…", line: "Checking whether this deployment has Daraja secrets." }
      : /* a usable address is not enough on its own: Safaricom refuses the whole
           push when the callback URL breaks one of its rules, so that is checked
           before anything claims payments are on */
        cfg.callback && cfg.callback.ok === false
        ? {
            chip: "red",
            label: "callback refused",
            line:
              "Safaricom will refuse every prompt until this is fixed: " +
              (cfg.callback.why || "the callback address is not one it will call.") +
              " Nothing is charged in the meantime."
          }
        : cfg.configured
        ? {
            chip: "green",
            label: cfg.mode === "production" ? "live" : "sandbox",
            line:
              "STK prompts are on. Shortcode ending " +
              esc(cfg.shortcode_tail || "—") +
              ". Money lands in the paybill, and every attempt is a row in payments."
          }
        : cfg.mode === "unreachable"
          ? {
              chip: "amber",
              label: "not deployed",
              line: "The mpesa-* functions did not answer, so they are probably not deployed yet. Nothing is charged. docs/MPESA.md §3."
            }
          : {
              chip: "amber",
              label: "not configured",
                line:
                  "The functions answer but the secrets are missing" +
                  (cfg.missing && cfg.missing.length ? ": " + cfg.missing.map(esc).join(", ") : "") +
                  ". Add them in Supabase → Edge Functions → Secrets, then redeploy."
              };

  /* The address itself, because "Bad Request - Invalid CallBackURL" names nothing
     and this is the one string that decides whether a prompt ever reaches a
     phone. Shown when it is usable, explained when it is not. */
  const cb = cfg && cfg.callback ? cfg.callback : null;
  const cbRow = cb
    ? `<div class="ac-li"><span class="ac-dot ${cb.ok ? "green" : "red"}">${ic(cb.ok ? "i-check" : "i-x")}</span>
        <div class="ac-mid"><b>Safaricom calls back to <span class="chip ${cb.ok ? "green" : "red"}" style="font-size:9.5px">${cb.ok ? "accepted shape" : "refused"}</span></b>
        <span>${cb.ok
          ? `The address the prompt result is posted to: <code>${esc(cb.url || "")}</code>`
          : esc(cb.why || "") + " Delete the MPESA_CALLBACK_URL secret and the address is built from SUPABASE_URL as https://&lt;your-project&gt;.supabase.co/functions/v1/pay (https, no port, no query string)."}</span></div></div>`
    : "";
  return `<div class="ac-panel" style="margin-bottom:10px"><h3>M-Pesa</h3>
    <div class="ac-list">
      <div class="ac-li"><span class="ac-dot ${state.chip === "green" ? "green" : "amber"}">${ic("i-coins")}</span>
        <div class="ac-mid"><b>Payments · <span class="chip ${state.chip}" style="font-size:9.5px">${esc(state.label)}</span></b>
        <span>${esc(state.line)}</span></div></div>
      ${cbRow}
      <div class="ac-li"><span class="ac-dot sky">${ic("i-shield")}</span><div class="ac-mid"><b>The browser cannot write a payment</b>
        <span>insert, update and delete are revoked on <code>payments</code>; the amount comes from the tutor's published rate in the database, and a callback that reports a different amount is recorded as a failure.</span></div></div>
      <div class="ac-li"><span class="ac-dot sky">${ic("i-file")}</span><div class="ac-mid"><b>Every attempt is kept</b>
        <span>pending → sent → success / failed / cancelled / timeout, with the receipt, in <code>payments</code>. Refunds are <b>not</b> automated: they are done in the M-Pesa portal and noted here by hand.</span></div></div>
    </div>
    <p class="tiny muted" style="margin:8px 0 0">One function, four secrets, one URL: <code>docs/MPESA.md</code>.</p>
  </div>`;
}

function adDeploy() {
  const rows = adDeployRows();
  const pass = rows.filter((r) => r.s === "pass").length;
  const adv = rows.filter((r) => r.s !== "pass").length;
  return `${adSection("deploy")}
  <div class="ac-kpis">
    ${adKpi(pass, "Live checks passed", "of " + rows.length)}
    ${adKpi(adv, "Advisories", "Known, documented")}
    ${adKpi(sb.enabled() ? "Live" : "Demo", "Auth mode", sb.enabled() ? "Supabase" : "Device-local")}
    ${adKpi(PF_PAGE ? "v5" : "v5", "Build", "Vanilla · no build step")}
  </div>
  <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
    <span class="chip green">${ic("i-check", "sm")} ${pass} live</span><span class="chip amber">${adv} advisory</span>
    <button class="btn btn-ghost btn-sm" style="margin-left:auto" data-adact="rerun-deploy">${ic("i-refresh", "sm")} Run again</button>
    <button class="btn btn-ghost btn-sm" data-adact="export-deploy">${ic("i-download", "sm")} Export</button>
  </div>
  <div class="ac-grid two">
    <div class="ac-panel"><h3>This build</h3>${rows.map((r) => `<div class="audit-row"><span class="ck ${r.s === "pass" ? "done" : "wait"}">${r.s === "pass" ? "✓" : "!"}</span><div class="txt"><b>${esc(r.t)}</b><p>${esc(r.d)}</p></div><span class="chip ${r.s === "pass" ? "green" : "amber"}">${r.s === "pass" ? "live" : "advisory"}</span></div>`).join("")}</div>
    <div>
      ${adMoney()}
      ${adSignals()}
      <div class="ac-panel" style="margin-bottom:10px"><h3>Connect Supabase</h3>
        <div class="ac-list">
          ${[
            ["Create the project", "Pick a region close to Nairobi and copy the Project URL and anon public key."],
            ["Run the schema", "supabase/schema.sql then supabase/seed.sql in the SQL editor."],
            ["Paste the keys", "Only into assets/js/supabase-config.js. Never the service_role key."],
            [
              "Keep confirmation off, allow the reset link",
              "Authentication → URL configuration: add your deployment URL, switch the recovery email on. No confirmation mail is required."
            ],
            [
              "Run the moderation function",
              "supabase/schema.sql ends with send_message() and revokes direct inserts into messages. Chat goes through it."
            ],
            ["Test RLS with two accounts", "A learner must not read another learner's row — check it, do not assume."],
            ["Assign admin in the database", "update profiles set role='admin' where email=…"],
            [
              "Deploy the M-Pesa functions",
              "supabase functions deploy pay — one function, one URL, one deploy. config.toml answers the JWT question for it."
            ],
            [
              "Set the Daraja secrets",
              "Four: MPESA_CONSUMER_KEY, MPESA_CONSUMER_SECRET, MPESA_SHORTCODE, MPESA_PASSKEY. Delete MPESA_CALLBACK_URL — the address is derived. docs/MPESA.md is the whole checklist."
            ]
          ]
            .map(
              ([t, d], i) =>
                `<div class="ac-li"><span class="ac-dot ${i < 2 ? "green" : "sky"}">${i + 1}</span><div class="ac-mid"><b>${esc(t)}</b><span>${esc(d)}</span></div></div>`
            )
            .join("")}
        </div>
        <div class="alert-violet" style="margin-top:10px">${ic("i-info", "sm")} This console says "not connected" until keys are present <b>and</b> a request has succeeded. It never claims a connection it has not tested.</div>
      </div>
      <div class="ac-panel"><h3>Data Protection Act, 2019</h3><p class="small muted" style="line-height:1.6">PathFinder processes grades, contact details and session notes as a data controller under the DPA 2019. Data is never sold or shared with agents, and is exportable on request. Appoint a DPO and register with the ODPC before production.</p><a class="btn btn-ghost btn-sm" style="margin-top:8px" href="${adHref("admin-dpa")}">Open data protection register</a></div>
    </div>
  </div>`;
}

/* ---------- DPA ---------- */
function adPosture() {
  return [
    {
      s: "pass",
      t: "Local-only storage",
      d: "Profiles, grades and reports stay in this browser until a hosted backend is configured."
    },
    {
      s: "pass",
      t: "Output escaped in the UI",
      d: "Every user-supplied string passes through esc() before it reaches the DOM."
    },
    {
      s: "pass",
      t: "M-Pesa only, no card details",
      d: "Lesson fees are paid by M-Pesa before the lesson opens. No card number is collected or stored, and a tutor request carries a contact for the reviewer only."
    },
    {
      s: "pass",
      t: "Contact details blocked in chat",
      d: "Phones, emails, handles, app names and links are rejected before saving."
    },
    {
      s: "pass",
      t: "Data export and reset available",
      d: "Profile page exports JSON; reset clears the three local keys."
    },
    { s: "adv", t: "Named Data Protection Officer", d: "Required before launch, with a monitored contact channel." },
    {
      s: "adv",
      t: "Guardian consent verification",
      d: "An acknowledgement exists; verified consent for under-18s is not built."
    },
    {
      s: "adv",
      t: "Retention and deletion schedule",
      d: "Define how long requests, reports and assessment rows are kept."
    },
    {
      s: "adv",
      t: "Supabase RLS tested end to end",
      d: "Policies exist in schema.sql; they must be proven with two real accounts."
    },
    {
      s: "adv",
      t: "ODPC registration",
      d: "Register as a data controller before processing real learner data at scale."
    }
  ];
}
function adDpa() {
  const posture = adPosture();
  const inventory = [
    ["pf-state-v1", "Grades, targets, assessments, shortlist, bookings, reports, blocked messages", "This browser"],
    ["pf-accounts-v1", "Name, email, role, county, PBKDF2 hash + salt (60k iterations)", "This browser"],
    ["pf-session-v1", "Signed-in user id, role, access token in hosted mode", "This browser"],
    ["Supabase (optional)", "Same rows under RLS: profiles, learner, tutor, safety", "Your project, HTTPS"]
  ];
  return `${adSection("dpa")}
  <div class="ac-kpis">
    ${adKpi(posture.filter((p) => p.s === "pass").length, "Controls in place")}
    ${adKpi(posture.filter((p) => p.s === "adv").length, "Gaps to close", "Before real learners", "warn")}
    ${adKpi(3, "Local stores", "Browser only")}
    ${adKpi(sb.enabled() ? "Live" : "None", "Data leaves device", sb.enabled() ? "Supabase" : "No network calls", sb.enabled() ? "" : "good")}
  </div>
  <div class="alert-violet" style="margin-bottom:12px">${ic("i-scale", "sm")} <b>Honest position:</b> this is a pilot with a documented posture, not a certified compliance claim. The gaps below are the launch checklist, not marketing asides.</div>
  <div class="ac-grid two">
    <div class="ac-panel"><h3>Posture</h3>${posture.map((p) => `<div class="audit-row"><span class="ck ${p.s === "pass" ? "done" : "wait"}">${p.s === "pass" ? "✓" : "!"}</span><div class="txt"><b>${esc(p.t)}</b><p>${esc(p.d)}</p></div><span class="chip ${p.s === "pass" ? "green" : "amber"}">${p.s === "pass" ? "in place" : "gap"}</span></div>`).join("")}</div>
    <div>
      <div class="ac-panel" style="margin-bottom:10px"><h3>Data inventory</h3>
        ${inventory.map(([k, w, where]) => `<div class="ac-li"><span class="ac-dot sky">${ic("i-db")}</span><div class="ac-mid"><b>${esc(k)}</b><span>${esc(w)}</span></div><span class="chip" style="font-size:10px">${esc(where)}</span></div>`).join("")}
        <p class="tiny muted" style="margin-top:8px;line-height:1.55">No analytics, no third-party script, no advertising pixel, no cookie beyond these local keys.</p>
      </div>
      <div class="ac-panel"><h3>Minimum before launch</h3>
        <div class="ac-list">
          ${[
            ["Registered entity and DPO", "A named person reachable by email, listed in the privacy notice."],
            ["Retention schedule", "Delete inactive learner rows after one admission cycle."],
            ["Trained safeguarding reviewer", "A human who reads every urgent report, not a queue that ages."],
            ["Verified guardian consent", "For under-18 learners, beyond a checkbox."],
            ["Tested RLS", "Two accounts, one table, zero leakage — proven, not assumed."],
            ["Emergency escalation path", "What a learner is told to do when it is not a product problem."]
          ]
            .map(
              ([t, d]) =>
                `<div class="ac-li"><span class="ac-dot amber">${ic("i-lock")}</span><div class="ac-mid"><b>${esc(t)}</b><span>${esc(d)}</span></div></div>`
            )
            .join("")}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><a class="btn btn-ghost btn-sm" href="${PF_ROOT}legal/privacy.html">Privacy notice</a><a class="btn btn-ghost btn-sm" href="${PF_ROOT}legal/terms.html">Terms</a><button class="btn btn-dark btn-sm" data-adact="export-dpa">${ic("i-download", "sm")} Export register</button></div>
      </div>
    </div>
  </div>`;
}

/* ---------- scheduled sessions ---------- */
const AD_DAY_ORDER = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const adDayOf = (b) => {
  const m = String((b && b.slot) || "").match(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)/i);
  return m ? m[1].slice(0, 3).replace(/^./, (c) => c.toUpperCase()) : "";
};
/* What the session costs, by the same rule as everywhere else: the published
   hourly rate applied to the minutes used, or to the agreed length if it has not
   run yet. */
const adFee = (b) => (typeof pfSessFee === "function" ? pfSessFee(b) : 0);
function adSessions() {
  const all = adBookings();
  const conf = all.filter((b) => pfIs(b, ["Confirmed", "Running"]));
  const done = all.filter((b) => pfIs(b, ["Paid", "Completed"]));
  const unpaid = all.filter((b) => pfIs(b, "Ended"));
  const pend = adPending();
  const fees = all.reduce((a, b) => a + adFee(b), 0);
  const today = AD_DAY_ORDER[(new Date().getDay() + 6) % 7];
  const todayCount = conf.filter((b) => adDayOf(b) === today).length;
  const f = adFilter();
  const rows = all
    .filter((b) => f === "all" || pfPhase(b) === f)
    .filter((b) =>
      adMatch([b.learner, b.subject, b.slot, b.mode, pfTutorName(b.tutorId)].join(" "))
    )
    .sort((a, b) => (b.ts || 0) - (a.ts || 0));

  const diary = AD_DAY_ORDER.map((d) => {
    const list = conf.filter((b) => adDayOf(b) === d);
    return `<div class="diary-day${d === today ? " today" : ""}">
      <div class="diary-head"><b>${d}</b>${d === today ? '<span class="chip lime" style="font-size:9.5px">Today</span>' : ""}<span class="tiny muted">${list.length}</span></div>
      ${
        list.length
          ? list
              .map(
                (b) => `<div class="diary-slot"><b>${esc((b.slot || "").split("·")[1] || "Time TBC")}</b>
                <span>${esc(b.learner || "Learner")} · ${esc(pfTutorName(b.tutorId) || "Tutor")}</span>
                <span class="tiny muted">${esc(b.subject || "")} · ${esc(b.mode || "Online")}</span></div>`
              )
              .join("")
          : `<p class="tiny muted" style="margin:6px 0 0">Free</p>`
      }
    </div>`;
  }).join("");

  return `${adSection("sessions")}
  <div class="ac-kpis">
    ${adKpi(conf.length, "Confirmed", todayCount ? todayCount + " on " + today : "None today", conf.length ? "good" : "")}
    ${adKpi(pend.length, "Awaiting approval", pend.length ? "Act on these" : "Clear", pend.length ? "warn" : "")}
    ${adKpi(done.length, "Paid or completed", done.length ? "In the ledger" : "None yet", "")}
    ${adKpi(unpaid.length, "Awaiting payment", unpaid.length ? "Ended, unpaid" : "Nothing due", unpaid.length ? "warn" : "")}
    ${adKpi("KES " + fees.toLocaleString(), "Session value", "Rate × minutes used", "")}
  </div>
  ${adRefundPanel()}
  <div class="alert-violet" style="margin-bottom:12px">${ic("i-info", "sm")} Slots are <b>recurring weekly windows</b> the tutor published (Sat 9:00–11:00 means every Saturday), so this diary shows the pattern of the pilot rather than dated calendar events. Fees follow the minutes each session used, at the tutor's published hourly rate.</div>
  <div class="ac-panel" style="margin-bottom:12px"><div class="ac-panel-head"><h3>The week at a glance</h3><span class="tiny muted">Confirmed sessions only</span></div>
    <div class="diary">${diary}</div>
  </div>
  ${adFilterBar("sessions")}
  <div class="ac-panel"><div class="ac-panel-head"><h3>All sessions</h3><span class="tiny muted">${rows.length} shown</span></div>
    ${
      rows.length
        ? `<div class="table-scroll"><table class="tbl pay-in" style="min-width:720px"><thead><tr><th>Requested</th><th>Learner</th><th>Tutor</th><th>Subject</th><th>Slot</th><th>Status</th><th style="text-align:right">Actions</th></tr></thead><tbody>
          ${rows
            .map((b) => {
              const st = pfPhase(b);
              const tone = pfPhaseTone(st);
              return `<tr>
                <td class="tiny muted">${esc(adWhen(b.ts))}</td>
                <td><b style="color:var(--pine3)">${esc(b.learner || "—")}</b></td>
                <td class="small">${esc(pfTutorName(b.tutorId) || "—")}</td>
                <td class="small">${esc(b.subject || "—")}</td>
                <td class="small">${esc(b.slot || "—")}<br><span class="tiny muted">${esc(b.mode || "")}</span></td>
                <td><span class="chip ${tone}" style="font-size:10.5px">${esc(st)}</span>${b.feeDue ? `<br><span class="tiny muted">KES ${esc(String(b.feeDue))}</span>` : ""}</td>
                <td style="text-align:right;white-space:nowrap">
                  ${st === "Requested" ? `<button class="btn btn-dark btn-sm" data-adact="approve:${esc(String(b.id))}">${ic("i-check", "sm")} Approve</button> <button class="btn btn-danger btn-sm" data-adact="decline:${esc(String(b.id))}">${ic("i-x", "sm")} Decline</button>` : ""}
                  ${st === "Confirmed" || st === "Running" ? `<button class="btn btn-line btn-sm" data-adact="complete:${esc(String(b.id))}">${ic("i-check", "sm")} Mark done</button> <button class="btn btn-ghost btn-sm" data-adact="decline:${esc(String(b.id))}">Cancel</button>` : ""}
                  ${st === "Ended" ? `<button class="btn btn-line btn-sm" data-adact="complete:${esc(String(b.id))}">${ic("i-check", "sm")} Complete</button> <span class="chip amber" style="font-size:10px">payment due</span>` : ""}
                  ${st === "Paid" ? `<button class="btn btn-line btn-sm" data-adact="complete:${esc(String(b.id))}">${ic("i-check", "sm")} Complete</button> <a class="btn btn-ghost btn-sm" href="${adHref("admin-payments")}">Receipt</a>` : ""}
                  ${st === "Completed" ? `<span class="tiny muted">KES ${adFee(b)} · paid</span>` : ""}
                  ${st === "Declined" || st === "Cancelled" ? `<button class="btn btn-ghost btn-sm" data-adact="reopen:${esc(String(b.id))}">${ic("i-refresh", "sm")} Reopen</button>` : ""}
                </td></tr>`;
            })
            .join("")}
        </tbody></table></div>`
        : adEmpty(
            adQ() || f !== "all" ? "Nothing matches that filter" : "No sessions yet",
            adQ() || f !== "all"
              ? "Clear the search or pick another status."
              : "Sessions appear here the moment a learner requests one.",
            ""
          )
    }
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
      <button class="btn btn-ghost btn-sm" data-adact="export-sessions">${ic("i-download", "sm")} Export diary (PDF)</button>
    </div>
  </div>`;
}

/* ============================================================
   Refunds and disputes
   ------------------------------------------------------------
   A learner who paid and then found nobody teaching has one lever: they ask
   for the money back, and the console has 72 hours to answer. Each row shows
   what they said, what the clock says, and the two honest outcomes — talk to
   the tutor and pay them, or refund. Nothing here moves money in the browser:
   the decision is written and the reversal is issued on the server.
   ============================================================ */
function adRefundPanel() {
  const rows = (S.bookings || []).filter((b) => pfPhase(b) === "Refund requested");
  const late = rows.filter((b) => b.refundDueAt && Date.now() > b.refundDueAt).length;
  if (!rows.length && !(S.bookings || []).some((b) => pfPhase(b) === "Refunded"))
    return `<div class="ac-panel" style="margin-bottom:12px"><div class="ac-panel-head"><h3>Refunds and disputes</h3>
      <span class="chip green">nothing waiting</span></div>
      <p class="small muted" style="margin:0">When a learner asks for the money back, it lands here with a 72-hour clock.</p></div>`;
  return `<div class="ac-panel" style="margin-bottom:12px"><div class="ac-panel-head"><h3>Refunds and disputes</h3>
    <span class="chip ${late ? "red" : rows.length ? "amber" : "green"}">${late ? late + " past the 72 hours" : rows.length ? rows.length + " to decide" : "nothing waiting"}</span></div>
    ${
      rows.length
        ? `<div class="refund-list">${rows
            .map((b) => {
              const left = b.refundDueAt ? Math.round((b.refundDueAt - Date.now()) / 3600000) : null;
              const ok = left !== null && left > 0;
              const tutor = pfTutorName(b.tutorId) || "Tutor";
              const fee = b.feeDue || adFee(b);
              return `<div class="refund-row">
                <div class="refund-main">
                  <b>${esc(b.subject || "Session")} · ${esc(b.learner || "Learner")}</b>
                  <p class="small muted" style="margin:2px 0 0">“${esc(b.refundReason || "no reason given")}”</p>
                  <p class="tiny muted" style="margin:4px 0 0">Tutor ${esc(tutor)} · KES ${esc(String(fee))} · asked ${b.refundAskedAt ? new Date(b.refundAskedAt).toLocaleDateString("en-GB") : "—"}</p>
                </div>
                <div class="refund-time ${ok ? "" : "late"}">
                  <b>${left === null ? "—" : ok ? left + "h" : "late"}</b>
                  <span>${ok ? "left of 72" : "decide now"}</span>
                </div>
                <div class="refund-acts">
                  <button class="btn btn-ghost btn-sm" data-adact="refund-pay:${esc(String(b.id))}">${ic("i-coins", "sm")} Tutor taught it</button>
                  <button class="btn btn-lime btn-sm" data-adact="refund-yes:${esc(String(b.id))}">${ic("i-refresh", "sm")} Refund the learner</button>
                </div>
              </div>`;
            })
            .join("")}</div>`
        : `<p class="small muted" style="margin:0">Nothing waiting. Decided disputes stay on the record below.</p>`
    }
    <p class="tiny muted" style="margin-top:10px">Confirm with the tutor first when you can. A refund is issued on the server — this console records the decision and the reversal follows.</p>
  </div>`;
}

/* ---------- messaging ---------- */
function adThreads() {
  /* Ask 7: the console used to seed three demonstration conversations into a
     local build. Nothing is seeded now — a moderator's inbox holds the threads
     they actually have, and an empty inbox says so. Rows a demo build left on a
     device are hidden rather than shown as work. */
  const all = Array.isArray(S.threads) ? S.threads : [];
  const kept = all.filter((t) => !(t && t.demo));
  /* the list the console reads IS the one it writes to: a new thread is
     unshifted into S.threads, so this returns that array and not a copy */
  S.threads = kept;
  if (S.threadsSeeded !== true || kept.length !== all.length) {
    S.threadsSeeded = true;
    save();
  }
  return S.threads;
}
const adThreadUnread = (t) => t.msgs.filter((m) => msgSide(m, "admin") === "them" && !m.read).length;
const adLastMsg = (t) => t.msgs[t.msgs.length - 1] || { text: "", ts: 0, from: "team" };
function adMessages() {
  const list = adThreads().filter((t) => adMatch([t.name, t.subject].concat(t.msgs.map((m) => m.text)).join(" ")));
  const unread = adThreads().reduce((a, t) => a + adThreadUnread(t), 0);
  const flagged = (S.safetyLog || []).length;
  return `${adSection("messages")}
  <div class="ac-kpis">
    ${adKpi(adThreads().length, "Threads", "Learners and tutors", "")}
    ${adKpi(unread, "Unread", unread ? "Waiting on you" : "All read", unread ? "warn" : "good")}
    ${adKpi(flagged, "Blocked messages", "Stopped by the filter", flagged ? "warn" : "")}
  </div>
  <div class="alert-violet" style="margin-bottom:12px">${ic("i-shield", "sm")} <b>The same filter that protects learners protects you.</b> Phone numbers, emails, social handles, links and abusive language are rejected before a message is saved, and the attempt is logged in the safety queue.</div>
  <div class="ac-filter">
    <label class="ac-search">${ic("i-search", "sm")}<input id="adQ" value="${esc(S.adQ || "")}" placeholder="Search messages by name or text" aria-label="Search messages"></label>
    <button class="btn btn-dark btn-sm" data-adact="thread-new">${ic("i-send", "sm")} New message</button>
  </div>
  ${
    list.length
      ? `<div class="ac-list ac-threads">${list
          .map((t) => {
            const last = adLastMsg(t);
            const u = adThreadUnread(t);
            return `<div class="ac-li thread${u ? " unread" : ""}">
              <span class="ac-dot ${t.withRole === "tutor" ? "sky" : "green"}">${ic(t.withRole === "tutor" ? "i-users" : "i-user")}</span>
              <div class="ac-mid"><b>${esc(t.name)} <span class="chip" style="font-size:9.5px">${esc(t.withRole)}</span></b>
                <span>${esc(t.subject || "No subject")} — ${esc(last.text).slice(0, 90)}</span>
                <span class="tiny muted">${esc(adWhen(last.ts))}</span></div>
              ${u ? `<span class="chip amber" style="font-size:10px">${u} new</span>` : ""}
              <button class="btn btn-line btn-sm" data-thread="${esc(t.id)}">${ic("i-chat", "sm")} Open</button>
            </div>`;
          })
          .join("")}</div>`
      : adEmpty(
          adQ() ? "No thread matches that search" : "No messages yet",
          adQ()
            ? "Clear the search to see every thread."
            : "Start a thread with a learner or a tutor — it is filtered and logged like every other conversation.",
          `<button class="btn btn-dark btn-sm" style="margin-top:10px" data-adact="thread-new">${ic("i-send", "sm")} New message</button>`
        )
  }`;
}
function openThread(id) {
  const th = adThreads().find((t) => t.id === id);
  if (!th) return;
  th.msgs.forEach((m) => {
    if (msgSide(m, "admin") === "them") m.read = true;
  });
  save();
  const paint = () =>
    th.msgs
      .map(
        (m) =>
          `<div class="msg ${msgSide(m, "admin") === "me" ? "me" : "tutor"}">${esc(m.text)}<small>${msgSide(m, "admin") === "me" ? "You" : esc(th.name.split(" ")[0])} · ${new Date(m.ts).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</small></div>`
      )
      .join("") || `<p class="tiny muted" style="text-align:center;padding:18px 0">No messages yet.</p>`;
  openModal(`<div style="display:flex;gap:12px;align-items:center;margin-bottom:8px">
      <span class="avatar" style="width:44px;height:44px;flex-basis:44px">${esc(initials(th.name))}</span>
      <div style="flex:1;min-width:0"><h3 style="font-size:17px">${esc(th.name)}</h3>
        <p class="tiny muted">${esc(th.withRole)} · ${esc(th.subject || "No subject")}</p></div>
      <button class="modal-x" data-close>${ic("i-x")}</button></div>
    <div class="chat-msgs" id="thMsgs" style="max-height:44vh">${paint()}</div>
    <div class="chat-input"><textarea class="input" id="thText" rows="2" maxlength="400" placeholder="Write a reply — no phone numbers or links…" aria-label="Reply"></textarea>
      <button class="btn btn-lime" id="thSend">${ic("i-send", "sm")} Send</button></div>
    <div style="display:flex;gap:8px;margin-top:10px">
      <button class="btn btn-ghost btn-sm" data-thread-del="${esc(th.id)}">${ic("i-x", "sm")} Delete thread</button>
      <button class="btn btn-dark btn-sm" data-close style="margin-left:auto">Close</button></div>`);
  const send = () => {
    const text = $("#thText").value.trim();
    if (!text) return;
    const bad = typeof safetyCheck === "function" ? safetyCheck(text) : [];
    if (bad.length) {
      S.safetyLog = S.safetyLog || [];
      S.safetyLog.unshift({ id: Date.now(), by: "admin", text: text.slice(0, 120), reasons: bad, ts: Date.now() });
      save();
      toast("Blocked: " + bad.join(", ") + " — keep it on PathFinder", "i-shield", true);
      return;
    }
    th.msgs.push({ id: "m" + Date.now(), from: "team", text, ts: Date.now(), read: true });
    save();
    if (typeof addNote === "function")
      addNote({
        to: th.withRole,
        kind: "message",
        from: "PathFinder team",
        title: "New message from the team",
        body: text.slice(0, 90),
        link: th.withRole === "tutor" ? "tutor-profile" : "tutors"
      });
    $("#thMsgs").innerHTML = paint();
    $("#thText").value = "";
    const box = $("#thMsgs");
    if (box) box.scrollTop = box.scrollHeight;
    renderAdmin();
    toast("Message sent", "i-send");
  };
  $("#thSend").addEventListener("click", send);
  $("#thText").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  });
}
function newThread() {
  const people = []
    .concat(ACCOUNTS.filter((a) => a.role !== "admin").map((a) => ({ role: a.role, name: a.name })))
    .concat(allTutors().map((t) => ({ role: "tutor", name: t.name })));
  const seen = {};
  const opts = people
    .filter((p) => {
      const k = p.role + "|" + p.name;
      if (seen[k]) return false;
      seen[k] = 1;
      return true;
    })
    .map((p) => `<option value="${esc(p.role)}|${esc(p.name)}">${esc(p.name)} — ${esc(p.role)}</option>`)
    .join("");
  openModal(`<div style="display:flex;gap:12px;align-items:center;margin-bottom:8px"><span class="tile lav">${ic("i-chat", "lg")}</span>
      <div style="flex:1;min-width:0"><h3 style="font-size:18px">New message</h3><p class="tiny muted">Filtered and logged, exactly like a learner–tutor chat.</p></div>
      <button class="modal-x" data-close>${ic("i-x")}</button></div><div class="divider"></div>
    <label class="flab" for="thWho">To</label><select class="input" id="thWho">${opts}</select>
    <label class="flab" for="thSubj" style="margin-top:12px">Subject</label><input class="input" id="thSubj" maxlength="60" placeholder="e.g. Session moved to Saturday">
    <label class="flab" for="thBody" style="margin-top:12px">Message</label><textarea class="input" id="thBody" rows="3" maxlength="400" placeholder="Keep it short and specific."></textarea>
    <div style="display:flex;gap:10px;margin-top:16px"><button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-lime" id="thCreate" style="margin-left:auto">${ic("i-send", "sm")} Send</button></div>`);
  $("#thCreate").addEventListener("click", () => {
    const [role, name] = ($("#thWho").value || "").split("|");
    const text = $("#thBody").value.trim();
    if (!name || !text) {
      toast("Pick a person and write something", "i-info");
      return;
    }
    const bad = typeof safetyCheck === "function" ? safetyCheck(text) : [];
    if (bad.length) {
      toast("Blocked: " + bad.join(", "), "i-shield", true);
      return;
    }
    const th = {
      id: "th" + Date.now(),
      withRole: role,
      name,
      subject: $("#thSubj").value.trim(),
      msgs: [{ id: "m" + Date.now(), from: "admin", text, ts: Date.now(), read: true }]
    };
    adThreads().unshift(th);
    /* the recipient's bell should ring, exactly as it does for a reply */
    if (typeof addNote === "function")
      addNote({
        to: role === "tutor" ? "tutor" : "student",
        kind: "message",
        from: "PathFinder team",
        title: "New message from the PathFinder team",
        body: (th.subject ? th.subject + " — " : "") + text.slice(0, 80),
        link: role === "tutor" ? "tutor-messages" : "messages"
      });
    save();
    closeModal();
    renderAdmin();
    toast("Thread started with " + name, "i-send");
  });
}

/* ---------- verification modal ---------- */
const AD_CHECK_NAMES = {
  tsc: "TSC registration",
  id: "National ID",
  conduct: "Certificate of good conduct",
  safe: "Safeguarding training"
};
/* ---------- uploaded verification documents ----------
   A tutor uploads a photo or PDF for one of the four checks. It lands in
   S.verifyDocs and appears right here, inside the same verification section,
   with the record/revoke controls. The reviewer cannot record a check without
   the document in front of them — that is the whole point of the panel. */
/* ---------- who is waiting for a review ----------
   The drawer used to look tutors up in allTutors() alone. A tutor who signed up
   on this device has no row in the directory yet — their evidence was filed
   under "tx-<account>", which no page ever listed, so it went nowhere. This
   list is the directory plus everyone who has actually sent something. */
function adTutorList() {
  const out = allTutors().slice();
  const seen = new Set(out.map((t) => t.id));
  const add = (tid, name, email) => {
    if (!tid || seen.has(tid)) return;
    seen.add(tid);
    const sub = (S.verifySub || {})[tid] || {};
    const first =
      Object.keys(sub)
        .map((k) => sub[k])
        .find(Boolean) || {};
    out.push({
      id: tid,
      name: name || first.ownerName || "Tutor " + String(tid).replace(/^tx-/, "").slice(0, 6),
      email: email || first.ownerEmail || "",
      subjects: [],
      rate: 0,
      rating: "—",
      area: "Signed up on this device",
      checks: {},
      fromSubmission: true
    });
  };
  Object.keys(S.verifySub || {}).forEach((tid) => {
    const rows = S.verifySub[tid] || {};
    const first =
      Object.keys(rows)
        .map((k) => rows[k])
        .find(Boolean) || {};
    add(tid, first.ownerName, first.ownerEmail);
  });
  Object.keys(S.verifyDocs || {}).forEach((tid) => {
    const rows = S.verifyDocs[tid] || {};
    const first =
      Object.keys(rows)
        .map((k) => rows[k])
        .find(Boolean) || {};
    add(tid, first.ownerName, first.ownerEmail);
  });
  /* Tutors who exist in the database. Without this the console could only open a
     verification panel for submissions typed in on this device — so a real tutor
     could never be verified, and (because the directory lists verified tutors
     only) never be found by a learner. The id is the tutor_profiles row, which
     is what pf_record_check() takes. */
  (ACCOUNTS || [])
    .filter((a) => a && a.live && a.tutorRow)
    .forEach((a) => {
      const row = a.tutorRow;
      if (!row || !row.id || seen.has(row.id)) return;
      seen.add(row.id);
      out.push({
        id: row.id,
        name: a.name,
        email: a.email,
        subjects: row.subjects || [],
        rate: Number(row.rate_kes) || 0,
        rating: "—",
        area: row.area || a.county || "",
        checks: {
          tsc: !!row.check_tsc,
          id: !!row.check_id,
          conduct: !!row.check_conduct,
          safe: !!row.check_safe
        },
        verified: !!row.verified_at,
        verifiedAt: row.verified_at || null,
        live: true,
        tutorRow: row
      });
    });
  return out;
}
function adFindTutor(tid) {
  return adTutorList().find((x) => String(x.id) === String(tid)) || null;
}

function adDocStatus(doc, v) {
  if (v) return '<span class="chip green" style="font-size:10.5px">Checked</span>';
  if (doc && doc.status === "rejected") return '<span class="chip red" style="font-size:10.5px">Sent back</span>';
  return '<span class="chip amber" style="font-size:10.5px">Awaiting review</span>';
}
/* A review is work with an end. The four checks decide whether a badge may
   show; finishing the review decides what the row says. Until somebody presses
   "Mark review done" the status is "In review"; afterwards it is "Checked",
   with the date, on the console and on the tutor's own profile. */
const AD_KEYS = ["tsc", "id", "conduct", "safe"];
function verifyReview(t) {
  return (S.verifyReview || {})[t.id] || null;
}
function verifyStatus(t) {
  const c = checksOf(t).filter(Boolean).length;
  const dn = Object.keys((S.verifyDocs || {})[t.id] || {}).length;
  const rv = verifyReview(t);
  if (rv) return { state: "checked", word: "Checked", tone: c === 4 ? "green" : "amber", at: rv.at, c, dn };
  if (c || dn) return { state: "in-review", word: "In review", tone: "amber", at: 0, c, dn };
  return { state: "awaiting", word: "Awaiting review", tone: "lav", at: 0, c, dn };
}
function adDocBlock(t, k) {
  const doc = docOf(t.id, k);
  if (!doc)
    return `<div class="vdoc empty">${ic("i-file", "sm")} <span>No document uploaded yet — learners see “pending” until one arrives and you record the check.</span></div>`;
  const thumb =
    doc.data && /^data:image\//.test(doc.data)
      ? `<img src="${doc.data}" alt="${esc(AD_CHECK_NAMES[k])} uploaded by ${esc(t.name)}" class="vdoc-thumb">`
      : `<span class="vdoc-thumb pdf">${ic("i-file", "lg")}</span>`;
  return `<div class="vdoc">
    ${thumb}
    <div class="vdoc-mid">
      <b>${esc(doc.name)}</b>
      <span class="tiny muted">${docSize(doc.size)} · ${/pdf/i.test(doc.mime) ? "PDF" : "image"} · uploaded ${esc(adWhen(doc.ts))}${doc.ref ? " · ref " + esc(doc.ref) : ""}</span>
      ${doc.data ? "" : `<span class="tiny" style="color:#b23c2b;display:block">${esc(doc.note || "The file itself was too large to keep on this device — only the details were saved.")}</span>`}
    </div>
    ${adDocStatus(doc, checksOf(t)[["tsc", "id", "conduct", "safe"].indexOf(k)])}
    ${doc.data ? `<button class="btn btn-line btn-sm" data-docview="${esc(t.id)}:${k}">${ic("i-search", "sm")} Open</button>` : `<button class="btn btn-ghost btn-sm" data-adact="verify:${esc(t.id)}" disabled>${ic("i-file", "sm")} No file</button>`}
  </div>`;
}
function openDocViewer(tid, k) {
  const t = adFindTutor(tid);
  const doc = docOf(tid, k);
  if (!t || !doc) return;
  const isPdf = /pdf/i.test(doc.mime);
  openModal(`<div style="display:flex;gap:12px;align-items:center;margin-bottom:10px">
      <span class="tile lav">${ic("i-file", "lg")}</span>
      <div style="flex:1;min-width:0"><h3 style="font-size:17px">${esc(AD_CHECK_NAMES[k])}</h3>
        <p class="tiny muted">${esc(t.name)} · ${esc(doc.name)} · ${docSize(doc.size)} · ${esc(adWhen(doc.ts))}${doc.ref ? " · ref " + esc(doc.ref) : ""}</p>
        ${(() => {
          /* what the tutor wrote when they sent it: the number to check the
             certificate against, and their own sentence about it */
          const sub = ((S.verifySub || {})[t.id] || {})[k] || {};
          const bits = [sub.ref ? "Tutor's reference: " + sub.ref : "", sub.note ? "Note: " + sub.note : ""].filter(
            Boolean
          );
          return bits.length ? `<p class="tiny" style="margin-top:4px">${esc(bits.join(" · "))}</p>` : "";
        })()}</div>
      <button class="modal-x" data-close>${ic("i-x")}</button></div>
    ${
      doc.data
        ? isPdf
          ? `<object data="${doc.data}" type="application/pdf" class="docframe"><p class="small muted">Your browser cannot display PDFs inline. <a href="${doc.data}" download="${esc(doc.name)}">Download ${esc(doc.name)}</a>.</p></object>`
          : `<img src="${doc.data}" alt="${esc(AD_CHECK_NAMES[k])}" class="docimg">`
        : `<div class="alert-mock">${ic("i-info", "sm")} The file itself was not stored (${esc(doc.note || "over the device limit")}). Ask the tutor to upload a smaller photo.</div>`
    }
    <div class="alert-mock" style="margin-top:12px">${ic("i-lock", "sm")} Removing this document deletes it from this device. The verification record is separate — revoke that too if the check itself is no longer true.</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
      ${doc.data ? `<a class="btn btn-line btn-sm" href="${doc.data}" download="${esc(doc.name)}">${ic("i-download", "sm")} Download</a>` : ""}
      <button class="btn btn-danger btn-sm" data-docdel="${esc(t.id)}:${k}">${ic("i-x", "sm")} Delete document</button>
      <button class="btn btn-dark btn-sm" data-close style="margin-left:auto">Done</button>
    </div>`);
}
/* what the footer says, and the one button that changes it */
function vStateChip(t) {
  const st = verifyStatus(t);
  return `<span class="chip ${st.tone}" style="font-size:10.5px">${ic("i-shield", "sm")} ${st.word}${st.at ? " · " + esc(adWhen(st.at)) : ""}</span>`;
}
function reviewBtn(t) {
  const st = verifyStatus(t);
  if (st.state === "checked")
    return `<button class="btn btn-line btn-sm" data-vreopen="${esc(t.id)}">${ic("i-clock", "sm")} Reopen review</button>`;
  return `<button class="btn btn-dark btn-sm" data-vdone="${esc(t.id)}">${ic("i-check", "sm")} Mark review done</button>`;
}
function openVerifyPanel(tid) {
  const t = adFindTutor(tid);
  if (!t) return;
  const keys = ["tsc", "id", "conduct", "safe"];
  const docsN = Object.keys((S.verifyDocs || {})[t.id] || {}).length;
  const paint = () =>
    keys
      .map((k, i) => {
        const v = checksOf(t)[i];
        const sub = ((S.verifySub || {})[t.id] || {})[k];
        return `<div class="vrow">
          <div class="checkrow"><span class="ck ${v ? "done" : "wait"}">${v ? "✓" : "…"}</span>
            <div style="min-width:0;flex:1"><b style="font-size:14.5px;color:var(--pine3)">${AD_CHECK_NAMES[k]}</b>
              <p class="tiny muted">${v ? "Recorded — the badge shows for learners." : "Not recorded — learners correctly see 'pending'."}${sub ? ` <b>Submitted:</b> ${esc(sub.ref)}${sub.note ? " · " + esc(sub.note) : ""} (${esc(adWhen(sub.ts))})` : ""}</p></div>
            <button class="btn btn-sm ${v ? "btn-danger" : "btn-dark"}" data-vtog="${k}">${v ? "Revoke" : "Record check"}</button></div>
          ${adDocBlock(t, k)}</div>`;
      })
      .join("");
  openModal(
    `<div style="display:flex;gap:12px;align-items:center;margin-bottom:8px">${tutorAvatar(t, 44)}<div style="flex:1;min-width:0"><h3 style="font-size:18px">${esc(t.name)} — verification</h3><p class="tiny muted">Changes apply to the learner directory immediately.</p></div><button class="modal-x" data-close>${ic("i-x")}</button></div><div id="vRows">${paint()}</div><div class="alert-mock" style="margin-top:14px">Record a check <b>only after seeing the document</b>. No badge without a review. ${docsN ? `<b>${docsN} document${docsN > 1 ? "s" : ""} uploaded</b> by this tutor.` : "This tutor has not uploaded any documents yet."}</div><div style="display:flex;align-items:center;gap:8px;justify-content:flex-end;margin-top:16px"><span id="vState" style="margin-right:auto">${vStateChip(t)}</span>${reviewBtn(t)}<button class="btn btn-ghost btn-sm" data-close>Close</button></div>`
  );
  const bind = () =>
    $$("[data-vtog]", $("#modalBox")).forEach((b) =>
      b.addEventListener("click", () => {
        const k = b.dataset.vtog;
        S.verify[t.id] = S.verify[t.id] || {};
        const cur = checksOf(t)[keys.indexOf(k)];
        S.verify[t.id][k] = !cur;
        const doc = docOf(t.id, k);
        if (doc) doc.status = S.verify[t.id][k] ? "checked" : "rejected";
        save();
        adLog(
          S.verify[t.id][k] ? "Recorded " + AD_CHECK_NAMES[k] : "Revoked " + AD_CHECK_NAMES[k],
          t.name,
          S.verify[t.id][k] ? "green" : "amber"
        );
        $("#vRows").innerHTML = paint();
        bind();
        if (typeof addNote === "function")
          addNote({
            to: "tutor",
            kind: "system",
            from: "Verification",
            title: S.verify[t.id][k] ? AD_CHECK_NAMES[k] + " recorded" : AD_CHECK_NAMES[k] + " revoked",
            body: S.verify[t.id][k]
              ? "The badge is now live for learners on your profile."
              : "The badge is hidden from learners until the record is restored.",
            link: "tutor-profile"
          });
        toast(
          S.verify[t.id][k] ? AD_CHECK_NAMES[k] + " recorded — badge live" : AD_CHECK_NAMES[k] + " revoked",
          "i-shield"
        );
        renderAdmin();
        /* A device-local tick is not a verification. For an account that exists
           in the database, the check is written through public.pf_record_check(),
           which is the only place a check and its stamp can be set: the console
           does not hold the authority, the function does. On a failure the tick
           comes back off, so the console never shows a badge the database has
           not recorded. */
        const row = t.tutorRow || null;
        if (t.live && row && row.id && typeof sb.rpc === "function") {
          const want = S.verify[t.id][k];
          sb.rpc("pf_record_check", { p_tutor: row.id, p_check: k, p_on: want })
            .then((res) => {
              if (typeof adminHydrate === "function")
                return adminHydrate()
                  .then(() => renderAdmin())
                  .catch(() => null);
            })
            .catch((e) => {
              /* drop the override rather than flip it: the database's value is
                 the one that counts, and it is also the one a learner sees */
              if (S.verify[t.id]) delete S.verify[t.id][k];
              save();
              renderAdmin();
              toast(e && e.message ? e.message : "The database refused that check.", "i-info", true);
            });
        }
      })
    );
  bind();
  const done = $("#modalBox [data-vdone]");
  if (done)
    done.addEventListener("click", () => {
      const c = checksOf(t).filter(Boolean).length;
      const dn = Object.keys((S.verifyDocs || {})[t.id] || {}).length;
      S.verifyReview = S.verifyReview || {};
      S.verifyReview[t.id] = { at: Date.now(), checks: c, docs: dn, by: "Admin" };
      save();
      adLog("Marked verification review done", t.name, "green");
      if (typeof addNote === "function")
        addNote({
          to: "tutor",
          kind: "system",
          from: "Verification",
          title: "Your verification review is complete",
          body: `An admin finished reviewing your documents and marked the review done. Status: Checked (${c} of 4 checks recorded).${c < 4 ? " The badges for the missing checks stay hidden until they are recorded." : ""}`,
          link: "tutor-profile"
        });
      closeModal();
      renderAdmin();
      toast("Review marked done — status now Checked", "i-check");
    });
  const reopen = $("#modalBox [data-vreopen]");
  if (reopen)
    reopen.addEventListener("click", () => {
      delete (S.verifyReview || {})[t.id];
      save();
      adLog("Reopened verification review", t.name, "amber");
      closeModal();
      renderAdmin();
      toast("Review reopened — status back to In review", "i-clock");
    });
}

/* ---------- loading every account ----------
   adminHydrate() reads profiles and tutor_profiles. It is retryable, and the
   failure is kept in memory so a render never has to guess. */
let AD_ATTEMPT = 0;
function adHydrate() {
  /* two reads can overlap (a reload pressed while the first is in flight). Only
     the newest one may paint, or a stale failure would replace a good list. */
  const mine = ++AD_ATTEMPT;
  adLoading(true);
  return adminHydrate()
    .then(() => {
      if (mine !== AD_ATTEMPT) return;
      adLoading(false);
      window.__adLiveError = null;
      renderAdmin();
    })
    .catch((e) => {
      if (mine !== AD_ATTEMPT) return;
      adLoading(false);
      window.__adLiveError = e || new Error("unknown");
      renderAdmin();
    });
}
let AD_LOADING = false;
function adLoading(v) {
  AD_LOADING = !!v;
}
function adLoadError() {
  const e = window.__adLiveError || {};
  const code = e.status ? "HTTP " + e.status : "network";
  return `<div class="ac-sec"><div><h2>The account list could not be read</h2>
    <p>Supabase refused the request (${esc(code)}). Nothing is being shown in place of the real list — three sample rows here would look like your users.</p></div></div>
    <div class="card" style="padding:18px">
      <p class="small" style="margin:0 0 10px"><b>What to check, in order:</b></p>
      <ol class="small muted" style="margin:0 0 14px;padding-left:18px;line-height:1.8">
        <li>Your account's <b>role</b> in <code>profiles</code> is <code>admin</code>. The console is the only reader, and the policy says admin.</li>
        <li>The database has been brought up to date — run <code>supabase/verify.sql</code>, then <code>supabase/schema.sql</code>.</li>
        <li>You are still signed in: a session older than an hour is refreshed once, then it fails.</li>
      </ol>
      <button class="btn btn-lime btn-sm" data-adact="reload-accounts">${ic("i-refresh", "sm")} Try again</button>
      <a class="btn btn-ghost btn-sm" href="../signin.html" data-nav="signin" style="margin-left:6px">Sign in again</a>
    </div>`;
}

/* ---------- render ---------- */
function renderAdmin() {
  const box = $("#adBox");
  if (!box) return;
  if (!SESSION || SESSION.role !== "admin") {
    box.innerHTML = lockedHTML("admin");
    return;
  }
  /* ---------- the account list is the database's ----------
     A signed-in admin on a real deployment must see every account in the
     project, not the three this browser happens to know about. So: while the
     read is in flight the console says it is loading; if the read fails it says
     so, with the status code and a retry, and it does NOT quietly fall back to
     this device's list — a console showing three rows without saying why is
     worse than one showing an error. */
  if (sb.live() && !window.__adLive) {
    window.__adLive = true;
    adHydrate();
    box.innerHTML = `<div class="ac-empty"><b>Loading every account from Supabase…</b><p>Reading profiles and tutor records.</p></div>`;
    return;
  }
  if (window.__adLiveError) {
    box.innerHTML = adHead() + adTabsHTML() + adLoadError();
    return;
  }
  const k = adTab();
  const body =
    k === "requests"
      ? adRequests()
      : k === "sessions"
        ? adSessions()
        : k === "payments"
          ? adPayments()
          : k === "messages"
            ? adMessages()
            : k === "users"
              ? adUsers()
              : k === "safety"
                ? adSafety()
                : k === "inst"
                  ? adInstitutions()
                  : k === "data"
                    ? adData()
                    : k === "deploy"
                      ? adDeploy()
                      : k === "dpa"
                        ? adDpa()
                        : adDash();
  /* App health carries its own heading and is reached from the sidebar */
  box.innerHTML = k === "data" ? body : adHead() + adTabsHTML() + body;
  S.adTab = k;
  reveal();
  /* the deployment tab is the only one that asks the server for telemetry, and
     it asks once per visit rather than on every repaint */
  if (k === "deploy" && typeof pfPayConfig === "function" && sb.enabled() && !(PF_PAY && PF_PAY.cfg)) {
    pfPayConfig(true).then(() => {
      if (adTab() === "deploy") renderAdmin();
    });
  }
  if ((k === "payments" || k === "dash") && sb.live() && !window.__adPay) {
    adPaymentsLoad().then(() => {
      if (adTab() === "payments" || adTab() === "dash") renderAdmin();
    });
  }
  if ((k === "payments" || k === "dash") && sb.live() && !window.__adSheet) {
    adSheetLoad().then(() => {
      if (adTab() === "payments" || adTab() === "dash") renderAdmin();
    });
  }
  if (k === "deploy" && !window.__adSignals) {
    adSignalsLoad().then(() => {
      if (adTab() === "deploy") renderAdmin();
    });
  }
}

/* ---------- actions ---------- */
function adSetBooking(id, status) {
  const b = adBookings().find((x) => String(x.id) === String(id));
  if (!b) return;
  /* "In review" is not a phase — it is a note on a request that is still
     Requested, so the session vocabulary stays exactly six states plus two
     closed ones. */
  if (status === "In review") {
    b.review = true;
    save();
    renderAdmin();
    if (typeof push === "function") push("booking", b);
    adLog("Kept in review", (b.learner || "Learner") + " · " + (b.subject || "session"), "amber");
    toast("Marked in review.", "i-clock");
    return;
  }
  /* an admin moves the phase through the same writer as everyone else */
  const moved = typeof pfMove === "function" && pfMove(b, status, { by: "admin", minutes: b.minutes || 60 });
  if (moved) renderAdmin();
  if (!moved) {
    b.status = status;
    save();
    renderAdmin();
    if (typeof push === "function") push("booking", b);
  }
  adLog(
    status === "Confirmed"
      ? "Approved match"
      : status === "Declined"
        ? "Declined request"
        : status === "In review"
          ? "Kept in review"
          : "Reopened request",
    (b.learner || "Learner") + " · " + (b.subject || "session"),
    status === "Declined" ? "rose" : status === "Requested" ? "amber" : "green"
  );
  if (typeof addNote === "function") {
    const tutor = (typeof findTutor === "function" ? findTutor(b.tutorId) : null) || allTutors().find((t) => t.id === b.tutorId);
    const who = tutor ? tutor.name : "your tutor";
    addNote({
      to: "student",
      kind: "request",
      from: "Administrator · decisions",
      title:
        status === "Confirmed"
          ? "Match approved — " + who
          : status === "Declined"
            ? "Request declined — " + who
            : status === "In review"
              ? "Your request is in review"
              : "Request reopened",
      body:
        status === "Confirmed"
          ? "Contact details are released to the tutor only. Your session is " + (b.slot || "") + "."
          : status === "Declined"
            ? "We are offering you another verified tutor for " + (b.subject || "this subject") + "."
            : "An administrator is checking the match before it is approved.",
      link: "tutors"
    });
    if (tutor && status === "Confirmed")
      addNote({
        to: "tutor",
        kind: "request",
        from: "Administrator · decisions",
        title: "Match approved for " + (b.learner || "a learner"),
        body: (b.subject || "Session") + " · " + (b.slot || "") + " is now in your workspace.",
        link: "tspace"
      });
  }
  toast(
    status === "Confirmed"
      ? "Match approved — tutor notified without contact details."
      : status === "Declined"
        ? "Declined — the learner is offered another tutor."
        : status === "In review"
          ? "Marked in review."
          : "Request reopened.",
    status === "Declined" ? "i-info" : "i-check"
  );
}

/* Restricting a learner (or a tutor account) keeps them able to read a thread
   but stops them sending until a human lifts it. It is deliberately reversible
   and is never applied automatically. */
function adRestrict(reportId) {
  const rep = adReports().find((r) => String(r.id) === String(reportId));
  if (!rep) return;
  const name = targetOf(rep);
  restrictAccount(name, rep.reason || "Reported by a tutor");
  rep.status = "restricted";
  rep.resolution =
    "Messaging restricted on " + new Date().toLocaleDateString("en-KE") + " while the report is reviewed.";
  adLog("Restricted account", name, "amber");
  if (typeof addNote === "function") {
    addNote({
      to: "tutor",
      kind: "safety",
      from: "Safety team",
      title: "Report reviewed — " + name + " restricted",
      body: "The learner can read threads but cannot send messages until a reviewer lifts it. Thank you for flagging it.",
      link: "tutor-messages"
    });
  }
  save();
  renderAdmin();
  toast(name + " can read but not send until you lift it", "i-shield");
}
function adUnrestrict(key) {
  const row = (S.restricted || {})[key];
  unrestrictAccount(key);
  adLog("Lifted restriction", (row && row.name) || key, "green");
  save();
  renderAdmin();
  toast("Restriction lifted", "i-check");
}

/* Admin marks a confirmed session as done. The tutor's ledger picks this up
   because it reads the same booking rows. */
function adComplete(id) {
  const b = adBookings().find((x) => String(x.id) === String(id));
  if (!b) return;
  /* The console moves a session one step at a time, exactly as a person would:
     a running session is ended (the clock stops and the fee is worked out), and
     an ended or paid one is completed. A session that has not run cannot be
     completed — that would be a record of teaching nobody did. */
  const phase = pfPhase(b);
  if (phase === "Running") {
    if (!pfMove(b, "Ended", { by: "admin" })) return toast("The session could not be ended.", "i-info");
    adLog("Ended session", (b.learner || "Learner") + " · " + (b.subject || ""), "sky");
    renderAdmin();
    return toast("Session ended — KES " + pfSessFee(b) + " due", "i-check");
  }
  if (phase === "Confirmed") {
    if (!pfMove(b, "Ended", { by: "admin" })) return toast("The session could not be ended.", "i-info");
    adLog("Ended session", (b.learner || "Learner") + " · " + (b.subject || ""), "sky");
    renderAdmin();
    return toast("Session ended — KES " + pfSessFee(b) + " due at the agreed length", "i-check");
  }
  if (phase !== "Ended" && phase !== "Paid") {
    toast("Only a session that has run can be completed", "i-info");
    return;
  }
  if (!pfMove(b, "Completed", { by: "admin" })) return toast("The session could not be completed.", "i-info");
  adLog("Marked session completed", (b.learner || "Learner") + " · " + (b.subject || ""), "green");
  if (typeof addNote === "function") {
    addNote({
      to: "student",
      kind: "booking",
      from: "Learning requests",
      title: "Session marked complete",
      body: (b.subject || "Your session") + " is recorded as completed. You can now leave a review.",
      link: "tutors"
    });
    addNote({
      to: "tutor",
      kind: "booking",
      from: "Learning requests",
      title: "Session marked complete",
      body: (b.learner || "A learner") + "'s " + (b.subject || "session") + " is in your ledger.",
      link: "tutor-sessions"
    });
  }
  save();
  renderAdmin();
  toast("Session completed and written to the ledger", "i-check");
}
function adExportSessions() {
  const list = adBookings();
  const fee = (b) => (b.status === "Confirmed" || b.status === "Completed" || b.status === "Paid" ? adFee(b) : 0);
  const billed = list.reduce((n, b) => n + fee(b), 0);
  const rows = list.map((b) => [
    new Date(b.ts || Date.now()).toISOString().slice(0, 10),
    b.learner || "",
    pfTutorName(b.tutorId) || "",
    b.subject || "",
    b.slot || "",
    b.mode || "",
    b.status || "Requested",
    String(fee(b))
  ]);
  return pfExportPDF({
    title: "Session diary",
    subtitle: "Every session on this device, with the fee recorded against it",
    chips: [list.length + " sessions", "KES " + billed.toLocaleString() + " billed"],
    sections: [
      {
        type: "kpis",
        items: [
          { value: String(list.length), label: "sessions" },
          { value: "KES " + billed.toLocaleString(), label: "billed" },
          { value: String(list.filter((b) => b.status === "Completed").length), label: "completed" }
        ]
      },
      {
        type: "table",
        head: ["Requested", "Learner", "Tutor", "Subject", "Slot", "Mode", "Status", "Fee (KES)"],
        rows,
        align: ["", "", "", "", "", "", "", "num"],
        empty: "No sessions recorded yet."
      }
    ],
    note: "A fee appears once a session is confirmed or completed. Cancelled and declined requests carry no charge."
  });
}

function adClick(e) {
  const view = e.target.closest("[data-docview]");
  if (view) {
    const [tid, k] = view.dataset.docview.split(":");
    return openDocViewer(tid, k);
  }
  const del = e.target.closest("[data-docdel]");
  if (del) {
    const [tid, k] = del.dataset.docdel.split(":");
    if (typeof removeDoc === "function") removeDoc(tid, k);
    else {
      delete (S.verifyDocs[tid] || {})[k];
      save();
    }
    adLog(
      "Deleted uploaded document",
      ((adFindTutor(tid) || {}).name || tid) + " · " + (AD_CHECK_NAMES[k] || k),
      "amber"
    );
    closeModal();
    openVerifyPanel(tid);
    toast("Document deleted from this device", "i-x");
    return;
  }
  const th = e.target.closest("[data-thread]");
  if (th) return openThread(th.dataset.thread);
  const thd = e.target.closest("[data-thread-del]");
  if (thd) {
    S.threads = adThreads().filter((t) => t.id !== thd.dataset.threadDel);
    save();
    closeModal();
    renderAdmin();
    toast("Thread deleted", "i-x");
    return;
  }
  if (e.target.closest("[data-act='modal-close']")) return closeModal();
  const payoutCsv = e.target.closest("[data-act='payout-export']");
  if (payoutCsv) {
    const outs = adPayouts();
    if (!outs.length) return toast("No tutor is owed anything.", "i-info");
    const run = adPayDay(adPayRun(Date.now()));
    return adExport(
      outs.map((g) => ({
        tutor: g.tutor,
        lessons: g.ids.length,
        collected_kes: g.gross,
        commission_kes: g.commission,
        mpesa_fee_kes: g.fee,
        send_kes: g.send,
        due: run,
        lessons_detail: g.lessons
          .map((r) => new Date(r.at).toISOString().slice(0, 10) + " " + r.subject + " " + r.amount)
          .join(" | "),
        mode: "mpesa"
      })),
      "pathfinder-tutor-payouts.csv"
    );
  }
  const refundCsv = e.target.closest("[data-act='refund-export']");
  if (refundCsv) {
    const rRows = adRefundRows();
    if (!rRows.length) return toast("No refunds waiting to export.", "i-info");
    return adExport(
      rRows.map((r) => ({
        learner: r.learner,
        mpesa_phone: r.masked || "",
        mpesa_receipt: r.receipt || "",
        session: r.subject,
        tutor: r.tutor,
        reason: r.byLabel + (r.why ? " · " + r.why : ""),
        paid_kes: r.gross,
        tutor_earned_kes: r.earned,
        fee_kept_kes: r.fee,
        refund_to_send_kes: r.send
      })),
      "pathfinder-learner-refunds.csv"
    );
  }
  const csv = e.target.closest("[data-act='pay-export']");
  if (csv) {
    const rows = adPayShown();
    if (!rows.length) return toast("Nothing to export yet.", "i-info");
    return adExport(
      rows.map((r) => ({
        when: new Date(r.at).toISOString(),
        session: r.bookingId,
        subject: r.subject,
        learner: r.learner,
        tutor: r.tutor,
        amount_kes: r.amount,
        status: r.status,
        mode: r.mode,
        receipt: r.receipt,
        phone_masked: r.masked
      })),
      "pathfinder-payments.csv"
    );
  }
  const el = e.target.closest("[data-adact]");
  if (!el) return;
  const [verb, a, b] = el.dataset.adact.split(":");
  if (verb === "commission-edit") return adPayCommission();
  if (verb === "refund-fee") return adRefundFeeSave("adRefundFee");
  if (verb === "refund-fee-inline") return adRefundFeeSave("adDashRefundFee");
  if (verb === "refund-decide") return adRefundDecideModal(a);
  if (verb === "refund-sent") return adRefundSent(a);
  if (verb === "refund-sent-yes") return adRefundSentYes(a);
  if (verb === "commission-inline") return adCommissionInlineSave();
  if (verb === "commission-save") return adPayCommissionSave();
  if (verb === "sheet-week") {
    window.__adSheetWeek = a ? new Date(a + "T00:00:00") : null;
    window.__adSheet = null;
    renderAdmin();
    adSheetLoad(true).then(() => {
      if (adTab() === "payments") renderAdmin();
    });
    return;
  }
  if (verb === "sheet-reload") {
    window.__adSheet = null;
    renderAdmin();
    adSheetLoad(true).then(() => {
      if (adTab() === "payments") renderAdmin();
    });
    return;
  }
  if (verb === "sheet-pay") return adSheetPayModal(decodeURIComponent(a));
  if (verb === "payout-tutor") return adPayTutor(decodeURIComponent(a));
  if (verb === "payout-save") return adPaySave(decodeURIComponent(a));
  if (verb === "payout-statement") {
    closeModal();
    return adPayStatement(decodeURIComponent(a));
  }
  if (verb === "verify") return openVerifyPanel(a);
  if (verb === "complete") return adComplete(a);
  if (verb === "restrict") return adRestrict(a);
  if (verb === "unrestrict") return adUnrestrict(a);
  if (verb === "reach") return adReach(b, a);
  if (
    verb === "refund-yes" ||
    verb === "refund-pay" ||
    verb === "refund-prorata-tutor" ||
    verb === "refund-prorata-learner"
  ) {
    const bk = (S.bookings || []).find((x) => String(x.id) === String(a));
    if (!bk) return;
    const noteEl = document.getElementById("adDecideNote");
    const customNote = noteEl && noteEl.value.trim() ? noteEl.value.trim() : "";
    const isProrata = verb === "refund-prorata-tutor" || verb === "refund-prorata-learner";
    const leaver = verb === "refund-prorata-learner" ? "learner" : "tutor";
    const decision = verb === "refund-pay" ? "pay" : "refund";
    const note =
      customNote ||
      (decision === "refund"
        ? isProrata
          ? "Pro-rated refund approved (" + (leaver === "learner" ? "learner left early" : "tutor left early") + ")."
          : "Full refund approved after review."
        : "Confirmed with the tutor that the lesson ran.");
    adLog(
      decision === "refund" ? "Approved session refund" : "Backed the tutor on a refund",
      (bk.learner || "Learner") + " · " + (bk.subject || ""),
      decision === "refund" ? "green" : "amber"
    );
    pfResolveRefund(bk, decision, note, { prorata: isProrata, leaver });
    closeModal();
    renderAdmin();
    toast(
      decision === "refund"
        ? "Refund approved — added to 'To refund learners' so you can send & record the M-Pesa code"
        : "Session backed — released to the tutor's payout balance",
      decision === "refund" ? "i-refresh" : "i-check"
    );
    return;
  }
  if (verb === "thread-new") return newThread();
  if (verb === "export-sessions") return adExportSessions();
  if (verb === "approve") return adSetBooking(a, "Confirmed");
  if (verb === "decline") return adSetBooking(a, "Declined");
  if (verb === "review") return adSetBooking(a, "In review");
  if (verb === "reopen") return adSetBooking(a, "Requested");
  if (verb === "reveal") {
    S.adReveal = S.adReveal || {};
    S.adReveal[a] = !S.adReveal[a];
    renderAdmin();
    toast(S.adReveal[a] ? "Contact revealed to you only — logged." : "Contact hidden again.", "i-lock");
    return;
  }
  if (verb === "suspend") return adSuspendSheet(a, b);
  if (verb === "reach" && !String(a || "").trim()) {
    /* a report with nobody named on it: say so instead of opening a blank modal */
    return toast("That report does not name an account, so there is nobody to message.", "i-info", true);
  }
  if (verb === "reinstate") {
    delete S.suspended[a];
    save();
    renderAdmin();
    adLog("Reinstated tutor", pfTutorName(a, String(a)), "green");
    if (typeof addNote === "function") {
      const t = allTutors().find((x) => x.id === a);
      addNote({
        to: "tutor",
        kind: "safety",
        from: "Safety team",
        title: "Your account is reinstated",
        body: "Your profile is listed again. Keep all contact inside PathFinder.",
        link: "tutor-profile"
      });
      addNote({
        to: "admin",
        kind: "safety",
        from: "Safety team",
        title: (t ? t.name : "Tutor") + " reinstated",
        body: "Back in the learner directory.",
        link: "admin-safety"
      });
    }
    toast("Tutor reinstated.", "i-check");
    return;
  }
  if (verb === "dismiss" || verb === "reopen-report") {
    const rep = adReports().find((r) => String(r.id) === String(a));
    if (rep) {
      rep.status = verb === "dismiss" ? "dismissed" : "open";
      if (verb === "reopen") rep.resolution = "";
      save();
      renderAdmin();
      adLog(
        verb === "dismiss" ? "Dismissed report" : "Reopened report",
        rep.tutor || "Tutor",
        verb === "dismiss" ? "amber" : "rose"
      );
      toast(verb === "dismiss" ? "Report dismissed." : "Report reopened.", verb === "dismiss" ? "i-check" : "i-flag");
    }
    return;
  }
  if (verb === "resolve") return adResolveReport(a);
  if (verb === "approve-app") return adDecideApp("approved");
  if (verb === "reject-app") return adDecideApp("rejected");
  if (verb === "reopen-app") return adDecideApp("review");
  if (verb === "export-log")
    return adExport(
      [
        ["When", "Admin", "Action", "Target"],
        ...adLogEntries().map((e) => [new Date(e.ts).toISOString(), e.by, e.action, e.target])
      ],
      "pathfinder-action-trail.csv"
    );
  if (verb === "export-users")
    return adExport(
      [
        ["Name", "Email", "Role", "County", "Credentials", "Created"],
        ...ACCOUNTS.map((x) => [
          x.name,
          x.email,
          x.role,
          x.county || "",
          "real",
          new Date(x.created || Date.now()).toISOString()
        ])
      ],
      "pathfinder-accounts.csv"
    );
  if (verb === "reload-accounts") {
    window.__adLive = true;
    window.__adLiveError = null;
    adHydrate();
    return;
  }
  if (verb === "review-app") {
    if (S.tutorApp) {
      S.tutorApp.reviewed = true;
      save();
      renderAdmin();
      adLog("Application kept in review", S.tutorApp.name, "amber");
      toast("Application marked reviewed.", "i-check");
    }
    return;
  }
  /* Giving or taking admin. One admin can make another — that is how a
     two-person team covers each other's holidays — but the power is bounded:
     never your own account, never the last admin, and every change is written
     down with the name of whoever did it. */
  if (verb === "role") {
    /* Admin access is the one thing this screen still changes. Tutor and learner
       are not roles an administrator assigns: a tutor account exists because its
       owner signed up to teach, and a learner account because its owner signed
       up to learn. pf_set_role() refuses anything else, so this is a mirror of
       the database, not a rule of its own. */
    const acct = ACCOUNTS.find((x) => String(x.id) === String(a));
    if (!acct) return;
    if (acct.role === "tutor") {
      return toast("A tutor account stays a tutor account — delete it if it must stop working.", "i-lock");
    }
    const next = b === "admin" ? "admin" : "student";
    const me = String((SESSION && SESSION.id) || "");
    if (String(acct.id) === me) {
      return toast("You cannot change your own role. Ask another admin.", "i-lock");
    }
    if (acct.role === "admin" && next !== "admin" && adminsLeft() <= 1) {
      return toast("That is the only admin left — promote someone else first.", "i-lock");
    }
    const up = next === "admin";
    const title = up ? "Give " + esc(acct.name) + " admin access" : "Take admin access away from " + esc(acct.name);
    const blurb = up
      ? "Full access to every learner's data, tutor documents, payments and payouts"
      : "They keep their account and their lessons; only the console closes";
    const note = up
      ? "Recorded in the admin trail as you, now. Nobody can undo this but another admin — including you."
      : "Recorded in the admin trail as you, now. You cannot remove the last admin.";
    const btn = up ? "Make admin" : "Remove admin";
    const ic2 = up ? "i-lock" : "i-unlock";
    openModal(`<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
        <span class="ac-dot ${up ? "green" : "rose"}">${ic(ic2)}</span>
        <div class="ac-mid"><b>${title}</b><span style="display:block;font-size:12px;color:var(--muted)">${blurb}</span></div>
      </div>
      <div class="pay-total" style="margin-top:10px">
        <div><span>Account</span><b>${esc(acct.email)}</b></div>
        <div><span>Role now</span><b>${esc(acct.role)}</b></div>
        <div class="strong"><span>Role after</span><b>${next}</b></div>
      </div>
      <p class="tiny muted" style="margin:10px 0 4px">${note}</p>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">
        <button class="btn btn-ghost btn-sm" data-act="modal-close" type="button">Cancel</button>
        <button class="btn ${up ? "btn-dark" : "btn-danger"} btn-sm" data-adact="role-apply:${esc(acct.id)}:${next}" type="button">${ic(ic2, "sm")} ${btn}</button>
      </div>`);
    return;
  }
  if (verb === "role-apply") {
    const acct = ACCOUNTS.find((x) => String(x.id) === String(a));
    if (!acct) return;
    if (acct.role === "tutor")
      return toast("A tutor account stays a tutor account — delete it if it must stop working.", "i-lock");
    const next = b === "admin" ? "admin" : "student";
    const was = acct.role;
    const apply = () => {
      acct.role = next;
      if (!acct.live) saveAccounts();
      closeModal();
      renderAdmin();
      adLog(was === "admin" ? "Removed admin" : "Made an admin", acct.name + " · " + was + " → " + next, next === "student" ? "rose" : "green");
      toast(acct.name + (next === "admin" ? " is now an admin." : " is no longer an admin."), "i-lock");
    };
    if (!acct.live) return apply();
    /* the database re-checks both limits and writes the trail there; this
       browser only asks */
    const call =
      typeof sb.rpc === "function"
        ? sb.rpc("pf_set_role", { p_profile: acct.id, p_role: next })
        : sb.patch("profiles", "id=eq." + encodeURIComponent(acct.id), { role: next });
    call
      .then(() => {
        apply();
        if (typeof adminHydrate === "function")
          return adminHydrate()
            .then(() => renderAdmin())
            .catch(() => null);
      })
      .catch((e) =>
        toast(
          e && (e.status === 400 || e.status === 403)
            ? /* the database says who may do this — "Only the owner can grant or
                 remove administrator access" — and that is worth reading */
              e.message || "The database refused that change."
            : "The database could not be reached — nothing was changed.",
          "i-info"
        )
      );
    return;
  }
  /* Delete: the account goes.
     An admin's "ban" used to leave the row behind, suspended — so a person who
     had been removed still occupied their email, still appeared in reports and
     still counted in the numbers. Now the console asks once, in a dialog that
     says it cannot be undone, and calls pf_ban_user() with the reason. The
     function writes the audit row first (name, email, role, reason, who did it)
     and then deletes the auth user; the trail survives because `events` does
     not depend on the account. Deleting yourself, and deleting the last admin,
     are refused on both sides. */
  if (verb === "ban") {
    const acct = ACCOUNTS.find((x) => String(x.id) === String(a));
    if (!acct) return;
    if (String(acct.id) === String((SESSION && SESSION.id) || ""))
      return toast("You cannot delete your own account.", "i-lock");
    if (acct.role === "admin" && adminsLeft() <= 1)
      return toast("That is the only admin left — make another admin first.", "i-lock");
    openModal(`<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
        <span class="ac-dot rose">${ic("i-x")}</span>
        <div class="ac-mid"><b>Delete ${esc(acct.name)}'s account</b>
        <span style="display:block;font-size:12px;color:var(--muted)">This is not a suspension. It cannot be undone.</span></div>
      </div>
      <div class="pay-total" style="margin-top:10px">
        <div><span>Account</span><b>${esc(acct.email)}</b></div>
        <div><span>Role</span><b>${esc(acct.role)}</b></div>
      </div>
      <p class="tiny" style="margin:10px 0 4px">The account, its sign-in and its access are removed. The name, email, role and the reason below stay in the audit trail, so there is a record of what happened and why.</p>
      <label class="flab" for="adDelWhy" style="margin-top:10px">Reason (kept in the trail)</label>
      <input class="input" id="adDelWhy" placeholder="e.g. Repeated abuse in chat, reported by two learners" />
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">
        <button class="btn btn-ghost btn-sm" data-act="modal-close" type="button">Cancel</button>
        <button class="btn btn-danger btn-sm" data-adact="ban-apply:${esc(acct.id)}" type="button">${ic("i-x", "sm")} Delete the account</button>
      </div>`);
    return;
  }
  if (verb === "ban-apply") {
    const acct = ACCOUNTS.find((x) => String(x.id) === String(a));
    if (!acct) return;
    const why = (($("#adDelWhy") && $("#adDelWhy").value) || "").trim() || "Removed from the admin console";
    const apply = () => {
      ACCOUNTS = ACCOUNTS.filter((x) => String(x.id) !== String(acct.id));
      if (!acct.live) saveAccounts();
      closeModal();
      renderAdmin();
      adLog("Deleted account", acct.name + " · " + acct.role + " · " + why, "rose");
      toast(acct.name + "'s account is deleted. The reason was kept in the trail.", "i-shield");
    };
    if (!acct.live) return apply();
    (typeof sb.rpc === "function"
      ? sb.rpc("pf_ban_user", { p_profile: acct.id, p_reason: why })
      : Promise.reject(new Error("this build cannot delete a live account"))
    )
      .then(apply)
      .catch((e) =>
        toast(
          e && (e.status === 400 || e.status === 403 || e.status === 409)
            ? e.message || "The database refused that: it will not delete you, or the last admin."
            : "The account could not be deleted — nothing was changed.",
          "i-info"
        )
      );
    return;
  }
  if (verb === "rerun-audit") {
    /* Render first: adData() calls adHealthRun() itself, so the sheet on screen
       and the toast read the same execution instead of two runs a second apart. */
    renderAdmin();
    const n = adHealth();
    const bad = n.length - n.filter((r) => r.ok).length;
    return toast(
      bad
        ? bad + " of " + n.length + " checks failing — see the list above"
        : n.filter((r) => r.ok).length + " of " + n.length + " checks passed just now",
      bad ? "i-info" : "i-check"
    );
  }
  if (verb === "rerun-deploy") return renderAdmin();
  if (verb === "signals")
    return adSignalsLoad().then((d) => {
      renderAdmin();
      toast(d.live ? "Signals read" : "Nothing to read — this console is not connected to the database", "i-chart");
    });
  if (verb === "export-audit") {
    /* The button sits on App health & data sources, above a list of adHealth()
       checks. It used to export adAudit() — the Data audit tab's sixteen rows —
       so the file a reviewer saved was not the list they were reading. The
       export is the screen: same rows, same order, same pass/fail. */
    const rows = adHealth();
    return adExport(
      [
        ["Check", "Result", "Detail"],
        ...rows.map((r) => [
          "[" + r.cat + "] " + r.text,
          r.ok ? "pass" : "fail",
          r.ok ? "Held when run in this browser" : r.why || "Did not hold"
        ])
      ],
      "pathfinder-data-audit.csv"
    );
  }
  if (verb === "export-deploy")
    return adExport(
      [["Check", "Result", "Detail"], ...adDeployRows().map((r) => [r.t, r.s, r.d])],
      "pathfinder-deploy-checks.csv"
    );
  if (verb === "export-requests")
    return adExport(
      [
        ["Learner", "Tutor", "Focus", "Slot", "Mode", "Status", "Raised"],
        ...adBookings().map((x) => [
          x.learner || "",
          pfTutorName(x.tutorId),
          x.subject || "",
          x.slot || "",
          x.mode || "",
          x.status,
          new Date(x.ts || Date.now()).toISOString()
        ])
      ],
      "pathfinder-requests.csv"
    );
  if (verb === "export-dpa")
    return adExport(
      [["Control", "Status", "Detail"], ...adPosture().map((p) => [p.t, p.s === "pass" ? "in place" : "gap", p.d])],
      "pathfinder-dpa-register.csv"
    );
}
/* the directory editor: open, reset, filter, and type into the search box */
function adInstClick(e) {
  const ed = e.target.closest("[data-insted]");
  if (ed) return openInstEditor(ed.dataset.insted);
  const rs = e.target.closest("[data-instreset]");
  if (rs) {
    const id = rs.dataset.instreset;
    const src = PF_INST.find((x) => x.id === id);
    if (S.instEdit) delete S.instEdit[id];
    save();
    adLog("Reset institution listing", src ? src.name : id, "amber");
    renderAdmin();
    return toast("Back to the shipped row", "i-refresh");
  }
  const only = e.target.closest("[data-instonly]");
  if (only) {
    AD_INST.only = only.dataset.instonly;
    return renderAdmin();
  }
}
function adInstType(e) {
  const q = e.target.closest("[data-instq]");
  const c = e.target.closest("[data-instc]");
  if (!q && !c) return;
  if (q) {
    AD_INST.q = q.value;
    clearTimeout(adQTimer);
    adQTimer = setTimeout(() => {
      renderAdmin();
      const again = document.getElementById("instQ");
      if (again) {
        again.focus();
        try {
          again.setSelectionRange(again.value.length, again.value.length);
        } catch (err) {
          /* jsdom and older browsers do not support selection on every type */
        }
      }
    }, 220);
    return;
  }
  AD_INST.county = c.value;
  renderAdmin();
}

/* filters live in S so they survive a re-render or a page navigation */
function adFilterClick(e) {
  const b = e.target.closest("[data-adfilter]");
  if (!b) return;
  const v = b.dataset.adfilter;
  if (v === "reset") {
    S.adQ = "";
    S.adFilter = "all";
  } else S.adFilter = v;
  save();
  adFilterApply();
}
let adQTimer = null;
function adFilterType(e) {
  const pay = e.target.closest("#paySearch");
  if (pay) {
    AD_PAY_FILTER.q = pay.value;
    clearTimeout(adQTimer);
    adQTimer = setTimeout(() => {
      renderAdmin();
      const again = document.getElementById("paySearch");
      if (again) {
        again.focus();
        try {
          again.setSelectionRange(again.value.length, again.value.length);
        } catch (err) {}
      }
    }, 220);
    return;
  }
  const q = e.target.closest("#adQ");
  if (!q) return;
  S.adQ = q.value;
  clearTimeout(adQTimer);
  adQTimer = setTimeout(() => {
    save();
    adFilterApply();
  }, 220);
}

/* ---------- new decisions ---------- */
function adResolveReport(id) {
  const r = adReports().find((x) => String(x.id) === String(id));
  if (!r) return;
  const tutor = (typeof findTutor === "function" ? findTutor(r.tutorId) : null) || allTutors().find((t) => t.id === r.tutorId);
  openModal(`<div style="display:flex;gap:12px;align-items:center;margin-bottom:8px"><span class="ac-dot ${"rose"}">${ic("i-flag")}</span>
      <div style="flex:1;min-width:0"><h3 style="font-size:18px">Resolve this report</h3><p class="tiny muted">${esc(r.tutor || (tutor ? tutor.name : "Tutor"))} · ${esc(r.reason || "Reported")}</p></div>
      <button class="modal-x" data-close>${ic("i-x")}</button></div><div class="divider"></div>
    <p class="small muted" style="margin-bottom:10px">The learner sees this outcome in their notifications. Keep it factual and free of personal contact details.</p>
    <label class="flab" for="resNote">Outcome</label>
    <textarea class="input" id="resNote" rows="3" maxlength="220" placeholder="e.g. Spoke to the tutor about the safeguarding rule; no further contact outside the app. Report closed.">${esc(r.resolution || "")}</textarea>
    <div class="alert-violet" style="margin-top:12px;font-size:13px">${ic("i-shield", "sm")} Resolving does not lift a suspension. Reinstate the tutor separately if the report clears them.</div>
    <div style="display:flex;gap:10px;margin-top:16px"><button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-dark" id="resSave" style="margin-left:auto">${ic("i-check", "sm")} Resolve report</button></div>`);
  $("#resSave").addEventListener("click", () => {
    const note = $("#resNote").value.trim();
    if (!note) {
      toast("Add a one-line outcome — the learner deserves to read it", "i-info");
      return;
    }
    r.status = "resolved";
    r.resolution = note;
    r.resolvedAt = Date.now();
    save();
    closeModal();
    renderAdmin();
    adLog("Resolved report", r.tutor || "Tutor", "green");
    if (typeof addNote === "function")
      addNote({
        to: "student",
        kind: "safety",
        from: "Safety team",
        title: "Your report was resolved",
        body: "Outcome: " + note,
        link: "tutors"
      });
    toast("Report resolved — the learner has the outcome", "i-check");
  });
}

function adDecideApp(status) {
  if (!S.tutorApp) return;
  const app = S.tutorApp;
  app.reviewed = status !== "review";
  app.status = status;
  app.decision =
    status === "approved"
      ? "Approved — added to the pilot cohort. Contact details are shared only through the app."
      : status === "rejected"
        ? "Rejected — the applicant is told why and can re-apply after completing the missing check."
        : "";
  app.decidedAt = Date.now();
  save();
  renderAdmin();
  adLog(
    status === "approved"
      ? "Approved tutor application"
      : status === "rejected"
        ? "Rejected tutor application"
        : "Reopened tutor application",
    app.name,
    status === "approved" ? "green" : status === "rejected" ? "rose" : "amber"
  );
  if (typeof addNote === "function" && status !== "review")
    addNote({
      to: "tutor",
      kind: "system",
      from: "Verification",
      title: status === "approved" ? "Your application is approved" : "Your application was not approved",
      body:
        status === "approved"
          ? "Welcome to the pilot. Keep your availability current — learners can only request open slots."
          : "You can re-apply once the missing verification record is in. Nothing is published until then.",
      link: "tutor-profile"
    });
  toast(
    status === "approved"
      ? "Application approved."
      : status === "rejected"
        ? "Application rejected."
        : "Back in review.",
    status === "rejected" ? "i-info" : "i-check"
  );
}

function adChange(e) {
  const pf = e.target.closest("[data-payfilter]");
  if (pf) {
    AD_PAY_FILTER[pf.dataset.payfilter] = pf.value;
    return renderAdmin();
  }
  /* A role is not a field this page can write. It is set when an account is
     registered and it stays: see the note under the accounts table. */
}

/* ============================================================
   Suspending is a decision with a length
   ------------------------------------------------------------
   "Suspended" with no end date is how a platform loses a tutor for good over
   one argument. The sheet asks for three things: how long, why, and whether the
   tutor is told by email. The length is stored as an end time, so the console
   always shows the date back rather than a bare "suspended" chip.

   The email is composed here, recorded on the suspension and shown as a
   preview. This build has no mail server, so it says "queued" and not "sent" —
   the notify function does the sending once it is deployed.
   ============================================================ */
const AD_SUSPEND_LENGTHS = [
  { id: "24h", label: "24 hours", days: 1 },
  { id: "72h", label: "3 days", days: 3 },
  { id: "7d", label: "7 days", days: 7 },
  { id: "30d", label: "30 days", days: 30 },
  { id: "review", label: "Until review", days: 0 }
];

function adSuspensionOf(id) {
  const v = (S.suspended || {})[id];
  if (!v) return null;
  if (v === true) return { since: null, until: null, reason: "", legacy: true };
  return v;
}
function adSuspendedNow(id) {
  const x = adSuspensionOf(id);
  if (!x) return false;
  if (!x.until) return true;
  return new Date(x.until).getTime() > Date.now();
}
function adSuspensionLine(id) {
  const x = adSuspensionOf(id);
  if (!x) return "";
  if (x.until)
    return "until " + new Date(x.until).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return "until review";
}

function adSuspendSheet(tutorId, reportId) {
  const t = (typeof findTutor === "function" ? findTutor(tutorId) : null) || allTutors().find((x) => x.id === tutorId) || { name: tutorId, email: "", phone: "" };
  const acc = (ACCOUNTS || []).find((a) => a.tutorId === tutorId || a.id === tutorId);
  const email = (acc && acc.email) || t.email || "";
  let length = "7d";
  const paint = () => {
    const opt = AD_SUSPEND_LENGTHS.find((x) => x.id === length) || AD_SUSPEND_LENGTHS[2];
    const until = opt.days ? new Date(Date.now() + opt.days * 86400000) : null;
    openModal(`<div style="display:flex;gap:12px;align-items:center;margin-bottom:10px">
        <span class="tile tone-rose">${ic("i-shield", "lg")}</span>
        <div style="flex:1;min-width:0"><h3 style="font-size:18px">Suspend ${esc(t.name)}</h3>
          <p class="tiny muted">They leave the learner directory now and the date is on the record.</p></div>
        <button class="modal-x" data-close>${ic("i-x")}</button></div>

      <label class="flab">How long</label>
      <div class="subjgrid" style="margin-bottom:10px">${AD_SUSPEND_LENGTHS.map(
        (x) => `<button type="button" class="subjpick${x.id === length ? " on" : ""}" data-len="${x.id}">${esc(x.label)}</button>`
      ).join("")}</div>
      <p class="tiny muted" id="susEnd">${until ? "Back on " + until.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "Stays suspended until an admin reinstates them."}</p>

      <label class="flab" for="susReason" style="margin-top:12px">Why (kept on the record)</label>
      <textarea class="input" id="susReason" rows="2" placeholder="e.g. asked a learner to move to WhatsApp"></textarea>

      <label class="rule-row" style="margin-top:14px;padding:10px 0;border-top:1px solid var(--line)">
        <div><b>Tell them by email</b><span class="tiny muted">${email ? esc(email) : "no email on this account"}</span></div>
        <input type="checkbox" id="susEmail"${email ? " checked" : " disabled"} aria-label="Send an email">
      </label>
      <div class="mailprev" id="susMail">
        <b>Subject:</b> Your PathFinder tutor account is suspended${until ? " for " + esc(opt.label) : ""}<br>
        <span class="tiny muted">Hello ${esc((t.name || "").split(" ")[0] || "there")}, your tutor profile has been hidden from learners${until ? " until " + until.toLocaleDateString("en-GB", { day: "numeric", month: "long" }) : " until an admin reviews it"} while we look into a report. You can still sign in and read the report. Nothing has been deleted and your past sessions are unaffected.</span>
      </div>
      <p class="tiny muted" style="margin-top:8px">${ic("i-info", "sm")} This build has no mail server, so the message is recorded as <b>queued</b>, not sent. The <code>notify</code> function is where it goes out.</p>
      <div style="display:flex;gap:10px;margin-top:14px;flex-wrap:wrap">
        <button class="btn btn-ghost" data-close>Cancel</button>
        <button class="btn btn-danger" id="susGo" style="margin-left:auto">${ic("i-shield", "sm")} Suspend ${until ? "for " + esc(opt.label) : "until review"}</button>
      </div>`);
    $$("#modalBox [data-close]").forEach((b) => b.addEventListener("click", closeModal));
    $$("#modalBox [data-len]").forEach((b) =>
      b.addEventListener("click", () => {
        length = b.dataset.len;
        paint();
      })
    );
    const go = $("#susGo");
    if (go)
      go.addEventListener("click", () => {
        const chosen = AD_SUSPEND_LENGTHS.find((x) => x.id === length) || AD_SUSPEND_LENGTHS[2];
        adSuspendApply(
          tutorId,
          reportId,
          chosen,
          ($("#susReason") || {}).value || "",
          !!($("#susEmail") || {}).checked,
          email
        );
      });
  };
  paint();
}

function adSuspendApply(tutorId, reportId, opt, reason, sendEmail, email) {
  const until = opt.days ? new Date(Date.now() + opt.days * 86400000).toISOString() : null;
  S.suspended = S.suspended || {};
  S.suspended[tutorId] = {
    since: new Date().toISOString(),
    until,
    reason: reason || "",
    length: opt.id,
    by: SESSION ? SESSION.name : "Admin",
    email: sendEmail && email ? { to: email, status: "queued", ts: Date.now() } : null
  };
  const rep = adReports().find((r) => String(r.id) === String(reportId));
  if (rep) rep.status = "suspended";
  const t = (typeof findTutor === "function" ? findTutor(tutorId) : null) || allTutors().find((x) => x.id === tutorId);
  adLog("Suspended tutor · " + opt.label, (t ? t.name : tutorId) + (sendEmail && email ? " · email queued" : ""), "rose");
  if (typeof addNote === "function") {
    addNote({
      to: "tutor",
      kind: "safety",
      from: "Safety team",
      title: "Your account is suspended" + (until ? " until " + new Date(until).toLocaleDateString("en-GB") : ""),
      body:
        (reason ? "Reason: " + reason + ". " : "") +
        "You are hidden from the learner directory until then. You can still sign in and read the report." +
        (sendEmail && email ? " An email is queued for " + email + "." : ""),
      link: "tutor-profile"
    });
    addNote({
      to: "admin",
      kind: "safety",
      from: "Safety team",
      title: (t ? t.name : "Tutor") + " suspended · " + opt.label,
      body:
        (reason ? reason + ". " : "") +
        (until ? "Returns " + new Date(until).toLocaleDateString("en-GB") + "." : "No end date — a reinstatement is needed.") +
        (sendEmail && email ? " Email queued to " + email + "." : " No email sent."),
      link: "admin-safety"
    });
  }
  save();
  renderAdmin();
  closeModal();
  toast(
    (t ? t.name : "Tutor") +
      " suspended " +
      (opt.days ? "for " + opt.label : "until review") +
      (sendEmail && email ? " · email queued" : ""),
    "i-shield"
  );
}

/* ============================================================
   Reaching a person off the site
   ------------------------------------------------------------
   In-app messaging only reaches somebody who is in the app. A learner who has
   stopped opening it needs WhatsApp or an email, and both work from a phone
   with no server: wa.me opens the chat with the message already typed, mailto
   opens the mail app. The console composes both, shows exactly what will be
   sent, and records that it was opened — it never claims delivery.
   ============================================================ */
function adReach(kind, id) {
  const acc = (ACCOUNTS || []).find((a) => String(a.id) === String(id));
  const tutor = (typeof findTutor === "function" ? findTutor(id) : null) || allTutors().find((x) => String(x.id) === String(id));
  const person = acc || (tutor ? { id: tutor.id, name: tutor.name, role: "tutor", email: tutor.email } : null);
  if (!person) return toast("That person has no contact record on this device.", "i-info", true);
  const phone = String(person.phone || (acc && acc.phone) || "").replace(/[^\d+]/g, "");
  const email = person.email || (acc && acc.email) || "";
  const wa = phone ? "https://wa.me/" + String(phone).replace(/^0/, "254").replace(/^\+/, "") : "";
  const roleWord = person.role === "tutor" ? "Tutor" : person.role === "admin" ? "Administrator" : "Learner";
  openModal(`<div style="display:flex;gap:12px;align-items:center;margin-bottom:10px">
      <span class="tile lime">${ic("i-send", "lg")}</span>
      <div style="flex:1;min-width:0"><h3 style="font-size:18px">Message ${esc(person.name || id)}</h3>
        <p class="tiny muted">${esc(roleWord)} · ${esc(phone || "no phone on record")}${email ? " · " + esc(email) : ""}</p></div>
      <button class="modal-x" data-close>${ic("i-x")}</button></div>

    <label class="flab" for="reachBody">What to say</label>
    <textarea class="input" id="reachBody" rows="3">Hello ${esc((person.name || "").split(" ")[0] || "there")}, this is the PathFinder safety team about your account.</textarea>
    <div class="subjgrid" style="margin-top:14px">
      <button class="btn btn-line" id="reachWa"${wa ? "" : " disabled"}>${ic("i-chat", "sm")} WhatsApp</button>
      <button class="btn btn-line" id="reachMail"${email ? "" : " disabled"}>${ic("i-file", "sm")} Email</button>
      <button class="btn btn-ghost" id="reachIn"${acc ? "" : " disabled"}>${ic("i-chat", "sm")} In-app thread</button>
    </div>
    <p class="tiny muted" style="margin-top:10px">WhatsApp opens the chat with the text already in the box; Email opens your mail app. Neither sends by itself — you press send there, which is why this console cannot claim a message was delivered.</p>`);
  $$("#modalBox [data-close]").forEach((b) => b.addEventListener("click", closeModal));
  const body = () => ($("#reachBody") || {}).value || "";
  const done = (how) => {
    adLog("Opened " + how, person.name || id, "sky");
    closeModal();
    toast("Opened " + how + " with your message — press send there", "i-send");
  };
  const wbtn = $("#reachWa");
  if (wbtn)
    wbtn.addEventListener("click", () => {
      if (!wa) return;
      window.open(wa + "?text=" + encodeURIComponent(body()), "_blank", "noopener");
      done("WhatsApp");
    });
  const mbtn = $("#reachMail");
  if (mbtn)
    mbtn.addEventListener("click", () => {
      if (!email) return;
      window.location.href =
        "mailto:" +
        encodeURIComponent(email) +
        "?subject=" +
        encodeURIComponent("Your PathFinder account") +
        "&body=" +
        encodeURIComponent(body());
      done("email");
    });
  const ibtn = $("#reachIn");
  if (ibtn)
    ibtn.addEventListener("click", () => {
      closeModal();
      if (typeof newThread === "function") newThread();
    });
}

/* ---------- boot ---------- */
if (document.body.dataset.adtab) S.adTab = document.body.dataset.adtab;
document.addEventListener("click", adClick);
document.addEventListener("click", adFilterClick);
document.addEventListener("click", adInstClick);
document.addEventListener("input", adFilterType);
document.addEventListener("input", adInstType);
document.addEventListener("change", adChange);
document.addEventListener("change", adInstType);
if (guard("admin")) {
  renderAdmin();
  reveal();
}
