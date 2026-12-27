/* Shown when a page needs a role the current visitor does not have. */
/* A locked workspace offers the way in. On a live deployment that is "sign in"
   and nothing else — no one-click demo tour, because there is no demo account
   there to tour and offering one would be a lie about what this site is. */
function lockedHTML(role){
  const demo = typeof pfLiveDeploy === "function" && pfLiveDeploy();
  return `<div class="empty" style="max-width:600px;margin:34px auto">${ic("i-lock")}<b style="display:block;color:var(--pine3);font-family:var(--font-d);margin-bottom:6px;font-size:18px">The ${role} ${role==="admin"?"console":"workspace"} needs ${role==="admin"?"an":"a"} ${role} account</b><p class="small" style="max-width:420px;margin:0 auto 18px">${demo?"Sign in to your account.":"Sign in, or take the one-click demo tour."}</p><div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">${demo?"":`<button class="btn btn-lime" data-demo="${role}">${ic("i-spark","sm")} Use demo ${role}</button>`}<button class="btn btn-${demo?"lime":"line"}" data-nav="signin">${demo?"Sign in":"Sign in"}</button></div></div>`;
}
