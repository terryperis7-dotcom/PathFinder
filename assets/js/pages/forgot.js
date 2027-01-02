/* /forgot.html — password help.

   Two real paths, and the page never pretends they are the same one:

   • hosted (Supabase configured) — a one-time link is emailed. The request is
     sent whether or not the address has an account, because answering
     differently would turn this box into a way of finding out who is enrolled.

   • this device (no server configured) — accounts live in this browser's
     storage, so there is no inbox to send to. The owner can set a new password
     here, with the trade-off stated on the page: whoever holds the device can
     do the same, which is exactly why accounts on a device with no server are
     not for real learners. */

const fgCard = $("#fgCard");

function fgPaint(html) {
  if (fgCard) fgCard.innerHTML = html;
}

function fgError(msg) {
  const box = $("#fgErr");
  if (!box) return;
  box.textContent = msg;
  box.style.display = msg ? "block" : "none";
}

function fgForm() {
  const local = !sb.enabled();
  fgPaint(`<h3 style="font-size: 22px; margin-bottom: 6px">${local ? "Set a new password" : "Email me a reset link"}</h3>
    <p class="tiny muted" style="margin: 0 0 14px">${
      local
        ? "This copy of PathFinder is running without a server, so the account is in this browser and we can reset it right here."
        : "We send one link, good for an hour. Nothing is said about whether the address is registered."
    }</p>
    <label class="flab" for="fgEmail">Email</label>
    <input class="input" id="fgEmail" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" />
    <div id="fgErr" class="alert-red" style="display: none; margin-top: 12px"></div>
    <button class="btn btn-lime btn-block" id="fgBtn" style="margin-top: 16px">${
      local ? "Continue" : "Send the link"
    }</button>
    <div style="text-align: center; margin-top: 14px; font-size: 13.5px; color: var(--muted)">
      <a href="signin.html" style="font-weight: 700">Back to sign in</a>
    </div>
    <div class="alert-violet" style="margin-top: 14px; font-size: 12.5px">
      ${ic("i-info", "sm")} ${
        local
          ? "Only accounts created on this device are reachable from here."
          : "No confirmation email is involved — this only opens the reset link."
      }
    </div>`);
  $("#fgBtn").addEventListener("click", fgSubmit);
  $("#fgEmail").addEventListener("keydown", (e) => {
    if (e.key === "Enter") fgSubmit();
  });
  if (window.matchMedia && window.matchMedia("(min-width: 721px)").matches) $("#fgEmail").focus();
}

async function fgSubmit() {
  const email = ($("#fgEmail").value || "").trim();
  const btn = $("#fgBtn");
  fgError("");
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    fgError("Enter the email address on the account.");
    return;
  }
  btn.disabled = true;
  try {
    if (sb.enabled()) {
      await sb.resetPassword(email);
      fgSent(email);
    } else {
      const acc = (typeof ACCOUNTS !== "undefined" ? ACCOUNTS : []).find(
        (a) => a.email.toLowerCase() === email.toLowerCase()
      );
      if (!acc) {
        fgError("No account with that email on this device. Create one from the sign-in page.");
        return;
      }
      /* a row left by an older build that opened with no password at all:
         there is no password here to change, and the page says so */
      if (acc.demo) {
        fgError("That account has no password on this device, so there is nothing to reset.");
        return;
      }
      fgLocalForm(email, acc);
    }
  } catch (e) {
    fgError(e.message || "Could not send the link");
  } finally {
    btn.disabled = false;
  }
}

function fgSent(email) {
  const shown = String(email || "")
    .replace(/^(.).*(@.*)$/, "$1•••$2")
    .replace(/•+/g, "•••");
  fgPaint(`<h3 style="font-size: 22px; margin-bottom: 8px">${ic("i-check", "sm")} Link sent</h3>
    <p class="small" style="margin: 0 0 12px">
      If <b>${esc(shown)}</b> has an account, a reset link is on its way. It is good for one hour and one use.
    </p>
    <p class="tiny muted" style="margin: 0 0 16px">
      Nothing arrived? Check the spam folder first — then try again in a minute. We do not say whether an address is
      registered, so this message looks the same either way.
    </p>
    <button class="btn btn-ghost btn-block" id="fgAgain">Send another link</button>
    <div style="text-align: center; margin-top: 14px; font-size: 13.5px; color: var(--muted)">
      <a href="signin.html" style="font-weight: 700">Back to sign in</a>
    </div>`);
  $("#fgAgain").addEventListener("click", fgForm);
}

function fgLocalForm(email, acc) {
  fgPaint(`<h3 style="font-size: 22px; margin-bottom: 6px">New password for ${esc(acc.name || email)}</h3>
    <p class="tiny muted" style="margin: 0 0 14px">${esc(email)} · this account is stored in this browser.</p>
    <label class="flab" for="fgPw">New password</label>
    <input class="input" id="fgPw" type="password" autocomplete="new-password" placeholder="At least 8 characters" />
    <label class="flab" for="fgPw2" style="margin-top: 12px">Again</label>
    <input class="input" id="fgPw2" type="password" autocomplete="new-password" placeholder="Repeat it" />
    <div id="fgErr" class="alert-red" style="display: none; margin-top: 12px"></div>
    <button class="btn btn-lime btn-block" id="fgSave" style="margin-top: 16px">Save the new password</button>
    <div style="text-align: center; margin-top: 14px; font-size: 13.5px; color: var(--muted)">
      <a href="signin.html" style="font-weight: 700">Back to sign in</a>
    </div>
    <div class="alert-violet" style="margin-top: 14px; font-size: 12.5px">
      ${ic("i-shield", "sm")} Anyone holding this device can do this too. That is fine for a practice
      account on a phone with no server and not fine for a real one — real accounts get the emailed link instead.
    </div>`);
  const save = async () => {
    const a = $("#fgPw").value;
    const b = $("#fgPw2").value;
    fgError("");
    if (a.length < 8) return fgError("Use at least eight characters.");
    if (a !== b) return fgError("The two entries do not match.");
    $("#fgSave").disabled = true;
    try {
      await localSetPassword(email, a);
      fgPaint(`<h3 style="font-size: 22px; margin-bottom: 8px">${ic("i-check", "sm")} Password changed</h3>
        <p class="small" style="margin: 0 0 16px">Sign in with the new password. Nothing else about the account changed.</p>
        <a class="btn btn-lime btn-block" href="signin.html">Go to sign in</a>`);
    } catch (e) {
      fgError(e.message);
      $("#fgSave").disabled = false;
    }
  };
  $("#fgSave").addEventListener("click", save);
  $("#fgPw2").addEventListener("keydown", (e) => {
    if (e.key === "Enter") save();
  });
  $("#fgPw").focus();
}

fgForm();
reveal();
