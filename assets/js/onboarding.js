/* ============================================================
   Safety onboarding — the gate every learner and tutor walks through.

   Four things have to happen before the app opens up:
     1. Who you are — date of birth, county, school (age is computed from the
        date, never typed in, so nobody can claim 18 by accident).
     2. A guardian, if you are under 18. Name, relationship, a phone number and
        an explicit "my guardian knows I am here".
     3. Read the safety documents. Each one has to be opened before it can be
        ticked — the signature records exactly which ones and when.
     4. Sign it. A typed full name plus a version stamp, kept per account.

   Tutors add a fifth: the four verification documents. They may skip those, and
   the tutor then stays visibly unverified rather than silently "trusted".

   Everything is stored per account id under S.onboarding, so two people sharing
   one phone cannot inherit each other's signature.
   ============================================================ */

const SAFETY_VERSION = "2026-12";
const ONB_PAGES = ["welcome", "tutor-welcome"];
/* Guardianship is a legal fact, not a preference: 18 is the line, and the
   Kenyan age of majority has no exceptions we can implement here. */
const SAFETY_AGE = 18;
const SAFETY_MIN_AGE = 13;

/* The documents are short on purpose. A wall of text is not informed consent. */
const SAFETY_DOCS = [
  {
    id: "privacy",
    title: "Privacy promise (Kenya Data Protection Act, 2019)",
    points: [
      "Your marks, quiz answers and shortlist are stored in this browser by default — they do not leave your phone in demo/local mode.",
      "We never sell your data and we never run advertising trackers on PathFinder.",
      "You can export all your data or wipe it from this device at any time in Profile → My data.",
      "Under 18? Keep your parent or guardian in the loop about who you chat with and book with."
    ]
  },
  {
    id: "community",
    title: "Chat & tutor safety rules",
    points: [
      "Keep conversations inside PathFinder — our filter blocks phone numbers, @handles, social apps and abusive words for your protection.",
      "Tutors only display a Verified badge after a reviewer records all four checks: ID, TSC, Good Conduct and Safeguarding.",
      "Never meet a tutor privately in an unpublicised place — in-person sessions should be in school or an agreed public learning space with guardian knowledge.",
      "See something uncomfortable? Use 'Report' on any message thread — reports go straight to the admin safety queue."
    ]
  },
  {
    id: "fees",
    title: "Fees, M-Pesa & official portals",
    points: [
      "The career check, cluster calculator, institutions and funding guide are free. Only a tutoring session has a fee.",
      "A session is paid by M-Pesa through PathFinder before the room opens. Never send money, airtime or a deposit to a tutor.",
      "The fee is the tutor's published hourly rate for the minutes used. You see the figure and agree to it before a lesson is closed.",
      "KUCCPS, HELB and HEF applications happen only on their official portals. PathFinder links to them and never applies or pays for you."
    ]
  },
  {
    id: "conduct",
    title: "Tutor conduct",
    skipFor: "student",
    points: [
      "Never ask a learner for money, a phone number, a photo or an off-platform meeting.",
      "Be on time, or tell the learner and the platform before the slot starts.",
      "Talk about the learner's work, not their body, family finances or personal life.",
      "A safeguarding concern is reported to the platform first, and to the learner's guardian where it is safe to do so."
    ]
  }
];

const ONB_GUARDIAN_RELATIONS = ["Mother", "Father", "Guardian", "Aunt / Uncle", "Grandparent", "Other adult"];

/* ---------- record helpers ---------- */
function onbUid() {
  return (typeof SESSION !== "undefined" && SESSION && SESSION.id) || "";
}
function onbState(uid) {
  S.onboarding = S.onboarding || {};
  const k = uid || onbUid();
  if (!S.onboarding[k])
    S.onboarding[k] = {
      step: 0,
      dob: "",
      county: (SESSION && SESSION.county) || "",
      school: "",
      guardian: {},
      docsRead: [],
      signed: null,
      docsSkipped: false,
      completed: false
    };
  const r = S.onboarding[k];
  r.docsRead = r.docsRead || [];
  r.guardian = r.guardian || {};
  return r;
}
function onbSave(patch, uid) {
  const r = onbState(uid);
  Object.assign(r, patch || {});
  save();
  return r;
}
/* Age from a date of birth, counted the way a person would. */
function onbAge(dob) {
  if (!dob) return null;
  const d = new Date(dob);
  if (isNaN(d.getTime())) return null;
  const now = new Date();
  let a = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) a--;
  return a;
}
function onbNeedsGuardian(dob) {
  const a = onbAge(dob);
  return a != null && a < SAFETY_AGE;
}
/* A signed-in account on a real deployment keeps its safety record on the
   server (profiles.onboarded_at), so a tutor who signs in on a second phone is
   not asked to sign again — and a learner cannot clear the gate by clearing
   this device's storage. The local record stays the source in a build with no
   backend, and as a fallback if the migration that adds pf_onboarded has not
   been run yet (the boolean below is set once we know it is missing). */
function onbLive() {
  return typeof SESSION !== "undefined" && !!(SESSION && SESSION.token && !SESSION.demo);
}
async function onbStamp() {
  if (!onbLive() || typeof sb === "undefined" || !sb.rpc) return;
  try {
    const ts = await sb.rpc("pf_onboarded");
    SESSION.onboardedAt = typeof ts === "string" && ts ? ts : new Date().toISOString();
    delete SESSION.onbStampFailed;
  } catch (e) {
    /* the function is not in this database yet — the local record still holds,
       and this device will not re-ask on the next reload */
    SESSION.onbStampFailed = true;
  }
  store.set("pf-session-v1", SESSION);
}
function onbDone(uid) {
  if (onbLive()) {
    if (SESSION.onboardedAt) return true;
    if (!SESSION.onbStampFailed) return false;
  }
  const r = S.onboarding && S.onboarding[uid || onbUid()];
  return !!(r && r.completed);
}
/* Which documents apply to this role. */
function onbDocs() {
  const role = (SESSION && SESSION.role) || "student";
  return SAFETY_DOCS.filter((d) => !d.skipFor || d.skipFor !== role);
}
function onbAllRead() {
  const read = onbState().docsRead;
  return onbDocs().every((d) => read.indexOf(d.id) >= 0);
}
function onbCanFinish() {
  const r = onbState();
  const age = onbAge(r.dob);
  if (age == null || age < SAFETY_MIN_AGE) return false;
  if (SESSION && SESSION.role === "tutor" && age < SAFETY_AGE) return false;
  if (age < SAFETY_AGE && !(r.guardian && r.guardian.name && r.guardian.phone && r.guardian.ack)) return false;
  /* everything the signature depends on — the signature itself is the last step,
     so it must not be part of this test or the button would never enable */
  return onbAllRead();
}
/* Sign: name, version, the documents that were read and the moment. */
function onbSign(fullName) {
  const r = onbState();
  r.signed = {
    name: String(fullName || "").trim(),
    ts: Date.now(),
    version: SAFETY_VERSION,
    docs: r.docsRead.slice(),
    age: onbAge(r.dob),
    guardian: onbNeedsGuardian(r.dob) ? Object.assign({}, r.guardian) : null,
    role: (SESSION && SESSION.role) || "student"
  };
  if (!r.completed) r.completedAt = Date.now();
  r.completed = true;
  r.step = 99;
  /* write the date to the account, not just to this device */
  onbStamp();
  if (SESSION) {
    const acc = ACCOUNTS.find((a) => a.id === SESSION.id);
    if (acc) {
      acc.needsOnboarding = false;
      saveAccounts();
    }
  }
  save();
  return r.signed;
}

/* ---------- the gate ---------- */
function onbGuard() {
  if (typeof SESSION === "undefined" || !SESSION) return false;
  if (SESSION.role === "admin") return false;
  if (onbDone()) return false;
  if (ONB_PAGES.indexOf(typeof PF_PAGE === "string" ? PF_PAGE : "") >= 0) return false;
  const target = PF_ROOT + (SESSION.role === "tutor" ? "tutor/welcome.html" : "student/welcome.html");
  /* a marker the tests (and a human reading the DOM) can see: navigation itself
     is not observable in jsdom */
  document.documentElement.setAttribute("data-onb-gate", target);
  try {
    location.assign(target);
  } catch (e) {
    /* jsdom and file:// cannot navigate; the page still renders */
  }
  return true;
}
function onbWelcomeURL() {
  const role = (SESSION && SESSION.role) || "student";
  return PF_ROOT + (role === "tutor" ? "tutor/welcome.html" : "student/welcome.html");
}

/* ---------- what the rest of the app shows about it ---------- */
function safetySignatureHTML() {
  const r = (S.onboarding && S.onboarding[onbUid()]) || null;
  const url = onbWelcomeURL();
  if (!onbDone()) {
    return `<div class="sign-row todo">${ic("i-shield")}<div><b>Safety check not finished</b>
      <span>Read the rules, add your details and sign before booking a session.</span></div>
      <a class="btn btn-dark btn-sm" href="${url}">Start</a></div>`;
  }
  if (!r) {
    /* signed on another device: the server holds the date, this browser holds
       none of the details — say what is true and no more */
    const when = SESSION && SESSION.onboardedAt
      ? new Date(SESSION.onboardedAt).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" })
      : "—";
    return `<div class="sign-row">${ic("i-check")}<div><b>Safety check signed</b>
      <span>${esc(when)} · version ${esc(SAFETY_VERSION)}</span></div>
      <a class="btn btn-ghost btn-sm" href="${url}">Review</a></div>`;
  }
  if (r.legacy) {
    return `<div class="sign-row">${ic("i-check")}<div><b>Safety check signed</b>
      <span>Signed before ${esc(SAFETY_VERSION)} — you can read the current documents again any time.</span></div>
      <a class="btn btn-ghost btn-sm" href="${url}">Review</a></div>`;
  }
  const s = r.signed || {};
  const when = s.ts
    ? new Date(s.ts).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" })
    : "—";
  return `<div class="sign-row">${ic("i-check")}<div><b>Signed by ${esc(s.name || "you")}</b>
    <span>${esc(when)} · version ${esc(s.version || SAFETY_VERSION)}${s.guardian ? " · guardian on record: " + esc(s.guardian.name) : ""}</span></div>
    <a class="btn btn-ghost btn-sm" href="${url}">Review</a></div>`;
}
