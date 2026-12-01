/* /reset.html — where the emailed link lands.

   Supabase puts the recovery token in the fragment (#access_token=…&type=recovery)
   so it never reaches a server log. With no token there is nothing to change,
   and the page says that instead of showing a form that cannot work. */

const rsCard = $("#rsCard");

function rsPaint(html) {
  if (rsCard) rsCard.innerHTML = html;
}
function rsError(msg) {
  const box = $("#rsErr");
  if (!box) return;
  box.textContent = msg;
  box.style.display = msg ? "block" : "none";
}

function rsToken() {
  const fromHash = new URLSearchParams((location.hash || "").replace(/^#/, ""));
  const fromQuery = new URLSearchParams(location.search || "");
  return {
    token: fromHash.get("access_token") || fromQuery.get("access_token") || "",
    type: fromHash.get("type") || fromQuery.get("type") || "",
    error: fromHash.get("error_description") || fromQuery.get("error_description") || ""
  };
}

function rsNoToken(why) {
  rsPaint(`<h3 style="font-size: 22px; margin-bottom: 8px">This link cannot be used</h3>
    <p class="small" style="margin: 0 0 14px">${esc(why || "Open the link from the email itself — the code it carries lasts one hour and works once.")}</p>
    <a class="btn btn-lime btn-block" href="forgot.html">Send a new link</a>
    <div style="text-align: center; margin-top: 14px; font-size: 13.5px; color: var(--muted)">
      <a href="signin.html" style="font-weight: 700">Back to sign in</a>
    </div>`);
}

function rsForm(token, email) {
  rsPaint(`<h3 style="font-size: 22px; margin-bottom: 6px">New password</h3>
    <p class="tiny muted" style="margin: 0 0 14px">${email ? esc(email) + " · " : ""}Eight characters or more. This ends any other session on the account.</p>
    <label class="flab" for="rsPw">New password</label>
    <input class="input" id="rsPw" type="password" autocomplete="new-password" placeholder="At least 8 characters" />
    <label class="flab" for="rsPw2" style="margin-top: 12px">Again</label>
    <input class="input" id="rsPw2" type="password" autocomplete="new-password" placeholder="Repeat it" />
    <div id="rsErr" class="alert-red" style="display: none; margin-top: 12px"></div>
    <button class="btn btn-lime btn-block" id="rsBtn" style="margin-top: 16px">Save the new password</button>
    <div style="text-align: center; margin-top: 14px; font-size: 13.5px; color: var(--muted)">
      <a href="signin.html" style="font-weight: 700">Back to sign in</a>
    </div>`);
  const save = async () => {
    const a = $("#rsPw").value;
    const b = $("#rsPw2").value;
    rsError("");
    if (a.length < 8) return rsError("Use at least eight characters.");
    if (a !== b) return rsError("The two entries do not match.");
    $("#rsBtn").disabled = true;
    try {
      await sb.updatePassword(token, a);
      /* the recovery token is single-use; drop it out of the address bar */
      try {
        history.replaceState(null, "", location.pathname);
      } catch (e) {
        /* older browser — the token is dead either way */
      }
      rsPaint(`<h3 style="font-size: 22px; margin-bottom: 8px">${ic("i-check", "sm")} Password changed</h3>
        <p class="small" style="margin: 0 0 16px">Sign in with the new one.</p>
        <a class="btn btn-lime btn-block" href="signin.html">Go to sign in</a>`);
      toast("Password updated", "i-check");
    } catch (e) {
      rsError(e.message || "Could not change the password");
      $("#rsBtn").disabled = false;
    }
  };
  $("#rsBtn").addEventListener("click", save);
  $("#rsPw2").addEventListener("keydown", (e) => {
    if (e.key === "Enter") save();
  });
  $("#rsPw").focus();
}

const rs = rsToken();
if (rs.error) rsNoToken(rs.error.replace(/\+/g, " "));
else if (!sb.enabled())
  rsNoToken("This build has no server, so no reset link can be issued. Use Password help to set one in this browser.");
else if (!rs.token) rsNoToken();
else {
  /* the token is checked before the form appears: a link that has expired or
     already been used should say so, not collect two passwords and then fail */
  rsPaint(
    '<h3 style="font-size: 22px; margin-bottom: 8px">Checking the link…</h3><p class="small muted" style="margin: 0">One moment.</p>'
  );
  sb.userFor(rs.token)
    .then((u) => {
      if (!u || !u.id) throw new Error("no user");
      rsForm(rs.token, u.email || "");
    })
    .catch(() => rsNoToken("This link has expired or has already been used. Links work once, within an hour."));
}
reveal();
