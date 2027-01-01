/* ============================================================
   App shell — one place for navigation, guards, icons and the
   shared chrome (sidebar, topbar, bottom nav, drawer).
   Every page includes this after core.js and before its own script.
   ============================================================ */

const PF_ROOT = (document.body && document.body.dataset.root) || "";
const PF_PAGE = (document.body && document.body.dataset.page) || "home";

/* Throw away everything this device has cached and every worker it is running.
   Resolves true when the device is clean. Safe to call twice. */
function pfResetFlag() {
  try {
    return sessionStorage.getItem("pf-reset-done");
  } catch (e) {
    return null;
  }
}

function pfHardReset() {
  const jobs = [];
  if ("serviceWorker" in navigator) {
    jobs.push(
      navigator.serviceWorker
        .getRegistrations()
        .then((rs) => Promise.all(rs.map((r) => r.unregister().catch(() => false))))
        .catch(() => null)
    );
  }
  if (window.caches && caches.keys) {
    jobs.push(
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k).catch(() => false))))
        .catch(() => null)
    );
  }
  return Promise.all(jobs).then(
    () => true,
    () => false
  );
}

const URLS = {
  home: "index.html",
  signin: "signin.html",
  signup: "signup.html",
  "tutor-signup": "tutor/signup.html",
  forgot: "forgot.html",
  reset: "reset.html",
  privacy: "legal/privacy.html",
  terms: "legal/terms.html",
  dashboard: "student/dashboard.html",
  onboarding: "student/onboarding.html",
  welcome: "student/welcome.html",
  "tutor-welcome": "tutor/welcome.html",
  quiz: "student/quiz.html",
  cluster: "student/cluster.html",
  tracker: "student/tracker.html",
  institutions: "student/institutions.html",
  funding: "student/funding.html",
  tutors: "student/tutors.html",
  messages: "student/messages.html",
  sessions: "student/sessions.html",
  checkout: "student/checkout.html",
  lesson: "lesson/index.html",
  profile: "student/profile.html",
  tspace: "tutor/dashboard.html",
  "tutor-students": "tutor/students.html",
  "tutor-messages": "tutor/messages.html",
  "tutor-sessions": "tutor/sessions.html",
  "tutor-schedule": "tutor/schedule.html",
  "tutor-profile": "tutor/profile.html",
  "tutor-details": "tutor/details.html",
  admin: "admin/dashboard.html",
  "admin-requests": "admin/requests.html",
  "admin-sessions": "admin/sessions.html",
  "admin-payments": "admin/payments.html",
  "admin-messages": "admin/messages.html",
  "admin-users": "admin/users.html",
  "admin-safety": "admin/safety.html",
  "admin-data": "admin/data.html",
  "admin-institutions": "admin/institutions.html",
  "admin-deployment": "admin/deployment.html",
  "admin-dpa": "admin/dpa.html"
};

/* Admin pages share data-page="admin"; this maps each one to its console tab. */
const AD_PAGE_TAB = {
  admin: "dash",
  "admin-requests": "requests",
  "admin-sessions": "sessions",
  "admin-payments": "payments",
  "admin-messages": "messages",
  "admin-users": "users",
  "admin-safety": "safety",
  "admin-data": "data",
  "admin-institutions": "inst",
  "admin-deployment": "deploy",
  "admin-dpa": "dpa"
};

const CRUMB = {
  home: "Home",
  signin: "Sign in",
  signup: "Create account",
  "tutor-signup": "Teach on PathFinder",
  forgot: "Password help",
  reset: "New password",
  privacy: "Privacy",
  terms: "Terms",
  dashboard: "Overview",
  onboarding: "Your grades",
  welcome: "Safety check",
  "tutor-welcome": "Safety check",
  quiz: "Career check",
  cluster: "Cluster points",
  tracker: "My progress",
  institutions: "Institutions",
  funding: "Funding & HELB",
  tutors: "Find a tutor",
  messages: "Messages",
  sessions: "Sessions & calls",
  checkout: "Checkout",
  "tutor-messages": "Messages",
  profile: "My profile",
  tspace: "Overview",
  "tutor-students": "My students",
  "tutor-sessions": "Sessions & calls",
  "tutor-schedule": "Availability",
  "tutor-profile": "Verification",
  "tutor-details": "My details",
  admin: "Admin console",
  "admin-requests": "Learning requests",
  "admin-payments": "Payments",
  "admin-users": "User control",
  "admin-safety": "Safety & reports",
  "admin-data": "App health & data sources",
  "admin-institutions": "Institution directory",
  "admin-deployment": "Deployment centre",
  "admin-dpa": "Data protection"
};

/* Key nav labels only — page content stays English. Honest, small, and
   documented in the README rather than pretending to be a full translation. */
const I18N = {
  en: {
    dashboard: "Overview",
    quiz: "Career check",
    institutions: "Institutions",
    funding: "Funding & HELB",
    tracker: "My progress",
    cluster: "Cluster points",
    tutors: "Find a tutor",
    profile: "My profile",
    plan: "Your plan",
    academics: "Academics",
    support: "Support",
    workspaces: "Workspaces",
    teaching: "Teaching",
    earnings: "Earnings",
    trust: "Trust",
    oversight: "Oversight",
    data: "Data",
    requests: "Requests",
    students: "My students",
    availability: "Availability",
    verification: "Verification",
    users: "User control",
    safety: "Safety & reports",
    adminconsole: "Admin console",
    operations: "Operations",
    publicsurface: "Public surface",
    platformoverview: "Platform overview",
    learningrequests: "Learning requests",
    safetyreports: "Safety reports",
    directory: "Institution directory",
    homepage2: "Public homepage",
    accountws: "Account & workspace",
    safetycentre: "Safety centre",
    audit: "App health & data",
    deploy: "Deployment centre",
    dpa: "Data protection",
    homepage: "Public homepage",
    signout: "Sign out",
    guest: "Guest mode",
    synced: "Cloud sync on",
    local: "Local demo mode"
  },
  sw: {
    dashboard: "Muhtasari",
    quiz: "Jaribio la taaluma",
    institutions: "Taasisi",
    funding: "Ufadhili & HELB",
    tracker: "Maendeleo yangu",
    cluster: "Alama za nguzo",
    tutors: "Tafuta mwalimu",
    profile: "Wasifu wangu",
    plan: "Mpango wako",
    academics: "Masomo",
    support: "Msaada",
    workspaces: "Nafasi za kazi",
    teaching: "Kufundisha",
    earnings: "Mapato",
    trust: "Uaminifu",
    oversight: "Usimamizi",
    data: "Data",
    requests: "Maombi",
    students: "Wanafunzi wangu",
    availability: "Upatikanaji",
    verification: "Uthibitisho",
    users: "Watumiaji",
    safety: "Usalama & ripoti",
    adminconsole: "Dashibodi ya msimamizi",
    operations: "Shughuli",
    publicsurface: "Sehemu ya umma",
    platformoverview: "Muhtasari wa jukwaa",
    learningrequests: "Maombi ya kujifunza",
    safetyreports: "Ripoti za usalama",
    directory: "Orodha ya taasisi",
    homepage2: "Ukurasa wa umma",
    accountws: "Akaunti na kazi",
    safetycentre: "Kituo cha usalama",
    audit: "Ukaguzi wa data",
    deploy: "Kituo cha uenezaji",
    dpa: "Ulinzi wa data",
    homepage: "Ukurasa wa mwanzo",
    signout: "Toka",
    guest: "Hali ya mgeni",
    synced: "Usawazishaji wingu",
    local: "Hali ya onyesho"
  }
};
const lang = () => (S && S.lang) || "en";
const t = (k) => (I18N[lang()] && I18N[lang()][k]) || I18N.en[k] || k;

function urlFor(view, params) {
  /* "sessions" means mine, whoever is asking */
  if (view === "sessions" && typeof SESSION !== "undefined" && SESSION && SESSION.role === "tutor") view = "tutor-sessions";
  let u = PF_ROOT + (URLS[view] || "index.html");
  if (params) {
    const q = new URLSearchParams(params).toString();
    if (q) u += "?" + q;
  }
  return u;
}
function go(view, params) {
  if (view === "tutors" && S && S._tutorSubject && !params) params = { subject: S._tutorSubject };
  location.href = urlFor(view, params);
}

/* ---------- One request path ----------
   The quick modal on the tutor list and the checkout page both end here, so a
   request written on one screen is the same request on the other: same fields,
   same notes on both sides, same sync call. */
function pfRequestSession(o) {
  if (!SESSION || !o || !o.tutorId) return null;
  const t = typeof findTutor === "function" ? findTutor(o.tutorId) : (PF_TUTORS || []).find((x) => x.id === o.tutorId);
  if (!t) return null;
  const subject = o.subject || t.subjects[0];
  const slot = o.slot || (t.slots[0] ? `${t.slots[0].d} ${t.slots[0].t}` : "Slot TBC");
  const mode = o.mode || (t.mode === "online" ? "Online" : t.mode === "inperson" ? "In-person" : "Online (default)");
  const learner = SESSION.name;
  const note = (o.note || "").trim();
  const b = {
    id: Date.now(),
    tutorId: t.id,
    subject,
    slot,
    mode,
    note,
    status: "Requested",
    /* the tutor can change this when accepting; 60 is what a request assumes */
    minutes: 60,
    /* the price on the card at this moment is the price of this session */
    rateKes: Number(t.rate) || undefined,
    ts: Date.now(),
    learner,
    mine: true
  };
  const greet = `Hi ${t.name.split(" ")[0]}! ${subject} session on ${slot}. ${note ? "Note: " + note : ""}`.trim();
  const isLive = typeof sb !== "undefined" && sb.live && sb.live() && !(SESSION && SESSION.demo);
  if (isLive) {
    Object.defineProperty(b, "localPending", { value: true, writable: true, configurable: true });
    Object.defineProperty(b, "_pendingMsgs", { value: [greet], writable: true, configurable: true });
  }
  S.bookings.unshift(b);
  S.msgs[b.id] = [
    {
      from: "me",
      text: greet,
      ts: Date.now()
    }
  ];
  if (typeof push === "function") push("booking", b);
  if (typeof pfEvent === "function") pfEvent("request_sent", { mode: b.mode || "Online" });
  if (typeof addNote === "function") {
    addNote({
      to: "student",
      kind: "request",
      from: "Tutor · " + t.name,
      title: "Request sent to " + t.name.split(" ")[0],
      body: `${subject} · ${slot}. You will see the decision here first — contact details stay hidden until it is approved.`,
      link: o.noteLink || "sessions"
    });
    addNote({
      to: "tutor",
      kind: "request",
      from: "Learner · " + learner,
      title: "New session request",
      body: `${subject} · ${slot}. Approve or decline it in your workspace.`,
      link: "tspace"
    });
  }
  save();
  return b;
}

/* ---------- Icons ---------- */
function injectIcons() {
  if (!window.PF_ICONS || document.getElementById("pf-icons")) return;
  const wrap = document.createElement("div");
  wrap.innerHTML = PF_ICONS;
  const svg = wrap.firstElementChild;
  if (svg) {
    svg.id = "pf-icons";
    svg.setAttribute("aria-hidden", "true");
    document.body.insertBefore(svg, document.body.firstChild);
  }
}

/* ---------- Guards ---------- */
function guard(role) {
  if (SESSION && SESSION.role === role) return true;
  if (typeof lockedHTML !== "function") return false;
  /* Put the panel inside the page's own content host so the shell, the console
     tabs and the page head survive — signing in from here can then re-render in
     place instead of reloading the whole document. */
  const own =
    role === "admin" ? document.getElementById("adBox") : role === "tutor" ? document.getElementById("tsBox") : null;
  const host = own || document.getElementById("viewBody");
  if (host) host.innerHTML = lockedHTML(role);
  return false;
}

/* ---------- Sidebar / topbar / bottom nav ---------- */
function navLink(view, icon, label, badge, on, params) {
  const tab = params && params.tab ? ` data-tab="${esc(params.tab)}"` : "";
  /* aria-label and data-tip carry the name when the rail hides the label:
     aria-label for a screen reader, data-tip for the small floating label */
  return `<a href="${urlFor(view, params)}" data-nav="${view}"${tab} class="${on ? "on" : ""}" aria-label="${esc(label)}${badge ? " · " + esc(badge) : ""}" data-tip="${esc(label)}">${ic(icon)}<span class="lbl">${esc(label)}</span>${badge ? `<span class="snav-badge">${badge}</span>` : ""}</a>`;
}

function renderShell() {
  const sideRole = document.getElementById("sideRole");
  if (!sideRole) return; // public page: no app chrome
  /* setup is a focused card flow: no sidebar, no nav, no notification bell.
     The CSS hides the containers; this stops the work happening at all. */
  if (PF_PAGE === "welcome" || PF_PAGE === "tutor-welcome") return;
  const role = SESSION ? SESSION.role : "student";
  const first = SESSION ? SESSION.name.split(" ")[0] : "Guest";
  const demo =
    SESSION && SESSION.demo ? ' <span class="chip demo" style="font-size:9px;padding:1px 6px">DEMO</span>' : "";

  /* "TSC tutor" is a badge, not a job title: it appears only once a reviewer has
     recorded the TSC check on their record */
  const tscOn = (() => {
    const rec =
      (typeof PF_LIVE_SELF_TUTOR !== "undefined" && PF_LIVE_SELF_TUTOR) ||
      (SESSION && SESSION.tutorId && typeof findTutor === "function" ? findTutor(SESSION.tutorId) : null);
    return !!(rec && rec.checks && rec.checks.tsc);
  })();
  sideRole.innerHTML =
    role === "tutor"
      ? `${ic("i-users")}<span><b style="font-size:12.5px">${esc(first)}</b> · ${tscOn ? "TSC tutor" : "Tutor"}${demo}</span>`
      : role === "admin"
        ? `${ic("i-shield")}<span><b style="font-size:12.5px">${esc(first)}</b> · Administrator${demo}</span>`
        : `${ic("i-cap")}<span><b style="font-size:12.5px">${esc(first)}</b> · ${esc(S.profile.stage || "KCSE Candidate")}${demo}</span>`;
  /* renderShell runs again after every sign-in and every state change */
  sideRole.querySelectorAll(".side-sync").forEach((n) => n.remove());
  sideRole.insertAdjacentHTML(
    "beforeend",
    `<span class="side-sync" title="${sb.enabled() ? "Supabase connected" : "Local demo — nothing leaves this device"}"><i class="${sb.live() ? "on" : ""}"></i></span>`
  );

  const openReports = S.reports.filter((r) => r.status === "open").length;
  let nav = "";
  if (role === "tutor") {
    /* a real tutor's record is the row in tutor_profiles, not a sample */
    const t2 =
      (typeof PF_LIVE_SELF_TUTOR !== "undefined" && PF_LIVE_SELF_TUTOR) ||
      (typeof findTutor === "function" ? findTutor(SESSION.tutorId) : null) ||
      PF_TUTORS.find((x) => x.id === SESSION.tutorId) ||
      null;
    const pending = t2 ? S.bookings.filter((b) => b.tutorId === t2.id && pfIs(b, "Requested")).length : 0;
    const logged = t2 ? S.bookings.filter((b) => b.tutorId === t2.id && pfIs(b, "Confirmed")).length : 0;
    const vc = t2 ? checksOf(t2).filter(Boolean).length : 0;
    /* "Overview" and "Requests" are two views of one page, so they are rows in
       the workspace tab strip, not two sidebar entries that look identical. */
    const inWork = ["tspace", "tutor-students", "tutor-schedule", "tutor-sessions"].includes(PF_PAGE);
    nav = `<h5>${t("teaching")}</h5>
      ${navLink("tspace", "i-home", "Workspace", pending || "", inWork && PF_PAGE === "tspace")}
      ${navLink("tutor-students", "i-users", t("students"), "", PF_PAGE === "tutor-students")}
      ${navLink("tutor-schedule", "i-clock", t("availability"), "", PF_PAGE === "tutor-schedule")}
      ${navLink("tutor-sessions", "i-cal", "Sessions & calls", logged || "", PF_PAGE === "tutor-sessions")}
      ${navLink("tutor-messages", "i-chat", "Messages", myUnreadCount() || "", PF_PAGE === "tutor-messages")}
      <h5>${t("trust")}</h5>
      ${navLink("tutor-details", "i-user", "My details", "", PF_PAGE === "tutor-details")}
      ${navLink("tutor-profile", "i-shield", t("verification"), vc + "/4", PF_PAGE === "tutor-profile")}`;
  } else if (role === "admin") {
    const pendingReqs = S.bookings.filter((b) => pfIs(b, "Requested")).length;
    const confirmedCount = S.bookings.filter((b) => pfIs(b, ["Confirmed", "Running"])).length;
    const unreadMsgs = (S.threads || []).reduce(
      (a, th) => a + (th.msgs || []).filter((m) => msgSide(m, "admin") === "them" && !m.read).length,
      0
    );
    /* Every admin page shares data-page="admin"; the tab lives in data-adtab. */
    const adt = (document.body && document.body.dataset.adtab) || "";
    const onTab = (k, pageKey) => (adt ? adt === k : PF_PAGE === pageKey);
    nav = `<h5>${t("adminconsole")}</h5>
      ${navLink("admin", "i-chart", t("platformoverview"), "", onTab("dash", "admin"))}
      ${navLink("admin-users", "i-users", t("users"), ACCOUNTS.length, onTab("users", "admin-users"))}
      ${navLink("admin-requests", "i-cal", t("learningrequests"), pendingReqs || "", onTab("requests", "admin-requests"))}
      ${navLink("admin-sessions", "i-clock", "Scheduled sessions", confirmedCount || "", onTab("sessions", "admin-sessions"))}
      ${navLink("admin-messages", "i-chat", "Messaging", unreadMsgs || "", onTab("messages", "admin-messages"))}
      ${navLink("admin-payments", "i-coins", "Payments", "", onTab("payments", "admin-payments"))}
      ${navLink("admin-safety", "i-flag", t("safetyreports"), openReports || "", onTab("safety", "admin-safety"))}
      <h5>${t("operations")}</h5>
      ${navLink("admin-data", "i-file", t("audit"), "", onTab("data", "admin-data"))}
      ${navLink(
        "admin-institutions",
        "i-grid",
        "Institutions",
        (typeof pfInstRows === "function" ? pfInstRows().length : "") + "",
        onTab("inst", "admin-institutions")
      )}
      ${navLink("admin-deployment", "i-server", t("deploy"), "", onTab("deploy", "admin-deployment"))}
      ${navLink("admin-dpa", "i-db", t("dpa"), "", onTab("dpa", "admin-dpa"))}
      <h5>${t("publicsurface")}</h5>
      ${navLink("institutions", "i-grid", t("directory"), "", PF_PAGE === "institutions")}`;
  } else {
    nav = `<h5>${t("plan")}</h5>
      ${navLink("dashboard", "i-home", t("dashboard"), "", PF_PAGE === "dashboard")}
      ${navLink("quiz", "i-spark", "Career check", "6q", PF_PAGE === "quiz")}
      ${navLink("institutions", "i-grid", t("institutions"), PF_INST.length, PF_PAGE === "institutions")}
      ${navLink("funding", "i-coins", t("funding"), "", PF_PAGE === "funding")}
      <h5>${t("academics")}</h5>
      ${navLink("onboarding", "i-file", "Grades & subjects", "", PF_PAGE === "onboarding")}
      ${navLink("tracker", "i-target", t("tracker"), String(S.assessments.length), PF_PAGE === "tracker")}
      ${navLink("cluster", "i-cog", t("cluster"), "", PF_PAGE === "cluster")}
      <h5>${t("support")}</h5>
      ${navLink("tutors", "i-users", t("tutors"), String(activeTutors().length), PF_PAGE === "tutors")}
      ${navLink("sessions", "i-cal", "Sessions & calls", myConfirmedCount() || "", PF_PAGE === "sessions")}
      ${navLink("messages", "i-chat", "Messages", myUnreadCount() || "", PF_PAGE === "messages")}`;
  }
  /* No "public homepage" and no second profile row: the brand at the top of the
     column and the picture in the top bar already do both jobs, and every row
     saved is a row that fits on a small screen. */
  document.getElementById("snav").innerHTML = nav;
  const so = document.getElementById("sideSignOut");
  if (so)
    so.addEventListener("click", (e) => {
      e.preventDefault();
      signOut();
    });

  const foot = document.getElementById("sideFoot");
  const footBtn = (act, iconName, label) =>
    `<button type="button" class="foot-link" data-${act} title="${esc(label)}">${ic(iconName, "sm")}<span>${esc(label)}</span></button>`;
  /* One compact row. The cloud/local status used to sit here as a block and
     pushed the last nav item off a small screen — it now lives beside the
     workspace name above, where it costs no vertical space. */
  if (foot)
    foot.innerHTML = SESSION
      ? `<div class="foot-row">${footBtn("safety-centre", "i-shield", t("safetycentre"))}${footBtn("signout", "i-logout", t("signout"))}</div>`
      : `<div class="foot-row"><a href="${urlFor("signin")}" data-nav="signin">${ic("i-lock", "sm")} Sign in</a><a href="${urlFor("signup")}" data-nav="signup">${ic("i-user", "sm")} Create account</a></div>`;

  /* Three pieces, not a bare text node and a span: a phone hides the actor word
     and the slash and keeps the page title, which is the half that says where
     you are. It used to be `Student <span>/ Overview</span>` and the one phone
     rule hid the span — leaving "Student" on its own. */
  const crumb = document.getElementById("crumb");
  if (crumb && PF_PAGE === "tspace")
    crumb.innerHTML = `<span class="px-crumb"><span class="px-crumb-1">Tutor workspace${
      SESSION && SESSION.demo ? '<span class="px-chip is-amber">Sample data</span>' : ""
    }</span><span class="px-crumb-2">Everything you do here saves automatically${
      SESSION && SESSION.demo ? " on this device" : ""
    }</span></span>`;
  else if (crumb)
    crumb.innerHTML = `<span class="cr-role">${esc(SESSION ? (SESSION.role === "admin" ? "Administrator" : SESSION.role === "tutor" ? "Tutor" : "Student") : "Student")}</span><span class="cr-sep" aria-hidden="true">/</span><span class="cr-page">${esc(CRUMB[PF_PAGE] || "")}</span>`;

  const chip = document.getElementById("userChip");
  if (chip) {
    const nm = SESSION ? SESSION.name : S.profile.name || "Guest";
    chip.innerHTML = `<span style="width:38px;height:38px;border-radius:50%;overflow:hidden;display:grid">${genAvatar(nm, 38)}</span><span class="ut"><b>${esc(nm.split(" ")[0])}</b><small>${esc(SESSION ? (role === "admin" ? "Administrator" : role === "tutor" ? "Tutor" : S.profile.stage || roleLabel()) : "Guest · not saved")}</small></span>`;
    if (PF_PAGE === "tspace") {
      /* the workspace bar: the way out to the public site, then the person */
      const photo = S.profile && S.profile.avatar && S.profile.avatar.kind === "upload" ? S.profile.avatar.data : "";
      chip.innerHTML = `<span class="px-face">${photo ? `<img src="${esc(photo)}" alt="">` : esc((nm[0] || "?").toUpperCase())}</span><svg class="ic px-chev" aria-hidden="true"><use href="#i-chev"/></svg>`;
      if (!document.getElementById("pubSite")) {
        const site = document.createElement("a");
        site.id = "pubSite";
        site.className = "px-top-btn is-site";
        site.href = PF_ROOT + "index.html";
        site.innerHTML = ic("i-home") + " Public site";
        const lang2 = document.getElementById("langBtn");
        if (lang2 && lang2.parentNode) lang2.parentNode.insertBefore(site, lang2);
      }
    }
    chip.setAttribute("aria-haspopup", "dialog");
    chip.setAttribute("aria-expanded", "false");
    chip.onclick = () => (SESSION && typeof pfOpenProfileCard === "function" ? pfOpenProfileCard() : go("signin"));
  }

  /* On or off by a class, not an inline style: the stylesheet decides when a
     narrow phone can afford a field, and an inline `display` used to win over
     its own rule and leave a 29 px input in the bar. */
  const search = document.getElementById("topSearch");
  if (search) search.classList.toggle("is-on", PF_PAGE === "dashboard" || PF_PAGE === "institutions");

  /* ---------- the phone's bottom bar, one per job ----------
     It used to be the learner's five for everybody, so a tutor's phone offered
     Schools, Funding and a list of tutors to hire — a shopfront, not their
     workbench. Each role now gets the five things it actually opens, and the
     bar and the sidebar agree: same words, same order, same destinations. */
  const bn = document.getElementById("bottomNav");
  if (bn) {
    const adTabNow = (document.body && document.body.dataset.adtab) || "";
    const t2 =
      role === "tutor"
        ? (typeof PF_LIVE_SELF_TUTOR !== "undefined" && PF_LIVE_SELF_TUTOR) ||
          (SESSION && SESSION.tutorId && typeof findTutor === "function" ? findTutor(SESSION.tutorId) : null)
        : null;
    const tutorPending = t2 ? S.bookings.filter((b) => b.tutorId === t2.id && pfIs(b, "Requested")).length : 0;
    const bnItems =
      role === "admin"
        ? [
            ["i-chart", "Console", "admin"],
            ["i-users", "Users", "admin-users"],
            ["i-cal", "Requests", "admin-requests", { badge: S.bookings.filter((b) => pfIs(b, "Requested")).length }],
            ["i-coins", "Payments", "admin-payments"],
            ["i-flag", "Safety", "admin-safety"]
          ]
        : role === "tutor"
          ? [
              ["i-home", "Workspace", "tspace"],
              ["i-cal", "Requests", "tspace", { tab: "requests", badge: tutorPending }],
              ["i-users", "Students", "tutor-students"],
              ["i-video", "Sessions", "tutor-sessions"],
              ["i-chat", "Messages", "tutor-messages", { badge: myUnreadCount() }]
            ]
          : [
              ["i-home", "Home", "dashboard"],
              ["i-spark", "My path", "quiz"],
              ["i-grid", "Schools", "institutions"],
              ["i-coins", "Funding", "funding"],
              ["i-users", "Tutors", "tutors"]
            ];
    bn.innerHTML = bnItems
      .map(([icon, label, view, extra]) => {
        const params = extra && extra.tab ? { tab: extra.tab } : null;
        const on =
          role === "admin"
            ? adTabNow
              ? adTabNow === AD_PAGE_TAB[view]
              : PF_PAGE === view
            : PF_PAGE === view && !(params && params.tab);
        return navLink(view, icon, label, (extra && extra.badge) || "", on, params);
      })
      .join("");
  }

  const langBtn = document.getElementById("langBtn");
  if (langBtn) langBtn.textContent = lang() === "en" ? "EN" : "SW";
  mountThemeBtn();
}

/* ---------- Safety centre (available on every page, from the profile card) ---------- */
function safetySheet() {
  if (typeof openModal !== "function") return;
  const mine = S.reports || [];
  const rule = (icon, tone, title, text) =>
    `<div class="ac-li"><span class="ac-dot ${tone}">${ic(icon)}</span><div class="ac-mid"><b>${esc(title)}</b><span>${esc(text)}</span></div></div>`;
  openModal(`<div style="display:flex;gap:12px;align-items:center;margin-bottom:10px">
      <span class="ac-dot green" style="width:42px;height:42px;flex-basis:42px;border-radius:12px">${ic("i-shield")}</span>
      <div style="flex:1;min-width:0"><h3 style="font-size:18px">Safety centre</h3><p class="tiny muted">Designed for a learner on a shared phone.</p></div>
      <button class="modal-x" data-close aria-label="Close">${ic("i-x")}</button></div>
    ${typeof safetySignatureHTML === "function" ? `<div style="margin-bottom:10px">${safetySignatureHTML()}</div>` : ""}
    <div class="alert-mock" style="margin-bottom:10px">${ic("i-shield", "sm")} <b>First rule:</b> no phone numbers, social handles or links in tutor requests. If someone asks you to move to WhatsApp before review, report and block them.</div>
    <div class="ac-list">
      ${rule("i-chat", "", "Contact details blocked", "Phones, emails, @handles, WhatsApp, Telegram and links are rejected in request text.")}
      ${rule("i-flag", "rose", "Abusive language blocked", "Swearing, harassment and explicit terms are rejected before saving.")}
      ${rule("i-coins", "amber", "No money before review", "Never send a deposit, M-Pesa or registration fee to a tutor.")}
      ${rule("i-user", "", "Tell a guardian yourself", "Under-18 learners must tell a guardian about the session — PathFinder does not contact one.")}
      ${rule("i-pin", "sky", "Online or public only", "First sessions are online or in a public venue — never a private home, never alone.")}
      ${rule("i-lock", "green", "Reviewer sees requests first", "The reviewer holds contact details, and blocked tutors cannot be booked.")}
    </div>
    <h4 style="font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin:14px 0 4px">Reports you have filed</h4>
    ${
      mine.length
        ? mine
            .map(
              (r) =>
                `<div class="ac-li"><span class="ac-dot rose">${ic("i-flag")}</span><div class="ac-mid"><b>${esc(r.tutor || "Tutor")} · ${esc(r.reason || "reported")}</b><span>Ref ${esc(String(r.id).slice(-5))} · ${esc(r.status || "open")}</span></div></div>`
            )
            .join("")
        : `<div class="ac-empty" style="padding:14px">${ic("i-shield")}<b>No reports yet</b><p>If a tutor makes you uncomfortable, use Report on their profile. You can stay anonymous.</p></div>`
    }
    <div class="alert-violet" style="margin-top:12px">${ic("i-info", "sm")} <b>In an emergency</b> contact your guardian, school or local police. This demo does not connect to emergency services; reports stay on this device.</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
      <a class="btn btn-line btn-sm" href="${urlFor("tutors")}">${ic("i-users", "sm")} Find a tutor</a>
      <a class="btn btn-ghost btn-sm" href="${PF_ROOT}legal/privacy.html">${ic("i-scale", "sm")} Privacy notice</a>
      ${SESSION && SESSION.role === "admin" ? `<a class="btn btn-ghost btn-sm" href="${urlFor("admin-safety")}">${ic("i-flag", "sm")} Open the safety queue</a>` : ""}
      <button class="btn btn-dark btn-sm" style="margin-left:auto" data-close>Close</button>
    </div>`);
}
function exportMyData() {
  const data = {
    account: SESSION,
    profile: S.profile,
    grades: S.grades,
    targets: S.targets,
    assessments: S.assessments,
    result: S.result,
    shortlist: S.shortlist,
    bookings: S.bookings,
    reports: S.reports,
    exported: new Date().toISOString()
  };
  saveFile("pathfinder-my-data.json", JSON.stringify(data, null, 2), "application/json");
  toast("Your data was exported as JSON.", "i-download");
}

function refreshShell() {
  renderShell();
  if (typeof renderBell === "function") renderBell();
}
function roleLabel() {
  return SESSION
    ? SESSION.role === "admin"
      ? "Administrator"
      : SESSION.role === "tutor"
        ? "Tutor"
        : "Student"
    : "Student";
}

/* ---------- Sidebar open / closed ---------- */
/* The choice is remembered across pages and reloads (pf-ui-v1). On desktop the
   sidebar becomes a narrow icon rail; on a phone it slides away entirely. */
function sideIsClosed() {
  return document.documentElement.getAttribute("data-side") === "closed";
}
function setSide(closed) {
  pfSetSideState(closed ? "closed" : "open");
  document.getElementById("sidebar") && document.getElementById("sidebar").classList.toggle("collapsed", !!closed);
  const btn = document.getElementById("hambBtn");
  if (btn) {
    btn.setAttribute("aria-expanded", String(!closed));
    btn.setAttribute("aria-label", closed ? "Open the menu" : "Close the menu");
    btn.setAttribute("aria-controls", "sidebar");
  }
  if (closed && window.matchMedia("(max-width:1024px)").matches) closeDrawer();
}
function toggleSide() {
  setSide(!sideIsClosed());
}

/* ---------- Drawer ---------- */
function openDrawer() {
  document.getElementById("sidebar").classList.add("open");
  document.getElementById("sideOverlay").classList.add("show");
  document.body.classList.add("sidebar-open");
}
function closeDrawer() {
  const s = document.getElementById("sidebar"),
    o = document.getElementById("sideOverlay");
  if (s) s.classList.remove("open");
  if (o) o.classList.remove("show");
  document.body.classList.remove("sidebar-open");
}

/* ---------- Light / dark ----------
   One button, in the top bar of the app and in the header of the public pages.
   The behaviour lives in assets/js/theme.js, which runs before the first paint;
   this only finds a home for the button. */
function mountThemeBtn() {
  if (!window.pfTheme) return;
  const topbar = document.querySelector(".topbar");
  if (topbar && !topbar.querySelector("[data-theme-btn]")) {
    const anchor = topbar.querySelector("#langBtn");
    const holder = document.createElement("span");
    holder.className = "theme-slot";
    holder.innerHTML = window.pfTheme.button();
    if (anchor && anchor.parentNode === topbar) topbar.insertBefore(holder, anchor);
    else topbar.appendChild(holder);
  }
  const pub = document.getElementById("pubRight");
  if (pub && !pub.querySelector("[data-theme-btn]")) {
    const holder = document.createElement("span");
    holder.className = "theme-slot";
    holder.innerHTML = window.pfTheme.button();
    pub.insertBefore(holder, pub.firstChild);
  }
  window.pfTheme.paint();
}

/* ---------- Public-nav session chip ---------- */
function renderPubRight() {
  const el = document.getElementById("pubRight");
  if (!el) return;
  /* Signed out, the public nav still needs one obvious door: a visitor who wants
     their dashboard should not have to find it in a footer. */
  el.innerHTML = SESSION
    ? `<button class="pnav-user" id="pubUser"><span style="text-align:right"><b>${esc(SESSION.name.split(" ")[0])}</b><small>${esc(roleLabel())}</small></span><span style="width:38px;height:38px;border-radius:50%;overflow:hidden;display:grid">${genAvatar(SESSION.name, 38)}</span></button>`
    : `<a class="btn btn-dark btn-sm pnav-signin" id="pubSignin" href="${urlFor("signin")}" data-nav="signin">${ic("i-lock", "sm")} Sign in</a>`;
  /* signed-in visitors get the same bell on the public pages */
  if (SESSION && typeof renderBell === "function") renderBell(el);
  mountThemeBtn();
  const b = document.getElementById("pubUser");
  if (b) {
    b.setAttribute("aria-haspopup", "dialog");
    b.setAttribute("aria-expanded", "false");
    b.setAttribute("aria-controls", "profPop");
    /* the same card as inside the app, so the public pages do not grow a second
       version of "your account" */
    b.addEventListener("click", () => {
      if (typeof pfOpenProfileCard === "function") pfOpenProfileCard();
      else go(SESSION.role === "tutor" ? "tspace" : SESSION.role === "admin" ? "admin" : "dashboard");
    });
  }
}

/* ---------- Wiring ---------- */
document.addEventListener("click", (e) => {
  const nav = e.target.closest("[data-nav]");
  if (nav) {
    e.preventDefault();
    if (nav.dataset.short) {
      location.href = urlFor("institutions", { filter: "shortlist" });
      return;
    }
    if (nav.dataset.preset) {
      location.href = urlFor("signup", { role: nav.dataset.preset });
      return;
    }
    go(nav.dataset.nav, nav.dataset.tab ? { tab: nav.dataset.tab } : undefined);
    return;
  }
  const sc = e.target.closest("[data-scroll]");
  if (sc) {
    e.preventDefault();
    const el = document.getElementById(sc.dataset.scroll);
    if (el) el.scrollIntoView({ behavior: "smooth" });
    return;
  }
  if (e.target.closest("[data-account]")) {
    pfOpenProfileCard();
    return;
  }
  if (e.target.closest("[data-safety-centre]")) {
    safetySheet();
    return;
  }
  if (e.target.closest("[data-account-export]")) {
    exportMyData();
    return;
  }
  if (e.target.closest("[data-account-avatar]")) {
    if (typeof openAvatarPicker === "function") openAvatarPicker();
    return;
  }
  if (e.target.closest("[data-signout]")) {
    closeModal();
    signOut();
    return;
  }
  const cl = e.target.closest("[data-close]");
  if (cl) {
    closeModal();
    return;
  }
  const dm = e.target.closest("[data-demo]");
  if (dm) {
    signInDemo(dm.dataset.demo);
    return;
  }
  const tf = e.target.closest("[data-tutor-for]");
  if (tf) {
    S._tutorSubject = tf.dataset.tutorFor;
    save();
    go("tutors");
    return;
  }
  if (typeof requestModal === "function") {
    const req = e.target.closest("[data-req]");
    if (req) {
      requestModal(req.dataset.req);
      return;
    }
    /* Message. A booking id and a tutor id are not always the same type — a
       session written to the database comes back as a string, the directory row
       as whatever the view returned — so `===` quietly found nothing and the
       button filed a request form instead of opening the conversation the
       learner had just tapped. Compare as text. */
    const mt = e.target.closest("[data-msg-tutor]");
    if (mt) {
      const tu = findTutor(mt.dataset.msgTutor);
      if (!tu) {
        toast("That tutor is no longer in the directory", "i-info", true);
        return;
      }
      const sameTutor = (b) => String(b.tutorId) === String(tu.id);
      const mine = S.bookings.filter((b) => sameTutor(b) && b.mine !== false);
      const live = mine.find((b) => b.status !== "Cancelled" && b.status !== "Declined");
      if (live) {
        if (typeof openChat === "function") openChat(live.id, "learner");
        else toast("Open My sessions to read the conversation", "i-chat");
      } else if (typeof requestModal === "function") {
        /* no session yet: the request sheet is the way in, and sending it opens
           the conversation on the same tap */
        requestModal(tu.id);
        toast("Pick a time and the conversation opens with it", "i-info");
      } else {
        toast("Ask for a session first — messaging opens with it", "i-info");
      }
      return;
    }
    const rep = e.target.closest("[data-report]");
    if (rep) {
      const tu = findTutor(rep.dataset.report);
      if (tu) reportModal(tu.id);
    }
  }
});

/* ---------- Reference finish ----------
   The reference console gives every key figure an icon chip and every section
   head a small tile. The markup does not carry an icon per card, so it is
   picked from the label — a decoration, never information: if the label means
   nothing to the map, no chip is drawn. */
function pfIconFor(text) {
  const s = String(text || "").toLowerCase();
  const map = [
    [/session|booked|schedule|slot|calendar|period|term/, "i-cal"],
    [/student|mentee|learner|account|user|cohort|class/, "i-users"],
    [/escrow|fee|earn|kes|value|loan|fund|bursar|bursary|payout|bank|price/, "i-coins"],
    [/verif|check|safety|flag|report|vetting|kyc|complian|guardian|trust/, "i-shield"],
    [/request|queue|pending|awaiting|review/, "i-inbox"],
    [/aver|score|grade|point|cluster|wcp|mean|mark|percent|fill/, "i-chart"],
    [/target|progress|goal|drift|gain/, "i-target"],
    [/institution|universit|school|college|campus|tvet|listing|directory/, "i-school"],
    [/messag|chat|thread|inbox/, "i-chat"],
    [/document|file|paper|dossier|record|ledger|audit|log/, "i-file"],
    [/server|sync|uptime|node|latency|system|deploy/, "i-server"],
    [/privacy|data|retention|minimis|redact/, "i-db"],
    [/total|count|active|open|live/, "i-pulse"]
  ];
  const hit = map.find(([re]) => re.test(s));
  return hit ? hit[1] : "";
}
/* Every figure in a row gets a chip or none does — one lone icon reads as a
   bug, not as a finish. The fallback is drawn in order so a row never repeats
   the same glyph four times. */
const PF_FALLBACK_ICONS = ["i-pulse", "i-target", "i-chart", "i-award"];
function pfDecorate() {
  if (typeof ic !== "function") return;
  const tones = ["", "mint", "amber", "sky", "rose"];
  document.querySelectorAll(".kpi, .ac-kpi").forEach((el, i) => {
    if (el.querySelector(".kpi-ic")) return;
    const lab = el.querySelector(".kpi-lab") || el.querySelector(":scope > span");
    const name = pfIconFor(lab ? lab.textContent : el.textContent) || PF_FALLBACK_ICONS[i % 4];
    const tone = tones[i % tones.length];
    el.insertAdjacentHTML(
      "beforeend",
      `<span class="kpi-ic${tone ? " " + tone : ""}" aria-hidden="true">${ic(name)}</span>`
    );
  });
  document.querySelectorAll(".sec-head h3").forEach((h) => {
    /* a head that already carries its own glyph keeps it — one icon, not two */
    if (h.querySelector(".sec-ic") || h.querySelector("svg")) return;
    const name = pfIconFor(h.textContent);
    if (!name) return;
    h.insertAdjacentHTML("afterbegin", `<span class="sec-ic" aria-hidden="true">${ic(name)}</span>`);
  });
}
/* pages re-render their own boxes on every filter and every save, so the
   decoration is re-applied after the fact rather than baked into 20 templates */
function pfWatchDecorate() {
  pfDecorate();
  if (typeof MutationObserver !== "function") return;
  let timer = null;
  const obs = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(pfDecorate, 80);
  });
  ["viewBody", "dashBox", "adBox", "tsBox", "adBody", "stBox", "cmpList"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) obs.observe(el, { childList: true, subtree: true });
  });
  document.querySelectorAll("main .card").forEach((el) => obs.observe(el, { childList: true, subtree: true }));
}

/* ---------- the rail's names ----------
   Collapsed, the sidebar is a 66px column of icons. A native tooltip waits a
   second, cannot be styled and cannot be read, so the icon says its own name in
   a small floating label instead. It is positioned in viewport space, because
   the sidebar is its own scroll box and would clip anything drawn inside it. */
function navTips() {
  const nav = document.getElementById("snav");
  if (!nav || nav.dataset.tips === "1") return;
  nav.dataset.tips = "1";

  const tip = document.createElement("div");
  tip.className = "nav-tip";
  tip.hidden = true;
  document.body.appendChild(tip);

  const hide = () => {
    tip.hidden = true;
  };
  const railOnly = () => {
    const bar = document.getElementById("sidebar");
    return sideIsClosed() || Boolean(bar && bar.classList.contains("collapsed"));
  };
  const show = (a) => {
    if (!a || !a.dataset.tip || !railOnly()) return hide();
    tip.textContent = a.dataset.tip;
    tip.hidden = false;
    const r = a.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    let left = r.right + 12;
    if (left + t.width > window.innerWidth - 8) left = Math.max(8, r.left - t.width - 12);
    tip.style.left = Math.round(left) + "px";
    tip.style.top = Math.round(r.top + r.height / 2 - t.height / 2) + "px";
  };

  nav.addEventListener("pointerover", (e) => show(e.target.closest && e.target.closest("a")));
  nav.addEventListener("pointerout", (e) => {
    if (e.target.closest && e.target.closest("a")) hide();
  });
  nav.addEventListener("focusin", (e) => show(e.target.closest && e.target.closest("a")));
  nav.addEventListener("focusout", hide);
  window.addEventListener("scroll", hide, true);
}

/* ---------- Boot ---------- */
(function bootShell() {
  injectIcons();
  /* seeded notes come first so the badge is right on the very first paint */
  if (typeof seedNotes === "function") seedNotes();
  renderShell();
  /* Ask 8: the learner's "Tutors" sidebar row carries a count, and on a build
     with a backend that count is the live directory — which nothing loaded
     until the tutors or checkout page was opened, so the badge read 0 on every
     other page. Read the directory from the shell once, then repaint the
     badge. A learner's sidebar is the only place the number shows; a tutor's
     and an admin's sidebar do not list Tutors, so this is scoped to them being
     signed in at all, and a failed read leaves the badge absent rather than 0
     claiming an empty directory. */
  (function pfCountTutors() {
    try {
      if (!SESSION || SESSION.role !== "student") return;
      if (typeof tutorDirectoryLoad !== "function") return;
      /* a demo account on a live build reads the sample directory, never the
         network — the same rule every other write and read follows */
      if (typeof pfDemoDirectoryOn === "function" ? pfDemoDirectoryOn() : false) return;
      if (typeof pfLiveDeploy === "function" && !pfLiveDeploy()) return;
      if (PF_LIVE_TUTORS.loadedAt || PF_LIVE_TUTORS.loading) return;
      PF_LIVE_TUTORS.loading = true;
      tutorDirectoryLoad()
        .catch(() => {
          PF_LIVE_TUTORS.error = true;
          PF_LIVE_TUTORS.loadedAt = Date.now();
        })
        .then(() => {
          PF_LIVE_TUTORS.loading = false;
          /* the page may be gone by the time the read lands (a navigation, a
             torn-down frame): a repaint that cannot find its document is not
             an error, it is a page that no longer exists */
          try {
            if (typeof document === "undefined" || !document.getElementById("snav")) return;
            /* this request is now the one that lands the directory, so the
               pages that paint from it (directory, checkout, shell badge) are
               repainted here — pfDirectoryLoadThen() bails while loading is
               true and would otherwise leave "Loading the tutor directory…" */
            if (typeof renderTutors === "function") renderTutors();
            if (typeof renderCheckout === "function") renderCheckout();
            renderShell();
          } catch (e) {}
        });
    } catch (e) {}
  })();
  pfWatchDecorate();
  renderPubRight();
  /* the bell is part of the chrome on every page, before any page script runs */
  if (typeof renderBell === "function") renderBell();

  /* the stored choice is applied by core.js before first paint; mirror it here */
  if (document.getElementById("sidebar"))
    document.getElementById("sidebar").classList.toggle("collapsed", sideIsClosed());
  navTips();

  /* the one sidebar control: on a laptop it collapses the column to a rail and
     remembers that choice, on a phone it slides the drawer in and out */
  const hamb = document.getElementById("hambBtn");
  if (hamb) {
    hamb.setAttribute("aria-controls", "sidebar");
    hamb.setAttribute("aria-expanded", String(!sideIsClosed()));
    hamb.setAttribute("aria-label", sideIsClosed() ? "Open the menu" : "Close the menu");
    hamb.addEventListener("click", () => {
      const phone = (function () {
        try {
          return window.matchMedia("(max-width:1024px)").matches;
        } catch (e) {
          return false;
        }
      })();
      if (!phone) {
        toggleSide();
        return;
      }
      const sb = document.getElementById("sidebar");
      if (sb && sb.classList.contains("open")) closeDrawer();
      else openDrawer();
    });
  }
  const closer = document.getElementById("sideClose");
  if (closer) closer.addEventListener("click", closeDrawer);
  const ov = document.getElementById("sideOverlay");
  if (ov) ov.addEventListener("click", closeDrawer);

  /* nothing else opens up until the safety check is signed */
  if (typeof onbGuard === "function") onbGuard();

  const gs = document.getElementById("globalSearch");
  if (gs)
    gs.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      const q = gs.value.trim();
      const inst = document.getElementById("instSearch");
      if (inst) {
        inst.value = q;
        renderInst();
      } else location.href = urlFor("institutions", { q });
    });

  const lb = document.getElementById("langBtn");
  if (lb)
    lb.addEventListener("click", () => {
      S.lang = lang() === "en" ? "sw" : "en";
      save();
      renderShell();
    });

  /* A phone that is stuck on an older build needs one way out that does not
     depend on the old code being healthy. This is it: `?reset=1` on any address
     unregisters every worker, empties every cache on the device and loads the
     page again from the network. `/phone-check.html` has a button that calls
     the same function, so nobody has to type a query string on a phone. */
  if (/(^|[?&])reset=1(&|$)/.test(location.search)) {
    pfHardReset().then((ok) => {
      try {
        sessionStorage.setItem("pf-reset-done", ok ? "1" : "0");
      } catch (e) {}
      const u = new URL(location.href);
      u.searchParams.delete("reset");
      location.replace(u.toString());
    });
  } else if (pfResetFlag() === "1") {
    try {
      sessionStorage.removeItem("pf-reset-done");
    } catch (e) {}
    if (typeof toast === "function") toast("This phone is on the newest build now", "i-check");
  }

  if (
    "serviceWorker" in navigator &&
    (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")
  ) {
    /* The worker serves the network's copy first, so a deploy lands on the next
       visit by itself. This only makes that visit the *same* one: when a new
       worker takes over, the page reloads once, and never in a loop. Without
       this a phone kept a shell for months and ran new HTML against old CSS. */
    const hadWorker = Boolean(navigator.serviceWorker.controller);
    let swapped = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadWorker || swapped) return;
      swapped = true;
      location.reload();
    });
    navigator.serviceWorker
      /* `updateViaCache: "none"` is the point of this line: without it a browser
         may answer the update check from its own HTTP cache for up to a day, so
         a deploy sits on the server while the phone keeps the old worker. */
      .register(PF_ROOT + "sw.js", { scope: PF_ROOT || "./", updateViaCache: "none" })
      .then((reg) => {
        if (reg && reg.update) reg.update().catch(() => {});
      })
      .catch(() => {});
  }
  window.addEventListener("offline", () =>
    toast("You are offline — PathFinder keeps working from this device", "i-info")
  );
  window.addEventListener("online", () => toast("Back online", "i-check"));
  /* one delegated listener for Start / Extend / Finish on any page */
  if (typeof pfSessWire === "function") pfSessWire(document);
  if (typeof flushSync === "function") flushSync();
})();
