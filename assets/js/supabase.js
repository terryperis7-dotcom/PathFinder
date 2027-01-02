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
  /* ---------- files in a conversation ----------
     The bytes go to Storage; the database only knows the path the server chose.
     A signed URL is minted per read and lives for a minute, so a link that
     leaks after the lesson opens nothing.
       uploadObject(bucket, path, file)  → PUT the file's bytes to that path
       fileUrl(fileId)                   → a signed URL for a `chat_files` row
     Both throw with the server's own sentence when they fail. */
  async uploadObject(bucket, path, file) {
    if (!SESSION || !SESSION.token) throw new Error("Sign in first");
    const r = await fetch(
      SUPABASE.url + "/storage/v1/object/" + encodeURIComponent(bucket) + "/" + String(path).split("/").map(encodeURIComponent).join("/"),
      {
        method: "POST",
        headers: {
          apikey: SUPABASE.anonKey,
          Authorization: "Bearer " + SESSION.token,
          "Content-Type": (file && file.type) || "application/octet-stream",
          "x-upsert": "true"
        },
        body: file
      }
    );
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      const e = new Error(j.message || j.error || "The file did not upload (" + r.status + ")");
      e.status = r.status;
      throw e;
    }
    return true;
  },
  async fileUrl(fileId) {
    if (!SESSION || !SESSION.token) throw new Error("Sign in first");
    /* the function decides who may read the file and hands back the exact object
       path; the browser never chooses a path, and nothing is signed for an
       account that is not on the thread */
    const row = await fetch(SUPABASE.url + "/rest/v1/rpc/chat_file_path", {
      method: "POST",
      headers: this.restHeaders(SESSION.token),
      body: JSON.stringify({ p_file: Number(fileId) })
    });
    const path = row.ok ? await row.json().catch(() => "") : "";
    if (!path || typeof path !== "string") throw new Error("That file is not available");
    const signed = await fetch(
      SUPABASE.url + "/storage/v1/object/sign/chat-files/" + path.split("/").map(encodeURIComponent).join("/"),
      {
        method: "POST",
        headers: { ...this.authHeaders(), Authorization: "Bearer " + SESSION.token },
        body: JSON.stringify({ expiresIn: 60 })
      }
    );
    const j = await signed.json().catch(() => ({}));
    if (!signed.ok || !j.signedURL) throw new Error(j.message || j.error || "That file cannot be opened right now");
    return SUPABASE.url + "/storage/v1" + j.signedURL;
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
      /* A 404 here is not a network problem: the function is not on the
         database. Say which one, so it can be fixed instead of guessed at. */
      const missing =
        r.status === 404
          ? "The send_message function is not installed on this database — apply supabase/migrations/20261119090000_moderation_and_telemetry.sql in the SQL editor."
          : "";
      const e = new Error(missing || j.message || j.hint || j.msg || "Could not send the message");
      e.status = r.status;
      e.code = r.status === 404 ? "no_function" : "";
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
      /* PostgREST puts the raised exception in `message` (a database function)
         or `error_description` (GoTrue). Keep it: "Only the owner can grant or
         remove administrator access" is the sentence the person needs, and
         "Request failed (403)" is not. */
      const j = await r.json().catch(() => ({}));
      const said = j && (j.message || j.error_description || j.details || j.hint);
      const e = new Error(said || "Request failed (" + r.status + ")");
      e.status = r.status;
      e.code = j && j.code;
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
    /* Ask 10: avatar_url joins the row. A deployment that has not run
       20261230100002_profile_avatars.sql has no such column and PostgREST
       answers 400 for the whole select — so the picture is asked for twice
       rather than failing the sign-in over a missing column. */
    try {
      const rows = await this.select(
        "profiles?id=eq." + encodeURIComponent(id) + "&select=id,name,email,role,county,suspended,onboarded_at,avatar_url"
      );
      return rows && rows[0];
    } catch (e) {
      const rows = await this.select(
        "profiles?id=eq." + encodeURIComponent(id) + "&select=id,name,email,role,county,suspended,onboarded_at"
      );
      return rows && rows[0];
    }
  }
};
function queueSync(t, rows, filter) {
  /* `filter` turns the queued item into an update of one row. Without it every
     move of a session was sent as an upsert with no id, which has nothing to
     merge on — so a confirmed session was a *new row* in the database, once per
     tap. That is fixed here and in bookingPush() below. */
  S.syncQueue.push({ table: t, rows, filter: filter || null, ts: Date.now() });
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
        const res = await sb.sendMessage(row.booking_id, row.body);
        /* the server runs the safety filter and tells us what it did. A message
           it held back is not a message that arrived. */
        if (res && res.blocked && typeof pfChatMarkFailed === "function")
          pfChatMarkFailed(row, res.reason || "held back by the safety filter");
      } else if (it.filter) {
        await sb.patch(it.table, it.filter, (it.rows && it.rows[0]) || {});
      } else {
        await sb.upsert(it.table, it.rows);
      }
    } catch (e) {
      /* 401 and 5xx are worth keeping: they may go through on the next try */
      if (!e.status || e.status >= 500 || e.status === 401) break;
      /* 4xx means the server read the row and refused it — telling nobody is
         how a message ends up looking sent when it never was */
      if (it.table === "send_message" && typeof pfChatMarkFailed === "function")
        pfChatMarkFailed((it.rows && it.rows[0]) || {}, (e && e.message) || "the server refused it");
    }
    S.syncQueue = S.syncQueue.filter((x) => x !== it);
    save();
  }
}

/* ---------- the tutor directory, from the database ----------
   `profiles` is private — a learner can read their own row and nothing else — so
   the directory does not read it. It reads `tutor_directory`, the view in
   schema.sql that carries exactly what a learner needs to choose somebody: a
   name, a county, the subjects, the rate, and which of the four checks a
   reviewer has recorded. No email, and demonstration rows are excluded inside
   the view, so a real learner can never be shown a sample tutor.

   This is also the bug it fixes: before the view existed, a tutor could be
   created, granted the role, and still be invisible for ever, because there was
   no readable path from a tutor row to a name. */
const DIR_COLS =
  "tutor_id,profile_id,name,county,area,subjects,mode,rate_kes,bio," +
  "check_tsc,check_id,check_conduct,check_safe,verified,verified_at,slots,created_at";
/* Ask 10: the tutor's own picture, when the database has the column */
const DIR_COLS_AV = DIR_COLS + ",avatar_url";
const SELF_COLS =
  "id,profile_id,subjects,area,mode,rate_kes,bio," +
  "check_tsc,check_id,check_conduct,check_safe,verified_at,suspended,created_at";

/* one shape for a tutor record, whichever end of the wire it came from: the
   public view (name + checks) or the tutor's own row (no name, no county —
   those live on profiles) */
function pfTutorRecord(x, extra) {
  const k = Object.assign({ name: "", county: "" }, extra || {});
  return {
    id: x.tutor_id || x.id,
    profileId: x.profile_id,
    name: k.name,
    subjects: x.subjects || [],
    area: x.area || k.county || "",
    county: k.county || "",
    mode: x.mode || "both",
    rate: x.rate_kes,
    bio: x.bio || "",
    /* a badge is a record a reviewer made, not a claim on a profile */
    checks: {
      tsc: !!x.check_tsc,
      id: !!x.check_id,
      conduct: !!x.check_conduct,
      safe: !!x.check_safe
    },
    verified: !!(x.verified !== undefined ? x.verified : x.check_tsc && x.check_id && x.check_conduct && x.check_safe),
    verifiedAt: x.verified_at || null,
    suspended: !!x.suspended,
    /* Ask 10: the tutor's picture from profiles.avatar_url (directory rows) or
       the session_board column (tutor_avatar) — tutorAvatar() already knows how
       to draw a photo, it just never had one to draw */
    avatarUrl: x.avatar_url || x.tutor_avatar || "",
    /* the directory view returns jsonb — a list of {day, band} — while a
       database older than 20261119120000 returns "Day|Band" strings. Both are
       read here, and both come out as the same {d, t, key} the slot grid uses,
       so a tutor's open windows do not vanish after a schema change. */
    slots: (x.slots || []).map((s) => {
      if (s && typeof s === "object" && s.day) {
        return { d: String(s.day), t: String(s.band || ""), key: s.day + "|" + (s.band || "") };
      }
      const [d, ...rest] = String(s).split("|");
      return { d, t: rest.join("|"), key: String(s) };
    }),
    /* nothing is invented about a new tutor: no rating, no session count */
    rating: null,
    sessions: 0,
    live: true
  };
}

async function tutorDirectoryLoad() {
  /* The directory is granted to signed-in accounts, not to the public (see
     tutor_directory in schema.sql). A request that carries only the publishable
     key runs as `anon` in PostgREST, so it is refused even when the person
     looking at it is signed in — the learner saw "the directory could not be
     reached" for a directory that was right there. The token goes with the
     request whenever there is one. */
  const token = (typeof SESSION !== "undefined" && SESSION && SESSION.token) || "";
  const h = { apikey: SUPABASE.anonKey, Accept: "application/json" };
  if (token) h.Authorization = "Bearer " + token;
  /* first with the picture, then without it: a deployment that has not run
     20261230100002_profile_avatars.sql answers 400 for the unknown column and
     the directory must still load — faceless rather than empty */
  let r = await fetch(SUPABASE.url + "/rest/v1/tutor_directory?select=" + DIR_COLS_AV + "&order=created_at.desc", {
    headers: h
  });
  if (!r.ok && r.status === 400)
    r = await fetch(SUPABASE.url + "/rest/v1/tutor_directory?select=" + DIR_COLS + "&order=created_at.desc", {
      headers: h
    });
  if (!r.ok) {
    const e = new Error(
      r.status === 401 || r.status === 403
        ? "The directory is for signed-in accounts (" + r.status + "). Sign in again and reload."
        : "The directory could not be read (" + r.status + ")"
    );
    e.status = r.status;
    throw e;
  }
  const rows = await r.json().catch(() => []);
  PF_LIVE_TUTORS = (rows || []).map((x) => pfTutorRecord(x, { name: x.name, county: x.county }));
  PF_LIVE_TUTORS.loadedAt = Date.now();
  /* the directory the pages read (`PF_TUTORS`, `allTutors`) is this one, and
     the copy on the device is only ever the last real read — never a sample */
  if (typeof PF_TUTORS !== "undefined" && PF_TUTORS && PF_TUTORS.push) {
    PF_TUTORS.length = 0;
    PF_LIVE_TUTORS.forEach((t) => PF_TUTORS.push(t));
    try {
      localStorage.setItem("pf-tutdir-cache-v1", JSON.stringify(PF_LIVE_TUTORS));
    } catch (e) {
      /* storage full or turned off: the directory still lives in memory */
    }
  }
  return PF_LIVE_TUTORS;
}

/* ---------- a session, written once and then kept in step ----------
   The insert happens once. Every move after that is a PATCH of that row, so a
   Confirmed session is one row with a new status — not a copy of itself. The
   database's lifecycle trigger decides whether the move is legal, prices an
   Ended session, stamps the timestamps and writes the trail; the browser only
   asks. If the write fails for a reason that is not "the server is down", the
   row is queued without the columns an older database may not have yet. */
async function bookingPush(b) {
  if (!b || !sb.live()) return false;
  const row = SB_MAP.booking(b);
  if (!row) return false;
  const lean = () => {
    const r = Object.assign({}, row);
    delete r.fee_kes;
    delete r.extra_minutes;
    delete r.started_at;
    delete r.ended_at;
    return r;
  };
  try {
    if (b.serverId) {
      await sb.patch("bookings", "id=eq." + encodeURIComponent(b.serverId), row);
      return true;
    }
    if (b._pushing) return b._pushing;
    b._pushing = (async () => {
      let out;
      try {
        out = await sb.call("POST", "bookings", row, "return=representation");
      } catch (e) {
        /* a database that has not run the lifecycle migration has no fee_kes */
        if (e && (e.status === 400 || !e.status)) out = await sb.call("POST", "bookings", lean(), "return=representation");
        else throw e;
      }
      const id = Array.isArray(out) && out[0] ? out[0].id : null;
      if (id) {
        /* the row's id becomes the booking's id everywhere: the lesson link, the
           chat key and every data-attribute are that number, and the server has
           to recognise it. Local ids were timestamps, which the server never had. */
        const was = b.id;
        b.serverId = id;
        b.localPending = false;
        if (String(was) !== String(id)) {
          b.id = id;
          S.msgs = S.msgs || {};
          if (S.msgs[was] && !S.msgs[id]) {
            S.msgs[id] = S.msgs[was];
            delete S.msgs[was];
          }
          if (typeof PF_CHAT !== "undefined" && PF_CHAT && PF_CHAT.kind === "booking") {
            if (String(PF_CHAT.bid) === String(was)) PF_CHAT.bid = id;
            if (Array.isArray(PF_CHAT.bids)) {
              PF_CHAT.bids = PF_CHAT.bids.map((x) => (String(x) === String(was) ? id : x));
            }
          }
        }
        const pending = Array.isArray(b._pendingMsgs) ? b._pendingMsgs.splice(0) : [];
        delete b._pendingMsgs;
        save();
        for (const text of pending) {
          push("message", { text }, id);
        }
        if (pending.length && typeof flushSync === "function") flushSync();
        if (typeof pfSessSync === "function" && typeof renderMySessions === "function") {
          try {
            renderMySessions();
          } catch (e) {}
        }
      }
      return !!id;
    })();
    try {
      return await b._pushing;
    } finally {
      delete b._pushing;
    }
  } catch (e) {
    queueSync("bookings", [row], b.serverId ? "id=eq." + encodeURIComponent(b.serverId) : null);
    return false;
  }
}

/* ---------- reading a session back ----------
   bookings is a table of ids and `profiles` is private, so neither side could
   put a name on the other. session_board carries both names and is filtered to
   the two participants (and an admin) inside the view. */
const BOARD_COLS =
  "id,learner_id,tutor_id,tutor_profile_id,subject,slot_day,slot_time,mode,note," +
  "status,minutes,extra_minutes,started_at,ended_at,created_at,fee_kes,paid_at," +
  "learner_name,tutor_name";
/* Ask 10: the two faces, when the view has them */
const BOARD_COLS_AV = BOARD_COLS + ",learner_avatar,tutor_avatar";
const BOARD_COLS_REFUND =
  BOARD_COLS_AV +
  ",rate_kes,refund_reason,refund_asked_at,refund_due_at,refund_decision,refund_note,refunded_at";

async function sessionBoardLoad() {
  /* newest shape first. A database that has not run the latest file answers 400
     for a column it does not have, and the next shape down is asked for. */
  const shapes = [
    BOARD_COLS_REFUND,
    BOARD_COLS_AV + ",rate_kes",
    BOARD_COLS_AV,
    BOARD_COLS,
    BOARD_COLS.replace(",fee_kes,paid_at", "")
  ];
  let last = null;
  for (const cols of shapes) {
    try {
      return (await sb.select("session_board?select=" + cols + "&order=created_at.desc")) || [];
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

/* The other half of a conversation, read from the view that is allowed to show
   it. A missing view used to look exactly like an empty thread, which is the
   worst possible answer: it says "nobody has written to you". */
let PF_CHAT_READ_WARNED = false;
async function sessionMessagesLoad(bookingId) {
  if (!bookingId) return [];
  const bid = encodeURIComponent(bookingId);
  try {
    const rows = await sb.select(
      "session_messages?booking_id=eq." +
        bid +
        "&select=id,booking_id,sender_id,sender_name,from_learner,body,created_at,sender_avatar&order=created_at.asc"
    );
    return rows || [];
  } catch (e) {
    /* 400 means session_messages exists but lacks sender_avatar (pre-Ask-10 DB).
       Retry without sender_avatar so live messages still arrive! */
    if (e && e.status === 400) {
      try {
        const rows = await sb.select(
          "session_messages?booking_id=eq." +
            bid +
            "&select=id,booking_id,sender_id,sender_name,from_learner,body,created_at&order=created_at.asc"
        );
        return rows || [];
      } catch (e2) {
        e = e2;
      }
    }
    /* 404 means session_messages view was never created — fall back to the
       messages table directly (RLS "message read" permits both participants). */
    if (e && e.status === 404) {
      try {
        const raw = await sb.select(
          "messages?booking_id=eq." +
            bid +
            "&select=id,booking_id,sender_id,body,created_at&order=created_at.asc"
        );
        const me = (typeof SESSION !== "undefined" && SESSION && SESSION.id) || "";
        const meLearner = !SESSION || SESSION.role !== "tutor";
        return (raw || []).map((r) => ({
          id: r.id,
          booking_id: r.booking_id,
          sender_id: r.sender_id,
          sender_name: "",
          from_learner: me ? (meLearner ? r.sender_id === me : r.sender_id !== me) : true,
          body: r.body,
          created_at: r.created_at,
          sender_avatar: ""
        }));
      } catch (e3) {
        if (!PF_CHAT_READ_WARNED) {
          PF_CHAT_READ_WARNED = true;
          if (typeof toast === "function")
            toast(
              "Messages cannot be read on this deployment: the session_messages view is missing. Apply supabase/migrations/20261119121500_session_board.sql.",
              "i-info",
              true
            );
        }
      }
    }
    return [];
  }
}

/* ---------- conversations with no session yet ----------
   A direct thread is keyed on the pair (learner, tutor), not on a booking, so a
   learner can write to a tutor before any session exists — the requirement was
   "message any time". The views filter themselves to the caller: direct_inbox
   lists only the threads this account is on, direct_thread_messages only the
   rows of one of those threads. Nothing here is a write; sending goes through
   send_direct_message() / send_message_file(). */
async function directInboxLoad() {
  if (typeof sb === "undefined" || !sb.live() || !SESSION || SESSION.demo) return [];
  try {
    const rows = await sb.select(
      "direct_inbox?select=thread_id,learner_id,tutor_id,learner_name,learner_avatar,tutor_name,tutor_avatar,tutor_profile_id,created_at,message_count,last_at&order=last_at.desc.nullslast"
    );
    S.dthreads = (rows || []).map((r) => ({
      threadId: r.thread_id,
      learnerId: r.learner_id,
      tutorId: r.tutor_id,
      learnerName: r.learner_name || "Learner",
      learnerAvatar: r.learner_avatar || "",
      tutorName: r.tutor_name || "Tutor",
      tutorAvatar: r.tutor_avatar || "",
      tutorProfileId: r.tutor_profile_id,
      createdAt: r.created_at,
      count: r.message_count || 0,
      lastAt: r.last_at || r.created_at
    }));
    return S.dthreads;
  } catch (e) {
    return [];
  }
}
async function directThreadMessagesLoad(threadId) {
  if (!threadId) return [];
  try {
    const rows = await sb.select(
      "direct_thread_messages?thread_id=eq." +
        encodeURIComponent(threadId) +
        "&select=id,thread_id,sender_id,sender_name,from_learner,body,created_at,sender_avatar,file_id,file_name,file_mime,file_bytes,file_path,file_ready&order=created_at.asc"
    );
    return rows || [];
  } catch (e) {
    /* an older database has no file columns yet: the words still arrive */
    try {
      const rows = await sb.select(
        "direct_thread_messages?thread_id=eq." +
          encodeURIComponent(threadId) +
          "&select=id,thread_id,sender_id,sender_name,from_learner,body,created_at,sender_avatar&order=created_at.asc"
      );
      return rows || [];
    } catch (e2) {
      return [];
    }
  }
}

/* ---------- the picture, on the account ----------
   Ask 10: the picker wrote S.profile.avatar and nothing else, so signing in on
   another phone brought the initials back. The server copy is one text column
   (profiles.avatar_url). Uploaded photos go as data URLs; chosen illustrated
   faces go as their canonical https asset URL so every card, thread and chat
   header shows the exact picture the account chose. */
async function pfAvatarPush(avatar) {
  if (!SESSION || !SESSION.id || SESSION.demo) return false;
  if (typeof sb === "undefined" || !sb.live()) return false;
  const a = avatar && typeof avatar === "object" ? avatar : null;
  let url = null;
  if (a && a.kind === "upload" && /^(data:image\/|https:\/\/)/i.test(String(a.data || ""))) {
    url = String(a.data);
  } else if (a && a.kind === "art" && a.art) {
    const id = typeof avatarArtId === "function" ? avatarArtId(a) : String(a.art);
    url = "https://pathfinder-blond-iota.vercel.app/assets/avatars/" + id + ".jpg";
  }
  /* mirror onto in-memory live tutor records right away so cards in this tab update */
  if (typeof PF_LIVE_SELF_TUTOR !== "undefined" && PF_LIVE_SELF_TUTOR) {
    PF_LIVE_SELF_TUTOR.avatarUrl = url || "";
  }
  if (typeof PF_LIVE_TUTORS !== "undefined" && Array.isArray(PF_LIVE_TUTORS)) {
    PF_LIVE_TUTORS.forEach((t) => {
      if (t && String(t.profileId) === String(SESSION.id)) t.avatarUrl = url || "";
    });
  }
  try {
    await sb.patch("profiles", "id=eq." + encodeURIComponent(SESSION.id), { avatar_url: url });
    return true;
  } catch (e) {
    /* a database without the column: the picture stays on this device, which
       is where it was before, and the caller is told the truth */
    return false;
  }
}

/* and the read: a photo that came back with the profile row */
function pfAvatarFromRow(row) {
  const url = row && typeof row.avatar_url === "string" ? row.avatar_url : "";
  if (!/^(data:image\/(png|jpeg|jpg|webp);base64,|https:\/\/)/i.test(url)) return null;
  const artMatch = url.match(/\/assets\/avatars\/(a(?:10|[1-9]))\.jpg$/i);
  if (artMatch) return { kind: "art", art: artMatch[1].toLowerCase() };
  return { kind: "upload", data: url };
}

/* ---------- a tutor's own record ----------
   The other direction of the same bug. The workspace used to invent a record
   for a signed-in tutor — subjects "Mathematics", rating 4.5, rate 450 — and
   every edit went into localStorage, so a real tutor on a real deployment saw
   somebody else's numbers and nothing they typed reached a learner. This reads
   their actual row (RLS allows the owner to) and keeps a copy in memory. */
let PF_LIVE_SELF_TUTOR = null;

async function tutorSelfLoad() {
  if (!SESSION || !SESSION.id) return null;
  let rows = [];
  try {
    rows = await sb.select(
      "tutor_profiles?profile_id=eq." + encodeURIComponent(SESSION.id) + "&select=" + SELF_COLS
    );
  } catch (e) {
    return PF_LIVE_SELF_TUTOR;
  }
  const row = (rows || [])[0];
  if (!row) {
    PF_LIVE_SELF_TUTOR = null;
    return null;
  }
  PF_LIVE_SELF_TUTOR = pfTutorRecord(row, { name: SESSION.name || "", county: SESSION.county || "" });
  /* backfill any locally saved tutor PFP to profiles.avatar_url so learners see it */
  try {
    const av = typeof S !== "undefined" && S && S.profile ? S.profile.avatar : null;
    if (!SESSION.demo && av && (av.kind === "upload" || av.kind === "art") && !S.profile._avatarSynced) {
      pfAvatarPush(av)
        .then((ok) => {
          if (ok && S && S.profile) {
            S.profile._avatarSynced = true;
            save();
          }
        })
        .catch(() => {});
    }
  } catch (e) {}
  /* the sidebar's badge counts and the "TSC tutor" label are painted from this
     record, so they are repainted the moment it lands */
  if (typeof renderShell === "function") {
    try {
      renderShell();
    } catch (e) {}
  }
  /* the rest of the app keys bookings, chat and evidence by tutor id */
  if (SESSION.tutorId !== row.id) {
    /* Ask 6: availability published before the record existed sat under the
       "tx-<account>" key; the real row id is what the grid reads now, so the
       local copy moves with the id instead of looking lost */
    S.tutorSlots = S.tutorSlots || {};
    const legacy = "tx-" + SESSION.id;
    if (Array.isArray(S.tutorSlots[legacy]) && S.tutorSlots[legacy].length) {
      S.tutorSlots[row.id] = Array.from(new Set((S.tutorSlots[row.id] || []).concat(S.tutorSlots[legacy])));
      delete S.tutorSlots[legacy];
      try {
        save();
      } catch (e) {}
    }
    SESSION.tutorId = row.id;
    try {
      store.set("pf-session-v1", SESSION);
    } catch (e) {}
  }
  /* Ask 6: the grid shows what the server has, not only what this device saw */
  try {
    await pfAvailabilityLoad(row.id);
  } catch (e) {}
  return PF_LIVE_SELF_TUTOR;
}

/* what a tutor may write about themselves: never a check, never verified_at —
   the guard trigger on tutor_profiles drops those columns anyway */
function pfTutorSelfBody(patch) {
  const b = {};
  const p = patch || {};
  if (Array.isArray(p.subjects)) b.subjects = p.subjects.slice(0, 12);
  if (typeof p.area === "string") b.area = p.area.slice(0, 80) || null;
  if (typeof p.bio === "string") b.bio = p.bio.slice(0, 400);
  if (p.mode === "online" || p.mode === "inperson" || p.mode === "both") b.mode = p.mode;
  const r = Math.round(Number(p.rate));
  if (Number.isFinite(r) && r > 0) b.rate_kes = Math.min(2500, Math.max(300, r));
  return b;
}

/* create-or-update the tutor's own row; returns the record, or null when the
   account is not a tutor yet (the caller then shows the honest state) */
async function tutorSelfSave(patch) {
  if (!SESSION || !SESSION.id) return null;
  const body = pfTutorSelfBody(patch);
  const have = PF_LIVE_SELF_TUTOR;
  try {
    if (have) {
      await sb.patch("tutor_profiles", "id=eq." + encodeURIComponent(have.id), body);
    } else {
      await sb.insert("tutor_profiles", Object.assign({ profile_id: SESSION.id }, body));
    }
  } catch (e) {
    return { ok: false, error: e };
  }
  const rec = await tutorSelfLoad();
  return { ok: true, tutor: rec };
}

/* ---------- availability: on the server, and read back ----------
   Ask 6: a tutor published their week, closed the page, came back and the grid
   was empty — "availability is not stored and they have to redo it again".
   The write path existed (pfAvailabilitySync) but nothing ever READ the rows
   back, so after any reload the grid was rebuilt from S.tutorSlots, which is
   per-device. Worse, the first click on the new page synced `[that one window]`
   as the whole truth and DELETED every other published row.

   So there are now two calls. Load first (merge: what the server has plus what
   this device has), and only then sync (diff, never a blind wipe). */
const PF_AVAIL_LOADED = {};

async function pfAvailabilityLoad(tutorId, opts) {
  const id = String(tutorId || "");
  const seen = { rows: [], ok: false };
  if (!id || !SESSION || !SESSION.token) {
    PF_AVAIL_LOADED[id] = { ok: false, rows: [] };
    return seen;
  }
  try {
    const have = await sb.select(
      "availability?tutor_id=eq." + encodeURIComponent(id) + "&select=day,band,open"
    );
    const keys = (have || []).filter((r) => r && r.open).map((r) => r.day + "|" + r.band);
    PF_AVAIL_LOADED[id] = { ok: true, rows: keys };
    /* the server's rows are the record when there are any: a window closed on
       another device must stay closed here, not be resurrected by a stale
       local copy. When the server has none but this device does (a publish
       made before the first successful sync), the local set is pushed up
       instead of being dropped — the one case where the merge goes the other
       way. */
    S.tutorSlots = S.tutorSlots || {};
    const local = Array.isArray(S.tutorSlots[id]) ? S.tutorSlots[id] : [];
    if (keys.length) {
      if (!opts || !opts.keepLocal) {
        if (JSON.stringify(keys.slice().sort()) !== JSON.stringify(local.slice().sort())) {
          S.tutorSlots[id] = keys.slice();
          try {
            save();
          } catch (e) {}
        }
      }
    } else if (local.length && (!opts || !opts.noPush)) {
      /* repair: the grid on this device has windows the server never got */
      pfAvailabilitySync(id, local).catch(() => {});
    }
    return { ok: true, rows: keys };
  } catch (e) {
    PF_AVAIL_LOADED[id] = { ok: false, rows: [] };
    return seen;
  }
}

/* the availability grid writes one row per published window */
async function pfAvailabilitySync(tutorId, keys) {
  if (!tutorId || !SESSION || !SESSION.token) return false;
  /* an id that is not a tutor_profiles uuid (the pre-record "tx-…" key) cannot
     be written to a uuid foreign key — keep it on this device and say so */
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(tutorId)))
    return false;
  const want = (keys || []).map((k) => {
    const [day, ...rest] = String(k).split("|");
    return { tutor_id: tutorId, day, band: rest.join("|"), open: true };
  });
  try {
    /* Ask 6: a sync on a page that never loaded the server's rows would treat
       "the one cell just clicked" as the whole week and delete the rest. Load
       first, once per tutor per page. */
    if (!PF_AVAIL_LOADED[tutorId]) await pfAvailabilityLoad(tutorId);
    const have = await sb.select(
      "availability?tutor_id=eq." + encodeURIComponent(tutorId) + "&select=day,band,open"
    );
    const keep = new Set(want.map((w) => w.day + "|" + w.band));
    for (const row of have || []) {
      if (!keep.has(row.day + "|" + row.band) || !row.open)
        await sb.call(
          "DELETE",
          "availability?tutor_id=eq." +
            encodeURIComponent(tutorId) +
            "&day=eq." +
            encodeURIComponent(row.day) +
            "&band=eq." +
            encodeURIComponent(row.band)
        );
    }
    const had = new Set((have || []).filter((r) => r.open).map((r) => r.day + "|" + r.band));
    const add = want.filter((w) => !had.has(w.day + "|" + w.band));
    if (add.length) await sb.upsert("availability", add);
    PF_AVAIL_LOADED[tutorId] = { ok: true, rows: want.map((w) => w.day + "|" + w.band) };
    return true;
  } catch (e) {
    return false;
  }
}

/* ---------- admin console: live data ----------
   Reads every profile (RLS lets only role = admin do that) and swaps the
   device-local account list for it. Nothing here is written to localStorage. */
async function adminHydrate() {
  let rows;
  try {
    rows = await sb.select(
      "profiles?select=id,name,email,role,county,demo,suspended,created_at,stage,avatar_url&order=created_at.desc"
    );
  } catch (e) {
    if (e && e.status === 400) {
      rows = await sb.select(
        "profiles?select=id,name,email,role,county,demo,suspended,created_at,stage&order=created_at.desc"
      );
    } else throw e;
  }
  /* the tutor half: which of these people has a directory row, and how many of
     the four checks a reviewer has recorded. Without this the console showed
     "—" against every real tutor, because it was looking them up in the sample
     list by name. */
  const tutors = await sb
    .select(
      "tutor_profiles?select=id,profile_id,subjects,area,mode,rate_kes," +
        "check_tsc,check_id,check_conduct,check_safe,suspended,verified_at"
    )
    .catch(() => []);
  const byProfile = {};
  (tutors || []).forEach((t) => (byProfile[t.profile_id] = t));
  ACCOUNTS = (rows || []).map((r) => {
    const t = byProfile[r.id];
    return {
      ...r,
      live: true,
      tutorId: t ? t.id : null,
      tutorRow: t || null
    };
  });
  /* a real row's checks are the truth, so the console's device-local overrides
     for those accounts are dropped: otherwise a check the database has cleared
     (or never recorded) still shows a tick here, and the badge on screen
     disagrees with the directory a learner reads. */
  if (typeof S !== "undefined" && S.verify) {
    let dropped = false;
    Object.keys(byProfile).forEach((pid) => {
      const acct = ACCOUNTS.find((a) => String(a.id) === String(pid));
      if (acct && S.verify[acct.id]) {
        delete S.verify[acct.id];
        dropped = true;
      }
    });
    if (dropped) save();
  }
  PF_LIVE_ACCOUNTS = ACCOUNTS;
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
  /* Phase 1 (S1): a payment is NOT here any more.
     This map used to carry a `payment:` entry, so the browser could insert a
     `payments` row of its own — and `guard_payment()` stamped it success with a
     DEMO receipt. That is a lesson unlocked for free and money owed to a tutor
     that nobody paid. The row is now written only by the payment function, with
     the service role, after Safaricom has answered. Nothing in the browser can
     stand in for that, so the mapping is gone rather than guarded. */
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

/* push(kind, payload) — queues one row for sync; silently no-ops with no server. */
function push(kind, ...args) {
  if (!sb.live() || typeof SB_MAP[kind] !== "function") return false;
  if (kind === "booking") {
    /* one session, one row: insert once, then always patch that row */
    bookingPush(args[0]);
    return true;
  }
  const row = SB_MAP[kind](...args);
  if (!row) return false;
  const table =
    kind === "booking"
      ? "bookings"
      : kind === "message"
        ? "send_message"
        : kind === "note"
          ? "notifications"
          : kind === "assessment"
              ? "assessments"
              : "reviews";
  queueSync(table, [row]);
  return true;
}
