/* /signin.html - password sign-in, plus one clearly-marked door into the demo.
   On a real deployment the demo is not a set of accounts waiting for you: the
   block is relabelled, it says plainly that nothing in it is real, and the three
   demonstration accounts are only written to this device when the button is
   pressed. A signed-in real learner never sees them anywhere. */
(() => {
  const live = typeof pfLiveDeploy === "function" && pfLiveDeploy();
  const block = document.getElementById("siDemoBlock");
  if (!block) return;
  if (!live) return; /* the local build keeps its original wording */
  block.innerHTML =
    '<span class="eyebrow">Explore the demo</span>' +
    '<p class="tiny muted" style="margin:6px 0 8px">A guided tour with three demonstration accounts. ' +
    "<b>Nothing here is real</b> — no lesson, no payment, no message leaves this device, and your own account is untouched.</p>" +
    '<div class="demo-row">' +
    '<button class="demo-btn" data-demo="student"><svg class="ic"><use href="#i-cap"/></svg>Student<small>Wanjiku M.</small></button>' +
    '<button class="demo-btn" data-demo="tutor"><svg class="ic"><use href="#i-users"/></svg>Tutor<small>Brian O.</small></button>' +
    '<button class="demo-btn" data-demo="admin"><svg class="ic"><use href="#i-shield"/></svg>Admin<small>Terry P.</small></button>' +
    "</div>" +
    '<p class="tiny muted" style="margin:10px 0 0">Leave the tour with <b>Sign out</b>; your real account is exactly as you left it.</p>';
})();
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
    ? "<b>Supabase connected.</b> Credentials are checked against your project. Accounts created earlier in this browser while it was in demo mode stay on this device — use the demo buttons for those."
    : "<b>Local demo mode.</b> Accounts are stored in this browser with PBKDF2-hashed passwords. Add Supabase keys to go live.";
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
