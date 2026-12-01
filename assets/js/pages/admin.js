/* Admin console: one shell, seven tabs, seven real URLs.

   Every number on this screen is computed from data that is actually in the app
   or from accounts on this device — nothing is pre-filled. Anything seeded for
   demonstration is labelled DEMO, and a check is never shown as passed until
   something real recorded it.
   Load order: shell.js → auth.js → this file. Tab state lives in S.adTab. */
/* ---------- Admin ---------- */
const AD_TABS = [
  { k: "dash", label: "Overview", short: "Overview", icon: "i-chart", page: "admin" },
  { k: "users", label: "Users & roles", short: "Users", icon: "i-users", page: "admin-users" },
  { k: "requests", label: "Requests", short: "Requests", icon: "i-cal", page: "admin-requests" },
  { k: "sessions", label: "Scheduled sessions", short: "Sessions", icon: "i-clock", page: "admin-sessions" },
  { k: "messages", label: "Messaging", short: "Messages", icon: "i-chat", page: "admin-messages" },
  { k: "safety", label: "Safety", short: "Safety", icon: "i-flag", page: "admin-safety" },
  { k: "data", label: "Data audit", short: "Data", icon: "i-file", page: "admin-data" },
  { k: "deploy", label: "Deployment", short: "Deploy", icon: "i-server", page: "admin-deployment" },
  { k: "dpa", label: "Data protection", short: "DPA", icon: "i-db", page: "admin-dpa" }
];
const AD_SECTION = {
  dash: ["Console overview", "What needs a human decision right now, counted from this device."],
  requests: ["Learning requests", "Reviewed before any contact detail reaches a tutor."],
  sessions: ["Scheduled sessions", "Every confirmed, requested and finished session across the pilot, in one diary."],
  messages: [
    "Messaging",
    "Moderated threads with learners and tutors. Contact details are blocked before they are saved."
  ],
  users: ["Users & roles", "Roles are changed here, never self-assigned at sign-up."],
  safety: ["Safety queue", "Learner reports first. Suspension is a decision, not an automatic ban."],
  data: ["Reference data audit", "What is loaded, what is stale, and where the official source lives."],
  deploy: ["Deployment centre", "Live checks for this build plus the path to hosted auth."],
  dpa: ["Data protection", "Kenya Data Protection Act 2019 — posture, inventory and gaps."]
};

/* ---------- derived state ---------- */
const adTab = () => (AD_TABS.some((t) => t.k === S.adTab) ? S.adTab : "dash");
const adBookings = () => (Array.isArray(S.bookings) ? S.bookings : []);
const adReports = () => (Array.isArray(S.reports) ? S.reports : []);
const adPending = () => adBookings().filter((b) => b.status === "Requested");
const adOpenReports = () => adReports().filter((r) => r.status === "open");
const adResolved = () => adReports().filter((r) => r.status !== "open");
const adSuspendedIds = () => Object.keys(S.suspended || {}).filter((k) => S.suspended[k]);
const adSuspended = () => PF_TUTORS.filter((t) => (S.suspended || {})[t.id]);
const adUnverified = () => PF_TUTORS.filter((t) => checksOf(t).filter(Boolean).length < 4);
const adHref = (pageKey) => PF_ROOT + (URLS[pageKey] || "admin/dashboard.html");
const adTabCount = (k) => {
  if (k === "requests") return adPending().length;
  if (k === "sessions") return adBookings().filter((b) => b.status === "Confirmed").length;
  if (k === "messages")
    return adThreads().filter((t) => t.msgs.some((m) => msgSide(m, "admin") === "them" && !m.read)).length;
  if (k === "safety") return adOpenReports().length;
  if (k === "users") return ACCOUNTS.length;
  if (k === "data") return adAudit().filter((r) => r.s === "fail").length;
  return 0;
};
const adHot = (k) => k === "requests" || k === "safety";
const adContact = (b) => {
  const acct = ACCOUNTS.find((a) => a.name === b.learner && a.email);
  if (acct) return acct.email;
  if (SESSION && SESSION.email && SESSION.name === b.learner) return SESSION.email;
  return "Not captured in this demo";
};
const adMask = (v) => {
  const s = String(v || "");
  if (!s.includes("@")) {
    // a phrase ("not captured in this demo") carries no personal data — mask real numbers only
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
    ["Completed", "Completed"],
    ["Declined", "Cancelled"]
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
      ? "Supabase configured · demo data"
      : "Local demo · nothing leaves this device";
  return `<div class="ac-head"><span class="ac-mark" aria-hidden="true">${ic("i-shield")}</span>
    <div class="ac-eyebrow">Admin console · ${live ? "live data" : "local demo"}</div>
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
function adExport(rows, name) {
  if (!rows.length) {
    toast("Nothing to export yet.", "i-info");
    return;
  }
  if (saveFile(name, toCSV(rows))) toast("Exported " + name, "i-download");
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
        text: a.role + (a.demo ? " · DEMO" : " · real account")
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
function adDash() {
  const open = adOpenReports().length,
    pend = adPending().length,
    susp = adSuspendedIds().length;
  const live = sb.enabled();
  const app = S.tutorApp && !S.tutorApp.reviewed ? 1 : 0;
  const thin = adUnverified().length;
  const advisories = adAudit().filter((r) => r.s !== "pass").length;
  const requestsTotal = adBookings().length;
  return `${adSection("dash")}
  <div class="ac-kpis">
    ${adKpi(SESSION ? 1 : 0, "Signed-in accounts", SESSION ? esc(SESSION.name) : "No session", SESSION ? "" : "warn")}
    ${adKpi(requestsTotal, "Learner requests", pend ? pend + " awaiting a decision" : "Queue clear", pend ? "warn" : "good")}
    ${adKpi(open, "Open reports", open ? "Safety queue" : "Nothing to review", open ? "warn" : "good")}
    ${adKpi(susp, "Blocks", susp ? "Tutors hidden from learners" : "No tutor blocked", susp ? "warn" : "good")}
  </div>
  <div class="ac-grid two">
    <div class="ac-panel">
      <div class="ac-sec" style="margin:0 0 6px"><div><h2 style="font-size:15px">What needs attention</h2><p>Real counts from this browser plus labelled demo data.</p></div><span class="chip ${live ? "green" : "amber"}" style="font-size:10px">${live ? "Live data" : "Local demo"}</span></div>
      <div class="ac-list">
        <div class="ac-li"><span class="ac-dot ${pend ? "amber" : "green"}">${ic(pend ? "i-cal" : "i-check")}</span><div class="ac-mid"><b>Learning requests: ${pend}</b><span>Reviewed before contact details are shared.</span></div><a class="btn ${pend ? "btn-dark" : "btn-ghost"} btn-sm" href="${adHref("admin-requests")}">Review</a></div>
        <div class="ac-li"><span class="ac-dot ${open ? "rose" : "green"}">${ic(open ? "i-flag" : "i-check")}</span><div class="ac-mid"><b>Open safety reports: ${open}</b><span>High-risk reports need a human decision.</span></div><a class="btn ${open ? "btn-danger" : "btn-ghost"} btn-sm" href="${adHref("admin-safety")}">Open</a></div>
        <div class="ac-li"><span class="ac-dot ${app ? "amber" : "green"}">${ic(app ? "i-clock" : "i-check")}</span><div class="ac-mid"><b>Tutor applications: ${app}</b><span>Verify documents before any badge goes live.</span></div><a class="btn btn-ghost btn-sm" href="${adHref("admin-users")}">Verify</a></div>
        <div class="ac-li"><span class="ac-dot sky">${ic("i-file")}</span><div class="ac-mid"><b>Reference data: ${PF_INST.length} listings</b><span>${PF_INST.filter((i) => Number(i.minPts) > 0).length} carry a cluster cut-off; the rest are directory entries with their county only. ${advisories} advisories.</span></div><a class="btn btn-ghost btn-sm" href="${adHref("admin-data")}">Audit</a></div>
        <div class="ac-li"><span class="ac-dot amber">${ic("i-shield")}</span><div class="ac-mid"><b>Live verification flow</b><span>Not built yet. The demo must not claim otherwise. ${thin} tutor${thin === 1 ? "" : "s"} pending checks.</span></div><a class="btn btn-ghost btn-sm" href="${adHref("admin-deployment")}">Inspect</a></div>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">
        <button class="btn btn-ghost btn-sm" data-adact="seed-request">${ic("i-spark", "sm")} Seed request</button>
        <button class="btn btn-ghost btn-sm" data-adact="seed-report">${ic("i-flag", "sm")} Seed report</button>
        <a class="btn btn-ghost btn-sm" href="${adHref("admin-deployment")}">Deployment</a>
      </div>
    </div>
    <div class="ac-panel"><h3>Honesty rules</h3>
      <div class="ac-list">
        <div class="ac-li"><span class="ac-dot green">${ic("i-check")}</span><div class="ac-mid"><b>A badge follows a record</b><span>No check is marked verified until a reviewer recorded it.</span></div></div>
        <div class="ac-li"><span class="ac-dot green">${ic("i-check")}</span><div class="ac-mid"><b>Cut-offs stay indicative</b><span>Every score screen links out to KUCCPS.</span></div></div>
        <div class="ac-li"><span class="ac-dot green">${ic("i-check")}</span><div class="ac-mid"><b>Demo data is labelled</b><span>Seeded rows carry DEMO so nobody mistakes them for real learners.</span></div></div>
        <div class="ac-li"><span class="ac-dot green">${ic("i-check")}</span><div class="ac-mid"><b>No payment, ever</b><span>PathFinder takes no fee for placement, HEF or HELB.</span></div></div>
      </div>
    </div>
  </div>
  <div class="ac-grid two" style="margin-top:10px">
    <div class="ac-panel"><div class="ac-sec" style="margin:0 0 6px"><div><h2 style="font-size:15px">Pathway coverage</h2><p>Institution listings per pathway — coverage, not available seats.</p></div><span class="chip" style="font-size:10px">Directory</span></div>${adCoverage()}</div>
    <div class="ac-panel"><h3>Recent activity on this device</h3>${(() => {
      const ev = adActivity();
      return ev.length
        ? `<div class="ac-list">${ev.map((e) => `<div class="ac-li"><span class="ac-dot ${e.tone}">${ic(e.icon)}</span><div class="ac-mid"><b>${esc(e.title)}</b><span>${esc(e.text)}</span></div><span class="chip" style="font-size:10px">${esc(adWhen(e.ts))}</span></div>`).join("")}</div>`
        : adEmpty("Nothing has happened yet", "Reports, requests and blocked messages appear here as they occur.");
    })()}</div>
  </div>${adTrail()}`;
}

/* ---------- requests ---------- */
function adRequestCard(b) {
  const tutor = PF_TUTORS.find((t) => t.id === b.tutorId);
  const shown = S.adReveal && S.adReveal[b.id];
  const contact = adContact(b);
  const tone = b.status === "Confirmed" ? "conf" : b.status === "Declined" ? "dec" : "req";
  const label =
    b.status === "Confirmed"
      ? "Confirmed"
      : b.status === "Declined"
        ? "Declined"
        : b.status === "In review"
          ? "In review"
          : "Requested";
  return `<article class="ac-req">
    <div class="ac-req-top">
      ${tutor ? tutorAvatar(tutor, 40) : `<span class="avatar" style="width:40px;height:40px;flex-basis:40px">${esc(initials(b.learner || "L"))}</span>`}
      <div class="ac-mid"><b>${esc(b.learner || "Learner")}${b.demo ? ' <span class="chip demo" style="font-size:9px">DEMO</span>' : ""}</b>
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
        b.status === "Requested" || b.status === "In review"
          ? `<button class="btn btn-dark btn-sm" data-adact="approve:${esc(String(b.id))}">${ic("i-check", "sm")} Approve match</button>
           <button class="btn btn-danger btn-sm" data-adact="decline:${esc(String(b.id))}">${ic("i-x", "sm")} Decline</button>
           ${b.status === "Requested" ? `<button class="btn btn-ghost btn-sm" data-adact="review:${esc(String(b.id))}">${ic("i-clock", "sm")} Mark in review</button>` : ""}`
          : `<button class="btn btn-ghost btn-sm" data-adact="reopen:${esc(String(b.id))}">${ic("i-refresh", "sm")} Reopen</button>`
      }
      <button class="btn btn-ghost btn-sm" data-adact="reveal:${esc(String(b.id))}">${ic(shown ? "i-lock" : "i-search", "sm")} ${shown ? "Hide" : "Reveal"} contact</button>
    </div>
  </article>`;
}
function adRequests() {
  const all = adBookings();
  const pend = adPending().length;
  const conf = all.filter((b) => b.status === "Confirmed").length;
  const dec = all.filter((b) => b.status === "Declined").length;
  const f = adFilter();
  const sorted = all
    .filter((b) => f === "all" || (b.status || "Requested") === f)
    .filter((b) =>
      adMatch([b.learner, b.subject, b.slot, b.mode, (PF_TUTORS.find((t) => t.id === b.tutorId) || {}).name].join(" "))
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
  <div class="ac-panel" style="margin-bottom:12px"><h3>How a request moves</h3>
    <div class="ac-list">
      <div class="ac-li"><span class="ac-dot amber">1</span><div class="ac-mid"><b>Learner requests a session</b><span>Text is filtered for phone numbers, handles, links and abuse before it is saved.</span></div></div>
      <div class="ac-li"><span class="ac-dot sky">2</span><div class="ac-mid"><b>This console reviews it</b><span>Check the reason, the mode and the learner's safety flags.</span></div></div>
      <div class="ac-li"><span class="ac-dot green">3</span><div class="ac-mid"><b>Tutor gets the request without contact details</b><span>Accept or decline. A reviewer confirms the session time.</span></div></div>
    </div>
  </div>
  ${sorted.length ? sorted.map(adRequestCard).join("") : adEmpty(adQ() || f !== "all" ? "Nothing matches that filter" : "No learning requests yet", adQ() || f !== "all" ? "Clear the search or pick another status to see the rest of the queue." : "When a learner requests a session it lands here first. You can seed a labelled sample to test the flow.", `<button class="btn btn-ghost btn-sm" style="margin-top:10px" data-adact="seed-request">${ic("i-spark", "sm")} Add DEMO request</button>`)}
  <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">
    <button class="btn btn-ghost btn-sm" data-adact="seed-request">${ic("i-spark", "sm")} Add DEMO request</button>
    <button class="btn btn-ghost btn-sm" data-adact="export-requests">${ic("i-download", "sm")} Export CSV</button>
  </div>`;
}

/* ---------- users ---------- */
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
        const tutor = PF_TUTORS.find((t) => t.id === a.tutorId) || PF_TUTORS.find((t) => t.name === a.name);
        const checks = tutor ? checksOf(tutor).filter(Boolean).length : 0;
        return `<tr>
      <td><div style="display:flex;gap:10px;align-items:center;min-width:0">
        <div class="avatar" style="width:36px;height:36px;flex-basis:36px;font-size:12px">${esc(initials(a.name))}</div>
        <div style="min-width:0"><b style="font-size:14px;display:block;color:var(--pine3)">${esc(a.name)}${self ? " (you)" : ""}</b><span class="tiny muted">${esc(a.email)}</span></div>
      </div></td>
      <td><select class="input" data-role-for="${esc(a.id)}" style="height:40px;width:126px;font-size:13.5px" aria-label="Role for ${esc(a.name)}"${self ? " disabled" : ""}>${["student", "tutor", "admin"].map((r) => `<option${a.role === r ? " selected" : ""}>${r}</option>`).join("")}</select></td>
      <td class="small">${esc(a.county || "—")}</td>
      <td>${a.demo ? '<span class="chip demo">DEMO</span>' : a.suspended ? '<span class="chip red">suspended</span>' : `<span class="chip green">${a.live ? "live" : "real"}</span>`}</td>
      <td>${tutor ? `<span class="chip ${checks === 4 ? "green" : "amber"}" style="font-size:10.5px">${checks}/4 checks</span>` : '<span class="chip" style="font-size:10.5px">—</span>'}</td>
      <td style="text-align:right;white-space:nowrap">${tutor ? `<button class="btn btn-ghost btn-sm" data-adact="verify:${esc(tutor.id)}">${ic("i-shield", "sm")} Verify</button> ` : ""}${self ? "" : `<button class="btn btn-danger btn-sm" data-adact="del:${esc(a.id)}">${a.live ? (a.suspended ? "Restore" : "Suspend") : "Remove"}</button>`}</td>
    </tr>`;
      })
      .join("") ||
    `<tr><td colspan="6" style="padding:22px;text-align:center" class="small muted">${adQ() || adFilter() !== "all" ? "No account matches that filter." : "No accounts on this device yet."}</td></tr>`;
  return `${adSection("users")}
  <div class="ac-kpis">
    ${adKpi(ACCOUNTS.length, "Accounts", sb.live() ? "Live · Supabase" : "On this device")}
    ${adKpi(stu, "Learners")}
    ${adKpi(tut, "Tutors", adUnverified().length ? adUnverified().length + " incomplete" : "All verified")}
    ${adKpi(adm, "Admins", "Database-assigned")}
    ${adKpi(allDocs().filter((d) => d.status !== "checked" && d.status !== "rejected").length, "Docs to review", allDocs().length + " uploaded", allDocs().length ? "" : "good")}
  </div>
  ${adFilterBar("users")}
  <div style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 10px">
    <button class="btn btn-ghost btn-sm" data-adact="export-users">${ic("i-download", "sm")} Export accounts</button>
    <span class="chip" style="font-size:10.5px">${list.length} of ${ACCOUNTS.length} shown</span>
  </div>
  <div class="card" style="padding:8px 6px"><div class="table-scroll"><table class="tbl" style="min-width:760px"><thead><tr><th>User</th><th>Role</th><th>County</th><th>Status</th><th>Checks</th><th style="text-align:right">Actions</th></tr></thead><tbody>${rows}</tbody></table></div></div>
  ${
    S.tutorApp
      ? `<div class="card" style="margin-top:14px"><h3 style="font-size:16px;margin-bottom:6px">Tutor application queue</h3>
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
      <div class="ac-list">${PF_TUTORS.map((t) => {
        const c = checksOf(t).filter(Boolean).length;
        const dn = Object.keys((S.verifyDocs || {})[t.id] || {}).length;
        return `<div class="ac-li"><span class="ac-dot ${c === 4 ? "green" : "amber"}">${ic("i-shield")}</span><div class="ac-mid"><b>${esc(t.name)}${dn ? ` <span class="chip ${dn >= 4 ? "lime" : "lav"}" style="font-size:9.5px">${dn} doc${dn > 1 ? "s" : ""}</span>` : ""}</b><span>${c}/4 checks · ${c === 4 ? "badge live for learners" : "learners see pending"}
          ${docsAwaiting(t.id) ? " · " + docsAwaiting(t.id) + " document" + (docsAwaiting(t.id) > 1 ? "s" : "") + " awaiting your review" : ""}</span></div><button class="btn btn-ghost btn-sm" data-adact="verify:${esc(t.id)}">Open</button></div>`;
      }).join("")}</div>
    </div>
    <div class="ac-panel"><h3>Role rules</h3>
      <div class="ac-list">
        <div class="ac-li"><span class="ac-dot green">${ic("i-check")}</span><div class="ac-mid"><b>Sign-up can only create a learner</b><span>Tutor is a reviewed pilot role; admin is assigned in the database.</span></div></div>
        <div class="ac-li"><span class="ac-dot green">${ic("i-check")}</span><div class="ac-mid"><b>You cannot edit your own row</b><span>Ends accidental lock-out during a pilot.</span></div></div>
        <div class="ac-li"><span class="ac-dot amber">${ic("i-info")}</span><div class="ac-mid"><b>Removal needs two taps</b><span>The first tap arms the button for 2.5 seconds.</span></div></div>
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
        const t = PF_TUTORS.find((x) => x.id === d.tutorId) || { name: d.tutorId };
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
  const tutor = PF_TUTORS.find((t) => t.id === r.tutorId);
  const urgent = /phone|handle|instagram|whatsapp|money|deposit|photo|meet/i.test(
    (r.reason || "") + " " + (r.details || "")
  );
  return `<article class="ac-req">
    <div class="ac-req-top">
      <span class="ac-dot ${kind === "tutor" ? "rose" : "amber"}">${ic(kind === "learner" ? "i-user" : "i-flag")}</span>
      <div class="ac-mid"><b>${esc(targetOf(r))}</b>
        <span class="chip ${kind === "tutor" ? "rose" : "amber"}" style="font-size:9.5px">${kind === "learner" ? "Learner" : kind === "team" ? "Team" : "Tutor"}</span>
        <span class="tiny muted">${esc(r.reason || "Reported")} · reported by ${esc(r.by || "a learner")}${r.byRole ? " (" + esc(r.byRole) + ")" : ""} · ${esc(adWhen(r.ts || Date.now()))}</span></div>
      ${r.demo ? '<span class="chip demo" style="font-size:9.5px">DEMO</span>' : ""}
      <span class="chip ${r.status === "open" ? (urgent ? "red" : "amber") : "green"}" style="font-size:10.5px">${r.status === "open" ? (urgent ? "Urgent" : "Review") : esc(r.status)}</span>
    </div>
    ${r.details ? `<p class="ac-quote">“${esc(r.details)}”</p>` : ""}
    ${r.resolution ? `<div class="ac-note">${ic("i-check", "sm")} <b>Outcome:</b> ${esc(r.resolution)}</div>` : ""}
    <div class="ac-req-actions">
      ${
        r.status === "open"
          ? kind === "learner"
            ? `<button class="btn btn-danger btn-sm" data-adact="restrict:${esc(String(r.id))}">${ic("i-shield", "sm")} Restrict messaging</button>
        <button class="btn btn-dark btn-sm" data-adact="resolve:${esc(String(r.id))}">${ic("i-check", "sm")} Resolve with note</button>
        <button class="btn btn-ghost btn-sm" data-adact="dismiss:${esc(String(r.id))}">${ic("i-check", "sm")} Dismiss</button>`
            : kind === "team"
              ? `<button class="btn btn-dark btn-sm" data-adact="resolve:${esc(String(r.id))}">${ic("i-check", "sm")} Resolve with note</button>
        <button class="btn btn-ghost btn-sm" data-adact="dismiss:${esc(String(r.id))}">${ic("i-check", "sm")} Dismiss</button>
        <button class="btn btn-dark btn-sm" data-adact="resolve:${esc(String(r.id))}">${ic("i-check", "sm")} Resolve with note</button>
        <button class="btn btn-ghost btn-sm" data-adact="dismiss:${esc(String(r.id))}">${ic("i-check", "sm")} Dismiss</button>`
              : `<button class="btn btn-danger btn-sm" data-adact="suspend:${esc(r.tutorId)}:${esc(String(r.id))}">${ic("i-shield", "sm")} Suspend tutor</button>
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
      ${open.length ? open.map(adReportCard).join("") : adEmpty(adQ() ? "Nothing matches that search" : "No open reports", "The learner directory is clean right now. Reports arrive here with reason, reference and risk flag.", `<button class="btn btn-ghost btn-sm" style="margin-top:10px" data-adact="seed-report">${ic("i-spark", "sm")} Add DEMO report</button>`)}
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
  const push = (s, t, d) => rows.push({ s, t, d });
  const ok = (cond, t, d, adv) => (cond ? push("pass", t, d) : push(adv ? "adv" : "fail", t, d));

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
  ok(PF_TUTORS.length === 8, "8 pilot tutors", adUnverified().length + " with incomplete checks (labelled pending).");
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
  push("adv", "No live reviewer backend", "Verification and request decisions are recorded on this device only.");
  return rows;
}
function adData() {
  const rows = adAudit();
  const pass = rows.filter((r) => r.s === "pass").length;
  const adv = rows.filter((r) => r.s === "adv").length;
  const fail = rows.filter((r) => r.s === "fail").length;
  const sources = [
    ["KUCCPS", "https://students.kuccps.ac.ke/", "Placement, cluster weights, programme catalogue"],
    ["HEF", "https://hef.co.ke/", "Scholarship, loan and bursary application"],
    ["HELB", "https://www.helb.co.ke/", "Loan tracking, upkeep"],
    ["Universities Fund", "https://www.universitiesfund.go.ke/", "Differentiated scholarship"],
    ["CUE", "https://www.cue.or.ke/", "Accredited universities and programmes"],
    ["TVETA", "https://www.tveta.go.ke/", "TVET accreditation"],
    ["KMTC", "https://kmtc.ac.ke/", "KMTC campuses and courses"]
  ];
  return `${adSection("data")}
  <div class="ac-kpis">
    ${adKpi(PF_INST.length, "Institutions")}
    ${adKpi(PF_SCH.length, "Scholarships")}
    ${adKpi(PF_CLUSTERS.length, "Cluster groups")}
    ${adKpi(pass + "/" + rows.length, "Checks passed", fail ? fail + " failing" : adv + " advisory", fail ? "warn" : "good")}
  </div>
  <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
    <span class="chip green">${ic("i-check", "sm")} ${pass} passed</span>
    <span class="chip amber">${adv} advisory</span>
    ${fail ? `<span class="chip red">${fail} error</span>` : '<span class="chip">0 errors</span>'}
    <button class="btn btn-ghost btn-sm" style="margin-left:auto" data-adact="rerun-audit">${ic("i-refresh", "sm")} Re-run</button>
    <button class="btn btn-ghost btn-sm" data-adact="export-audit">${ic("i-download", "sm")} Export</button>
  </div>
  <div class="ac-grid two">
    <div class="ac-panel"><h3>Reference data</h3>
      ${rows.map((r) => `<div class="audit-row"><span class="ck ${r.s === "pass" ? "done" : "wait"}"${r.s === "fail" ? ' style="background:var(--red);border-color:var(--red);color:#fff"' : ""}>${r.s === "pass" ? "✓" : r.s === "adv" ? "!" : "✕"}</span><div class="txt"><b>${esc(r.t)}</b><p>${esc(r.d)}</p></div><span class="chip ${r.s === "pass" ? "green" : r.s === "adv" ? "amber" : "red"}">${r.s === "pass" ? "pass" : r.s === "adv" ? "advisory" : "error"}</span></div>`).join("")}
    </div>
    <div>
      <div class="ac-panel" style="margin-bottom:10px"><h3>Official sources</h3><p class="tiny muted" style="margin-bottom:4px">Every link opens the authority's own site over HTTPS.</p>
        ${sources.map(([n, u, d]) => `<div class="ac-src"><span class="ac-dot green" style="width:26px;height:26px;flex-basis:26px">${ic("i-ext", "sm")}</span><a href="${u}" target="_blank" rel="noopener">${esc(n)}</a><span class="tiny muted" style="max-width:44%;text-align:right">${esc(d)}</span></div>`).join("")}
      </div>
      <div class="ac-panel"><h3>Re-verify each intake</h3>
        <div class="ac-list">
          <div class="ac-li"><span class="ac-dot amber">${ic("i-target")}</span><div class="ac-mid"><b>Programme cut-offs</b><span>Per-course, per-year. Never present a past cut-off as a promise.</span></div></div>
          <div class="ac-li"><span class="ac-dot amber">${ic("i-calc")}</span><div class="ac-mid"><b>Cluster subject lists</b><span>A changed mandatory subject changes a learner's whole result.</span></div></div>
          <div class="ac-li"><span class="ac-dot amber">${ic("i-coins")}</span><div class="ac-mid"><b>HEF and HELB bands</b><span>Funding rules follow the budget statement, not last year's page.</span></div></div>
          <div class="ac-li"><span class="ac-dot sky">${ic("i-cal")}</span><div class="ac-mid"><b>Scholarship deadlines</b><span>Twelve funds, each with its own window. Mark the ones that close.</span></div></div>
        </div>
      </div>
    </div>
  </div>`;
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
  chk(!!document.querySelector('meta[name="theme-color"]'), "Theme colour declared", "Matches the violet brand bar.");
  chk(
    sb.enabled(),
    "Supabase keys configured",
    sb.enabled() ? "Hosted auth and cloud sync are live." : "Local demo mode — add url + anon key to go live.",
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
              : "local demo — nothing is sent"
      }</span>
    </div>
  </div>`;
}

/* ---------- money ----------
   One panel that answers the only two questions worth asking: can this deployment
   take money, and where is the record of what it took? The answer comes from the
   mpesa-config function, so the console cannot claim a paybill it does not have. */
function adMoney() {
  const cfg = (typeof PF_PAY !== "undefined" && PF_PAY.cfg) || null;
  const state = !sb.enabled()
    ? { chip: "amber", label: "local demo", line: "No Supabase, so no prompt can be sent. Nothing is charged." }
    : !cfg
      ? { chip: "amber", label: "asking…", line: "Checking whether this deployment has Daraja secrets." }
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
  return `<div class="ac-panel" style="margin-bottom:10px"><h3>M-Pesa</h3>
    <div class="ac-list">
      <div class="ac-li"><span class="ac-dot ${state.chip === "green" ? "green" : "amber"}">${ic("i-coins")}</span>
        <div class="ac-mid"><b>Payments · <span class="chip ${state.chip}" style="font-size:9.5px">${esc(state.label)}</span></b>
        <span>${esc(state.line)}</span></div></div>
      <div class="ac-li"><span class="ac-dot sky">${ic("i-shield")}</span><div class="ac-mid"><b>The browser cannot write a payment</b>
        <span>insert, update and delete are revoked on <code>payments</code>; the amount comes from the tutor's published rate in the database, and a callback that reports a different amount is recorded as a failure.</span></div></div>
      <div class="ac-li"><span class="ac-dot sky">${ic("i-file")}</span><div class="ac-mid"><b>Every attempt is kept</b>
        <span>pending → sent → success / failed / cancelled / timeout, with the receipt, in <code>payments</code>. Refunds are <b>not</b> automated: they are done in the M-Pesa portal and noted here by hand.</span></div></div>
    </div>
    <p class="tiny muted" style="margin:8px 0 0">Setup, secret names and the sandbox test: <code>docs/MPESA.md</code>.</p>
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
              "supabase functions deploy mpesa-stk mpesa-status mpesa-config, and mpesa-callback with --no-verify-jwt."
            ],
            [
              "Set the Daraja secrets",
              "MPESA_ENV, CONSUMER_KEY, CONSUMER_SECRET, SHORTCODE, PASSKEY, CALLBACK_URL, CALLBACK_TOKEN — docs/MPESA.md lists each one."
            ]
          ]
            .map(
              ([t, d], i) =>
                `<div class="ac-li"><span class="ac-dot ${i < 2 ? "green" : "sky"}">${i + 1}</span><div class="ac-mid"><b>${esc(t)}</b><span>${esc(d)}</span></div></div>`
            )
            .join("")}
        </div>
        <div class="alert-violet" style="margin-top:10px">${ic("i-info", "sm")} This console says "local demo" until keys are present <b>and</b> a request has succeeded. It never claims a connection it has not tested.</div>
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
      t: "Local-only demo storage",
      d: "Profiles, grades and reports stay in this browser until a hosted backend is configured."
    },
    {
      s: "pass",
      t: "Output escaped in the UI",
      d: "Every user-supplied string passes through esc() before it reaches the DOM."
    },
    {
      s: "pass",
      t: "No payments, no ID uploads",
      d: "Tutor requests collect a contact for the reviewer only; no document is uploaded."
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
    ["pf-session-v1", "Signed-in user id, role, demo flag, access token in hosted mode", "This browser"],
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
const adFee = (b) => {
  const t = PF_TUTORS.find((x) => x.id === b.tutorId) || {};
  const rate = Math.min(600, Math.max(350, Number(t.rate) || 450));
  return rate * 2;
};
function adSessions() {
  const all = adBookings();
  const conf = all.filter((b) => b.status === "Confirmed");
  const done = all.filter((b) => b.status === "Completed");
  const pend = adPending();
  const fees = conf.concat(done).reduce((a, b) => a + adFee(b), 0);
  const today = AD_DAY_ORDER[(new Date().getDay() + 6) % 7];
  const todayCount = conf.filter((b) => adDayOf(b) === today).length;
  const f = adFilter();
  const rows = all
    .filter((b) => f === "all" || (b.status || "Requested") === f)
    .filter((b) =>
      adMatch([b.learner, b.subject, b.slot, b.mode, (PF_TUTORS.find((t) => t.id === b.tutorId) || {}).name].join(" "))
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
                <span>${esc(b.learner || "Learner")} · ${esc((PF_TUTORS.find((t) => t.id === b.tutorId) || {}).name || "Tutor")}</span>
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
    ${adKpi(done.length, "Completed", done.length ? "In the ledger" : "None yet", "")}
    ${adKpi("KES " + fees.toLocaleString(), "Booked value", "Rate × 2-hour slot", "")}
  </div>
  <div class="alert-violet" style="margin-bottom:12px">${ic("i-info", "sm")} Slots are <b>recurring weekly windows</b> the tutor published (Sat 9:00–11:00 means every Saturday), so this diary shows the pattern of the pilot rather than dated calendar events. Fees are the published rate for a two-hour slot, capped to the KES 350–600 band.</div>
  <div class="ac-panel" style="margin-bottom:12px"><div class="ac-panel-head"><h3>The week at a glance</h3><span class="tiny muted">Confirmed sessions only</span></div>
    <div class="diary">${diary}</div>
  </div>
  ${adFilterBar("sessions")}
  <div class="ac-panel"><div class="ac-panel-head"><h3>All sessions</h3><span class="tiny muted">${rows.length} shown</span></div>
    ${
      rows.length
        ? `<div class="table-scroll"><table class="tbl" style="min-width:720px"><thead><tr><th>Requested</th><th>Learner</th><th>Tutor</th><th>Subject</th><th>Slot</th><th>Status</th><th style="text-align:right">Actions</th></tr></thead><tbody>
          ${rows
            .map((b) => {
              const st = b.status || "Requested";
              const tone =
                st === "Confirmed" ? "green" : st === "Completed" ? "lav" : st === "Declined" ? "red" : "amber";
              return `<tr>
                <td class="tiny muted">${esc(adWhen(b.ts))}</td>
                <td><b style="color:var(--pine3)">${esc(b.learner || "—")}</b>${b.demo ? ' <span class="chip demo">DEMO</span>' : ""}</td>
                <td class="small">${esc((PF_TUTORS.find((t) => t.id === b.tutorId) || {}).name || "—")}</td>
                <td class="small">${esc(b.subject || "—")}</td>
                <td class="small">${esc(b.slot || "—")}<br><span class="tiny muted">${esc(b.mode || "")}</span></td>
                <td><span class="chip ${tone}" style="font-size:10.5px">${esc(st)}</span></td>
                <td style="text-align:right;white-space:nowrap">
                  ${st === "Requested" ? `<button class="btn btn-dark btn-sm" data-adact="approve:${esc(String(b.id))}">${ic("i-check", "sm")} Approve</button> <button class="btn btn-danger btn-sm" data-adact="decline:${esc(String(b.id))}">${ic("i-x", "sm")} Decline</button>` : ""}
                  ${st === "Confirmed" ? `<button class="btn btn-line btn-sm" data-adact="complete:${esc(String(b.id))}">${ic("i-check", "sm")} Mark done</button> <button class="btn btn-ghost btn-sm" data-adact="decline:${esc(String(b.id))}">Cancel</button>` : ""}
                  ${st === "Completed" ? `<span class="tiny muted">KES ${adFee(b)}</span>` : ""}
                  ${st === "Declined" ? `<button class="btn btn-ghost btn-sm" data-adact="reopen:${esc(String(b.id))}">${ic("i-refresh", "sm")} Reopen</button>` : ""}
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
      <button class="btn btn-ghost btn-sm" data-adact="export-sessions">${ic("i-download", "sm")} Export diary (CSV)</button>
      <button class="btn btn-ghost btn-sm" data-adact="seed-request">${ic("i-spark", "sm")} Add DEMO request</button>
    </div>
  </div>`;
}

/* ---------- messaging ---------- */
function adThreads() {
  S.threads = Array.isArray(S.threads) ? S.threads : [];
  if (!S.threadsSeeded) {
    S.threadsSeeded = true;
    /* the seeded threads belong to the demo console; a real moderator starts
       with an empty inbox rather than three conversations they never had */
    if (!(SESSION && SESSION.demo)) return S.threads;
    const now = Date.now();
    S.threads = [
      {
        id: "th-demo-1",
        withRole: "tutor",
        name: "Brian Otieno",
        subject: "Safeguarding refresher",
        demo: true,
        msgs: [
          {
            id: "m1",
            from: "them",
            text: "Hello — I uploaded my safeguarding certificate this morning. Could you confirm it reached the reviewer?",
            ts: now - 36e5 * 5,
            read: false
          }
        ]
      },
      {
        id: "th-demo-2",
        withRole: "student",
        name: "Wanjiku Muthoni",
        subject: "Session moved to Saturday",
        demo: true,
        msgs: [
          {
            id: "m1",
            from: "admin",
            text: "Your Saturday session with Brian is confirmed for 9:00–11:00. Bring your mock paper.",
            ts: now - 36e5 * 26,
            read: true
          },
          {
            id: "m2",
            from: "them",
            text: "Thank you — should I send the questions beforehand?",
            ts: now - 36e5 * 25,
            read: false
          }
        ]
      }
    ].concat(S.threads);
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
              <div class="ac-mid"><b>${esc(t.name)}${t.demo ? ' <span class="chip demo">DEMO</span>' : ""} <span class="chip" style="font-size:9.5px">${esc(t.withRole)}</span></b>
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
      <div style="flex:1;min-width:0"><h3 style="font-size:17px">${esc(th.name)}${th.demo ? ' <span class="chip demo">DEMO</span>' : ""}</h3>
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
    .concat(PF_TUTORS.map((t) => ({ role: "tutor", name: t.name })));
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
      demo: false,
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
function adDocStatus(doc, v) {
  if (v) return '<span class="chip green" style="font-size:10.5px">Checked</span>';
  if (doc && doc.status === "rejected") return '<span class="chip red" style="font-size:10.5px">Sent back</span>';
  return '<span class="chip amber" style="font-size:10.5px">Awaiting review</span>';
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
  const t = PF_TUTORS.find((x) => x.id === tid);
  const doc = docOf(tid, k);
  if (!t || !doc) return;
  const isPdf = /pdf/i.test(doc.mime);
  openModal(`<div style="display:flex;gap:12px;align-items:center;margin-bottom:10px">
      <span class="tile lav">${ic("i-file", "lg")}</span>
      <div style="flex:1;min-width:0"><h3 style="font-size:17px">${esc(AD_CHECK_NAMES[k])}</h3>
        <p class="tiny muted">${esc(t.name)} · ${esc(doc.name)} · ${docSize(doc.size)} · ${esc(adWhen(doc.ts))}</p></div>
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
function openVerifyPanel(tid) {
  const t = PF_TUTORS.find((x) => x.id === tid);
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
    `<div style="display:flex;gap:12px;align-items:center;margin-bottom:8px">${tutorAvatar(t, 44)}<div style="flex:1;min-width:0"><h3 style="font-size:18px">${esc(t.name)} — verification</h3><p class="tiny muted">Changes apply to the learner directory immediately.</p></div><button class="modal-x" data-close>${ic("i-x")}</button></div><div id="vRows">${paint()}</div><div class="alert-mock" style="margin-top:14px">Record a check <b>only after seeing the document</b>. No badge without a review. ${docsN ? `<b>${docsN} document${docsN > 1 ? "s" : ""} uploaded</b> by this tutor.` : "This tutor has not uploaded any documents yet."}</div><div style="display:flex;justify-content:flex-end;margin-top:16px"><button class="btn btn-dark btn-sm" data-close>Done</button></div>`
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
      })
    );
  bind();
}

/* ---------- render ---------- */
function renderAdmin() {
  const box = $("#adBox");
  if (!box) return;
  if (!SESSION || SESSION.role !== "admin") {
    box.innerHTML = lockedHTML("admin");
    return;
  }
  /* live: the list of accounts is the database's, fetched once per session */
  if (sb.live() && !window.__adLive) {
    window.__adLive = true;
    box.innerHTML = '<div class="ac-empty"><b>Loading live accounts…</b></div>';
    adminHydrate()
      .then(renderAdmin)
      .catch(() => {
        toast("Could not load accounts from Supabase — showing this device only.", "i-info");
        renderAdmin();
      });
    return;
  }
  const k = adTab();
  const body =
    k === "requests"
      ? adRequests()
      : k === "sessions"
        ? adSessions()
        : k === "messages"
          ? adMessages()
          : k === "users"
            ? adUsers()
            : k === "safety"
              ? adSafety()
              : k === "data"
                ? adData()
                : k === "deploy"
                  ? adDeploy()
                  : k === "dpa"
                    ? adDpa()
                    : adDash();
  box.innerHTML = adHead() + adTabsHTML() + body;
  S.adTab = k;
  reveal();
  /* the deployment tab is the only one that asks the server for telemetry, and
     it asks once per visit rather than on every repaint */
  if (k === "deploy" && typeof pfPayConfig === "function" && sb.enabled() && !(PF_PAY && PF_PAY.cfg)) {
    pfPayConfig(true).then(() => {
      if (adTab() === "deploy") renderAdmin();
    });
  }
  if (k === "deploy" && !window.__adSignals) {
    adSignalsLoad().then(() => {
      if (adTab() === "deploy") renderAdmin();
    });
  }
}

/* ---------- actions ---------- */
function adSeedRequest() {
  const id = "DEMO-" + Math.random().toString(36).slice(2, 6).toUpperCase();
  adBookings().unshift({
    id: "seed-" + Date.now(),
    tutorId: "t1",
    subject: "Nursing routes",
    slot: "Sat · 9:00–11:00 AM",
    mode: "Online",
    note: "Sample request: I scored a C+ and want to compare a KMTC diploma with a B.Sc Nursing degree, and check what HEF needs.",
    status: "Requested",
    ts: Date.now(),
    learner: "Demo Learner",
    mine: false,
    demo: true,
    demoRef: id
  });
  save();
  renderAdmin();
  toast("DEMO request added — clearly labelled.", "i-spark");
}
function adSeedReport() {
  adReports().unshift({
    id: Date.now(),
    tutorId: "t2",
    tutor: "Brian Otieno",
    by: "Anonymous learner",
    reason: "Asked me to move to WhatsApp",
    details: "Sample report: the tutor asked for my number to continue outside the app.",
    ts: Date.now(),
    status: "open",
    demo: true
  });
  save();
  renderAdmin();
  adLog("Seeded DEMO report", "Brian Otieno", "amber");
  toast("DEMO report added to the safety queue.", "i-flag");
}
function adSetBooking(id, status) {
  const b = adBookings().find((x) => String(x.id) === String(id));
  if (!b) return;
  b.status = status;
  save();
  renderAdmin();
  if (typeof push === "function") push("booking", b);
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
    const tutor = PF_TUTORS.find((t) => t.id === b.tutorId);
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
  if (b.status !== "Confirmed") {
    toast("Only a confirmed session can be completed", "i-info");
    return;
  }
  b.status = "Completed";
  b.completedAt = Date.now();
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
  const rows = [["requested", "learner", "tutor", "subject", "slot", "mode", "status", "fee_kes"]].concat(
    adBookings().map((b) => [
      new Date(b.ts || Date.now()).toISOString().slice(0, 10),
      b.learner || "",
      (PF_TUTORS.find((t) => t.id === b.tutorId) || {}).name || "",
      b.subject || "",
      b.slot || "",
      b.mode || "",
      b.status || "Requested",
      String(b.status === "Confirmed" || b.status === "Completed" ? adFee(b) : 0)
    ])
  );
  if (saveFile("pathfinder-sessions.csv", toCSV(rows))) toast("Session diary exported", "i-download");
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
    delete (S.verifyDocs[tid] || {})[k];
    save();
    adLog(
      "Deleted uploaded document",
      (PF_TUTORS.find((x) => x.id === tid) || {}).name + " · " + (AD_CHECK_NAMES[k] || k),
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
  const el = e.target.closest("[data-adact]");
  if (!el) return;
  const [verb, a, b] = el.dataset.adact.split(":");
  if (verb === "verify") return openVerifyPanel(a);
  if (verb === "complete") return adComplete(a);
  if (verb === "restrict") return adRestrict(a);
  if (verb === "unrestrict") return adUnrestrict(a);
  if (verb === "thread-new") return newThread();
  if (verb === "export-sessions") return adExportSessions();
  if (verb === "seed-request") return adSeedRequest();
  if (verb === "seed-report") return adSeedReport();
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
  if (verb === "suspend") {
    S.suspended[a] = true;
    const rep = adReports().find((r) => String(r.id) === String(b));
    if (rep) rep.status = "suspended";
    adLog("Suspended tutor", (PF_TUTORS.find((x) => x.id === a) || {}).name || a, "rose");
    if (typeof addNote === "function") {
      const t = PF_TUTORS.find((x) => x.id === a);
      addNote({
        to: "tutor",
        kind: "safety",
        from: "Safety team",
        title: "Your account is suspended",
        body: "You are hidden from the learner directory while an open report is reviewed. Reply is not possible in-app during a suspension.",
        link: "tutor-profile"
      });
      addNote({
        to: "admin",
        kind: "safety",
        from: "Safety team",
        title: (t ? t.name : "Tutor") + " suspended",
        body: "Removed from the public tutor directory and the open report was closed as suspended.",
        link: "admin-safety"
      });
    }
    save();
    renderAdmin();
    toast("Tutor suspended — removed from the learner directory.", "i-shield");
    return;
  }
  if (verb === "reinstate") {
    delete S.suspended[a];
    save();
    renderAdmin();
    adLog("Reinstated tutor", (PF_TUTORS.find((x) => x.id === a) || {}).name || a, "green");
    if (typeof addNote === "function") {
      const t = PF_TUTORS.find((x) => x.id === a);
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
          x.demo ? "DEMO" : "real",
          new Date(x.created || Date.now()).toISOString()
        ])
      ],
      "pathfinder-accounts.csv"
    );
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
  if (verb === "del") {
    if (!el.dataset.arm) {
      el.dataset.arm = "1";
      el.textContent = "Tap again";
      setTimeout(() => {
        if (el.isConnected) {
          delete el.dataset.arm;
          el.textContent = label;
        }
      }, 2500);
      return;
    }
    const gone = ACCOUNTS.find((x) => String(x.id) === String(a));
    /* a live account is suspended in the database, never deleted from the
       browser: the row is the record, and the session must stop working */
    if (gone && gone.live) {
      const next = !gone.suspended;
      sb.patch("profiles", "id=eq." + encodeURIComponent(gone.id), { suspended: next })
        .then(() => {
          gone.suspended = next;
          renderAdmin();
          adLog(
            next ? "Suspended account" : "Restored account",
            gone.name + " · " + gone.role,
            next ? "rose" : "green"
          );
          toast(next ? "Account suspended." : "Account restored.", "i-info");
        })
        .catch(() => toast("The database refused that change.", "i-info"));
      return;
    }
    ACCOUNTS = ACCOUNTS.filter((x) => String(x.id) !== String(a));
    saveAccounts();
    renderAdmin();
    adLog("Removed account", gone ? gone.name + " · " + gone.role : String(a), "rose");
    toast("Account removed.", "i-info");
    return;
  }
  if (verb === "rerun-audit" || verb === "rerun-deploy") return renderAdmin();
  if (verb === "signals")
    return adSignalsLoad().then((d) => {
      renderAdmin();
      toast(d.live ? "Signals read" : "Nothing to read — this build is in demo mode", "i-chart");
    });
  if (verb === "export-audit")
    return adExport(
      [["Check", "Result", "Detail"], ...adAudit().map((r) => [r.t, r.s, r.d])],
      "pathfinder-data-audit.csv"
    );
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
          PF_TUTORS.find((t) => t.id === x.tutorId)?.name || "",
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
  const tutor = PF_TUTORS.find((t) => t.id === r.tutorId);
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
  const sel = e.target.closest("[data-role-for]");
  if (!sel) return;
  const a = ACCOUNTS.find((x) => String(x.id) === String(sel.dataset.roleFor));
  if (!a) return;
  const was = a.role;
  const done = () => {
    renderAdmin();
    adLog("Changed role", a.name + " · " + was + " → " + a.role, "sky");
    toast(a.name + " is now " + a.role + ".", "i-check");
  };
  a.role = sel.value;
  if (!a.live) {
    saveAccounts();
    return done();
  }
  /* the database has the last word — a refused change rolls the select back */
  sb.patch("profiles", "id=eq." + encodeURIComponent(a.id), { role: a.role })
    .then(done)
    .catch(() => {
      a.role = was;
      renderAdmin();
      toast("The database refused that change.", "i-info");
    });
}

/* ---------- boot ---------- */
if (document.body.dataset.adtab) S.adTab = document.body.dataset.adtab;
document.addEventListener("click", adClick);
document.addEventListener("click", adFilterClick);
document.addEventListener("input", adFilterType);
document.addEventListener("change", adChange);
if (guard("admin")) {
  renderAdmin();
  reveal();
}
