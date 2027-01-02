/* Sessions: local accounts (PBKDF2-hashed, for a build with no backend) and the Supabase path. */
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
    demo: false,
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
  /* the directory copy belongs to a signed-in account: a phone that is signed
     out keeps no list of tutors on it */
  try {
    localStorage.removeItem("pf-tutdir-cache-v1");
  } catch (e) {}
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
   local accounts are not for real learners. */
async function localSetPassword(email, pw) {
  const acc = ACCOUNTS.find((a) => a.email.toLowerCase() === String(email).toLowerCase());
  if (!acc) throw new Error("No account with that email on this device.");
  acc.salt = "s" + Math.random().toString(36).slice(2, 12);
  acc.hash = await hashPw(pw, acc.salt);
  acc.resetAt = Date.now();
  saveAccounts();
  return acc;
}
/* There is no demo sign-in. Every account is a real one: a person creates it
   through sign-up, or signs in to a row that exists in the profiles table.
   The one-click tour, the seeded learner, the seeded tutor requests and the
   sample grades are all gone — a device holds only what somebody really did. */
