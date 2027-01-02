/* Shown when a page needs a role the current visitor does not have.
   Ask 7: there is no demonstration account to tour on any build, so a locked
   workspace offers one thing — signing in as the role it needs. */
function lockedHTML(role) {
  return `<div class="empty" style="max-width:600px;margin:34px auto">${ic("i-lock")}<b style="display:block;color:var(--pine3);font-family:var(--font-d);margin-bottom:6px;font-size:18px">The ${role} ${role === "admin" ? "console" : "workspace"} needs ${role === "admin" ? "an" : "a"} ${role} account</b><p class="small" style="max-width:420px;margin:0 auto 18px">Sign in to your account.</p><div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap"><button class="btn btn-lime" data-nav="signin">${ic("i-lock", "sm")} Sign in</button></div></div>`;
}
