/* M-Pesa (Daraja) in the page.
 *
 * One mode: live. The Daraja functions answer, the learner gets a real STK
 * prompt and the receipt is the one Safaricom returns. There is no simulator
 * any more (Ask 7): a deployment without Daraja keys says payments are not
 * switched on and offers no button, because a "Pay · demo" that moves a session
 * to Paid without money is a demonstration of a payment, not a payment.
 *
 * Either way the browser never decides the amount. The price comes from the
 * session (rate × minutes used), the row is written server-side, and the card
 * only shows a receipt when one exists. A successful payment moves the session
 * from Ended to Paid through pfMove(), the one writer of a phase — the same
 * move the database makes on a real callback (payments_settle in schema.sql).
 *
 * Modes are decided in pfPayMode(), never per button, so a page cannot show a
 * demo path where a real prompt was available.
 */
const PF_PAY = { cfg: null, cfgAt: 0, rows: {}, timers: {} };

/* Mirrors supabase/functions/_shared/daraja.ts normaliseMsisdn(). Kept in step by
   tests/mpesa.test.js, which runs both over the same samples. */
function pfPayNormalise(raw) {
  const d = String(raw || "").replace(/[^\d]/g, "");
  if (/^0(7|1)\d{8}$/.test(d)) return "254" + d.slice(1);
  if (/^(7|1)\d{8}$/.test(d)) return "254" + d;
  if (/^254(7|1)\d{8}$/.test(d)) return d;
  if (/^00254(7|1)\d{8}$/.test(d)) return d.slice(2);
  return null;
}
function pfPayMask(msisdn) {
  const n = String(msisdn || "");
  return n.length < 9 ? "•••" : n.slice(0, 4) + "•••" + n.slice(-3);
}

/* The quoted price is the tutor's hourly rate applied to the minutes this
   session used (or to the agreed length if it never ran). The server works the
   same sum out from the timestamps in the bookings row and is the one that wins;
   see pfSessFee() in session.js and amountForSession() in _shared/rules.ts. */
function pfPayAmount(b) {
  if (typeof pfSessFee === "function") return pfSessFee(b);
  const t = (typeof findTutor === "function" ? findTutor(b && b.tutorId) : null) || {};
  const n = Math.round(Number(t.rate));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function pfPayRow(bid) {
  return PF_PAY.rows[String(bid)] || null;
}
function pfPaySet(bid, patch) {
  const k = String(bid);
  PF_PAY.rows[k] = Object.assign({}, PF_PAY.rows[k] || {}, patch);
  return PF_PAY.rows[k];
}

function pfPayTutorName(b) {
  const t = (typeof findTutor === "function" ? findTutor(b && b.tutorId) : null) || {};
  return t.name || (b && b.tutor) || "Tutor";
}

/* live | unconfigured | asking | unreachable — the deployment's answer, not
   the page's.

   `unreachable` is its own answer on purpose. It used to fall through to a
   simulator, so one failed call to the payment function put a demo button on a
   session that was wired to real Daraja. A check that did not arrive must never
   be read as "no Daraja keys", and `unconfigured` is a statement only the
   server can make: it answered, and it has no keys. */
function pfPayMode() {
  if (!sb.enabled()) return "unconfigured"; /* no backend at all: nothing can be charged */
  const cfg = PF_PAY.cfg;
  if (!cfg) return "asking";
  if (cfg.mode === "unreachable" || cfg.mode === "unknown") return "unreachable";
  return cfg.configured ? "live" : "unconfigured";
}
/* Safaricom's test system or the real one. The two behave the same and charge
   differently, and a screen that says "live" on a sandbox is a screen that makes
   somebody nervous about a shilling that does not exist. `sandbox` is the answer
   whenever anything is unclear: it is the safe assumption to show. */
function pfPayEnv() {
  const cfg = PF_PAY.cfg;
  return cfg && cfg.mode === "production" ? "production" : "sandbox";
}
/* A receipt is something Safaricom issues, and nothing else prints one. A
   receipt an older build made up ("DEMO260101ABCD") is not a receipt: it is
   ignored here and removed from the device on sight (core.js). */
function pfHasReceipt(b) {
  const code = b ? pfReceiptFor(b).code : "";
  return Boolean(code) || (Boolean(b) && pfPayMode() === "live");
}

/* One question per page visit: is this deployment able to take money? */
async function pfPayConfig(force) {
  if (!sb.enabled()) return { configured: false, mode: "unconfigured" };
  if (!force && PF_PAY.cfg && Date.now() - PF_PAY.cfgAt < 60000) return PF_PAY.cfg;
  try {
    const cfg = await sb.fn("pay", { op: "health" });
    PF_PAY.cfg = cfg && typeof cfg.configured === "boolean" ? cfg : { configured: false, mode: "unknown" };
  } catch (e) {
    PF_PAY.cfg = { configured: false, mode: "unreachable" };
  }
  PF_PAY.cfgAt = Date.now();
  return PF_PAY.cfg;
}

/* ---------- the panel on a session card ----------
   One line per phase. The pay button only exists in Ended; before that the card
   says why, and after that it carries the receipt. */
function pfPayPanel(b) {
  if (!b || meRole() !== "student") return "";
  const phase = pfPhase(b);
  const row = pfPayRow(b.id);
  const amount = pfPayAmount(b);
  const price = amount ? "KES " + amount : "the tutor's rate";
  const state = (row && row.status) || null;
  const mode = pfPayMode();

  if (phase === "Refunded") {
    return `<div class="pay-line ok"><span class="chip green" style="font-size:9.5px">${ic("i-check", "sm")} Refunded</span>
      <span class="tiny">An admin approved the refund${b.refundNote ? " · " + esc(b.refundNote) : ""}. The reversal is issued from the server to the number that paid.</span></div>`;
  }
  if (phase === "Refund requested") {
    const left = pfRefundHoursLeft(b);
    return `<div class="pay-line"><span class="chip amber" style="font-size:9.5px">${ic("i-clock", "sm")} Refund asked</span>
      <span class="tiny">${esc(b.refundReason || "")} · an admin decides ${left === null ? "within 3 days" : left > 0 ? "in the next " + left + " hours" : "— the 3 days are up, it goes to a senior admin"}</span></div>`;
  }
  if (typeof pfPayPaid === "function" && pfPayPaid(b)) {
    const receipt = (row && row.receipt) || b.receipt || "";
    const inAdvance = !pfIsPaid(b);
    return `<div class="pay-line ok"><span class="chip green" style="font-size:9.5px">${ic("i-check", "sm")} ${inAdvance ? "Paid · room unlocked" : "Paid"}</span>
      <span class="tiny">${esc(price)}${receipt ? " · receipt " + esc(receipt) : ""}${
        inAdvance ? " · the call opens when you both join; PathFinder pays the tutor at the end of the week." : ""
      }</span></div>`;
  }
  if (state === "pending" || state === "sent") {
    return `<div class="pay-line"><span class="chip amber" style="font-size:9.5px">${ic("i-clock", "sm")} Waiting</span>
      <span class="tiny">${esc((row && row.message) || "Prompt sent to " + ((row && row.masked) || "your phone") + ". Enter your M-Pesa PIN.")}</span>
      ${mode === "live" ? `<button class="btn btn-ghost btn-sm" data-pay-check="${b.id}">${ic("i-refresh", "sm")} Check</button>` : ""}</div>`;
  }
  if (state === "cancelled" || state === "failed" || state === "timeout") {
    const why = (row && row.message) || "Nothing was charged.";
    return `<div class="pay-line bad"><span class="chip red" style="font-size:9.5px">${ic("i-x", "sm")} Not paid</span>
      <span class="tiny">${esc(why)}</span>
      <button class="btn btn-lime btn-sm" data-pay-start="${b.id}">${ic("i-coins", "sm")} Try again</button></div>`;
  }
  if (phase === "Requested")
    return `<div class="pay-line"><span class="chip amber" style="font-size:9.5px">${ic("i-clock", "sm")} Quoted ${esc(price)}</span>
      <span class="tiny">The tutor agrees the length when they accept; you pay then, and that payment opens the call. Nothing is charged now.</span></div>`;
  if (phase === "Declined" || phase === "Cancelled")
    return `<div class="pay-line"><span class="chip" style="font-size:9.5px">${ic("i-info", "sm")} ${esc(pfPhaseWord(phase))}</span>
      <span class="tiny">No payment is due for this session.</span></div>`;

  const st = pfSessState(b);
  if (phase === "Running" || st === "running" || st === "overtime") {
    const left = st === "overtime" ? "time is up" : pfSessClockText(b);
    return `<div class="pay-line"><span class="chip lime" style="font-size:9.5px">${ic("i-clock", "sm")} In session · ${esc(left)}</span>
      <span class="tiny">The fee follows the minutes used: ${esc(pfSessUsedMin(b))} minute${pfSessUsedMin(b) === 1 ? "" : "s"} so far${pfSessFeeSoFar(b) ? " · KES " + esc(pfSessFeeSoFar(b)) : ""}. At the end you sign it complete or ask for a refund.</span></div>`;
  }
  /* Confirmed: this is the moment the money moves. The learner pays PathFinder,
     the room asks the database whether it has been paid, and the tutor is paid
     out at the end of the week. */
  if (phase === "Confirmed" || phase === "Running") {
    if (mode === "live")
      return `<div class="pay-line"><span class="chip lime" style="font-size:9.5px">${ic("i-coins", "sm")} ${esc(price)}</span>
        <span class="tiny">The tutor has accepted. Pay now and the room opens — PathFinder holds it and pays the tutor at the end of the week.</span>
        <button class="btn btn-lime btn-sm" data-pay-start="${b.id}">${ic("i-coins", "sm")} Pay ${esc(price)}</button></div>`;
    if (mode === "unconfigured")
      return `<div class="pay-line"><span class="chip amber" style="font-size:9.5px">${ic("i-info", "sm")} ${esc(price)}</span>
        <span class="tiny">The tutor has accepted, but payments are not switched on for this deployment yet, so nothing can be paid here — and nothing has been charged.</span></div>`;
    if (mode === "unreachable")
      return `<div class="pay-line bad"><span class="chip amber" style="font-size:9.5px">${ic("i-info", "sm")} Payment service unreachable</span>
        <span class="tiny">The payment function did not answer, so this card cannot offer a prompt yet. Nothing has been charged.</span>
        <button class="btn btn-ghost btn-sm" data-pay-retry="${b.id}">${ic("i-refresh", "sm")} Retry</button></div>`;
    return `<div class="pay-line"><span class="chip" style="font-size:9.5px">${ic("i-coins", "sm")} ${esc(price)}</span>
      <span class="tiny">Checking how this deployment takes payments…</span></div>`;
  }

  /* Ended: the money surface, and the two things a learner can actually say
     about the session they just sat through. Paying and signing are one press,
     because a signature on an unpaid session is a signature on nothing. */
  if (phase === "Ended") {
    const pay =
      mode === "live"
        ? `<button class="btn btn-lime btn-sm" data-pay-start="${b.id}">${ic("i-coins", "sm")} Pay ${esc(price)}</button>`
        : mode === "unreachable"
          ? `<button class="btn btn-ghost btn-sm" data-pay-retry="${b.id}">${ic("i-refresh", "sm")} Retry the payment check</button>`
          : mode === "unconfigured"
            ? ""
            : `<span class="chip" style="font-size:9.5px">${ic("i-clock", "sm")} Checking…</span>`;
    return `<div class="pay-line"><span class="chip lime" style="font-size:9.5px">${ic("i-coins", "sm")} ${esc(price)}</span>
      <span class="tiny">The session has ended. Pay and sign it complete, or ask for a refund if the tutor was not teaching — an admin decides within 3 days.${mode === "unconfigured" ? " Payments are not switched on for this deployment yet, so there is nothing to pay here. <b>Nothing has been charged.</b>" : mode === "unreachable" ? " The payment service did not answer, so nothing is being offered until it does. Check your connection and retry." : ""}</span>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
        ${pay}
        <button class="btn btn-ghost btn-sm" data-sign-done="${b.id}">${ic("i-check", "sm")} Sign complete</button>
        <button class="btn btn-ghost btn-sm" data-refund-ask="${b.id}">${ic("i-flag", "sm")} Ask for a refund</button>
      </div></div>`;
  }

  if (mode === "live")
    return `<div class="pay-line"><span class="chip lime" style="font-size:9.5px">${ic("i-coins", "sm")} ${esc(price)}</span>
      <span class="tiny">Pay by M-Pesa. The receipt lands on this card, and PathFinder pays the tutor at the end of the week.</span>
      <button class="btn btn-lime btn-sm" data-pay-start="${b.id}">${ic("i-coins", "sm")} Pay with M-Pesa</button></div>`;
  if (mode === "asking")
    return `<div class="pay-line"><span class="chip" style="font-size:9.5px">${ic("i-coins", "sm")} ${esc(price)}</span>
      <span class="tiny">Checking how this deployment takes payments…</span></div>`;
  if (mode === "unreachable")
    return `<div class="pay-line bad"><span class="chip amber" style="font-size:9.5px">${ic("i-info", "sm")} Payment service unreachable</span>
      <span class="tiny">The payment function did not answer, so this card cannot offer a prompt yet. Nothing has been charged.</span>
      <button class="btn btn-ghost btn-sm" data-pay-retry="${b.id}">${ic("i-refresh", "sm")} Retry</button></div>`;
  return `<div class="pay-line"><span class="chip" style="font-size:9.5px">${ic("i-info", "sm")} ${esc(price)}</span>
    <span class="tiny">Payments are not switched on for this deployment yet, so there is nothing to pay here. <b>Nothing has been charged.</b></span></div>`;
}

/* ---------- asking for a refund ----------
   One box, one reason, and the deadline stated before the button is pressed.
   The request is recorded against the booking and lands in the admin console;
   the money is not touched here. */
function pfRefundModal(b) {
  const amount = pfPayAmount(b);
  /* Ask 9: the arithmetic before the question — what is in dispute, what the
     tutor has earned for the time used, and what PathFinder's cut would do to
     it. The commission comes out of the tutor's share, never the learner's. */
  const q = typeof pfRefundQuote === "function" ? pfRefundQuote(b, "learner") : null;
  const paid = q && q.paid ? q.paid : amount;
  const maths =
    q && paid
      ? `<div class="cal-money" style="margin-bottom:4px">
           <div><span>You paid</span><b>KES ${Math.round(paid).toLocaleString()}</b></div>
           ${
             q.earned
               ? `<div><span>Time used (${q.used} min) — the tutor earned</span><b>KES ${Math.round(q.earned).toLocaleString()}</b></div>`
               : ""
           }
           <div><span>PathFinder's ${q.commissionPct}% (from the tutor's share)</span><b>not charged to you</b></div>
           <div class="tot"><span>In dispute, before any decision</span><b>KES ${Math.round(paid).toLocaleString()}</b></div>
         </div>
         <p class="tiny muted" style="margin-bottom:6px">An admin decides the whole figure — a full refund, a partial one for the time used, or a decision that the lesson ran. Nothing is deducted from you for asking.</p>`
      : "";
  openModal(`<div style="display:flex;gap:12px;align-items:center;margin-bottom:8px">
      <span class="tile tone-rose">${ic("i-flag", "lg")}</span>
      <div style="flex:1;min-width:0"><h3 style="font-size:18px">Ask for a refund</h3>
        <p class="tiny muted">${esc(b.subject || "Session")}${amount ? " · KES " + amount : ""}. An admin reads this, asks the tutor, and decides within 3 days.</p></div>
      <button class="modal-x" data-close>${ic("i-x")}</button></div>
    ${maths}
    <label class="flab" for="refundWhy">What went wrong</label>
    <textarea class="input" id="refundWhy" rows="3" placeholder="e.g. the tutor joined 25 minutes late and left early"></textarea>
    <div id="refundErr" class="alert-red" style="display:none;margin-top:10px"></div>
    <div class="alert-violet" style="margin-top:12px;font-size:12.5px">${ic("i-info", "sm")}
      A refund is a money movement, so it is decided and issued on the server. If the tutor did teach, the admin will confirm that with you instead.</div>
    <div style="display:flex;gap:10px;margin-top:16px"><button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-lime" id="refundGo" style="margin-left:auto">${ic("i-send", "sm")} Send the request</button></div>`);
  const go = () => {
    const err = $("#refundErr");
    const r = pfRequestRefund(b, ($("#refundWhy") || {}).value || "");
    if (!r.ok) {
      if (err) {
        err.textContent = r.why;
        err.style.display = "block";
      } else toast(r.why, "i-info", true);
      return;
    }
    closeModal();
    if (typeof renderMySessions === "function") renderMySessions();
    toast("Refund requested — an admin decides within 3 days", "i-flag");
  };
  const g = $("#refundGo");
  if (g) g.addEventListener("click", go);
}

/* ---------- a live test of the connection, with no session ----------
   "Does Daraja actually reach a phone?" is a question the person running this
   has to be able to answer before trusting anything else, and they may have no
   booking to hang it on. This sends KES 1 to a number you type, records that it
   was a test, and never touches a session or a settlement. With no keys there is
   nothing to test: the card says so and offers no button. */
function pfPayTestPanel() {
  const mode = typeof pfPayMode === "function" ? pfPayMode() : "unconfigured";
  const last = S.payTest || null;
  if (mode !== "live") {
    return `<section class="card" id="payTestCard">
    <div class="sec-head"><div><h3>Test the M-Pesa connection</h3>
      <p class="tiny muted">One shilling, no session attached. This is how you find out whether the prompt reaches a phone before trusting a real lesson payment.</p></div>
      <span class="chip amber">Not configured</span></div>
    <p class="tiny muted">${ic("i-info", "sm")} ${
      mode === "unreachable" || mode === "asking"
        ? "The payment service did not answer, so there is nothing to test yet. Check the connection and reload."
        : "This deployment has no Daraja keys, so no prompt can be sent. Nothing is charged and nothing is simulated."
    }</p>
  </section>`;
  }
  return `<section class="card" id="payTestCard">
    <div class="sec-head"><div><h3>Test the M-Pesa connection</h3>
      <p class="tiny muted">One shilling, no session attached. This is how you find out whether the prompt reaches a phone before trusting a real lesson payment.</p></div>
      <span class="chip ${mode === "live" && pfPayEnv() === "production" ? "green" : "amber"}">${
        mode !== "live" ? "Simulated" : pfPayEnv() === "production" ? "Live Daraja" : "Sandbox"
      }</span></div>
    <div class="paytest-row">
      <input class="input" id="payTestPhone" type="tel" inputmode="numeric" placeholder="0712 345 678" aria-label="Safaricom number" style="max-width:220px">
      <button class="btn btn-lime" id="payTestGo">${ic("i-send", "sm")} Send KES 1</button>
      ${last && last.mode === "live" ? `<span class="tiny muted">Last: <b>${esc(last.masked || "masked")}</b> · ${esc(last.state)}${last.at ? " · " + esc(new Date(last.at).toLocaleTimeString()) : ""}</span>` : ""}
    </div>
    <div id="payTestOut" class="paytest-out" role="status"></div>
    <p class="tiny muted" style="margin-top:8px">${ic("i-shield", "sm")} ${
      pfPayEnv() === "sandbox"
        ? "Safaricom's sandbox: no real money moves. The prompt does not ring a phone — approve it in the Daraja portal's simulator, and the callback comes back to this deployment exactly as it would in production. The amount is fixed at KES 1 on the server."
        : "The amount is fixed at KES 1 on the server; this button cannot ask for any other figure."
    }</p>
  </section>`;
}
async function pfPayTest() {
  const out = $("#payTestOut");
  const say = (m, bad) => {
    if (!out) return;
    out.textContent = m;
    out.className = "paytest-out" + (bad ? " bad" : "");
  };
  const raw = ($("#payTestPhone") && $("#payTestPhone").value) || "";
  const msisdn = pfPayNormalise(raw);
  if (!msisdn) return say("Enter a Safaricom number, for example 0712 345 678.", true);
  const masked = pfPayMask(msisdn);
  const btn = $("#payTestGo");
  if (btn) btn.disabled = true;
  say("Asking Safaricom for a prompt to " + masked + "…");
  const mode = typeof pfPayMode === "function" ? pfPayMode() : "unconfigured";
  if (mode !== "live") {
    if (btn) btn.disabled = false;
    return say("Payments are not switched on for this deployment yet — no prompt was sent and nothing was charged.", true);
  }
  try {
    const r = await sb.fn("pay", { phone: msisdn, test: true });
    S.payTest = { masked, state: "sent", at: Date.now(), mode: "live" };
    save();
    say("Sent. Check the phone for the M-Pesa prompt (KES 1).", false);
  } catch (e) {
    S.payTest = { masked, state: "failed", at: Date.now(), mode: "live" };
    save();
    say("Not sent: " + pfPayWhy(e), true);
  }
  if (btn) btn.disabled = false;
}

/* ---------- why a prompt did not go ----------
   Safaricom's own sentence for a broken callback address is "Bad Request -
   Invalid CallBackURL": no URL, no rule, no way to tell whether the secret is
   wrong, missing, or merely unfashionable — and nothing to do about it from a
   phone. Worse, a deployment can be running a month-old copy of the function,
   which is what produces that line with none of the detail the current function
   adds. So the page names the fault and the one command that fixes it, and it
   never prints Safaricom's line on its own. */
function pfPayWhy(e) {
  const code = (e && e.code) || "";
  const said = String((e && e.message) || "");
  const deploy = "supabase functions deploy pay";
  if (code === "not_configured") {
    return "M-Pesa is not switched on for this deployment yet — the server has no Daraja keys. Nothing was charged.";
  }
  if (code === "callback_url" || /invalid\s*callback\s*url/i.test(said)) {
    /* The card used to carry the server's own instruction — "Clear
       MPESA_CALLBACK_URL and the address is built from SUPABASE_URL
       automatically" — which is a note to a developer, printed in front of the
       person paying. It now reads as a sentence to them, and still names the
       address, because that address is the whole diagnosis. */
    const shown = (said.match(/https?:\/\/[^\s"']+/) || [])[0] || "";
    const stale = !code;
    return (
      "The M-Pesa prompt did not start: the address Safaricom is told to reply to " +
      (shown ? "(" + shown + ") " : "") +
      "is not one it will accept. That is a setting on this deployment, not something you did, " +
      "and your number is fine. Nothing was charged. " +
      "Whoever runs PathFinder has to fix it once; the payment will work as soon as they do." +
      (stale ? " The payment function answering looks like an older copy." : "")
    );
  }
  if ((e && (e.status === 502 || e.status === 503 || e.status === 504)) || /bad gateway|failed to fetch|load failed/i.test(said)) {
    return (
      "The M-Pesa function did not answer (" +
      ((e && e.status) || "no response") +
      "). It is either not deployed or it stopped on start — run: " +
      deploy +
      ". Nothing was charged."
    );
  }
  if (code === "unauthenticated") return "Sign in again — the payment needs your own session, not the device's.";
  if (code === "bad_phone") return "That number does not look like Safaricom. Use 07xx xxx xxx or 01xx xxx xxx.";
  if (code === "not_payable" && e && e.paid) return "This session is already paid for, so there is nothing to charge.";
  return said || "Could not start the payment. Nothing was charged.";
}

/* ---------- starting a payment ---------- */
function pfPayModal(b) {
  const amount = pfPayAmount(b);
  const place = amount ? "KES " + amount : "the tutor's rate";
  openModal(`<div style="display:flex;gap:12px;align-items:center;margin-bottom:8px">
      <span class="tile lime">${ic("i-coins", "lg")}</span>
      <div style="flex:1;min-width:0"><h3 style="font-size:18px">Pay ${esc(place)} with M-Pesa</h3>
        <p class="tiny muted">${
          pfPayEnv() === "sandbox" && pfPayMode() === "live"
            ? "This deployment is on Safaricom's <b>sandbox</b>: no real money moves. Approve the prompt in the Daraja portal's simulator."
            : "Safaricom sends the prompt to the number below."
        } The money goes to PathFinder, not to the tutor: the admin pays each tutor at the end of the week for the sessions they actually taught.</p></div>
      <button class="modal-x" data-close>${ic("i-x")}</button></div>
    <label class="flab" for="payPhone">Safaricom number</label>
    <input class="input" id="payPhone" type="tel" inputmode="numeric" autocomplete="tel" placeholder="0712 345 678" />
    <div id="payErr" class="alert-red" style="display:none;margin-top:10px"></div>
    <div class="alert-violet" style="margin-top:12px;font-size:12.5px">${ic("i-shield", "sm")}
      We keep <b>${esc(pfPayMask("254700000000"))}</b>-style masks, never the whole number. The prompt is the only place it is used.</div>
    <div style="display:flex;gap:10px;margin-top:16px"><button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-lime" id="payGo" style="margin-left:auto">${ic("i-send", "sm")} Send the prompt</button></div>`);
  const go = () => pfPayStart(b, ($("#payPhone") && $("#payPhone").value) || "");
  if ($("#payGo")) $("#payGo").addEventListener("click", go);
  if ($("#payPhone"))
    $("#payPhone").addEventListener("keydown", (e) => {
      if (e.key === "Enter") go();
    });
}

async function pfPayStart(b, phoneRaw) {
  const err = $("#payErr");
  const say = (m) => {
    if (err) {
      err.textContent = m;
      err.style.display = m ? "block" : "none";
    } else toast(m, "i-info", true);
  };
  const msisdn = pfPayNormalise(phoneRaw);
  if (!msisdn) return say("Enter a Safaricom number, for example 0712 345 678.");
  const bid = Number(b && b.id);
  /* nothing can be charged against a session that is not a row on the server */
  if (!bid) return say("This session has no database row, so there is nothing to pay against.");
  const btn = $("#payGo");
  if (btn) btn.disabled = true;
  pfPaySet(bid, { status: "pending", message: "Asking Safaricom…", masked: pfPayMask(msisdn) });
  if (typeof renderMySessions === "function") renderMySessions();
  try {
    const r = await sb.fn("pay", { booking_id: bid, phone: msisdn });
    pfPaySet(bid, {
      status: "sent",
      masked: r.masked || pfPayMask(msisdn),
      checkout: r.checkout_request_id,
      amount: r.amount_kes,
      message: r.message || "Check your phone for the M-Pesa prompt."
    });
    closeModal();
    toast("Prompt sent — enter your M-Pesa PIN", "i-coins");
    if (typeof pfEvent === "function") pfEvent("payment_started", { amount: r.amount_kes || 0 });
    pfPayPoll(bid, r.checkout_request_id);
  } catch (e) {
    const code = e && e.code;
    const msg = pfPayWhy(e);
    pfPaySet(bid, { status: code === "not_configured" ? null : "failed", message: msg });
    say(msg);
    if (btn) btn.disabled = false;
  }
  if (typeof renderMySessions === "function") renderMySessions();
  if (typeof renderInbox === "function" && $("#inboxBox")) renderInbox();
}

/* Poll for the answer. The page is only a reader here: the row is written by the
   callback (or by the status function when the callback never came). */
function pfPayPoll(bid, checkoutId) {
  const k = String(bid);
  if (PF_PAY.timers[k]) clearInterval(PF_PAY.timers[k]);
  let n = 0;
  const tick = async () => {
    n++;
    try {
      const r = await sb.fn("pay", { op: "status", checkout_request_id: checkoutId });
      const st = r && r.status;
      if (st && st !== "pending" && st !== "sent") {
        clearInterval(PF_PAY.timers[k]);
        delete PF_PAY.timers[k];
        pfPaySet(bid, { status: st, receipt: r.receipt || "", message: r.message || "" });
        if (st === "success") {
          if (typeof markBookingPaid === "function") markBookingPaid(bid, r.receipt || "");
          toast("Paid — receipt " + (r.receipt || "on the way"), "i-check");
          if (typeof pfEvent === "function") pfEvent("payment_success", { amount: r.amount_kes || 0 });
        } else if (typeof pfEvent === "function") pfEvent("payment_" + st);
        if (typeof renderMySessions === "function") renderMySessions();
        if (typeof renderInbox === "function" && $("#inboxBox")) renderInbox();
      } else {
        pfPaySet(bid, { status: "sent", message: (r && r.message) || "Waiting for Safaricom…" });
        if (typeof renderMySessions === "function" && n % 2 === 0) renderMySessions();
      }
    } catch (e) {
      /* a blip is not an answer: keep waiting until the attempt limit */
      if (n >= 20) {
        clearInterval(PF_PAY.timers[k]);
        delete PF_PAY.timers[k];
        pfPaySet(bid, {
          status: "timeout",
          message: "No answer from Safaricom. If the prompt appeared, check your M-Pesa messages; otherwise try again."
        });
        if (typeof renderMySessions === "function") renderMySessions();
      }
    }
    if (n >= 20 && PF_PAY.timers[k]) {
      clearInterval(PF_PAY.timers[k]);
      delete PF_PAY.timers[k];
    }
  };
  tick();
  PF_PAY.timers[k] = setInterval(tick, 4000);
}

/* The local copy of "this session is paid" — a mirror of the server row, used by
   the card and by the tutor ledger. It is never the proof: the proof is the row
   the server wrote, with a receipt number. */
/* A receipt has landed. What it means depends on where the session is:
 *
 *   Ended              the lesson is over — money moves it to Paid (the move the
 *                      database makes itself in payments_settle)
 *   Confirmed/Running  paid in advance — the row keeps its phase, because the
 *                      lesson has not run, and carries the receipt instead. A
 *                      Confirmed row marked "Paid" would lose its start.
 */
function pfPayMark(b, receipt) {
  if (!b) return b;
  const now = Date.now();
  const done = typeof pfIsPaid === "function" && pfIsPaid(b);
  if (done) return b;
  const ended = b.endedAt || (typeof pfPhase === "function" && pfPhase(b) === "Ended");
  if (ended && typeof pfMove === "function" && pfCanMove(b, "Paid", "system")) {
    pfMove(b, "Paid", { receipt: receipt, by: "system" });
    return b;
  }
  b.prepaid = true;
  b.paidAt = b.paidAt || now;
  if (receipt) b.receipt = receipt;
  save();
  return b;
}

function markBookingPaid(bid, receipt) {
  const b = (S.bookings || []).find((x) => String(x.id) === String(bid));
  if (!b) return;
  pfPayMark(b, receipt);
}

function pfPayWire(root) {
  if (!root) return;
  $$("[data-pay-start]", root).forEach((btn) =>
    btn.addEventListener("click", () => {
      const b = (S.bookings || []).find((x) => String(x.id) === String(btn.dataset.payStart));
      if (b) pfPayModal(b);
    })
  );
  /* the two answers at the end of a session */
  $$("[data-sign-done]", root).forEach((btn) =>
    btn.addEventListener("click", () => {
      const b = (S.bookings || []).find((x) => String(x.id) === String(btn.dataset.signDone));
      if (!b) return;
      if (typeof pfSignComplete !== "function") return;
      pfSignComplete(b);
      if (typeof renderMySessions === "function") renderMySessions();
      if (typeof renderInbox === "function" && $("#inboxBox")) renderInbox();
      toast("Signed complete — thank you", "i-check");
    })
  );
  $$("[data-refund-ask]", root).forEach((btn) =>
    btn.addEventListener("click", () => {
      const b = (S.bookings || []).find((x) => String(x.id) === String(btn.dataset.refundAsk));
      if (b) pfRefundModal(b);
    })
  );
  $$("[data-pay-retry]", root).forEach((btn) =>
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      if (typeof pfPayConfig === "function") await pfPayConfig(true);
      if (typeof renderMySessions === "function") renderMySessions();
      if (typeof renderInbox === "function" && $("#inboxBox")) renderInbox();
      if (typeof pfPayEnv === "function" && PF_PAY.cfg) {
        const m = pfPayMode();
        toast(
          m === "live" ? "Payment service is up" : m === "unreachable" ? "Still no answer — try again in a moment" : "Payments are not switched on for this deployment",
          m === "live" ? "i-check" : "i-info",
          m !== "live"
        );
      }
    })
  );
  $$("[data-pay-check]", root).forEach((btn) =>
    btn.addEventListener("click", async () => {
      const bid = btn.dataset.payCheck;
      const row = pfPayRow(bid);
      if (!row || !row.checkout) return toast("Nothing to check for this session", "i-info");
      btn.disabled = true;
      try {
        const r = await sb.fn("pay", { op: "status", checkout_request_id: row.checkout });
        pfPaySet(bid, { status: r.status, receipt: r.receipt || "", message: r.message || "" });
        if (r.status === "success") markBookingPaid(bid, r.receipt || "");
        toast(r.message || "Checked", r.status === "success" ? "i-check" : "i-info");
      } catch (e) {
        toast((e && e.message) || "Could not check", "i-info", true);
      }
      btn.disabled = false;
      if (typeof renderMySessions === "function") renderMySessions();
    })
  );
}

/* ---------- the receipt ----------
   "Open the receipt" used to open the room, which is not a receipt. What a
   learner needs after paying is the document: who was paid, for what, how many
   minutes, how much, and the code a parent can be shown. It is built from the
   ledger row so the figures are the same ones the admin console lists. */
function pfReceiptFor(b) {
  const rows = Array.isArray(S.payments) ? S.payments : [];
  const ledger = rows.find((r) => String(r.bookingId) === String(b && b.id)) || {};
  const live = pfPayRow(b && b.id) || {};
  const code = [ledger.receipt, live.receipt, b && b.receipt].find((c) => c && !/^DEMO/i.test(c)) || "";
  const amount = Number(ledger.amount || live.amount || 0) || pfPayAmount(b);
  const minutes =
    Number(ledger.minutes || 0) || (typeof pfSessMinutesBilled === "function" ? pfSessMinutesBilled(b) : 0);
  const ts = Number(ledger.ts || (b && b.endedAt) || (b && b.paidAt) || 0) || Date.now();
  const learner =
    ledger.learner ||
    (b && b.learner) ||
    (typeof meName === "function" && meRole() === "student" ? meName() : "Learner");
  const tutor = ledger.tutor || (b && b.tutor) || pfPayTutorName(b);
  return {
    code,
    amount,
    minutes,
    ts,
    learner,
    tutor,
    subject: (b && b.subject) || ledger.subject || "Tutoring session",
    phone: ledger.masked || live.masked || "",
    bookingId: (b && b.id) || ledger.bookingId || ""
  };
}
function pfReceiptDate(ts) {
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, "0");
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const h = d.getHours();
  const ap = h >= 12 ? "PM" : "AM";
  return `${pad(d.getDate())} ${months[d.getMonth()]} ${d.getFullYear()} · ${((h + 11) % 12) + 1}:${pad(
    d.getMinutes()
  )} ${ap}`;
}
function pfReceiptHTML(b) {
  const r = pfReceiptFor(b);
  const line = (k, v, mono) =>
    `<div class="rcpt-row"><span>${esc(k)}</span><b${mono ? ' class="rcpt-mono"' : ""}>${esc(v)}</b></div>`;
  return `<div class="rcpt" id="rcptSheet">
      <div class="rcpt-head">
        <span class="rcpt-brand">${ic("i-coins", "sm")} Pathfinder · M-Pesa</span>
        <button class="modal-x" data-close type="button" aria-label="Close">${ic("i-x")}</button>
      </div>
      <div class="rcpt-amount"><small>Amount paid</small><b>KES ${esc(r.amount || "—")}</b>
        <span class="rcpt-stamp">${ic("i-check", "sm")} PAID</span></div>
      <div class="rcpt-perf" aria-hidden="true"></div>
      ${line("Receipt no.", r.code || "—", true)}
      ${line("Date", pfReceiptDate(r.ts))}
      ${line("Session", r.subject)}
      ${line("Minutes billed", String(r.minutes || "—"))}
      ${line("Learner", r.learner)}
      ${line("Paid to", r.tutor)}
      ${r.phone ? line("From", r.phone, true) : ""}
      ${line("Reference", "Session " + r.bookingId, true)}
      <div class="rcpt-perf" aria-hidden="true"></div>
      <p class="rcpt-note">${ic("i-info", "sm")} ${
        r.code
          ? "Paid through M-Pesa. Keep this receipt for your records."
          : "Paid through M-Pesa. The code is in the message Safaricom sent to your phone."
      }</p>
      <div class="rcpt-acts">
        <button class="btn btn-ghost btn-sm" data-close type="button">Close</button>
        <button class="btn btn-dark btn-sm" id="rcptPrint" type="button">${ic("i-file", "sm")} Print</button>
      </div>
    </div>`;
}
function pfReceiptModal(b) {
  if (!b) return toast("That receipt is not on this device.", "i-info", true);
  if (!pfHasReceipt(b)) return toast("There is no receipt for this session: no M-Pesa payment was recorded against it.", "i-info");
  openModal(pfReceiptHTML(b));
  const pr = document.getElementById("rcptPrint");
  if (pr)
    pr.addEventListener("click", () => {
      try {
        window.print();
      } catch (e) {
        toast("Printing is blocked in this preview.", "i-info");
      }
    });
}
/* One listener for every "Open the receipt" in the app. */
function pfReceiptWire() {
  if (window.PF_RCPT_WIRED) return;
  window.PF_RCPT_WIRED = true;
  document.addEventListener("click", (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    const btn = t.closest("[data-receipt]");
    if (!btn) return;
    e.preventDefault();
    const b = (S.bookings || []).find((x) => String(x.id) === String(btn.dataset.receipt));
    pfReceiptModal(b);
  });
}

/* Ask once per visit, then repaint so the button appears if it can work. */
function pfPayBoot() {
  if (!sb.enabled()) {
    PF_PAY.cfg = { configured: false, mode: "unconfigured" };
    return;
  }
  /* nothing to ask about: a tutor never pays, and a learner with no confirmed
     session has no button to draw. Saves a request — and a console line — on
     every page that shows session cards. */
  const payable = (S.bookings || []).some((b) => pfIs(b, ["Confirmed", "Ended"]));
  if (meRole() !== "student" || !payable) {
    PF_PAY.cfg = null;
    return;
  }
  pfPayConfig(false).then(() => {
    if (typeof renderMySessions === "function" && $("#sessionsBox")) renderMySessions();
  });
}

/* every page with a session card can show a receipt */
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", pfReceiptWire);
else pfReceiptWire();
