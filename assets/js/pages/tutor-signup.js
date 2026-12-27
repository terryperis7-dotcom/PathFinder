/* /tutor/signup.html — the tutor door.
   ------------------------------------------------------------------
   Two doors, chosen by the person, not by an admin: a learner signs up on
   signup.html, a tutor signs up here. Signing up as a tutor writes
   role = 'tutor' and, in the same transaction, the unverified tutor_profiles
   row the directory reads — so the person is findable by learners on the day
   they join (marked "waiting on verification") instead of being invisible until
   somebody in the console remembers to promote them.

   Nothing here can create an admin. The database refuses that from a browser,
   whatever this file sends. */
const tsSubjects = new Set();
if ($("#suCounty"))
  $("#suCounty").innerHTML = COUNTIES.map((c) => `<option${c === "Nairobi" ? " selected" : ""}>${c}</option>`).join("");
/* the same list the workspace's "What you teach" chips use, so a tutor sees one
   catalogue in both places */
const TUTOR_SUBJECTS = (() => {
  const base = typeof allKcseSubjects === "function" ? allKcseSubjects() : typeof SUBJECTS !== "undefined" ? SUBJECTS : [];
  const cbe = typeof CBE_CORE !== "undefined" ? CBE_CORE : [];
  const extra = ["Integrated Science", "Business Studies", "Computer Studies", "Home Science"];
  return [...new Set([].concat(base, cbe, extra))].sort();
})();
if ($("#tsSubjects"))
  $("#tsSubjects").innerHTML = TUTOR_SUBJECTS.map(
    (s) => `<button type="button" class="subj-chip" data-sub="${esc(s)}" aria-pressed="false">${esc(s)}</button>`
  ).join("");
$$("#tsSubjects [data-sub]").forEach((b) =>
  b.addEventListener("click", () => {
    const sub = b.dataset.sub;
    if (tsSubjects.has(sub)) tsSubjects.delete(sub);
    else tsSubjects.add(sub);
    b.classList.toggle("on", tsSubjects.has(sub));
    b.setAttribute("aria-pressed", String(tsSubjects.has(sub)));
  })
);

$("#tsBtn").addEventListener("click", async () => {
  const err = $("#suErr");
  err.style.display = "none";
  const name = $("#suName").value.trim(),
    email = $("#suEmail").value.trim(),
    pw = $("#suPw").value,
    county = $("#suCounty").value,
    rate = Math.min(2500, Math.max(300, Math.round(Number($("#tsRate").value) || 450)));
  if (!name) return fail("Enter your full name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("That email doesn't look right.");
  if (pw.length < 6) return fail("Password needs 6+ characters.");
  if (!tsSubjects.size) return fail("Pick at least one subject you teach.");
  if (!$("#suConsent").checked) return fail("Accept the Terms & Data Protection consent.");
  function fail(msg) {
    err.textContent = msg;
    err.style.display = "block";
  }
  $("#tsBtn").disabled = true;
  try {
    await doSignUp({
      name,
      email,
      pw,
      role: "tutor",
      county,
      subjects: [...tsSubjects],
      rate
    });
    toast("Tutor account created — karibu!", "i-check");
    /* the safety documents and the signature come before the workspace */
    if (typeof onbDone === "function" && !onbDone()) {
      location.assign(onbWelcomeURL());
      return;
    }
    go("tspace");
  } catch (e) {
    if (e && e.code === "confirm_email") {
      const panel = $("#suPanel");
      panel.style.display = "block";
      panel.innerHTML = `<b>${ic("i-info", "sm")} Email confirmation is switched on in this Supabase project</b>
        <p class="tiny" style="margin:6px 0 0">Your account exists. Open the email Supabase just sent you and sign in — or, as the project owner, turn confirmation off under <b>Authentication → Sign In / Providers → Email</b>.</p>`;
      toast("Account created — email confirmation is required by the project", "i-info", true);
    } else {
      fail(e.message);
    }
  }
  $("#tsBtn").disabled = false;
});
