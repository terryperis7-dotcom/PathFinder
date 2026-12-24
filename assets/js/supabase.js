/* Supabase layer: auth calls, REST upserts and the offline sync queue.
   Everything is inert while supabase-config.js holds empty values. */
/* ---------- Supabase ---------- */
const sb = {
  enabled: () => !!(SUPABASE.url && SUPABASE.anonKey),
  live: () => !!(SUPABASE.url && SUPABASE.anonKey && typeof SESSION !== "undefined" && SESSION && SESSION.token),
  authHeaders() {
    return { apikey: SUPABASE.anonKey, "Content-Type": "application/json" };
  },
  restHeaders(t) {
    return { apikey: SUPABASE.anonKey, Authorization: "Bearer " + t, "Content-Type": "application/json" };
  },
  async signUp(e, p, m) {
    const r = await fetch(SUPABASE.url + "/auth/v1/signup", {
      method: "POST",
      headers: this.authHeaders(),
      body: JSON.stringify({ email: e, password: p, data: m })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.msg || j.error_description || "Sign up failed");
    return j;
  },
  async signIn(e, p) {
    const r = await fetch(SUPABASE.url + "/auth/v1/token?grant_type=password", {
      method: "POST",
      headers: this.authHeaders(),
      body: JSON.stringify({ email: e, password: p })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error_description || j.msg || "Sign in failed");
    return j;
  },
  /* Password recovery. Supabase emails a one-time link; the project must have
     this origin allowlisted under Authentication → URL configuration, and the
     message template must be switched on — no confirmation email is involved. */
  async resetPassword(email) {
    /* resolved against the current page, so a page in a sub-folder (where
       urlFor returns "../reset.html") still yields an absolute address */
    const redirect = new URL(typeof urlFor === "function" ? urlFor("reset") : "reset.html", location.href).href;
    const r = await fetch(SUPABASE.url + "/auth/v1/recover?redirect_to=" + encodeURIComponent(redirect), {
      method: "POST",
      headers: this.authHeaders(),
      body: JSON.stringify({ email })
    });
    /* Supabase answers 200 whether or not the address has an account, which is
       exactly what we want: nothing here can be used to enumerate users. */
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      throw new Error(j.msg || j.error_description || "Could not send the reset link");
    }
    return true;
  },
  async userFor(token) {
    const r = await fetch(SUPABASE.url + "/auth/v1/user", {
      headers: { apikey: SUPABASE.anonKey, Authorization: "Bearer " + token }
    });
    if (!r.ok) throw new Error("That reset link has expired");
    return r.json().catch(() => ({}));
  },
  async updatePassword(token, pw) {
    const r = await fetch(SUPABASE.url + "/auth/v1/user", {
      method: "PUT",
      headers: { apikey: SUPABASE.anonKey, Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ password: pw })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.msg || j.error_description || j.message || "Could not change the password");
    return j;
  },
  /* An edge function: POST /functions/v1/<name>, with the caller's JWT so the
     function can prove who is asking. Errors keep their HTTP status and the
     function's own `code` so the page can say something specific. */
  async fn(name, body) {
    const h = { apikey: SUPABASE.anonKey, "Content-Type": "application/json" };
    if (SESSION && SESSION.token) h.Authorization = "Bearer " + SESSION.token;
    const r = await fetch(SUPABASE.url + "/functions/v1/" + encodeURIComponent(name), {
      method: "POST",
      headers: h,
      body: JSON.stringify(body || {})
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const e = new Error(j.error || j.message || "The request failed (" + r.status + ")");
      e.status = r.status;
      e.code = j.code || "";
      e.body = j;
      throw e;
    }
    return j;
  },
  /* Every chat message goes through public.send_message(): the server proves the
     sender is on the booking, runs the safety filter and writes the audit row.
     The browser may not insert into messages directly (the schema revokes it).
     A message the server blocks comes back with blocked = true and a reason. */
  async sendMessage(bookingId, body) {
    if (!SESSION || !SESSION.token) throw new Error("Sign in first");
    const r = await fetch(SUPABASE.url + "/rest/v1/rpc/send_message", {
      method: "POST",
      headers: this.restHeaders(SESSION.token),
      body: JSON.stringify({ p_booking_id: Number(bookingId), p_body: String(body || "") })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const e = new Error(j.message || j.hint || j.msg || "Could not send the message");
      e.status = r.status;
      throw e;
    }
    return j || {};
  },
  signOut(t) {
    return fetch(SUPABASE.url + "/auth/v1/logout", { method: "POST", headers: this.restHeaders(t) });
  },
  /* Access tokens last an hour. Swap the refresh token for a new pair once. */
  async refresh() {
    if (!SESSION || !SESSION.refresh) return false;
    const r = await fetch(SUPABASE.url + "/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      headers: this.authHeaders(),
      body: JSON.stringify({ refresh_token: SESSION.refresh })
    });
    if (!r.ok) return false;
    const j = await r.json();
    SESSION.token = j.access_token;
    SESSION.refresh = j.refresh_token;
    store.set("pf-session-v1", SESSION);
    return true;
  },
  /* One door for every table call, so the 401 retry lives in one place. */
  async call(method, path, body, prefer) {
    if (!SESSION || !SESSION.token) throw new Error("Not signed in");
    const go = () =>
      fetch(SUPABASE.url + "/rest/v1/" + path, {
        method,
        headers: { ...this.restHeaders(SESSION.token), ...(prefer ? { Prefer: prefer } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
    let r = await go();
    if (r.status === 401 && (await this.refresh())) r = await go();
    if (!r.ok) {
      const e = new Error("Request failed (" + r.status + ")");
      e.status = r.status;
      throw e;
    }
    return r.status === 204 ? null : r.json().catch(() => null);
  },
  select: (path) => sb.call("GET", path),
  insert: (table, rows) => sb.call("POST", table, rows, "return=minimal"),
  patch: (table, filter, row) => sb.call("PATCH", table + "?" + filter, row, "return=minimal"),
  /* a database function, not a table write: the guards live on the server */
  rpc: (fn, args) => sb.call("POST", "rpc/" + fn, args || {}),
  upsert: (table, rows) => sb.call("POST", table, rows, "resolution=merge-duplicates,return=minimal"),
  /* The role always comes from the database, never from the browser. */
  async myProfile(id) {
    const rows = await this.select(
      "profiles?id=eq." + encodeURIComponent(id) + "&select=id,name,email,role,county,suspended"
    );
    return rows && rows[0];
  }
};
function queueSync(t, rows) {
  S.syncQueue.push({ table: t, rows, ts: Date.now() });
  save();
}
/* Send queued rows in order. A row the server rejects for good (4xx other
   than an expired login) is dropped, so one bad row cannot jam the queue. */
async function flushSync() {
  if (!sb.live() || !S.syncQueue.length) return;
  for (const it of [...S.syncQueue]) {
    try {
      /* messages are the one table with no direct insert: they go through the
         moderation function, which decides whether the row is blocked */
      if (it.table === "send_message") {
        const row = (it.rows && it.rows[0]) || {};
        await sb.sendMessage(row.booking_id, row.body);
      } else {
        await sb.upsert(it.table, it.rows);
      }
    } catch (e) {
      if (!e.status || e.status >= 500 || e.status === 401) break;
    }
    S.syncQueue = S.syncQueue.filter((x) => x !== it);
    save();
  }
}

/* ---------- admin console: live data ----------
   Reads every profile (RLS lets only role = admin do that) and swaps the
   device-local account list for it. Nothing here is written to localStorage. */
async function adminHydrate() {
  const rows = await sb.select(
    "profiles?select=id,name,email,role,county,demo,suspended,created_at&order=created_at.desc"
  );
  ACCOUNTS = (rows || []).map((r) => ({ ...r, live: true }));
  return ACCOUNTS;
}

/* ---------- state → table mapping ----------
   The app works offline first: every mutation is written to localStorage, and
   when Supabase is configured the same change is queued here and flushed in
   order. Column names match supabase/schema.sql exactly, so a queue row is a
   valid PostgREST body. A learner row carries no contact details (there is no
   phone column on purpose) and notifications carry an in-app view key, never a
   URL, so an announcement cannot become a redirect. */
const SB_MAP = {
  booking: (b) =>
    !/^[0-9a-f-]{36}$/i.test(String(b.tutorId || ""))
      ? null
      : {
          tutor_id: b.tutorId,
          subject: b.subject || "Session",
          slot_day: (b.slot || "").split(" ")[0] || null,
          slot_time: (b.slot || "").split(" ").slice(1).join(" ") || null,
          mode: b.mode || null,
          note: b.note || null,
          /* the phase goes over as it is; the database validates the move */
          status: ["Requested", "Confirmed", "Running", "Ended", "Paid", "Completed", "Declined", "Cancelled"].includes(
            b.status
          )
            ? b.status
            : "Requested",
          /* the timer travels with the booking so the server can price the
             session from the timestamps instead of trusting this browser */
          minutes: Math.min(240, Math.max(15, Math.round(Number(b.minutes) || 60))),
          extra_minutes: Math.min(240, Math.max(0, Math.round(Number(b.extraMinutes) || 0))),
          started_at: b.startedAt ? new Date(b.startedAt).toISOString() : null,
          ended_at: b.endedAt ? new Date(b.endedAt).toISOString() : null,
          fee_kes: Number.isFinite(Number(b.feeDue)) && Number(b.feeDue) > 0 ? Number(b.feeDue) : null
        },
  message: (m, bookingId) => {
    /* the server takes a bigint: a local "bid" that is not one would be sent as
       NaN and rejected — better to keep it on the device than to try */
    const id = Number(bookingId);
    if (!isFinite(id) || id < 1) return null;
    return {
      booking_id: id,
      body: String(m.text || "").slice(0, 2000),
      blocked: m.from === "sys",
      reason: m.from === "sys" ? String(m.text || "").slice(0, 120) : null
    };
  },
  /* a demo payment: the row the ledger reads. The server sets the mode, the
     amount and the receipt itself (guard_payment in schema.sql); what travels
     from here is the booking and the mask. */
  payment: (p) => {
    const bid = Number(p && p.bookingId);
    if (!isFinite(bid) || bid < 1) return null;
    return {
      booking_id: bid,
      tutor_id: /^[0-9a-f-]{36}$/i.test(String(p.tutorId || "")) ? p.tutorId : null,
      amount_kes: Math.max(1, Math.min(100000, Math.round(Number(p.amount) || 0))) || null,
      fee_kes: Math.max(1, Math.min(100000, Math.round(Number(p.amount) || 0))) || null,
      msisdn_masked: String(p.masked || "254•••000"),
      status: "success",
      mode: "demo",
      mpesa_receipt: p.receipt || null,
      result_code: 0,
      result_desc: "Demo payment. No money moved."
    };
  },
  note: (n) => ({
    audience: ["student", "tutor", "admin"].includes(n.to) ? n.to : null,
    kind: n.kind || "system",
    sender: n.from || "PathFinder",
    title: n.title || "Notification",
    body: n.body || "",
    link: n.link || null,
    demo: !!n.demo
  }),
  assessment: (a) => ({
    subject: a.subj,
    score: Math.max(0, Math.min(100, Math.round(a.score))),
    taken_on: a.date || new Date().toISOString().slice(0, 10)
  }),
  review: (r) => ({
    booking_id: Number(r.bookingId),
    stars: Math.max(1, Math.min(5, Math.round(r.stars))),
    body: String(r.text || "").slice(0, 500)
  })
};

/* push(kind, payload) — queues one row for sync; silently no-ops in demo mode. */
function push(kind, ...args) {
  if (!sb.live() || typeof SB_MAP[kind] !== "function") return false;
  const row = SB_MAP[kind](...args);
  if (!row) return false;
  const table =
    kind === "booking"
      ? "bookings"
      : kind === "message"
        ? "send_message"
        : kind === "note"
          ? "notifications"
          : kind === "payment"
            ? "payments"
            : kind === "assessment"
              ? "assessments"
              : "reviews";
  queueSync(table, [row]);
  return true;
}
