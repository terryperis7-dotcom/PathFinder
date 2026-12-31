/* Shared client state, storage and DOM helpers.
   State lives in localStorage under pf-state-v1 / pf-accounts-v1 / pf-session-v1. */

/* What this copy of the app is. `/phone-check.html` compares the number it reads
   here against the number the network hands it: when they differ, the device is
   running old JavaScript against new HTML — which is exactly the failure that
   looks like "the buttons are dead and the page will not scroll". */
const PF_BUILD = "46";
const PF_BUILD_NOTE = "one navigation per role, a day-first calendar, a message that says when it did not go";
/* ---------- DOM shortcuts ---------- */
const $ = (s, r = document) => r.querySelector(s),
  $$ = (s, r = document) => [...r.querySelectorAll(s)];

/* ---------- State ---------- */
const PF_PROFILE_DEFAULTS = {
  name: "",
  /* how somebody can be reached off the site (WhatsApp, a call, an email) */
  phone: "",
  /* a second address for a parent or a school account */
  altEmail: "",
  stage: "KCSE Form 3–4",
  /* empty, not "Nairobi": a default here silently overwrote the county the
     person chose at sign-up, so they were asked for it twice and answered
     correctly the first time */
  county: "",
  school: "",
  pathway: "",
  electives: [],
  avatar: { kind: "initials", style: "gradient", colour: "violet" }
};
const store = {
  get(k, d) {
    try {
      const v = JSON.parse(localStorage.getItem(k));
      return v == null ? d : v;
    } catch (e) {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch (e) {}
  }
};
let S = Object.assign(
  {
    grades: {},
    answers: [],
    qStep: 0,
    result: null,
    shortlist: [],
    compare: [],
    bookings: [],
    msgs: {},
    tutorApp: null,
    tutTab: "find",
    tsTab: "dash",
    adTab: "dash",
    tutorSlots: {},
    verify: {},
    /* Edits an admin made to the institution directory, keyed by listing id.
       The shipped dataset is never mutated: the overlay is applied on read, so
       "reset to shipped" is always one delete away. */
    instEdit: {},
    suspended: {},
    /* Accounts an admin has restricted to read-only while a report is reviewed:
       { [lowercased name]: { name, reason, ts } } */
    restricted: {},
    reports: [],
    safetyLog: [],
    syncQueue: [],
    notes: [],
    notesSeeded: false,
    demoSeeded: false,
    adminLog: [],
    /* Tutor payouts an admin recorded by hand: {id,tutor,ts,due,gross,commission,fee,send,lessonIds,mode,receipt}. */
    payouts: [],
    /* The platform's cut of every settled lesson, as a fraction (0.1 = 10%).
       One number, read through pfCommission(), so the tutor's page, the
       learner's quote, the M-Pesa amount and the admin's payouts agree. */
    commission: 0.1,
    /* What is kept when a learner cancels and the money goes back: 0.15 = 15%
       of the amount refunded. A different question from the commission and a
       different number on purpose — the commission is taken from a lesson that
       ran, this is taken from one that did not. Editable in the console, read
       everywhere through pfRefundFee(). */
    refundFee: 0.15,
    /* A tutor's own hourly rate, by tutor id: { t1: 600 }. Their edit wins over
       the shipped number, and pfApplyRates() writes it back into PF_TUTORS so
       every reader — list, profile, checkout, fee, M-Pesa amount — is the same. */
    rates: {},
    verifySub: {},
    /* Documents a tutor uploads for a verification check.
       { [tutorId]: { tsc|id|conduct|safe: {name,mime,size,data?,ts,status} } }
       Bytes live in the same localStorage record as everything else, so a
       missing `data` means the file was too big to keep — the UI says so. */
    verifyDocs: {},
    /* Admin messaging threads: {id, withRole, name, subject, demo, msgs[]} */
    threads: [],
    threadsSeeded: false,
    reviews: [],
    sessionLog: [],
    adQ: "",
    adFilter: "all",
    targets: {},
    assessments: [],
    profile: Object.assign({}, PF_PROFILE_DEFAULTS),
    /* One record per account. A shared phone must never show the last person's
       picture, county or signed safety check, so the live S.profile is copied
       onto this shelf whenever the account changes and read back on sign-in. */
    profiles: {},
    /* Safety onboarding, per account id:
       {step, dob, age, county, school, guardian{...}, docsRead:[], signed{name,ts,version},
        done, completed, legacy, docsSkipped} */
    onboarding: {},
    /* Small UI preferences that should survive a reload. */
    ui: { side: "open" },
    tutorRate: 450,
    tutorHours: 4,
    /* The tracker's weekly study budget and the "keep shareable" flag.
       Both are device preferences, not records about the learner. */
    studyHours: 8,
    shareGuardian: false,
    lang: "en",
    lastSearch: ""
  },
  store.get("pf-state-v1", {})
);
let ACCOUNTS = store.get("pf-accounts-v1", []);
const saveAccounts = () => store.set("pf-accounts-v1", ACCOUNTS);
let SESSION = store.get("pf-session-v1", null);

/* ---------- per-account data ---------- */
const pfUid = () => (SESSION && SESSION.id) || "";

/* ---------- the profile gets its own key ----------
   The profile used to live only inside pf-state-v1, alongside grades,
   assessments, documents metadata and the admin overlays. That blob is written
   on every keystroke, and once it grew past the origin's quota every write
   threw — including the one that was supposed to save the name somebody had
   just typed. `save()` swallowed the error, the page said "Profile saved", and
   the name was gone on reload. That is exactly the bug a learner reported.

   A profile is a few hundred bytes. It now has its own key (pf-prof-v1), its
   own write, and a return value that says whether it worked, so the page can
   either say "saved" honestly or say what went wrong. */
const PROFILE_KEY = "pf-prof-v1";
const pfProfileOwner = () => (SESSION && SESSION.id ? String(SESSION.id) : "guest");
function pfProfileShelf() {
  try {
    const raw = JSON.parse(localStorage.getItem(PROFILE_KEY) || "null");
    return raw && typeof raw === "object" ? raw : {};
  } catch (e) {
    return {};
  }
}
function pfWriteShelf(owner, profile) {
  const shelf = pfProfileShelf();
  shelf[owner] = Object.assign({}, profile);
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(shelf));
    return { ok: true };
  } catch (e) {
    /* The picture is the only part big enough to fail on its own. Drop it,
       keep the facts, and tell the truth about what was kept. */
    const lean = Object.assign({}, profile, { avatar: { kind: "initials" } });
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(shelf));
      return { ok: false, reason: "picture", kept: lean };
    } catch (e2) {
      return { ok: false, reason: "storage" };
    }
  }
}
/* Read the shelf back and say what is actually on it. A write that returned
   without throwing is not the same thing as a picture that is there: a browser
   in private mode, a full origin, or a sandboxed frame accepts the call and
   keeps nothing. `ok` is only true when the read-back matches. */
function pfVerifyProfile(owner, profile) {
  const got = pfProfileShelf()[owner];
  if (!got) return false;
  const want = JSON.stringify((profile && profile.avatar) || null);
  const have = JSON.stringify(got.avatar || null);
  return want === have;
}

/* One write for every profile edit, from any page. Returns {ok, reason?}. */
function pfSaveProfile(patch) {
  S.profile = Object.assign({}, S.profile || {}, patch || {});
  const owner = pfProfileOwner();
  let res = pfWriteShelf(owner, S.profile);
  if (res.ok && !pfVerifyProfile(owner, S.profile)) res = { ok: false, reason: "verify" };
  if (!res.ok && res.reason === "picture") S.profile.avatar = { kind: "initials" };
  S.profiles = S.profiles || {};
  S.profiles[owner] = Object.assign({}, S.profile);
  /* the rest of the state still gets written; its failure no longer decides
     whether the profile was saved */
  try {
    save();
  } catch (e) {}
  return res;
}
/* Copy the live profile onto the shelf for the account that is signed in. */
function pfStashProfile() {
  if (!S.profile) return;
  const owner = pfProfileOwner();
  pfWriteShelf(owner, S.profile);
  /* kept in the state blob too: pages and tests read it there, and it is the
     fallback if the profile key itself is ever unavailable */
  S.profiles = S.profiles || {};
  S.profiles[owner] = Object.assign({}, S.profile);
}
/* Pull the signed-in account's profile back off the shelf. A brand-new account
   inherits whatever the person already typed as a guest, then owns it. */
function pfHydrateProfile() {
  if (!SESSION) return;
  S.profiles = S.profiles || {};
  /* the profile key is the newer copy; the state blob is the fallback for a
     device that was used before this build */
  const shelf = pfProfileShelf();
  const saved = shelf[String(SESSION.id)] || S.profiles[SESSION.id];
  /* a person who picked a picture before they had an account keeps it: sign-up
     must not be the moment their face disappears */
  const guest = shelf.guest;
  const rescued =
    saved && saved.avatar && saved.avatar.kind && saved.avatar.kind !== "initials"
      ? saved.avatar
      : guest && guest.avatar && guest.avatar.kind && guest.avatar.kind !== "initials"
        ? guest.avatar
        : null;
  if (saved) {
    S.profile = Object.assign({}, PF_PROFILE_DEFAULTS, saved);
    if (!saved.avatar && rescued) S.profile.avatar = rescued;
    if (!S.profile.name) S.profile.name = SESSION.name || "";
  } else {
    S.profile = Object.assign({}, PF_PROFILE_DEFAULTS, S.profile, {
      ...(rescued ? { avatar: rescued } : {}),
      name: S.profile.name || SESSION.name || "",
      /* the two facts already given at sign-up are not asked for again */
      county: S.profile.county || SESSION.county || "",
      stage: (S.profile.stage && S.profile.stage !== PF_PROFILE_DEFAULTS.stage ? S.profile.stage : "") || SESSION.stage || PF_PROFILE_DEFAULTS.stage
    });
    pfStashProfile();
  }
}
/* At boot the shelf for whoever owns this device wins over the state blob: if
   the blob was ever too big to write, the name and picture are still here. */
(function pfLoadProfileAtBoot() {
  try {
    const saved = pfProfileShelf()[pfProfileOwner()];
    if (saved && typeof saved === "object" && Object.keys(saved).length) {
      S.profile = Object.assign({}, PF_PROFILE_DEFAULTS, saved);
      if (!S.profile.name && SESSION && SESSION.name) S.profile.name = SESSION.name;
    }
  } catch (e) {}
})();

/* ---------- one account cannot inherit another's work ----------
   The library (institutions, courses, scholarships) is shared reference data.
   A booking is a marketplace record, so it stays shared too — a tutor must see
   the learner's request. Everything below is *this person's own work*, and on a
   shared phone it belongs to the account that typed it:

     grades, answers, the career check result, the shortlist and the compare
     tray, the tracker's assessments and targets, the notification stack.

   Without this a new account opened on a device the demo used would land in
   somebody else's grades, and "new user sees mock data" is exactly the bug. */
const PF_PERSONAL = [
  "grades",
  "answers",
  "qStep",
  "result",
  "shortlist",
  "compare",
  "assessments",
  "targets",
  "sessionLog",
  "notes",
  "notesSeeded",
  "lastSearch",
  "tutorApp",
  "tutorSlots",
  "tutTab",
  "tsTab"
];
function pfPersonalNow() {
  const out = {};
  PF_PERSONAL.forEach((k) => {
    out[k] = S[k];
  });
  return out;
}
/* What a brand-new account starts from: nothing entered, nothing claimed. */
function pfPersonalBlank() {
  return {
    grades: {},
    answers: [],
    qStep: 0,
    result: null,
    shortlist: [],
    compare: [],
    assessments: [],
    targets: {},
    sessionLog: [],
    notes: [],
    notesSeeded: false,
    lastSearch: "",
    tutorApp: null,
    tutorSlots: {},
    tutTab: "find",
    tsTab: "dash"
  };
}
/* Shelf the person who is leaving, hand the arriving account its own work.

   `prevId` is the account that was signed in a moment ago and `acc` the one
   arriving. A demo account keeps its showcase; a real account with no record on
   this device starts blank, and any demo rows another session left in the shared
   slices are cleared out of its way. */
/* The demo account's own sample: clearly a sample, one click away for anybody
   else, automatic only here so the showcase is never an empty page. */
function pfSeedDemoGrades() {
  if (typeof stageSubjects !== "function" || typeof isCBC !== "function") return;
  const subs = mySubjects();
  const set = isCBC()
    ? ["ME", "ME", "ME", "AE", "AE", "EE"]
    : ["B+", "B", "B", "B+", "B", "B-", "A-", "B", "B-", "C+", "B+", "A-"];
  S.grades = {};
  subs.forEach((s2, i) => {
    S.grades[s2] = set[i % set.length];
  });
}
function pfSwitchAccount(prevId, acc) {
  S.acctWork = S.acctWork || {};
  if (prevId && prevId !== (acc && acc.id)) S.acctWork[prevId] = pfPersonalNow();
  if (!acc) return;
  const stored = S.acctWork[acc.id];
  const blank = pfPersonalBlank();
  if (stored) {
    PF_PERSONAL.forEach((k) => {
      S[k] = k in stored ? stored[k] : blank[k];
    });
  } else if (acc.demo) {
    /* The demo account never shows the last person's work either: it starts
       blank and gets its own sample back, which is what makes it a demo. */
    PF_PERSONAL.forEach((k) => {
      S[k] = blank[k];
    });
    if (typeof pfSeedDemoGrades === "function") pfSeedDemoGrades();
    S.acctWork[acc.id] = pfPersonalNow();
    return;
  } else {
    PF_PERSONAL.forEach((k) => {
      S[k] = blank[k];
    });
    /* a demo request or note must not appear in a real person's list */
    S.bookings = (S.bookings || []).filter((b) => !b.demoSeed);
    Object.keys(S.msgs || {}).forEach((id) => {
      if (!(S.bookings || []).some((b) => String(b.id) === String(id))) delete S.msgs[id];
    });
    S.notes = (S.notes || []).filter((n) => !n.demo);
    S.demoSeeded = false;
  }
  S.acctWork[acc.id] = pfPersonalNow();
}

/* ---------- where a document lives ----------
   The verification photos used to sit inside pf-state-v1 with everything else.
   One phone photograph is a few hundred kilobytes, localStorage gives a whole
   origin about five, and a write that overflows quota throws — which `save()`
   swallowed. The tutor saw "attached", navigated away, and the document was
   gone: the reviewer's drawer said "no document uploaded yet" and there was no
   way to tell anyone why.

   Documents now have their own key, their own budget and their own honest
   answer. The state holds only their metadata (name, size, date, status), so
   the blob that is written on every keystroke stays small. */
const DOCS_KEY = "pf-docs-v1";
const DOC_MAX_BYTES = 900 * 1024;
const DOCS_MAX_BYTES = 3200 * 1024;

function pfDocsBytes(docs) {
  let n = 0;
  Object.keys(docs || {}).forEach((tid) =>
    Object.keys(docs[tid] || {}).forEach((k) => {
      n += String((docs[tid][k] || {}).data || "").length;
    })
  );
  return n;
}

/* Write the documents. Returns {ok, full}: `full` means the device refused the
   bytes, and the caller has to say so instead of pretending. */
function saveDocs() {
  const docs = S.verifyDocs || {};
  try {
    localStorage.setItem(DOCS_KEY, JSON.stringify(docs));
    return { ok: true, full: false };
  } catch (e) {
    /* over quota: keep the newest documents, drop the oldest payloads, and
       say which ones lost their file */
    const flat = [];
    Object.keys(docs).forEach((tid) =>
      Object.keys(docs[tid] || {}).forEach((k) => flat.push({ tid, k, doc: docs[tid][k] }))
    );
    flat.sort((a, b) => (b.doc.ts || 0) - (a.doc.ts || 0));
    let budget = 0;
    let dropped = 0;
    flat.forEach((row) => {
      const len = String(row.doc.data || "").length;
      if (len && budget + len > DOCS_MAX_BYTES) {
        row.doc.data = "";
        row.doc.note = "over this device's storage budget — the details were kept, the file was not";
        dropped += 1;
      } else {
        budget += len;
      }
    });
    try {
      localStorage.setItem(DOCS_KEY, JSON.stringify(docs));
      return { ok: true, full: dropped > 0, dropped: dropped };
    } catch (e2) {
      return { ok: false, full: true, dropped: dropped };
    }
  }
}

/* kept for the rest of the code: one call that writes both halves and says
   whether it worked */
function writeDoc(tid, k, doc) {
  S.verifyDocs = S.verifyDocs || {};
  S.verifyDocs[tid] = S.verifyDocs[tid] || {};
  S.verifyDocs[tid][k] = doc;
  const out = saveDocs();
  save();
  return out;
}

function removeDoc(tid, k) {
  if (S.verifyDocs && S.verifyDocs[tid]) {
    delete S.verifyDocs[tid][k];
    if (!Object.keys(S.verifyDocs[tid]).length) delete S.verifyDocs[tid];
  }
  saveDocs();
  save();
}

/* Writing the whole state to localStorage is the slowest thing this app does,
   so a save that would write exactly what is already there is skipped — and the
   blob is written without the document bytes, which live in DOCS_KEY. */
let _lastSaved = "";
const save = () => {
  pfStashProfile();
  let str = "";
  try {
    /* metadata only: the file itself is in pf-docs-v1 */
    const lean = Object.assign({}, S);
    if (S.verifyDocs) {
      const meta = {};
      Object.keys(S.verifyDocs).forEach((tid) => {
        meta[tid] = {};
        Object.keys(S.verifyDocs[tid] || {}).forEach((k) => {
          const d = S.verifyDocs[tid][k] || {};
          meta[tid][k] = {
            name: d.name,
            mime: d.mime,
            size: d.size,
            ts: d.ts,
            status: d.status,
            ref: d.ref,
            note: d.note,
            data: d.data ? "in-docs-key" : ""
          };
        });
      });
      lean.verifyDocs = meta;
    }
    str = JSON.stringify(lean);
  } catch (e) {
    return false;
  }
  if (str === _lastSaved) return true;
  _lastSaved = str;
  try {
    localStorage.setItem("pf-state-v1", str);
    return true;
  } catch (e) {
    /* quota: the app stays alive and the caller decides what to say */
    _lastSaved = "";
    return false;
  }
};

/* the documents come back from their own key at boot, overriding the metadata
   the state carries (which says only that a file exists) */
(function pfLoadDocs() {
  let raw = null;
  try {
    raw = JSON.parse(localStorage.getItem(DOCS_KEY) || "null");
  } catch (e) {
    raw = null;
  }
  if (!raw || typeof raw !== "object") return;
  S.verifyDocs = S.verifyDocs || {};
  Object.keys(raw).forEach((tid) => {
    S.verifyDocs[tid] = Object.assign({}, S.verifyDocs[tid] || {}, raw[tid] || {});
  });
  /* a metadata placeholder from the state blob means "a file exists"; if the
     document key does not have the bytes, the file is not here */
  Object.keys(S.verifyDocs).forEach((tid) =>
    Object.keys(S.verifyDocs[tid] || {}).forEach((k) => {
      const d = S.verifyDocs[tid][k] || {};
      if (d.data === "in-docs-key") d.data = "";
    })
  );
})();
/* Typing must stay ahead of rendering. A search box that rebuilds a hundred
   cards on every keystroke freezes a phone; these two helpers put the rebuild
   behind the caret. `pfDebounce` waits for a pause, `pfRafThrottle` runs at most
   once per frame (for sliders, which fire without pausing). */
function pfDebounce(fn, ms) {
  let t = null;
  return function () {
    const self = this;
    const args = arguments;
    clearTimeout(t);
    t = setTimeout(() => fn.apply(self, args), ms || 160);
  };
}
function pfRafThrottle(fn) {
  let queued = false;
  return function () {
    if (queued) return;
    queued = true;
    const self = this;
    const args = arguments;
    const run = () => {
      queued = false;
      fn.apply(self, args);
    };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
    else setTimeout(run, 16);
  };
}

/* ---------- what broke, and what happened next ----------
   Two signals can leave the device: a short error report and a named funnel
   step. Both are capped per session, neither carries free text a learner typed,
   and both are no-ops until the build is live — a demo that phones home would be
   worse than one that says nothing. */
const PF_SIGNAL = { errors: 0, events: 0, seen: {}, sent: [] };
function pfSignalLive() {
  return typeof sb !== "undefined" && sb.enabled();
}
function pfSignalPost(table, row) {
  if (!pfSignalLive()) return false;
  try {
    const h = sb.authHeaders();
    if (typeof SESSION !== "undefined" && SESSION && SESSION.token) h.Authorization = "Bearer " + SESSION.token;
    fetch(SUPABASE.url + "/rest/v1/" + table, {
      method: "POST",
      headers: Object.assign(h, { Prefer: "return=minimal" }),
      body: JSON.stringify(row),
      keepalive: true
    }).catch(() => {});
    return true;
  } catch (e) {
    return false;
  }
}
/* Five reports a page-load. One broken loop should not become five thousand rows. */
function pfReportError(message, stack) {
  if (PF_SIGNAL.errors >= 5) return false;
  const msg = String(message || "").slice(0, 500);
  if (!msg) return false;
  const key = msg.slice(0, 120);
  if (PF_SIGNAL.seen["e:" + key]) return false;
  PF_SIGNAL.seen["e:" + key] = 1;
  PF_SIGNAL.errors++;
  return pfSignalPost("client_errors", {
    page: (typeof PF_PAGE !== "undefined" && PF_PAGE
      ? PF_PAGE + ".html"
      : (location.pathname || "").slice(0, 80)
    ).slice(0, 80),
    message: msg,
    stack: stack ? String(stack).slice(0, 1200) : null,
    agent: String(navigator.userAgent || "").slice(0, 200)
  });
}
/* A named step, once per session each, twenty a session at most. Props are
   short labels and counts — never an address, a name or anything typed. */
function pfEvent(name, props) {
  const n = String(name || "").slice(0, 40);
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(n)) return false;
  if (PF_SIGNAL.events >= 20 || PF_SIGNAL.seen["v:" + n]) return false;
  PF_SIGNAL.seen["v:" + n] = 1;
  PF_SIGNAL.events++;
  const clean = {};
  Object.keys(props || {})
    .slice(0, 6)
    .forEach((k) => {
      const v = props[k];
      if (typeof v === "number") clean[k] = Math.round(v);
      else if (typeof v === "boolean") clean[k] = v;
      else clean[k] = String(v).slice(0, 40);
    });
  return pfSignalPost("events", { name: n, props: clean });
}
if (typeof document !== "undefined" && document.documentElement && window.addEventListener) {
  window.addEventListener("error", (e) => {
    const t = e && e.target;
    /* a missing image is not a bug worth a row */
    if (t && t !== window && t.tagName) return;
    pfReportError((e && e.message) || "script error", e && e.error && e.error.stack);
  });
  window.addEventListener("unhandledrejection", (e) => {
    const r = e && e.reason;
    pfReportError((r && r.message) || String(r || "unhandled rejection"), r && r.stack);
  });
}

/* Two quick keystrokes should not each write 2 MB. `saveSoon` coalesces them;
   anything that decides something (notify, restrict, book) still uses save(). */
let _saveSoonT = null;
function saveSoon(ms) {
  clearTimeout(_saveSoonT);
  _saveSoonT = setTimeout(() => save(), ms || 350);
}
if (typeof window !== "undefined" && window.addEventListener)
  window.addEventListener("pagehide", () => {
    clearTimeout(_saveSoonT);
    save();
  });
/* Sidebar open/closed is a preference, not part of the shared state blob. */
function pfSideState() {
  try {
    return store.get("pf-ui-v1", {}).side === "closed" ? "closed" : "open";
  } catch (e) {
    return "open";
  }
}
const pfHasDOM = typeof document !== "undefined" && !!document.documentElement;
function pfSetSideState(v) {
  store.set("pf-ui-v1", { side: v === "closed" ? "closed" : "open" });
  if (pfHasDOM) document.documentElement.setAttribute("data-side", v === "closed" ? "closed" : "open");
}
if (pfHasDOM) document.documentElement.setAttribute("data-side", pfSideState());
/* hydrate before anything can save, or the first save would copy the default
   profile over the shelf and wipe the picture that was already stored */
pfHydrateProfile();
/* ---------- who gets the samples ----------
   A build with Supabase credentials is a real deployment: people are signing up
   with real addresses and expecting to see real people. Nothing in this file
   seeds demonstration accounts there, and no real account is ever offered a
   sample tutor. The samples survive only for a build with no backend, where
   they are the whole product. */
const pfLiveDeploy = () => typeof sb !== "undefined" && !!sb.enabled();
/* what came back from the database this session: the directory, and (for an
   admin) every profile. Both are memory-only — a stale copy of other people's
   names in localStorage is exactly the thing not to do. */
let PF_LIVE_TUTORS = [];
let PF_LIVE_ACCOUNTS = null;
const pfHasLiveTutors = () => PF_LIVE_TUTORS.length > 0;

/* The three demonstration accounts, kept out of the way.
   On a build with no backend they are seeded as before. On a real deployment
   they exist only after somebody presses "Explore the demo" on the sign-in page
   — so a real learner never finds an imaginary classmate in their list, and the
   demo can still be shown to a teacher, a reviewer or a buyer without a second
   build. A demo session carries no token, so it cannot read or write anything
   belonging to a real account. */
const PF_DEMO_ACCOUNTS = [
  {
    id: "demo-stu",
    name: "Wanjiku Muthoni",
    email: "student@demo.pathfinder.ke",
    role: "student",
    county: "Nakuru",
    demo: true,
    created: Date.now() - 864e5 * 12
  },
  {
    id: "demo-tut",
    name: "Brian Otieno",
    email: "tutor@demo.pathfinder.ke",
    role: "tutor",
    county: "Nairobi",
    tutorId: "t1",
    demo: true,
    created: Date.now() - 864e5 * 40
  },
  {
    id: "demo-adm",
    name: "Terry P.",
    email: "admin@demo.pathfinder.ke",
    role: "admin",
    county: "Nairobi",
    demo: true,
    created: Date.now() - 864e5 * 90
  }
];

/* write the demo accounts into this device, once, and only on request */
function pfEnsureDemoAccounts() {
  let c = false;
  PF_DEMO_ACCOUNTS.forEach((d) => {
    if (!ACCOUNTS.find((a) => a.id === d.id)) {
      ACCOUNTS.push(d);
      c = true;
    }
  });
  if (c) {
    saveAccounts();
    /* they have already "signed" the safety documents — see the note below */
    S.onboarding = S.onboarding || {};
    PF_DEMO_ACCOUNTS.forEach((d) => {
      if (!S.onboarding[d.id]) S.onboarding[d.id] = { completed: true, legacy: true, ts: d.created };
    });
    save();
  }
  return true;
}

/* ---------- what this build no longer keeps ----------
   Two things were written to this device that should never have been kept, and a
   new release that only stops writing them would leave the old ones on screen:

     demo receipts    receipts for money that never moved, added up in the admin
                      console as "demo receipts"
     a typed-in fee   a tutor could overwrite one session's price in the old
                      session log. The server never accepted it; the page showed
                      it anyway.

   Both are removed the first time any page opens. */
(function pfForgetOldRows() {
  const fake = (r) => r && (r.mode === "demo" || /^DEMO/i.test(String(r.receipt || "")));
  let c = false;
  ["payments", "payouts"].forEach((k) => {
    if (!Array.isArray(S[k]) || !S[k].some(fake)) return;
    S[k] = S[k].filter((r) => !fake(r));
    c = true;
  });
  (Array.isArray(S.bookings) ? S.bookings : []).forEach((b) => {
    if (!b) return;
    ["sessionFee", "sessionFeeBy", "sessionFeeAt"].forEach((k) => {
      if (k in b) {
        delete b[k];
        c = true;
      }
    });
    if (/^DEMO/i.test(String(b.receipt || ""))) {
      delete b.receipt;
      c = true;
    }
  });
  if (c) save();
})();

/* a local build seeds them at once: they are the whole product there */
(function () {
  if (pfLiveDeploy()) return;
  pfEnsureDemoAccounts();
})();

/* Accounts that existed before the safety check shipped are not forced through
   it — a demo account has already "signed". Accounts created from now on carry
   needsOnboarding:true and must finish the flow before they can use the app. */
(function seedSafetyRecords() {
  S.onboarding = S.onboarding || {};
  let c = false;
  ACCOUNTS.forEach((a) => {
    if (!S.onboarding[a.id] && !a.needsOnboarding) {
      S.onboarding[a.id] = { completed: true, legacy: true, ts: a.created || Date.now() };
      c = true;
    }
  });
  if (c) save();
})();

/* ---------- DOM & formatting helpers ---------- */
/* ---------- Helpers ---------- */
const ic = (n, c = "") => `<svg class="ic ${c}"><use href="#${n}"/></svg>`;
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
const gradePts = (g) => {
  const f = GRADES.find((x) => x[0] === g);
  return f ? f[1] : 0;
};
const ptsToGrade = (p) => {
  const f = GRADES.find((x) => x[1] === Math.round(p));
  return f ? f[0] : "—";
};
const initials = (n) =>
  String(n || "")
    .split(" ")
    .map((x) => x[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
function toast(msg, icon = "i-spark", warn = false) {
  const w = $("#toastWrap");
  const t = document.createElement("div");
  t.className = "toast" + (warn ? " warn" : "");
  t.innerHTML = ic(icon) + `<span>${esc(msg)}</span>`;
  w.appendChild(t);
  setTimeout(() => {
    t.style.opacity = "0";
    t.style.transition = "opacity .3s";
    setTimeout(() => t.remove(), 320);
  }, 3600);
}
/* `sheet` is the wide one: a fixed heading over a body that scrolls */
function openModal(html, opts) {
  const box = $("#modalBox");
  box.innerHTML = html;
  box.classList.toggle("is-sheet", Boolean(opts && opts.sheet));
  box.scrollTop = 0;
  $("#modalBg").classList.add("open");
  document.body.style.overflow = "hidden";
}
function closeModal() {
  $("#modalBg").classList.remove("open");
  document.body.style.overflow = "";
  /* a viewfinder that stays live after its sheet closes is a privacy bug */
  if (typeof pfStopCamera === "function") pfStopCamera();
}
const _mb = $("#modalBg");
if (_mb)
  _mb.addEventListener("click", (e) => {
    if (e.target.id === "modalBg") closeModal();
  });
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeModal();
    closeDrawer();
  }
});
async function hashPw(pw, salt) {
  try {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt: enc.encode(salt), iterations: 60000, hash: "SHA-256" },
      key,
      256
    );
    return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch (e) {
    let h = 0;
    const s = pw + "::" + salt;
    for (let i = 0; i < s.length; i++) {
      h = (h * 31 + s.charCodeAt(i)) | 0;
    }
    return "fallback_" + h;
  }
}
/* ---------- whose directory is this? ----------
   The eight tutors in the pilot directory are samples. A person who created a
   real account, with a real email and a real password, is not here to be shown
   somebody else's make-believe; they get the real directory (empty until real
   tutors join) and a switch that says exactly what the samples are, for anyone
   who wants to see the shape of the thing before it is full. A demo account,
   and a signed-out visitor, get the samples with the DEMO label on them. */
const pfDemoAccount = () => !!(SESSION && SESSION.demo);

/* The sample directory belongs to the demo account and to a build with no
   backend. Nothing else: a real learner, a guardian, or a visitor on the live
   site gets the real tutors or an honest empty page, never eight fictions with
   a sample badge on them. */
function pfDemoDirectoryOn() {
  if (pfLiveDeploy()) return pfDemoAccount();
  return pfDemoAccount() || !SESSION;
}
function pfSetDemoDirectory(on) {
  S.showDemoDirectory = !!on;
  save();
}
/* One list, whatever its source: samples in local demo mode, the database
   everywhere else. `PF_LIVE_TUTORS` is filled by tutorDirectoryLoad() in
   supabase.js and is empty until the fetch lands, which is why every caller
   that paints from it has a loading state. */
const allTutors = () => (pfDemoDirectoryOn() ? PF_TUTORS : PF_LIVE_TUTORS);
const activeTutors = () => allTutors().filter((t) => !S.suspended[t.id]);
const findTutor = (id) => allTutors().find((t) => String(t.id) === String(id)) || null;

/* What a learner can actually book.
   A tutor publishes week windows on the availability grid ("Mon|10 AM–12").
   Those used to sit in state and go nowhere: checkout read a fixed list baked
   into the sample record, so a tutor could publish ten hours and a learner would
   still see the same six slots. This is the one place both sides read. */
/* A week, in the order a Kenyan timetable is read: Monday first. */
const PF_WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

/* The stored key stays "10 AM–12" — every tutor grid and every row written
   before this release says exactly that — but it is read aloud as a range that
   ends where it ends. "10 AM–12" was ambiguous on a booking sheet: 12 noon, or
   twelve hours later? The label is the only thing that changes. */
const PF_BAND_LABELS = ["8–10 AM", "10 AM–12 PM", "2–4 PM", "4–6 PM", "6–8 PM"];

function pfBandLabel(band) {
  const s = String(band || "").trim();
  const known = typeof SCHED_BANDS !== "undefined" ? SCHED_BANDS.indexOf(s) : -1;
  if (known >= 0) return PF_BAND_LABELS[known];
  return s;
}
/* Where a band starts, as a number, so 8 AM sorts before 2 PM. The published
   bands come from SCHED_BANDS, so the usual case is a lookup; the parse is for
   anything typed or imported that is not one of the five. */
function pfBandStart(band) {
  const s = String(band || "").trim();
  const known = typeof SCHED_BANDS !== "undefined" ? SCHED_BANDS.indexOf(s) : -1;
  if (known >= 0) return known * 60;
  const m = s.match(/(\d{1,2})(?::(\d{2}))?\s*([AaPp][Mm])?/);
  if (!m) return 24 * 60 + 1;
  let h = Number(m[1]);
  const mins = Number(m[2] || 0);
  const mer = (m[3] || (/pm/i.test(s) ? "PM" : "AM")).toUpperCase();
  if (mer === "PM" && h < 12) h += 12;
  if (mer === "AM" && h === 12) h = 0;
  return h * 60 + mins;
}

/* One slot, one row: no duplicates, and the week reads Mon → Sun then morning →
   evening. The grid used to hand slots back in the order they were clicked, so
   a learner saw Sun, Fri, Tue, Wed, Thu, Mon, Sat and had to hunt for Monday. */
function pfSlotOrder(slots) {
  const seen = {};
  const list = [];
  (Array.isArray(slots) ? slots : []).forEach((slot) => {
    if (!slot) return;
    const d = String(slot.d || "").replace(/\.$/, "");
    const t = String(slot.t || "");
    const key = d + "|" + t;
    if (seen[key]) return;
    seen[key] = true;
    list.push({ d, t, key: slot.key || key });
  });
  list.sort((a, b) => {
    const da = PF_WEEK.indexOf(String(a.d).slice(0, 3).toLowerCase());
    const db = PF_WEEK.indexOf(String(b.d).slice(0, 3).toLowerCase());
    if (da !== db) return (da < 0 ? 99 : da) - (db < 0 ? 99 : db);
    return pfBandStart(a.t) - pfBandStart(b.t);
  });
  return list;
}

function pfTutorSlots(t) {
  const published = (t && S.tutorSlots && S.tutorSlots[t.id]) || null;
  if (published && published.length) {
    return pfSlotOrder(
      published.map((k) => {
        const [d, ...rest] = String(k).split("|");
        return { d, t: rest.join("|"), key: String(k) };
      })
    );
  }
  return pfSlotOrder((t && t.slots) || []);
}

/* Is this tutor's week the untouched default? A brand-new tutor signs up and
   the sample grid is filled in for them, so a learner was offered 35 windows
   nobody had ever agreed to. Those are not availability; they are a placeholder,
   and a sheet full of them reads as a promise. */
function pfSlotsAreDefault(slots) {
  const list = pfSlotOrder(slots || []);
  if (!list.length) return false;
  if (typeof SCHED_DAYS === "undefined" || typeof SCHED_BANDS === "undefined") return false;
  if (list.length !== SCHED_DAYS.length * SCHED_BANDS.length) return false;
  const want = {};
  SCHED_DAYS.forEach((d) => SCHED_BANDS.forEach((b) => (want[d + "|" + b] = true)));
  return list.every((s) => want[s.d + "|" + s.t]);
}
/* A tutor's name, whichever list holds them: a real deployment reads the
   directory (findTutor), a demo build reads the samples. Pages that print a
   tutor's name should call this rather than searching PF_TUTORS, which only ever
   holds the demonstration tutors and answers undefined on a live build. */
function pfTutorName(id, fallback) {
  const t = typeof findTutor === "function" ? findTutor(id) : null;
  return (t && t.name) || fallback || "";
}
function checksOf(t) {
  const base = t.checks || {},
    ov = S.verify[t.id] || {};
  return ["tsc", "id", "conduct", "safe"].map((k) => (ov[k] !== undefined ? ov[k] : !!base[k]));
}
/* ---------- one word per tutor, derived from data ----------
   The directory used to say "these are samples" at the top and "verified tutor"
   on the card, sometimes about the same person. There is now one function and one
   label, and every surface reads it:

     Sample                a demonstration record — never a claim about a person
     Verified              every one of the four checks recorded, on a real row
     Awaiting verification a real tutor a reviewer has not finished with

   The four per-check badges stay (TSC, identity, conduct, safeguarding) because
   each one is a separate fact a reviewer recorded. A sample gets no check badges
   at all: there is nobody behind them. */
function tutorChecks(t) {
  const ov = (typeof S !== "undefined" && S && S.verify && S.verify[t && t.id]) || {};
  const base = (t && t.checks) || {};
  const out = { tsc: false, id: false, conduct: false, safe: false };
  Object.keys(out).forEach((k) => {
    out[k] = ov[k] !== undefined ? !!ov[k] : !!base[k];
  });
  return out;
}
function tutorStatus(t) {
  const demo =
    !!(t && (t.demo === true || t.sample === true)) ||
    (typeof pfDemoAccount === "function" && pfDemoAccount() && !(t && t.live));
  if (demo) return { k: "sample", label: "Sample", tone: "", n: 0 };
  const c = tutorChecks(t);
  const n = ["tsc", "id", "conduct", "safe"].filter((k) => c[k]).length;
  const four = (t && t.verified === true) || n === 4;
  if (!four || (t && t.verified === false)) {
    return { k: "pending", label: "Awaiting verification", tone: "amber", n };
  }
  return { k: "verified", label: "Verified", tone: "green", n };
}
function tutorStatusChip(t) {
  const st = tutorStatus(t);
  return `<span class="chip ${st.tone}" title="${
    st.k === "sample"
      ? "Demonstration record: not a real tutor, and nothing here can be booked or paid for"
      : st.k === "verified"
        ? "All four checks recorded by a reviewer"
        : "A reviewer has recorded " + st.n + " of 4 checks"
  }">${st.k === "sample" ? ic("i-info", "sm") : st.k === "verified" ? ic("i-shield", "sm") : ic("i-clock", "sm")} ${st.label}</span>`;
}
/* the four check badges, but never on a demonstration row */
function vBadges(t) {
  if (tutorStatus(t).k === "sample") return "";
  const ov = S.verify[t.id] || {},
    base = t.checks || {};
  return [
    ["i-shield", "TSC", "tsc"],
    ["i-file", "Conduct", "conduct"],
    ["i-check", "Safeguarding", "safe"]
  ]
    .map(([i2, l, k]) => {
      const v = ov[k] !== undefined ? ov[k] : !!base[k];
      return `<span class="vbadge${v ? "" : " pending"}">${ic(i2)} ${l}${v ? " ✓" : " pending"}</span>`;
    })
    .join(" ");
}

/* ---------- downloads ----------
   One helper for every export in the app. A Blob + object URL is the normal
   path; if the environment refuses it (older WebViews, a locked-down preview),
   fall back to a data: URI so the file still lands, and never throw inside a
   click handler. */
function saveFile(filename, text, mime) {
  const type = mime || "text/csv;charset=utf-8";
  try {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch (e) {}
    }, 1500);
    return true;
  } catch (e) {
    try {
      const a = document.createElement("a");
      a.href = "data:" + type + "," + encodeURIComponent(text);
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return true;
    } catch (e2) {
      toast("This browser blocked the download", "i-info", true);
      return false;
    }
  }
}

/* rows -> CSV text, quoting every cell so a comma in a name cannot break it */
/* Read a tutor's verification document. Images are shrunk to a readable
   1200 px JPEG (a phone photo of a certificate is 4–6 MB and the whole state
   must fit in localStorage); PDFs are kept as-is up to a hard cap. Anything
   that cannot be kept still records its name, type and size so the reviewer
   knows a file exists, and the UI says the bytes were not stored. */
/* (DOC_MAX_BYTES lives with the document storage, above) */
function docOf(tid, key) {
  return ((S.verifyDocs || {})[tid] || {})[key] || null;
}
function allDocs() {
  const out = [];
  const by = S.verifyDocs || {};
  Object.keys(by).forEach((tid) =>
    Object.keys(by[tid] || {}).forEach((k) => out.push(Object.assign({ tutorId: tid, key: k }, by[tid][k])))
  );
  return out.sort((a, b) => (b.ts || 0) - (a.ts || 0));
}
/* ---------- a date you can actually type ----------
   A native date input is not typable on a phone: it moves in segments, refuses
   dd/mm/yyyy in most locales, and backspace jumps between parts. These helpers
   turn a plain text box into a dd/mm/yyyy field that formats itself as you type
   and still hands the state an ISO date, so nothing downstream changes. */
function pfDateDigits(v) {
  return String(v == null ? "" : v)
    .replace(/\D/g, "")
    .slice(0, 8);
}
function pfDateMask(v) {
  const d = pfDateDigits(v);
  if (d.length <= 2) return d;
  if (d.length <= 4) return d.slice(0, 2) + "/" + d.slice(2);
  return d.slice(0, 2) + "/" + d.slice(2, 4) + "/" + d.slice(4);
}
/* "" while the date is incomplete or impossible — the caller decides what to say */
function pfDateToISO(v) {
  const d = pfDateDigits(v);
  if (d.length !== 8) return "";
  const dd = +d.slice(0, 2),
    mm = +d.slice(2, 4),
    yyyy = +d.slice(4);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || yyyy < 1900 || yyyy > 2200) return "";
  const dt = new Date(Date.UTC(yyyy, mm - 1, dd));
  if (dt.getUTCMonth() !== mm - 1 || dt.getUTCDate() !== dd) return "";
  if (dt.getTime() > Date.now() + 864e5) return "";
  return dt.toISOString().slice(0, 10);
}
function pfDateFromISO(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  return m ? m[3] + "/" + m[2] + "/" + m[1] : "";
}
/* Wire a text box as a dd/mm/yyyy field. onDone gets the ISO date, or "" when
   the digits do not yet make a real date. */
function pfDateWire(el, onDone) {
  if (!el) return;
  const report = () => {
    if (typeof onDone === "function") onDone(pfDateToISO(el.value));
  };
  const reformat = () => {
    const start = el.selectionStart == null ? el.value.length : el.selectionStart;
    const typedBefore = pfDateDigits(el.value.slice(0, start)).length;
    const out = pfDateMask(el.value);
    if (out !== el.value) {
      el.value = out;
      let pos = 0,
        seen = 0;
      while (pos < out.length && seen < typedBefore) {
        if (/\d/.test(out[pos])) seen++;
        pos++;
      }
      try {
        el.setSelectionRange(pos, pos);
      } catch (e) {}
    }
    report();
  };
  el.addEventListener("input", reformat);
  /* backspace with the caret just after a slash should eat the digit before it,
     not sit there doing nothing */
  el.addEventListener("keydown", (e) => {
    if (e.key !== "Backspace" || e.ctrlKey || e.metaKey || e.altKey) return;
    const a = el.selectionStart,
      b = el.selectionEnd;
    if (a == null || a !== b || a === 0) return;
    if (el.value[a - 1] !== "/") return;
    e.preventDefault();
    const keep = el.value.slice(0, a - 2) + el.value.slice(a);
    el.value = pfDateMask(keep);
    const pos = Math.max(0, a - 2);
    try {
      el.setSelectionRange(pos, pos);
    } catch (e2) {}
    report();
  });
  /* deleting in the middle of "12/03/2010" should not leave stray slashes */
  el.addEventListener("change", reformat);
}
function docSize(n) {
  const b = Number(n) || 0;
  if (b < 1024) return b + " B";
  if (b < 1024 * 1024) return Math.round(b / 1024) + " KB";
  return (b / 1024 / 1024).toFixed(1) + " MB";
}
/* A camera frame in the same shape readDocFile hands back, so every upload path
   treats "a photo I just took" and "a file I chose" identically. */
function photoToDoc(url, label) {
  const name = label || "photo-" + new Date().toISOString().slice(0, 19).replace(/[:T]/g, "") + ".jpg";
  return { name, mime: "image/jpeg", size: Math.round(((url || "").length * 3) / 4), data: url };
}
function readDocFile(file, done) {
  if (!file) return;
  const meta = { name: file.name || "document", mime: file.type || "application/octet-stream", size: file.size || 0 };
  /* Some Android file pickers hand over a photo with an empty MIME type, which
     used to look like "not a photo" and refuse a perfectly good upload. The
     extension is the fallback. */
  const isPdf = /pdf$/i.test(meta.mime) || /\.pdf$/i.test(meta.name);
  const isImg = /^image\//.test(meta.mime) || /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i.test(meta.name);
  if (!isPdf && !isImg) {
    toast("Attach a photo or a PDF", "i-info");
    return;
  }
  if (meta.size > 12 * 1024 * 1024) {
    toast("That file is over 12 MB — pick a smaller one", "i-info");
    return;
  }
  const reader = new FileReader();
  reader.onerror = () => {
    toast("Could not read that file", "i-info", true);
    done(Object.assign({}, meta, { data: "", note: "unreadable" }));
  };
  reader.onload = () => {
    if (isPdf) {
      if (meta.size <= DOC_MAX_BYTES) done(Object.assign({}, meta, { data: reader.result }));
      else
        done(
          Object.assign({}, meta, {
            data: "",
            note: "over the " + Math.round(DOC_MAX_BYTES / 1024) + " KB limit — choose a smaller PDF"
          })
        );
      return;
    }
    /* image: downscale on a canvas, fall back to the raw data URL */
    try {
      const img = new Image();
      img.onload = () => {
        try {
          /* 1024 px and q 0.68 is still a legible A4 page and about a third of
             the bytes of the old 1200/0.75 pass, which matters because five of
             these have to fit in the device's storage */
          const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
          const c = document.createElement("canvas");
          c.width = Math.round(img.width * scale);
          c.height = Math.round(img.height * scale);
          c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
          const url = c.toDataURL("image/jpeg", 0.68);
          done(
            Object.assign({}, meta, {
              name: meta.name,
              mime: "image/jpeg",
              size: Math.round((url.length * 3) / 4),
              data: url
            })
          );
        } catch (e) {
          done(Object.assign({}, meta, { data: reader.result }));
        }
      };
      img.onerror = () => done(Object.assign({}, meta, { data: "", note: "could not be opened" }));
      img.src = reader.result;
    } catch (e) {
      done(Object.assign({}, meta, { data: reader.result }));
    }
  };
  reader.readAsDataURL(file);
}
function toCSV(rows) {
  return rows
    .map((r) => r.map((c) => '"' + String(c == null ? "" : c).replace(/"/g, '""') + '"').join(","))
    .join("\r\n");
}

/* ============================================================
   Money settings — the two numbers the whole site has to agree on.

   The platform's commission is one fraction, and a tutor's hourly rate is one
   number per tutor. Both are read through the helpers below and never typed in
   twice, because four screens quote the same figure: the tutor's earnings, the
   learner's quote, the M-Pesa request, and the admin's payout ledger.

   Stored in this device's state today; the same two helpers are the only place
   that has to change when they move to a `settings` row in Postgres.
   ============================================================ */
const PF_COMMISSION_DEFAULT = 0.1;
const PF_COMMISSION_MIN = 0.05;
const PF_COMMISSION_MAX = 0.35;
const PF_RATE_MIN = 300;
const PF_RATE_MAX = 2500;

function pfCommission() {
  const n = Number(S && S.commission);
  if (!Number.isFinite(n) || n <= 0) return PF_COMMISSION_DEFAULT;
  return Math.min(PF_COMMISSION_MAX, Math.max(PF_COMMISSION_MIN, n));
}
/* 10, 12.5 … for a human to read */
function pfCommissionPct() {
  return Math.round(pfCommission() * 1000) / 10;
}
function pfSetCommission(fraction) {
  const n = Number(fraction);
  if (!Number.isFinite(n) || n <= 0) return pfCommission();
  S.commission = Math.min(PF_COMMISSION_MAX, Math.max(PF_COMMISSION_MIN, n));
  save();
  return S.commission;
}
/* What a tutor keeps out of a given gross figure. */
function pfTutorNet(gross) {
  return Math.max(0, Math.round(Number(gross) || 0) * (1 - pfCommission()));
}

/* ---------- the refund fee ----------
   A learner may cancel, and a cancellation is a *partial* refund by design: the
   tutor lost the slot, so the platform keeps a slice of what goes back. The
   slice is a setting, not a constant, because it is the kind of number a
   business changes between terms — 15% today, editable in the console.

   It is deliberately NOT pfCommission(): the commission is the platform's cut
   of a lesson that ran, this is the fee on money that goes back. Keeping one
   number for both would make a change to one silently move the other, so the
   two live apart and the console prints both. */
const PF_REFUND_FEE_DEFAULT = 0.15;
const PF_REFUND_FEE_MIN = 0;
const PF_REFUND_FEE_MAX = 0.5;

function pfRefundFee() {
  const n = Number(S && S.refundFee);
  if (!Number.isFinite(n) || n < 0) return PF_REFUND_FEE_DEFAULT;
  return Math.min(PF_REFUND_FEE_MAX, Math.max(PF_REFUND_FEE_MIN, n));
}
/* 15, 12.5 … for a human to read */
function pfRefundFeePct() {
  return Math.round(pfRefundFee() * 1000) / 10;
}
function pfSetRefundFee(fraction) {
  const n = Number(fraction);
  if (!Number.isFinite(n) || n < 0) return pfRefundFee();
  S.refundFee = Math.min(PF_REFUND_FEE_MAX, Math.max(PF_REFUND_FEE_MIN, n));
  save();
  return S.refundFee;
}
/* The arithmetic of one refund, in one place, so the learner's sheet, the
   booking record and the console's refund list cannot disagree:
     gross — what the learner actually paid
     fee   — the platform's slice of that, at the fee in force
     net   — what goes back to the learner                        */
function pfRefundOf(gross) {
  const paid = Math.max(0, Math.round(Number(gross) || 0));
  const pct = pfRefundFeePct();
  const fee = Math.round((paid * pct) / 100);
  return { gross: paid, feePct: pct, fee: fee, net: Math.max(0, paid - fee) };
}

/* A tutor's published hourly rate. Their own edit wins; otherwise the rate they
   were onboarded with. */
function pfRateOf(tutorId) {
  const own = Number((S.rates || {})[tutorId]);
  if (Number.isFinite(own) && own > 0) return Math.round(own);
  const t = (PF_TUTORS || []).find((x) => x.id === tutorId);
  const shipped = Math.round(Number(t && t.rate));
  return Number.isFinite(shipped) && shipped > 0 ? shipped : 0;
}
/* Write the stored rates back into PF_TUTORS, so every page that already reads
   t.rate (list, profile, checkout, fee, M-Pesa amount) is correct without being
   touched. Called once at boot, and again after every edit. */
function pfApplyRates() {
  const rates = S && S.rates && typeof S.rates === "object" ? S.rates : {};
  Object.keys(rates).forEach((id) => {
    const t = (PF_TUTORS || []).find((x) => x.id === id);
    const kes = Number(rates[id]);
    if (t && Number.isFinite(kes) && kes > 0) t.rate = Math.round(kes);
  });
}
function pfSetRate(tutorId, kes) {
  const id = String(tutorId || "");
  const n = Math.round(Number(kes));
  if (!id || !Number.isFinite(n) || n <= 0) return 0;
  const rate = Math.min(PF_RATE_MAX, Math.max(PF_RATE_MIN, n));
  S.rates = S.rates && typeof S.rates === "object" ? S.rates : {};
  S.rates[id] = rate;
  pfApplyRates();
  save();
  return rate;
}
/* run as soon as the data and the state are both here */
if (typeof pfApplyRates === "function") {
  try {
    pfApplyRates();
  } catch (e) {}
}

/* ---------- choosing a time: the day first, then the band ----------
   A learner used to be shown one flat list — "Mon 8–10 AM, Mon 2–4 PM, Tue
   8–10 AM …" — which is not how anybody thinks about a week. Now the calendar
   comes first: pick a day, and that day's bands appear under it.

   The pattern is weekly (a tutor publishes "Tue 4–6 PM"), so every future date
   with that weekday is a real date the tutor keeps open. The window is 8 weeks:
   far enough to plan a mock, near enough that the promise means something.

   One builder and one wiring function, used by the request sheet and by the
   safeguarded checkout, so the two can never drift apart. */
const PF_WEEK_CODE = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const PF_WEEK_NAME = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const PF_MONTH_NAME = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function pfCalKey(d) {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return d.getFullYear() + "-" + m + "-" + day;
}
function pfCalISO(key) {
  const p = String(key || "").split("-");
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
}
/* the weekday code the slot grid uses, from a real date */
function pfCalDayCode(d) {
  return PF_WEEK_CODE[(d.getDay() + 6) % 7];
}
function pfCalDateLabel(key) {
  const d = pfCalISO(key);
  if (!key || isNaN(d.getTime())) return "";
  return PF_WEEK_NAME[(d.getDay() + 6) % 7] + " " + d.getDate() + " " + PF_MONTH_NAME[d.getMonth()].slice(0, 3);
}
/* which dates in the window are bookable, and which bands each one carries */
function pfCalOpen(slots) {
  const map = {};
  (slots || []).forEach((s) => {
    if (!s || s.ask || !s.d) return;
    const code = PF_WEEK_CODE.indexOf(String(s.d).slice(0, 3)) >= 0 ? String(s.d).slice(0, 3) : null;
    if (!code) return;
    map[code] = map[code] || [];
    map[code].push(s);
  });
  return map;
}
/* The first date in the window a learner can actually pick. */
function pfCalFirstOpen(slots) {
  const open = pfCalOpen(slots);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  for (let i = 0; i < 56; i++) {
    const d = new Date(today.getTime() + i * 86400000);
    if ((open[pfCalDayCode(d)] || []).length) return pfCalKey(d);
  }
  return "";
}

/* The calendar itself: one month at a time, with the month's bookable days lit.
   A month that has no bookable day at all shows the whole month dimmed and the
   arrow takes the learner to one that does. */
function pfCalendarHTML(slots, state) {
  const open = pfCalOpen(slots);
  const st = state || {};
  const base = st.day ? pfCalISO(st.day) : new Date();
  const y = st.monthY !== undefined ? st.monthY : base.getFullYear();
  const m = st.monthM !== undefined ? st.monthM : base.getMonth();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const first = new Date(y, m, 1);
  const startPad = (first.getDay() + 6) % 7; /* Monday-first grid */
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < startPad; i++) cells.push("<span class=\"cal-cell pad\"></span>");
  for (let day = 1; day <= daysInMonth; day++) {
    const d = new Date(y, m, day);
    const key = pfCalKey(d);
    const ahead = Math.round((d - today) / 86400000);
    const bands = open[pfCalDayCode(d)] || [];
    const bookable = bands.length > 0 && ahead >= 0 && ahead <= 56;
    const on = st.day === key;
    cells.push(
      `<button type="button" class="cal-cell${bookable ? " has" : " off"}${on ? " on" : ""}" data-cal-day="${key}"${
        bookable ? "" : " disabled"
      } aria-pressed="${on ? "true" : "false"}" aria-label="${esc(pfCalDateLabel(key))}${bookable ? ", " + bands.length + " times" : ", no times"}">${day}${
        bookable ? `<i>${bands.length}</i>` : ""
      }</button>`
    );
  }
  return `<div class="reqcal" data-pfcal>
    <div class="cal-head">
      <button type="button" class="cal-nav" data-cal-move="-1" aria-label="Previous month">${ic("i-back", "sm")}</button>
      <b>${PF_MONTH_NAME[m]} ${y}</b>
      <button type="button" class="cal-nav" data-cal-move="1" aria-label="Next month">${ic("i-arr", "sm")}</button>
    </div>
    <div class="cal-grid">
      ${PF_WEEK_CODE.map((d) => `<span class="cal-dow">${d.slice(0, 1)}</span>`).join("")}
      ${cells.join("")}
    </div>
  </div>`;
}
/* the bands for the chosen day — the second half of the choice */
function pfCalTimesHTML(slots, day, chosen) {
  if (!day) return `<p class="tiny muted" style="margin:0">Pick a day above and its times appear here.</p>`;
  const code = pfCalDayCode(pfCalISO(day));
  const bands = (slots || []).filter((s) => s && !s.ask && String(s.d).slice(0, 3) === code);
  if (!bands.length) return `<p class="tiny muted" style="margin:0">No times on that day.</p>`;
  return bands
    .map(
      (s, i) =>
        `<button type="button" class="slot-opt${chosen === i ? " sel" : ""}" data-slot="${i}">${ic("i-cal")} <b style="min-width:52px">${
          esc(pfBandLabel(s.t))
        }</b> <span class="muted">${esc(pfCalDateLabel(day))}</span></button>`
    )
    .join("");
}
/* Wire a calendar and its time list. onPick({day, slotIndex, label}) is called
   on every change, and once at the start with the default day. */
function pfCalendarWire(root, slots, state, onPick) {
  if (!root) return null;
  const st = state;
  const paint = () => {
    const cal = root.querySelector("[data-pfcal]");
    if (cal) cal.outerHTML = pfCalendarHTML(slots, st);
    const times = root.querySelector("[data-cal-times]");
    if (times) times.innerHTML = pfCalTimesHTML(slots, st.day, st.slot);
    wireOnce();
    if (typeof onPick === "function") {
      const code = st.day ? pfCalDayCode(pfCalISO(st.day)) : "";
      const bands = (slots || []).filter((s) => s && !s.ask && String(s.d).slice(0, 3) === code);
      const pick = bands[st.slot] || bands[0] || null;
      onPick({
        day: st.day,
        slotIndex: bandIndex(slots, pick),
        band: pick,
        label: pick ? pfCalDateLabel(st.day) + " · " + pfBandLabel(pick.t) : ""
      });
    }
  };
  function bandIndex(all, pick) {
    if (!pick) return 0;
    return (all || []).filter((s) => s && !s.ask && String(s.d).slice(0, 3) === String(pick.d).slice(0, 3)).indexOf(pick);
  }
  function wireOnce() {
    root.querySelectorAll("[data-cal-move]").forEach((b) =>
      b.addEventListener("click", () => {
        const step = Number(b.dataset.calMove);
        /* a month with nothing open is a dead end in the direction of travel, so
           step past it: two presses should never be needed to find a day */
        for (let i = 0; i < 4; i++) {
          const d = new Date(st.monthY, st.monthM + step, 1);
          st.monthY = d.getFullYear();
          st.monthM = d.getMonth();
          const probe = pfCalendarHTML(slots, st);
          if (/data-cal-day="[^"]+"(?! disabled)/.test(probe) || /data-cal-day="[0-9-]+" aria-pressed/.test(probe)) break;
          if (step < 0) break; /* never walk backwards through dead months */
        }
        paint();
      })
    );
    root.querySelectorAll("[data-cal-day]:not([disabled])").forEach((b) =>
      b.addEventListener("click", () => {
        st.day = b.dataset.calDay;
        st.slot = 0;
        paint();
      })
    );
    root.querySelectorAll("[data-cal-times] [data-slot]").forEach((b) =>
      b.addEventListener("click", () => {
        st.slot = Number(b.dataset.slot);
        paint();
      })
    );
  }
  st.slot = st.slot || 0;
  st.day = st.day || pfCalFirstOpen(slots);
  if (st.day) {
    const d = pfCalISO(st.day);
    if (st.monthY === undefined) {
      st.monthY = d.getFullYear();
      st.monthM = d.getMonth();
    }
  }
  if (st.monthY === undefined) {
    st.monthY = new Date().getFullYear();
    st.monthM = new Date().getMonth();
  }
  paint();
  return st;
}
