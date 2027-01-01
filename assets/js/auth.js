/* Sessions: local demo accounts (PBKDF2-hashed) and the Supabase path. */
/* ---------- Auth ---------- */
function setSession(acc, token, refresh) {
  const prevId = SESSION && SESSION.id;
  /* the grades, tracker and notifications belong to an account, not a device */
  if (typeof pfSwitchAccount === "function") pfSwitchAccount(prevId, acc);
  SESSION = {
    id: acc.id,
    name: acc.name,
    email: acc.email,
    role: acc.role,
    county: acc.county,
    /* carried from sign-up so the profile, the quiz and the grading scale all
       start from the stage the person already chose */
    stage: acc.stage || "",
    demo: !!acc.demo,
    tutorId: acc.tutorId || null,
    subjects: Array.isArray(acc.subjects) ? acc.subjects : [],
    /* the safety check is a fact about the account, not about this phone: the
       profiles row holds the date it was signed (see pf_onboarded) */
    onboardedAt: acc.onboarded_at || null,
    token: token || null,
    refresh: refresh || null
  };
  store.set("pf-session-v1", SESSION);
  /* the profile, the picture and the signed safety check belong to this
     account, not to whoever used the device last */
  pfHydrateProfile();
  if (!S.profile.name) S.profile.name = acc.name;
  save();
  refreshShell();
  /* nothing works until the safety check is done — see onboarding.js */
  if (typeof onbGuard === "function") onbGuard(true);
}
function signOut() {
  if (SESSION && SESSION.token && sb.enabled()) sb.signOut(SESSION.token).catch(() => {});
  liveReset();
  SESSION = null;
  store.set("pf-session-v1", null);
  location.href = PF_ROOT + "index.html";
  toast("Signed out — see you soon", "i-logout");
}
/* With Supabase configured the server is the only authority: the role and the
   suspended flag come from the profiles row, never from this browser. */
async function liveSession(r) {
  const uid = r.user && r.user.id;
  SESSION = { id: uid, token: r.access_token, refresh: r.refresh_token };
  const p = await sb.myProfile(uid);
  if (!p) throw new Error("Your profile is not ready yet — try again in a moment.");
  if (p.suspended) {
    SESSION = null;
    throw new Error("This account is suspended. Contact support if you think that is a mistake.");
  }
  setSession(p, r.access_token, r.refresh_token);
  /* Ask 10: the picture that belongs to the account, not to the phone that
     picked it. The local shelf is written first by setSession, so a device that
     already has a newer picture keeps it; the row fills in when the device has
     none (a new phone, a cleared browser). */
  try {
    const remote = typeof pfAvatarFromRow === "function" ? pfAvatarFromRow(p) : null;
    const local = (S.profile && S.profile.avatar) || null;
    const hasLocal = Boolean(local && local.kind && local.kind !== "initials");
    if (remote && !hasLocal) {
      /* pfSaveProfile is the one write that puts it on the device shelf as
         well, so the next reload on this phone does not have to fetch it again */
      if (typeof pfSaveProfile === "function") pfSaveProfile({ avatar: remote });
      else S.profile.avatar = remote;
      refreshShell();
    } else if (!remote && hasLocal && typeof pfAvatarPush === "function") {
      /* backfill: a picture picked before profiles.avatar_url existed goes up
         to the account automatically on sign-in */
      Promise.resolve(pfAvatarPush(local)).catch(() => {});
    }
  } catch (e) {}
}
/* A new login must not inherit the last person's cached admin view. */
function liveReset() {
  window.__adLive = false;
}
async function doSignIn(email, pw) {
  if (sb.enabled()) {
    liveReset();
    return liveSession(await sb.signIn(email, pw));
  }
  const acc = ACCOUNTS.find((a) => a.email.toLowerCase() === String(email).toLowerCase());
  if (!acc) throw new Error("No account with that email — create one below.");
  if (acc.demo) throw new Error("That's a demo account — use the one-click demo buttons.");

  const h = await hashPw(pw, acc.salt);
  if (h !== acc.hash) throw new Error("Wrong password.");
  setSession(acc);
  if (typeof pfEvent === "function") pfEvent("signed_in", { role: acc.role });
}
async function doSignUp(o) {
  if (sb.enabled()) {
    liveReset();
    /* the profile row is created by the handle_new_user trigger, and a sign-up
       that asks for "admin" is stored as "student" */
    /* The two doors. "tutor" is honoured by handle_new_user(), which also writes
       the unverified tutor_profiles row the directory reads; anything else —
       including a hand-crafted "admin" — is stored as a learner. */
    let r = await sb.signUp(o.email, o.pw, {
      name: o.name,
      role: o.role === "tutor" ? "tutor" : "student",
      county: o.county,
      stage: o.stage || "",
      subjects: o.role === "tutor" ? (o.subjects || []).slice(0, 12) : []
    });
    /* A project with email confirmation switched off returns a session straight
       away and this is the end of it. When Supabase answers with a user but no
       token, confirmation is still on — sign in with the password we already
       hold rather than sending the person to a mailbox. Only if that fails too
       do they have to confirm, and then the page says so plainly. */
    if (!r.access_token) {
      try {
        r = await sb.signIn(o.email, o.pw);
      } catch (e) {
        const err = new Error(
          "Your account was created, but this Supabase project still asks for an email confirmation before the first sign-in."
        );
        err.code = "confirm_email";
        throw err;
      }
    }
    return liveSession(r);
  }
  if (ACCOUNTS.find((a) => a.email.toLowerCase() === o.email.toLowerCase()))
    throw new Error("An account with that email already exists.");
  const acc = {
    id: "u" + Date.now(),
    name: o.name,
    email: o.email,
    role: o.role,
    county: o.county,
    /* what they told us at sign-up; the profile copies it and owns it after */
    stage: o.stage || "",
    /* a tutor's subjects are part of the account: the workspace and the
       directory read them, so a fresh local tutor is not a blank card */
    subjects: Array.isArray(o.subjects) ? o.subjects.slice(0, 12) : [],
    rate: Number(o.rate) || undefined,
    salt: "s" + Math.random().toString(36).slice(2, 12),
    created: Date.now(),
    demo: false,
    /* they land on the welcome flow: safety documents, details, signature */
    needsOnboarding: true
  };
  acc.hash = await hashPw(o.pw, acc.salt);
  ACCOUNTS.push(acc);
  saveAccounts();
  setSession(acc);
  if (typeof pfEvent === "function") pfEvent("signup_done", { role: acc.role, live: false });
}
/* A password change for an account that lives in this browser. It is only a
   recovery path because there is no server to prove anything against, and the
   page says so: anyone holding the device can do this, which is precisely why
   demo accounts are not for real learners. */
async function localSetPassword(email, pw) {
  const acc = ACCOUNTS.find((a) => a.email.toLowerCase() === String(email).toLowerCase());
  if (!acc) throw new Error("No account with that email on this device.");
  if (acc.demo) throw new Error("The demo accounts are opened by the demo buttons — they keep no password.");
  acc.salt = "s" + Math.random().toString(36).slice(2, 12);
  acc.hash = await hashPw(pw, acc.salt);
  acc.resetAt = Date.now();
  saveAccounts();
  return acc;
}
function signInDemo(role) {
  /* One labelled entry, in any build. The demo accounts are written to this
     device the first time the button is pressed (see pfEnsureDemoAccounts), and
     the session they start carries no token and no profile, so the tour can only
     ever show the tour's own data. */
  if (typeof pfEnsureDemoAccounts === "function") pfEnsureDemoAccounts();
  const acc = ACCOUNTS.find((a) => a.demo && a.role === role);
  if (!acc) return toast("That demo account is not on this device.", "i-info");
  if (role === "tutor") seedDemoTutorData();
  if (role === "student") seedDemoLearnerData();
  setSession(acc);
  /* the demo learner should land on a populated overview, and it is only ever
     the demo account that gets filled in for them */
  if (role === "student" && typeof pfSeedDemoGrades === "function")
    if (!Object.keys(S.grades || {}).length) pfSeedDemoGrades();
  toast("Signed in as " + acc.name + " (DEMO " + role + ")", "i-check");
  /* Already on that role's page? Render in place — no reload, no scroll jump. */
  const here = PF_PAGE || "";
  const onOwn =
    role === "admin"
      ? here.indexOf("admin") === 0
      : role === "tutor"
        ? here === "tspace" || here.indexOf("tutor") === 0
        : here === "dashboard" || here === "onboarding";
  if (onOwn) {
    try {
      renderShell();
    } catch (e) {}
    if (role === "admin" && typeof renderAdmin === "function") renderAdmin();
    if (role === "tutor" && typeof renderTutorDesk === "function") renderTutorDesk();
    if (role === "student" && typeof renderDashboard === "function") renderDashboard();
    reveal();
    return;
  }
  go(role === "tutor" ? "tspace" : role === "admin" ? "admin" : "dashboard");
}
/* The learner demo gets a conversation and a session of its own, so Messages,
   My sessions, the call and the payment card all have something real to act on.
   Without this the demo looked broken: every chat and session screen was empty
   and the buttons had nothing to open. */
function seedDemoLearnerData() {
  if (S.demoSeeded) return;
  const now = Date.now();
  const me = (SESSION && SESSION.name) || "Wanjiku Muthoni";
  const confirmed = {
    id: now - 1.7e5,
    tutorId: "t1",
    subject: "Chemistry",
    slot: "Sat 9:00–11:00 AM",
    mode: "Online",
    note: "Mole calculations and titration — I keep losing marks on the working",
    status: "Confirmed",
    minutes: 60,
    learner: me,
    mine: true,
    ts: now - 864e5,
    demoSeed: true
  };
  const requested = {
    id: now - 1.2e5,
    tutorId: "t1",
    subject: "Physics",
    slot: "Wed 4:00–6:00 PM",
    mode: "Online",
    note: "Paper 2 — electricity and magnetism",
    status: "Requested",
    minutes: 60,
    learner: me,
    mine: true,
    ts: now - 36e5 * 6,
    demoSeed: true
  };
  S.bookings.unshift(requested, confirmed);
  S.msgs[confirmed.id] = [
    { from: "me", text: "Hi Brian! Chemistry on Saturday — moles and titration.", ts: now - 864e5 + 3e5, read: true },
    {
      from: "tutor",
      text: "Karibu! Bring your exercise book. We will start with the titration working, then time the mole questions.",
      ts: now - 864e5 + 9e5,
      read: false
    }
  ];
  S.msgs[requested.id] = [
    { from: "me", text: "Hello! Physics on Wednesday 4–6 — Paper 2 electricity.", ts: now - 36e5 * 6, read: true }
  ];
  S.demoSeeded = true;
  save();
}
function seedDemoTutorData() {
  if (S.demoSeeded) return;
  const now = Date.now();
  const make = (id, o) => Object.assign({ id: now - id, tutorId: "t1", demoSeed: true, ts: now - id * 60 }, o);
  const maths = make(2e5, {
    subject: "Mathematics",
    slot: "Mon · 4:00–6:00 PM",
    mode: "Online",
    note: "Struggling with quadratic equations word problems (Form 3).",
    status: "Requested",
    learner: "Amina Yusuf"
  });
  const physics = make(3e5, {
    subject: "Physics",
    slot: "Sat · 9:00–11:00 AM",
    mode: "In-person",
    note: "Electricity practical before the CAT on Thursday.",
    status: "Requested",
    learner: "Kevin Mwangi"
  });
  const taught = make(4e5, {
    subject: "Mathematics",
    slot: "Sat · 9:00–11:00 AM",
    mode: "Online",
    note: "Form 3 — matrices",
    status: "Completed",
    learner: "Achieng Atieno",
    minutes: 60,
    startedAt: now - 2 * 864e5,
    endedAt: now - 2 * 864e5 + 36e5,
    completedAt: now - 2 * 864e5 + 36e5
  });
  S.bookings.unshift(maths, physics, taught);
  S.msgs[maths.id] = [{ from: "me", text: "Hi Brian! Mathematics on Monday — quadratic word problems.", ts: maths.ts }];
  S.msgs[physics.id] = [{ from: "me", text: "Hi! Physics on Saturday — the electricity practical.", ts: physics.ts }];
  S.msgs[taught.id] = [{ from: "tutor", text: "Good work on the matrices today. Try exercise 4.2 before next week.", ts: taught.completedAt }];
  S.demoSeeded = true;
  save();
}
