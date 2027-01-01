/* ============================================================
   Avatars — an illustrated face, a coloured monogram, or your own photo.

   Three kinds, all stored in S.profile.avatar so they survive a reload:
     { kind: "art",      art: "a4", colour: "lilac", frame: "" | "ring" | "glow" }
     { kind: "initials", colour: "violet", style: "gradient" | "solid" | "soft" |
                         "ring" | "mesh" | "aurora" | "dots" | "sunset" }
     { kind: "upload",   data: "data:image/jpeg;base64,…" }   (resized to 160px)

   The illustrated faces are ten small JPEGs in assets/avatars (41 KB for the
   whole set, so the offline cache can hold them). They replaced the emoji
   picker: an emoji reads differently on every phone and cannot be styled.
   An old emoji preference is mapped to a face on the way in, so nobody's
   picture silently disappears.

   An upload never leaves the device in demo mode, and it is only ever shown
   back to the person who set it (plus the profile card).
   ============================================================ */

const AVATAR_COLOURS = [
  { id: "violet", c1: "#7c5cff", c2: "#a78bfa", ink: "#0b4b38" },
  { id: "green", c1: "#0f5c46", c2: "#34d399", ink: "#0b4636" },
  { id: "amber", c1: "#b45309", c2: "#fbbf24", ink: "#7c3d07" },
  { id: "rose", c1: "#ad1457", c2: "#f472b6", ink: "#7d0f40" },
  { id: "sky", c1: "#0277bd", c2: "#38bdf8", ink: "#025a8f" },
  { id: "violet2", c1: "#4527a0", c2: "#c084fc", ink: "#0b4b38" },
  { id: "teal", c1: "#00695c", c2: "#5eead4", ink: "#014e44" },
  { id: "plum", c1: "#6a1b9a", c2: "#f0abfc", ink: "#4c1271" },
  /* the second row: warmer and calmer, so a mentor and a learner on the same
     phone do not end up looking like the same person */
  { id: "indigo", c1: "#3730a3", c2: "#818cf8", ink: "#26227a" },
  { id: "coral", c1: "#c2410c", c2: "#fb923c", ink: "#8a2c07" },
  { id: "lime", c1: "#4d7c0f", c2: "#bef264", ink: "#3a5c0b" },
  { id: "ocean", c1: "#0e7490", c2: "#67e8f9", ink: "#0a566c" },
  { id: "berry", c1: "#9d174d", c2: "#fda4af", ink: "#77103a" },
  { id: "sand", c1: "#92400e", c2: "#fcd9a8", ink: "#6d300a" }
];
/* Ten faces. The label is for screen readers and for the picker's title text. */
const AVATAR_ART = [
  { id: "a1", bg: "#7fa6b8", label: "Navy hoodie" },
  { id: "a2", bg: "#e8c9a0", label: "Bun, cream top" },
  { id: "a3", bg: "#c8e3cd", label: "Glasses, sage hoodie" },
  { id: "a4", bg: "#d3c6ef", label: "Lilac hijab" },
  { id: "a5", bg: "#f7c9a3", label: "Charcoal hoodie" },
  { id: "a6", bg: "#bcd7ea", label: "Long hair, blue top" },
  { id: "a7", bg: "#dcae6d", label: "Dreadlocks, brown hoodie" },
  { id: "a8", bg: "#bfe0d3", label: "Auburn hair, teal top" },
  { id: "a9", bg: "#dcdfe3", label: "Grey hoodie" },
  { id: "a10", bg: "#d5e6dc", label: "Braids, purple blouse" }
];
const AVATAR_STYLES = [
  { id: "gradient", label: "Gradient" },
  { id: "mesh", label: "Mesh" },
  { id: "aurora", label: "Aurora" },
  { id: "dots", label: "Dots" },
  { id: "sunset", label: "Sunset" },
  { id: "solid", label: "Solid" },
  { id: "soft", label: "Soft" },
  { id: "ring", label: "Ring" }
];
/* Where the images live, from any page depth. */
function avatarRoot() {
  try {
    return (document.body && document.body.dataset.root) || "";
  } catch (e) {
    return "";
  }
}
function avatarArtId(pref) {
  const id = pref && pref.art;
  return AVATAR_ART.some((a) => a.id === id) ? id : "a1";
}
/* An emoji preference from before this version becomes a face, deterministically,
   so the same person keeps the same picture on every device. */
function emojiToArt(emoji) {
  let h = 0;
  for (const ch of String(emoji || "x")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_ART[h % AVATAR_ART.length].id;
}

/* The picture belongs to the signed-in account: S.profile is hydrated from
   S.profiles[uid] on sign-in (see core.js), so signing out and in as somebody
   else can never show the previous person's photo. */
function avatarPref() {
  try {
    return (typeof S !== "undefined" && S && S.profile && S.profile.avatar) || { kind: "initials" };
  } catch (e) {
    return { kind: "initials" };
  }
}
function sessionName() {
  return typeof SESSION !== "undefined" && SESSION && SESSION.name ? SESSION.name : "";
}
function avatarColour(id) {
  return AVATAR_COLOURS.find((c) => c.id === id) || AVATAR_COLOURS[0];
}

/* One function, used by the top bar, the profile card, the profile page and
   every list that shows the signed-in person. */
function genAvatar(name, size) {
  const pref = avatarPref();
  const who = String(name || sessionName() || "Guest");
  const px = Number(size) || 40;
  const round = `width:${px}px;height:${px}px;border-radius:50%;display:block;object-fit:cover`;

  if (pref.kind === "upload" && pref.data) {
    return `<img src="${pref.data}" alt="${esc(who)}" width="${px}" height="${px}" style="${round}">`;
  }

  /* an illustrated face — the old emoji preference lands here too */
  if (pref.kind === "art" || (pref.kind === "emoji" && pref.emoji)) {
    const id = pref.kind === "art" ? avatarArtId(pref) : emojiToArt(pref.emoji);
    const frame = pref.frame === "ring" || pref.frame === "glow" ? " av-" + pref.frame : "";
    return `<img src="${avatarRoot()}assets/avatars/${id}.jpg" alt="${esc(who)}" width="${px}" height="${px}"
      class="av-img${frame}" style="${round};${px >= 48 ? "box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.5)" : ""}"
      loading="lazy" decoding="async">`;
  }

  const c = avatarColour(pref.colour);
  let h = 0;
  for (const ch of who) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const style = pref.style || "gradient";
  const ink = style === "soft" ? c.ink : "#fff";
  /* gradient and pattern ids must differ per style *and* per colour, or two
     monograms on one page would share the first one's paint */
  const gid = "av" + h + "-" + style + "-" + c.id;

  /* Eight backgrounds, all built from the same two colours, so a new swatch
     adds every style at once without a new asset. */
  let defs = "";
  let bgRect = "";
  let motif = "";
  if (style === "soft") {
    bgRect = `<rect width="64" height="64" fill="${c.c2}" opacity=".22"/><rect width="64" height="64" fill="#fff" opacity=".35"/>`;
    motif = `<circle cx="32" cy="32" r="27" fill="none" stroke="${c.c1}" stroke-opacity=".25" stroke-width="2"/>`;
  } else if (style === "solid") {
    bgRect = `<rect width="64" height="64" fill="${c.c1}"/>`;
    motif = `<circle cx="50" cy="12" r="16" fill="#fff" opacity=".08"/>`;
  } else if (style === "ring") {
    defs = `<linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c.c1}"/><stop offset="1" stop-color="${c.c2}"/></linearGradient>`;
    bgRect = `<rect width="64" height="64" fill="url(#${gid})"/>`;
    motif = `<circle cx="32" cy="32" r="27" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="2.5"/>
      <circle cx="32" cy="32" r="21" fill="none" stroke="#fff" stroke-opacity=".18" stroke-width="1.5"/>`;
  } else if (style === "mesh") {
    bgRect = `<rect width="64" height="64" fill="${c.c1}"/>`;
    motif = `<circle cx="14" cy="16" r="26" fill="${c.c2}" opacity=".85"/>
      <circle cx="54" cy="52" r="24" fill="#fff" opacity=".16"/>
      <circle cx="52" cy="8" r="16" fill="${c.c2}" opacity=".45"/>`;
  } else if (style === "aurora") {
    defs = `<linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${c.c2}"/><stop offset="1" stop-color="${c.c1}"/></linearGradient>`;
    bgRect = `<rect width="64" height="64" fill="${c.c1}"/>`;
    motif = `<path d="M0 44 Q16 24 32 36 T64 28 V64 H0 Z" fill="${c.c2}" opacity=".8"/>
      <path d="M0 55 Q18 40 34 50 T64 44 V64 H0 Z" fill="#fff" opacity=".22"/>
      <rect width="64" height="64" fill="url(#${gid})" opacity=".22"/>`;
  } else if (style === "dots") {
    defs = `<pattern id="${gid}" width="12" height="12" patternUnits="userSpaceOnUse">
      <rect width="12" height="12" fill="${c.c1}"/><circle cx="3" cy="3" r="2.2" fill="${c.c2}" opacity=".9"/>
      <circle cx="9" cy="9" r="1.6" fill="#fff" opacity=".35"/></pattern>`;
    bgRect = `<rect width="64" height="64" fill="url(#${gid})"/>`;
    motif = `<circle cx="32" cy="32" r="23" fill="${c.c1}" opacity=".55"/>`;
  } else if (style === "sunset") {
    defs = `<linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${c.c2}"/><stop offset=".55" stop-color="#ffd9a8"/><stop offset="1" stop-color="${c.c1}"/></linearGradient>`;
    bgRect = `<rect width="64" height="64" fill="url(#${gid})"/>`;
    motif = `<circle cx="32" cy="46" r="13" fill="#fff" opacity=".28"/><circle cx="46" cy="16" r="7" fill="#fff" opacity=".35"/>`;
  } else {
    /* gradient, the default */
    defs = `<linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c.c1}"/><stop offset="1" stop-color="${c.c2}"/></linearGradient>`;
    bgRect = `<rect width="64" height="64" fill="url(#${gid})"/>`;
    motif = `<circle cx="26" cy="24" r="14" fill="#fff" opacity=".16"/>`;
  }

  return `<svg width="${px}" height="${px}" viewBox="0 0 64 64" style="${round}" role="img" aria-label="${esc(who)}">
    <defs>${defs}</defs>${bgRect}${motif}
    <text x="32" y="40" text-anchor="middle" font-family="Manrope,sans-serif" font-weight="800" font-size="20" fill="${ink}"${style === "dots" ? ' stroke="#000" stroke-opacity=".12" stroke-width=".6"' : ""}>${esc(initials(who))}</text>
  </svg>`;
}

/* Round tutor avatar.
   A tutor who has picked a picture must see that picture — on their own card,
   in the directory, on a session. This used to draw initials and a gradient
   every time, so "my photo saved but nobody sees it" was literally true: it was
   written to the profile and never read here. */
/* A tutor's face, picked from their own id, so the same tutor has the same
   picture in the directory, on the request sheet, in a session card and in the
   console. Deterministic and local: no network, no borrowed photograph. */
function tutorFaceId(t) {
  const key = String((t && (t.id || t.name)) || "tutor");
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_ART[h % AVATAR_ART.length].id;
}

/* Is this tutor record the signed-in tutor themselves? */
function pfIsOwnTutor(t) {
  if (!t || typeof SESSION === "undefined" || !SESSION || SESSION.role !== "tutor") return false;
  const same = (a, b) => String(a || "") !== "" && String(a) === String(b);
  return (
    String(t.id || "").indexOf("tx-") === 0 ||
    same(t.id, SESSION.tutorId) ||
    same(t.profileId, SESSION.id) ||
    same(t.profile_id, SESSION.id) ||
    same(t.name, typeof S !== "undefined" && S && S.profile ? S.profile.name : "") ||
    same(t.name, SESSION.name)
  );
}

function pfAvatarUrlFromPref(pref) {
  if (!pref || typeof pref !== "object") return "";
  if (pref.kind === "upload" && pref.data && /^(data:image\/|https?:\/\/)/i.test(pref.data)) return pref.data;
  if (pref.kind === "art" && pref.art) return avatarRoot() + "assets/avatars/" + avatarArtId(pref) + ".jpg";
  return "";
}

/* Resolve a tutor's real picture from every honest source:
   1. explicit avatar/url on the tutor object (`avatarUrl`, `avatar_url`, `photo`, `avatar`)
   2. the signed-in tutor's own profile preference
   3. PF_LIVE_TUTORS directory entry (matched by id, profileId or name)
   4. S.bookings `tutorAvatar` from session_board
   5. PF_LIVE_ACCOUNTS (`avatar_url`) or same-device profile shelf (`pf-prof-v1`) */
function tutorPhoto(t) {
  if (!t) return "";
  const directPref = pfAvatarUrlFromPref(t.avatar);
  if (directPref) return directPref;
  const raw = String(t.photo || t.photoUrl || t.photo_url || t.avatarUrl || t.avatar_url || "");
  if (/^(https?:\/\/|data:image\/|\.\.?\/assets\/avatars\/|assets\/avatars\/)/i.test(raw)) return raw;
  if (pfIsOwnTutor(t) && typeof S !== "undefined" && S && S.profile) {
    const ownUrl = pfAvatarUrlFromPref(S.profile.avatar);
    if (ownUrl) return ownUrl;
  }
  const tid = String(t.id || "");
  const pid = String(t.profileId || t.profile_id || "");
  const tname = String(t.name || "").trim().toLowerCase();
  if (typeof PF_LIVE_TUTORS !== "undefined" && Array.isArray(PF_LIVE_TUTORS)) {
    const lt = PF_LIVE_TUTORS.find(
      (x) =>
        x &&
        ((tid && String(x.id) === tid) ||
          (pid && String(x.profileId) === pid) ||
          (tname && String(x.name || "").trim().toLowerCase() === tname))
    );
    const lurl = lt && String(lt.avatarUrl || lt.avatar_url || "");
    if (lurl && /^(https?:\/\/|data:image\/)/i.test(lurl)) return lurl;
  }
  if (typeof S !== "undefined" && S && Array.isArray(S.bookings)) {
    const bk = S.bookings.find(
      (b) =>
        b &&
        b.tutorAvatar &&
        ((tid && String(b.tutorId) === tid) || (tname && String(b.tutorName || "").trim().toLowerCase() === tname))
    );
    if (bk && /^(https?:\/\/|data:image\/)/i.test(String(bk.tutorAvatar))) return bk.tutorAvatar;
  }
  if (typeof PF_LIVE_ACCOUNTS !== "undefined" && Array.isArray(PF_LIVE_ACCOUNTS)) {
    const ac = PF_LIVE_ACCOUNTS.find(
      (a) =>
        a &&
        a.avatar_url &&
        ((pid && String(a.id) === pid) ||
          (tid && String(a.tutorId) === tid) ||
          (tname && String(a.name || "").trim().toLowerCase() === tname))
    );
    if (ac && /^(https?:\/\/|data:image\/)/i.test(String(ac.avatar_url))) return ac.avatar_url;
  }
  try {
    const shelf = Object.assign(
      {},
      typeof pfProfileShelf === "function" ? pfProfileShelf() : {},
      (typeof S !== "undefined" && S && S.profiles) || {}
    );
    const keys = [];
    if (pid) keys.push(pid);
    if (tid) keys.push(tid);
    if (typeof ACCOUNTS !== "undefined" && Array.isArray(ACCOUNTS)) {
      ACCOUNTS.forEach((a) => {
        if (!a) return;
        if ((tid && String(a.tutorId) === tid) || (tname && String(a.name || "").trim().toLowerCase() === tname)) {
          if (a.id) keys.push(String(a.id));
        }
      });
    }
    for (const k of keys) {
      const prof = shelf[k];
      const u = prof && pfAvatarUrlFromPref(prof.avatar);
      if (u) return u;
    }
    if (tname) {
      for (const k of Object.keys(shelf)) {
        const prof = shelf[k];
        if (prof && String(prof.name || "").trim().toLowerCase() === tname) {
          const u = pfAvatarUrlFromPref(prof.avatar);
          if (u) return u;
        }
      }
    }
  } catch (e) {}
  return "";
}

function pfLearnerPhotoOf(name, booking) {
  if (booking && booking.learnerAvatar && /^(https?:\/\/|data:image\/)/i.test(String(booking.learnerAvatar))) {
    return String(booking.learnerAvatar);
  }
  const lname = String(name || (booking && booking.learner) || "").trim().toLowerCase();
  if (!lname) return "";
  if (typeof S !== "undefined" && S && Array.isArray(S.bookings)) {
    const bk = S.bookings.find(
      (b) => b && b.learnerAvatar && String(b.learner || "").trim().toLowerCase() === lname
    );
    if (bk && /^(https?:\/\/|data:image\/)/i.test(String(bk.learnerAvatar))) return String(bk.learnerAvatar);
  }
  if (typeof PF_LIVE_ACCOUNTS !== "undefined" && Array.isArray(PF_LIVE_ACCOUNTS)) {
    const ac = PF_LIVE_ACCOUNTS.find(
      (a) => a && a.avatar_url && String(a.name || "").trim().toLowerCase() === lname
    );
    if (ac && /^(https?:\/\/|data:image\/)/i.test(String(ac.avatar_url))) return String(ac.avatar_url);
  }
  try {
    const shelf = Object.assign(
      {},
      typeof pfProfileShelf === "function" ? pfProfileShelf() : {},
      (typeof S !== "undefined" && S && S.profiles) || {}
    );
    for (const k of Object.keys(shelf)) {
      const prof = shelf[k];
      if (prof && String(prof.name || "").trim().toLowerCase() === lname) {
        const u = pfAvatarUrlFromPref(prof.avatar);
        if (u) return u;
      }
    }
  } catch (e) {}
  return "";
}

function pfMonogramColors(seed, c1, c2) {
  if (c1 && c2) return { c1, c2 };
  let h = 0;
  const s = String(seed || "user");
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const sw = AVATAR_COLOURS[h % AVATAR_COLOURS.length] || { c1: "#0e7357", c2: "#34d399" };
  return { c1: c1 || sw.c1, c2: c2 || sw.c2 };
}

function tutorAvatar(t, size = 46) {
  const px = Number(size) || 46;
  const who = String((t && t.name) || "Tutor");
  if (pfIsOwnTutor(t)) {
    const pref = (typeof S !== "undefined" && S && S.profile && S.profile.avatar) || null;
    const chosen = pref && pref.kind && pref.kind !== "initials";
    if (chosen) {
      return `<span class="avatar" style="width:${px}px;height:${px}px;flex-basis:${px}px;overflow:hidden;border-radius:50%;display:grid">${genAvatar(
        who,
        px
      )}</span>`;
    }
  }
  const round = `width:${px}px;height:${px}px;border-radius:50%;display:block;object-fit:cover`;
  const photo = tutorPhoto(t);
  if (photo) {
    return `<span class="avatar" style="width:${px}px;height:${px}px;flex-basis:${px}px;overflow:hidden;border-radius:50%;display:grid"><img src="${esc(
      photo
    )}" alt="${esc(who)}" width="${px}" height="${px}" class="av-img" style="${round}" loading="lazy" decoding="async"></span>`;
  }
  const cols = pfMonogramColors((t && (t.id || t.name)) || who, t && t.c1, t && t.c2);
  const gid = "tav-" + px + "-" + String((t && t.id) || who).replace(/[^a-z0-9]/gi, "");
  return `<span class="avatar" style="width:${px}px;height:${px}px;flex-basis:${px}px;overflow:hidden;border-radius:50%;display:grid"><svg width="${px}" height="${px}" viewBox="0 0 64 64" style="${round}" role="img" aria-label="${esc(
    who
  )}"><defs><linearGradient id="${esc(gid)}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${esc(
    cols.c1
  )}"/><stop offset="1" stop-color="${esc(cols.c2)}"/></linearGradient></defs><rect width="64" height="64" fill="url(#${esc(
    gid
  )})"/><circle cx="24" cy="22" r="16" fill="#fff" opacity=".14"/><text x="32" y="40" text-anchor="middle" font-family="Manrope,DM Sans,sans-serif" font-weight="800" font-size="22" fill="#fff">${esc(
    initials(who)
  )}</text></svg></span>`;
}

/* A face for somebody who is not the signed-in person and whose picture came
   from the database (Ask 10): a learner on a session row, a message's sender,
   the other side of a conversation. A photo is drawn when the row carries one
   and it looks like an image; otherwise the initials the caller was already
   showing are kept — a broken <img> with alt text is worse than a monogram. */
function pfFaceHTML(name, url, px) {
  const size = Number(px) || 38;
  const ok = /^(data:image\/(png|jpeg|jpg|webp);base64,|https:\/\/|\.\.?\/assets\/avatars\/|assets\/avatars\/)/i.test(
    String(url || "")
  );
  if (!ok) return esc(initials(name || "?"));
  return `<img src="${esc(url)}" alt="${esc(name || "")}" width="${size}" height="${size}" class="av-img" style="width:${size}px;height:${size}px;border-radius:50%;object-fit:cover;display:block" loading="lazy" decoding="async">`;
}

/* ---------- a tutor's public card (reference 121241) ----------
   One function, because the directory a learner reads and the "See my public
   card" a tutor opens have to be the same card. Every fact on it comes from the
   record. Where the reference says "Pay after lesson" this says what the site
   actually does: the fee is paid once the tutor confirms, and that payment is
   what opens the room. */
function pfTutorTile(t) {
  const cols = pfMonogramColors((t && (t.id || t.name)) || "tutor", t && t.c1, t && t.c2);
  const photo = tutorPhoto(t);
  return `<span class="px-tile${photo ? " has-photo" : ""}" style="background:linear-gradient(135deg,${esc(
    cols.c1
  )},${esc(cols.c2)})">${photo ? `<img src="${esc(photo)}" alt="${esc((t && t.name) || "")}">` : ""}<span>${esc(
    initials((t && t.name) || "?")
  )}</span></span>`;
}
function pfTutorCardHTML(t, opts) {
  const o = opts || {};
  const st = tutorStatus(t);
  const c = tutorChecks(t);
  const n = Object.keys(c).filter((k) => c[k]).length;
  const pending = st.k === "pending";
  const badge =
    n === 4 && !pending
      ? `<span class="px-chip is-green" title="${st.k === "sample" ? "A sample record with all four checks" : "All four checks recorded by a reviewer"}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m8.5 12.2 2.4 2.4 4.6-4.9"/></svg> Verified 4/4</span>`
      : `<span class="px-chip is-amber" title="A reviewer has recorded ${n} of 4 checks">${n}/4 checks</span>`;
  const rating = Number(t.rating);
  const star = (on) => `<svg class="${on ? "" : "is-off"}" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9z" stroke-linejoin="round" stroke-width="1.6"/></svg>`;
  const stars = Number.isFinite(rating) && rating > 0
    ? `<div class="px-stars" aria-label="Rated ${esc(String(t.rating))} out of 5">${[1, 2, 3, 4, 5].map((i) => star(rating >= i - 0.5)).join("")}<b>${esc(String(t.rating))}</b> · ${Number(t.sessions) || 0} lesson${Number(t.sessions) === 1 ? "" : "s"}</div>`
    : `<div class="px-stars">New tutor · no ratings yet</div>`;
  const mode = t.mode === "both" ? "Online & In-person" : t.mode === "online" ? "Online" : t.mode === "inperson" ? "In-person" : "";
  const where = [t.area || t.county || "", mode].filter(Boolean).join(" · ");
  const slots = typeof pfTutorSlots === "function" ? pfTutorSlots(t).length : (t.slots || []).length;
  const when = [t.resp ? "Replies " + t.resp : "", slots ? slots + " open slot" + (slots === 1 ? "" : "s") : ""].filter(Boolean).join(" · ");
  const id = esc(String(t.id));
  return `<article class="px-card px-tutor" data-tutor="${id}">
      <div class="px-tutor-top">${pfTutorTile(t)}${badge}</div>
      <h3>${esc(t.name)}</h3>
      ${stars}
      <div class="px-subs">${(t.subjects || []).map((x) => `<span>${esc(x)}</span>`).join("")}</div>
      <p class="px-bio">${esc(t.bio || (t.live ? "This tutor has not written a description yet." : ""))}</p>
      <div class="px-facts">
        ${where ? `<div>${ic("i-pin")}<span>${esc(where)}</span></div>` : ""}
        ${when ? `<div>${ic("i-clock")}<span>${esc(when)}</span></div>` : ""}
      </div>
      <div class="px-price"><b>KES ${esc(String(t.rate))}<small>/hr</small></b><span>${pending ? "Not bookable yet" : "Pay once confirmed"}</span></div>
      ${
        o.preview
          ? ""
          : `<div class="px-tutor-acts">${
              pending
                ? `<button class="px-btn" type="button" disabled title="A reviewer has not finished the four checks">Awaiting checks</button>`
                : `<button class="px-btn is-go" type="button" data-req="${id}">Request</button>`
            }<button class="px-btn" type="button" data-msg-tutor="${id}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/></svg> Message</button></div>`
      }
    </article>`;
}

/* ---------- the picker ---------- */
function avatarPickerHTML() {
  const pref = avatarPref();
  const kind = pref.kind === "emoji" ? "art" : pref.kind || "initials";
  const art = avatarArtId(pref);
  const style = pref.style || "gradient";
  return `<div class="avpick">
    <div class="avpick-preview">
      <div id="avPreview">${genAvatar(sessionName() || S.profile.name || "You", 92)}</div>
      <div>
        <b style="font-family:var(--font-d);font-size:16px;color:var(--pine3);display:block">Your picture</b>
        <p class="tiny muted" style="margin:4px 0 0">Pick a face, a coloured monogram, or a photo of yourself. ${
          typeof sb !== "undefined" && sb.live() ? "" : "Nothing here leaves this device."
        }</p>
      </div>
    </div>
    <div class="avpick-tabs" role="tablist">
      <button type="button" class="avpick-tab${kind === "art" ? " on" : ""}" data-avkind="art" role="tab">Faces</button>
      <button type="button" class="avpick-tab${kind === "initials" ? " on" : ""}" data-avkind="initials" role="tab">Initials</button>
      <button type="button" class="avpick-tab${kind === "upload" ? " on" : ""}" data-avkind="upload" role="tab">Photo</button>
    </div>
    <div class="avpick-pane" data-pane="art"${kind === "art" ? "" : " hidden"}>
      <label class="flab">Choose a face</label>
      <div class="avart-grid">${AVATAR_ART.map(
        (a) =>
          `<button type="button" class="avart${art === a.id ? " on" : ""}" data-avart="${a.id}" aria-label="${esc(
            a.label
          )}" title="${esc(a.label)}"><img src="${avatarRoot()}assets/avatars/${a.id}.jpg" alt="" width="64" height="64" loading="lazy"></button>`
      ).join("")}</div>
      <label class="flab" style="margin-top:14px">Edge</label>
      <div class="avpick-row">
        ${[
          ["", "Plain"],
          ["ring", "Ring"],
          ["glow", "Glow"]
        ]
          .map(
            ([id, label]) =>
              `<button type="button" class="avstyle${(pref.frame || "") === id ? " on" : ""}" data-avframe="${id}">${label}</button>`
          )
          .join("")}
      </div>
      <p class="tiny muted" style="margin-top:8px">Illustrations, not photos of real people — nobody's face is borrowed.</p>
    </div>
    <div class="avpick-pane" data-pane="initials"${kind === "initials" ? "" : " hidden"}>
      <label class="flab">Background</label>
      <div class="avpick-row wrap">${AVATAR_STYLES.map(
        (s) =>
          `<button type="button" class="avstyle${style === s.id ? " on" : ""}" data-avstyle="${s.id}">${s.label}</button>`
      ).join("")}</div>
    </div>
    <div class="avpick-pane" data-pane="upload"${kind === "upload" ? "" : " hidden"}>
      <label class="flab">A photo of you</label>
      <div class="avpick-acts">
        <button type="button" class="btn btn-line btn-sm" id="avCamBtn">${ic("i-camera", "sm")} Take a photo</button>
        <input type="file" id="avCam" accept="image/*" capture="user" hidden>
        <label class="btn btn-ghost btn-sm" for="avFile">${ic("i-upload", "sm")} Choose a file</label>
        <input type="file" id="avFile" accept="image/*" hidden>
      </div>
      <p class="tiny muted" style="margin-top:8px">On a phone, "Take a photo" opens the front camera. Square photos look best — whatever you pick is shrunk to 160 × 160 and kept on this device only.</p>
    </div>
    <label class="flab" style="margin-top:14px">Colour</label>
    <div class="avpick-row wrap">${AVATAR_COLOURS.map(
      (c) =>
        `<button type="button" class="avcolour${(pref.colour || "violet") === c.id ? " on" : ""}" data-avcolour="${
          c.id
        }" aria-label="${c.id}" title="${c.id}" style="background:linear-gradient(135deg,${c.c1},${c.c2})"></button>`
    ).join("")}</div>
    <p class="tiny muted" style="margin-top:6px">The colour tints your monogram. A face keeps its own background.</p>
    <div style="display:flex;gap:10px;margin-top:18px;flex-wrap:wrap">
      <button type="button" class="btn btn-ghost btn-sm" id="avReset">Reset</button>
      <button type="button" class="btn btn-lime" id="avSave" style="margin-left:auto">${ic("i-check", "sm")} Save picture</button>
    </div>
  </div>`;
}

function openAvatarPicker() {
  const draft = Object.assign({ kind: "art", art: "a1", style: "gradient", colour: "violet", frame: "" }, avatarPref());
  if (draft.kind === "emoji") {
    draft.art = emojiToArt(draft.emoji);
    draft.kind = "art";
  }
  if (draft.kind === "art") draft.art = avatarArtId(draft);
  openModal(avatarPickerHTML());
  const repaint = () => {
    const keep = S.profile.avatar;
    S.profile.avatar = draft;
    const host = $("#avPreview");
    if (host) host.innerHTML = genAvatar(sessionName() || S.profile.name || "You", 92);
    S.profile.avatar = keep;
    $$(".avpick [data-avkind]").forEach((b) => b.classList.toggle("on", b.dataset.avkind === draft.kind));
    $$(".avpick [data-pane]").forEach((p) => {
      p.hidden = p.dataset.pane !== draft.kind;
    });
    $$(".avpick [data-avart]").forEach((b) => b.classList.toggle("on", b.dataset.avart === draft.art));
    $$(".avpick [data-avframe]").forEach((b) => b.classList.toggle("on", (draft.frame || "") === b.dataset.avframe));
    $$(".avpick [data-avstyle]").forEach((b) =>
      b.classList.toggle("on", b.dataset.avstyle === (draft.style || "gradient"))
    );
    $$(".avpick [data-avcolour]").forEach((b) => b.classList.toggle("on", b.dataset.avcolour === draft.colour));
  };
  $$(".avpick [data-avkind]").forEach((b) =>
    b.addEventListener("click", () => {
      draft.kind = b.dataset.avkind;
      repaint();
    })
  );
  $$(".avpick [data-avart]").forEach((b) =>
    b.addEventListener("click", () => {
      draft.art = b.dataset.avart;
      draft.kind = "art";
      repaint();
    })
  );
  $$(".avpick [data-avframe]").forEach((b) =>
    b.addEventListener("click", () => {
      draft.frame = b.dataset.avframe;
      draft.kind = "art";
      repaint();
    })
  );
  $$(".avpick [data-avstyle]").forEach((b) =>
    b.addEventListener("click", () => {
      draft.style = b.dataset.avstyle;
      draft.kind = "initials";
      repaint();
    })
  );
  $$(".avpick [data-avcolour]").forEach((b) =>
    b.addEventListener("click", () => {
      draft.colour = b.dataset.avcolour;
      repaint();
    })
  );
  /* Take a photo opens the real camera where the browser has one. Where it does
     not — or where permission is refused — the same button falls back to the
     file input, which on a phone opens the camera app anyway. Nothing about the
     save path changes: both routes end in a 160 px square. */
  const takeShot = (data) => {
    draft.kind = "upload";
    draft.data = data;
    repaint();
  };
  const camBtn = $("#avCamBtn");
  if (camBtn)
    camBtn.addEventListener("click", async () => {
      if (typeof pfCameraSupported !== "function" || !pfCameraSupported()) {
        $("#avCam").click();
        return;
      }
      const opened = await pfOpenCamera({
        facing: "user",
        square: true,
        maxSide: 320,
        title: "Take your picture",
        hint: "Line your face up inside the circle. Nothing is saved until you press Save picture.",
        onShot: (url) => pfShrinkImage(url, 160, 0.85, true, takeShot)
      });
      if (!opened) $("#avCam").click();
    });
  ["#avFile", "#avCam"].forEach((sel) => {
    const input = $(sel);
    if (!input) return;
    input.addEventListener("change", () => readAvatarFile(input.files && input.files[0], takeShot));
  });
  $("#avReset").addEventListener("click", () => {
    pfSaveProfile({ avatar: { kind: "initials" } });
    /* the account's picture goes with it, or the next sign-in brings it back */
    if (typeof pfAvatarPush === "function") {
      try {
        Promise.resolve(pfAvatarPush({ kind: "initials" })).catch(() => {});
      } catch (e) {}
    }
    closeModal();
    if (typeof renderShell === "function") renderShell();
    if (typeof renderProfile === "function") renderProfile();
    toast("Picture reset to your initials", "i-user");
  });
  $("#avSave").addEventListener("click", () => {
    const next = { kind: draft.kind };
    if (draft.kind === "art") {
      next.art = draft.art || "a1";
      next.frame = draft.frame || "";
      next.colour = draft.colour;
    } else if (draft.kind === "upload") {
      next.data = draft.data;
    } else {
      next.style = draft.style || "gradient";
      next.colour = draft.colour;
    }
    if (next.kind === "upload" && !next.data) {
      toast("That picture did not load — try another one", "i-info", true);
      return;
    }
    /* one write, and it says whether the device kept it. A big photo is given
       one more chance much smaller before anybody is told it failed: the most
       common failure is a photo that is simply too heavy for this origin. */
    let res = pfSaveProfile({ avatar: next });
    let kept = res.ok;
    if (!kept && next.kind === "upload" && next.data) {
      const smaller = pfTinyData(next.data);
      if (smaller) {
        const again = pfSaveProfile({ avatar: Object.assign({}, next, { data: smaller }) });
        kept = again.ok;
        res = again;
      }
    }
    closeModal();
    if (typeof renderShell === "function") renderShell();
    if (typeof renderProfile === "function") renderProfile();
    if (typeof renderTspace === "function" && document.getElementById("tspaceBox")) renderTspace();
    if (typeof renderTutors === "function" && document.getElementById("tutorBox")) renderTutors();
    if (typeof renderInbox === "function" && document.getElementById("inboxBox")) renderInbox();
    if (typeof pfCardRefresh === "function") pfCardRefresh();
    /* Ask 10: the picture also goes on the account, not only this device, so
       signing in on another phone shows the same face. Nothing waits on it and
       nothing claims it worked: a database without the column keeps the
       on-device copy, which is where it was before. */
    if (kept && typeof pfAvatarPush === "function") {
      try {
        if (S && S.profile) S.profile._avatarSynced = false;
        Promise.resolve(pfAvatarPush(S.profile ? S.profile.avatar : next))
          .then((ok) => {
            if (ok && S && S.profile) {
              S.profile._avatarSynced = true;
              save();
            }
          })
          .catch(() => {});
      } catch (e) {}
    }
    if (kept) toast("Picture saved", "i-check");
    else if (res.reason === "picture" || res.reason === "verify")
      toast("This browser will not store a picture that size — your initials were kept", "i-info", true);
    else toast("This browser refused the save — the picture was not changed", "i-info", true);
  });
}

/* A second, much smaller copy for a browser that would not take the first one.
   96px square, jpeg, a few kilobytes — which every origin can hold. It only
   works when the picture is already decoded (it is: the modal is showing it),
   and it returns "" when it cannot, so the caller can tell the truth. */
function pfTinyData(dataUrl) {
  try {
    const img = new Image();
    img.src = dataUrl;
    if (!img.complete || !img.width) return "";
    const side = Math.min(img.width, img.height) || 1;
    const c = document.createElement("canvas");
    c.width = c.height = Math.max(1, Math.round(Math.min(96, side)));
    c.getContext("2d").drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.7);
  } catch (e) {
    return "";
  }
}

/* Shrink to 160 × 160 (cover crop) so a 4 MB phone photo cannot blow the
   localStorage budget. Falls back to reading the file inline if canvas is
   unavailable, and refuses anything that is not an image. */
function readAvatarFile(file, done) {
  if (!file) return;
  if (!/^image\//.test(file.type)) {
    toast("Pick an image file", "i-info");
    return;
  }
  if (file.size > 6 * 1024 * 1024) {
    toast("That photo is over 6 MB — pick a smaller one", "i-info");
    return;
  }
  const reader = new FileReader();
  reader.onerror = () => toast("Could not read that file", "i-info", true);
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      try {
        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2,
          sy = (img.height - side) / 2;
        const c = document.createElement("canvas");
        c.width = 160;
        c.height = 160;
        const ctx = c.getContext("2d");
        ctx.drawImage(img, sx, sy, side, side, 0, 0, 160, 160);
        done(c.toDataURL("image/jpeg", 0.82));
      } catch (e) {
        done(reader.result);
      }
    };
    img.onerror = () => toast("That image could not be opened", "i-info", true);
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}
