/* /signin.html — email and password, against the project or, in a build with no
   backend, the local accounts. There is no demo tour and no demonstration
   account: every account here is one somebody really created. */
/* ---------- where to go afterwards ----------
   A lesson link opened on a phone that is not signed in sends the person here
   with ?next=/lesson/index.html?b=1042. Signing in has to put them back in that
   room, or the link is a dead end and the person concludes the lesson is fake.
   Only a path on this site is accepted: no scheme, no protocol-relative URL, no
   backslash — a `next` that can leave the site is an open redirect. */
function siNext() {
  let raw = "";
  try {
    raw = new URLSearchParams(location.search).get("next") || "";
  } catch (e) {
    raw = "";
  }
  const safe = raw.charAt(0) === "/" && raw.charAt(1) !== "/" && !/[\\:]/.test(raw);
  return safe ? raw : "";
}

const siSyncNote = $("#siSyncNote");
if (siSyncNote)
  siSyncNote.innerHTML = sb.enabled()
    ? "<b>Supabase connected.</b> Credentials are checked against your project. Accounts created earlier in this browser while it was offline stay on this device."
    : "<b>Offline mode.</b> Accounts are stored in this browser with PBKDF2-hashed passwords. Add Supabase keys to go live.";
$("#siBtn").addEventListener("click", async () => {
  const err = $("#siErr");
  err.style.display = "none";
  const email = $("#siEmail").value.trim(),
    pw = $("#siPw").value;
  if (!email || !pw) {
    err.textContent = "Enter email and password.";
    err.style.display = "block";
    return;
  }
  $("#siBtn").disabled = true;
  try {
    await doSignIn(email, pw);
    toast("Karibu tena, " + SESSION.name.split(" ")[0] + "!", "i-check");
    /* an unsigned account finishes the safety check before anything else */
    if (typeof onbDone === "function" && !onbDone() && SESSION.role !== "admin") {
      location.assign(onbWelcomeURL());
      return;
    }
    /* back to whatever sent them here — a lesson room, most often */
    const next = siNext();
    if (next) {
      location.assign(next);
      return;
    }
    go(SESSION.role === "tutor" ? "tspace" : SESSION.role === "admin" ? "admin" : "dashboard");
  } catch (e) {
    err.textContent = e.message;
    err.style.display = "block";
  }
  $("#siBtn").disabled = false;
});
