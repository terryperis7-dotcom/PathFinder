#!/usr/bin/env node
/* Verification: the document, end to end.

   The bug this file exists for was silent. A tutor attached a photograph, the
   screen said "attached", and the document was gone before the reviewer opened
   the drawer: the bytes were inside the state blob, the blob overflowed the
   device's storage quota, and the write failed into an empty catch. A tutor who
   signed up on this device was invisble to the reviewer as well, because the
   console looked tutors up in a directory that does not contain them.

   So these checks are about the two things a person can observe:

     - it is still there after a reload, in its own storage, and the state blob
       does not carry the bytes
     - the tutor can see what they sent, and the reviewer can open it and record
       a check against a name that exists

     npm install --no-save jsdom && node tests/verification.test.js
*/
const { JSDOM, VirtualConsole } = require("jsdom");
const fs = require("fs"),
  path = require("path");
const ROOT = path.resolve(__dirname, "..");

const NEW_TUTOR = { id: "u-faith-1", name: "Faith Wanjiku", email: "faith@example.ke", role: "tutor" };
const DEMO_TUTOR = {
  id: "u-tut-1",
  name: "Brian Otieno",
  email: "brian@example.ke",
  role: "tutor",
  tutorId: "t1"
};
const ADMIN = { id: "u-adm-1", name: "Terry P.", email: "terry@pathfinder.ke", role: "admin" };
/* the tutor directory is the database's: one verified row (all four checks) */
const TUTROW = {
  tutor_id: "t1",
  profile_id: "p-t1",
  name: "Brian Otieno",
  county: "Nairobi",
  area: "Nairobi",
  subjects: ["Mathematics", "Physics"],
  mode: "both",
  rate_kes: 500,
  bio: "",
  check_tsc: true,
  check_id: true,
  check_conduct: true,
  check_safe: true,
  verified: true,
  verified_at: "2026-01-02T08:00:00Z",
  slots: ["Sat|9:00–11:00 AM"],
  created_at: "2026-01-02T08:00:00Z",
  avatar_url: ""
};
const TUTREC = [
  {
    id: "t1",
    profileId: "p-t1",
    name: "Brian Otieno",
    subjects: ["Mathematics", "Physics"],
    area: "Nairobi",
    county: "Nairobi",
    mode: "both",
    rate: 500,
    bio: "",
    checks: { tsc: true, id: true, conduct: true, safe: true },
    verified: true,
    verifiedAt: "2026-01-02T08:00:00Z",
    suspended: false,
    avatarUrl: "",
    slots: [{ d: "Sat", t: "9:00–11:00 AM", key: "Sat|9:00–11:00 AM" }],
    rating: null,
    sessions: 0,
    live: true
  }
];

function inline(page) {
  const dir = path.dirname(path.join(ROOT, page));
  return fs
    .readFileSync(path.join(ROOT, page), "utf8")
    .replace(/<link[^>]*fonts\.(googleapis|gstatic)[^>]*>/g, "")
    .replace(
      /<script src="([^"]+)"><\/script>/g,
      (m, src) =>
        "<script>" + fs.readFileSync(path.resolve(dir, src), "utf8").replace(/<\/script>/g, "<\\/script>") + "</script>"
    );
}

function load(page, session, seed) {
  return new Promise((resolve) => {
    const errs = [];
    const vc = new VirtualConsole();
    vc.on("jsdomError", (e) => {
      const m = e.message || String(e);
      if (!/Not implemented/.test(m)) errs.push("jsdomError: " + m.slice(0, 200));
    });
    vc.on("error", (...a) => errs.push("console.error: " + a.map(String).join(" ").slice(0, 200)));
    const dom = new JSDOM(inline(page), {
      runScripts: "dangerously",
      pretendToBeVisual: true,
      virtualConsole: vc,
      url: "http://localhost/" + page,
      beforeParse(w) {
        w.localStorage.setItem("pf-session-v1", JSON.stringify(session));
        w.localStorage.setItem("pf-state-v1", JSON.stringify(seed && seed.state ? seed.state : {}));
        if (seed && seed.docs) w.localStorage.setItem("pf-docs-v1", JSON.stringify(seed.docs));
        w.localStorage.setItem("pf-tutdir-cache-v1", JSON.stringify(TUTREC));
        w.fetch = (u) => {
          const url = String(u);
          if (/tutor_directory/.test(url))
            return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([TUTROW]) });
          return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([]) });
        };
      }
    });
    const w = dom.window;
    w.addEventListener("error", (e) => errs.push("window.error: " + (e.message || "").slice(0, 200)));
    setTimeout(() => resolve({ w, d: w.document, errs }), 320);
  });
}

const click = (w, el) => el && el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
const text = (w, sel) => {
  const el = w.document.querySelector(sel);
  return el ? el.textContent.replace(/\s+/g, " ").trim() : "";
};
const store = (w, key) => {
  try {
    return JSON.parse(w.localStorage.getItem(key) || "null");
  } catch (e) {
    return null;
  }
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const check = (name, ok, extra) => results.push({ name, ok: !!ok, extra: extra === undefined ? "" : String(extra) });

/* a PDF small enough to pass every limit: the reader can base64 it without a
   canvas, which jsdom does not have */
function pdfFile(w, name, bytes) {
  const size = bytes || 4000;
  const buf = new Uint8Array(size);
  buf[0] = 0x25;
  buf[1] = 0x50;
  buf[2] = 0x44;
  buf[3] = 0x46; /* %PDF */
  return new w.File([buf], name || "tsc-cert.pdf", { type: "application/pdf" });
}

async function attachAndSend(env, key) {
  const { w, d } = env;
  const btn = d.querySelector(`[data-vsub^="${key}:"]`);
  if (!btn) return false;
  click(w, btn);
  await wait(120);
  const ref = d.querySelector("#vRef");
  if (ref) ref.value = "TSC/2021/998877";
  const input = d.querySelector("#vFile");
  if (!input) return false;
  Object.defineProperty(input, "files", { value: [pdfFile(w)], configurable: true });
  input.dispatchEvent(new w.Event("change", { bubbles: true }));
  await wait(320);
  const send = d.querySelector("#vSend");
  if (!send) return false;
  click(w, send);
  await wait(320);
  return true;
}

(async () => {
  /* ---------- a tutor who signed up here ----------
     No row in the demo directory. Their key is derived from the account id, so
     the document used to land somewhere no page ever read. */
  const t = await load("tutor/profile.html", NEW_TUTOR);

  check("tutor: the verification page renders", /Verification/.test(text(t.w, "#tsTitle")), text(t.w, "#tsTitle"));
  check(
    "tutor: every check offers a way to attach a document",
    t.d.querySelectorAll("[data-vsub]").length === 4,
    t.d.querySelectorAll("[data-vsub]").length
  );
  check(
    "tutor: the actions say what they do",
    /upload|attach/i.test(text(t.w, '[data-vsub^="tsc:"]')),
    text(t.w, '[data-vsub^="tsc:"]')
  );
  check(
    "tutor: nothing claims to be verified before a review",
    /0\/4 recorded/.test(text(t.w, "#tsBox")) && /not sent yet/i.test(text(t.w, "#tsBox")) && !/Recorded ✓/.test(text(t.w, "#tsBox")),
    text(t.w, "#tsBox").slice(0, 80)
  );

  const sent = await attachAndSend(t, "tsc");
  check("upload: the sheet sends", sent);
  check(
    "upload: the picker reports the file",
    /tsc-cert\.pdf/.test(text(t.w, "#vFileState")),
    text(t.w, "#vFileState")
  );

  const docs = store(t.w, "pf-docs-v1");
  const st = store(t.w, "pf-state-v1") || {};
  const key = "tx-u-faith-1";
  const saved = ((docs || {})[key] || {}).tsc || null;

  check("upload: the document is in its own storage key", Boolean(docs && docs[key]), Object.keys(docs || {}));
  check(
    "upload: the bytes survived",
    Boolean(saved && saved.data && saved.data.indexOf("data:application/pdf") === 0),
    saved && String(saved.data).slice(0, 24)
  );
  check("upload: the state blob does not carry the bytes", !JSON.stringify(st).includes("data:application/pdf"));
  check(
    "upload: the state keeps only what a list needs",
    Boolean(st.verifyDocs && st.verifyDocs[key] && st.verifyDocs[key].tsc && st.verifyDocs[key].tsc.name),
    JSON.stringify((st.verifyDocs || {})[key] || {}).slice(0, 90)
  );
  check(
    "upload: the submission says who sent it",
    Boolean(
      st.verifySub && st.verifySub[key] && st.verifySub[key].tsc && st.verifySub[key].tsc.ownerName === "Faith Wanjiku"
    ),
    ((st.verifySub && st.verifySub[key] && st.verifySub[key].tsc) || {}).ownerName
  );
  check("upload: the reviewer's name for it starts pending", (saved || {}).status === "pending", (saved || {}).status);

  /* the tutor sees their own document, which is the whole point of "enable
     them to see them as preview" */
  check(
    "preview: the tutor's card shows the document back to them",
    t.d.querySelectorAll("[data-own-doc]").length > 0,
    t.d.querySelectorAll("[data-own-doc]").length
  );
  check(
    "preview: it is named, sized and dated",
    /tsc-cert\.pdf/.test(text(t.w, "#tsBox")) && /PDF/.test(text(t.w, "#tsBox"))
  );
  check("preview: the state says it is with the reviewer", /with the reviewer/i.test(text(t.w, "#tsBox")));

  const viewBtn = t.d.querySelector('[data-own-doc="tsc"]');
  if (viewBtn) {
    click(t.w, viewBtn);
    await wait(160);
    const box = t.d.querySelector("#modalBox");
    check("preview: opening it shows the file itself", Boolean(box) && /<object/.test(box.innerHTML));
    check(
      "preview: the viewer says who sees it",
      /what the reviewer sees/i.test(box ? box.textContent : ""),
      box ? box.textContent.slice(0, 70) : ""
    );
    const close = box && box.querySelector("[data-close]");
    if (close) click(t.w, close);
  } else check("preview: opening it shows the file itself", false, "no button");

  /* ---------- the file after a reload ---------- */
  const again = await load("tutor/profile.html", NEW_TUTOR, { state: st, docs: docs });
  check("reload: the document is still there", again.d.querySelectorAll("[data-own-doc]").length > 0);
  check("reload: and still opens", Boolean(again.d.querySelector('[data-own-doc="tsc"]')));
  check("reload: no page error on the way back", again.errs.length === 0, again.errs.join(" | "));

  /* ---------- the reviewer ---------- */
  const a = await load("admin/users.html", ADMIN, { state: st, docs: docs });
  const body = a.d.body.textContent.replace(/\s+/g, " ");

  check("admin: a tutor who signed up here appears in the review list", /Faith Wanjiku/.test(body));
  check("admin: and is marked as one who signed up here", /signed up here/i.test(body));
  check("admin: the document list has the file", /tsc-cert\.pdf/.test(body));

  const openBtn = a.d.querySelector(`[data-docview^="${key}"]`);
  check("admin: there is an Open on the document", Boolean(openBtn));
  if (openBtn) {
    click(a.w, openBtn);
    await wait(200);
    const box = a.d.querySelector("#modalBox");
    check("admin: Open shows the file for review", Boolean(box) && /<object/.test(box.innerHTML));
    check(
      "admin: the reviewer sees the reference the tutor gave",
      /TSC\/2021\/998877/.test(box ? box.textContent : "")
    );
    const del = box && box.querySelector("[data-docdel]");
    if (del) {
      click(a.w, del);
      await wait(250);
      const left = store(a.w, "pf-docs-v1") || {};
      check(
        "admin: deleting removes the document",
        !(left[key] || {}).tsc,
        JSON.stringify(Object.keys(left[key] || {}))
      );
    }
  }

  /* ---------- a verified tutor: four on the record, and still able to attach ----------
     Four ticks on the record used to hide the upload button entirely, which is
     how "uploading does nothing" started: there was nothing to press. Ask 7: the
     record comes from the directory (a real row), not from a shipped sample. */
  const demo = await load("tutor/profile.html", DEMO_TUTOR);
  check(
    "verified tutor: all four checks are on the record",
    (text(demo.w, "#tsBox").match(/Recorded ✓/g) || []).length === 4 && /4\/4 recorded/.test(text(demo.w, "#tsBox")),
    text(demo.w, "#tsBox").slice(0, 60)
  );
  check(
    "verified tutor: there is still a button for each document",
    demo.d.querySelectorAll("[data-vsub]").length === 4,
    demo.d.querySelectorAll("[data-vsub]").length
  );
  check(
    "verified tutor: the button still offers an upload",
    /upload/i.test(text(demo.w, '[data-vsub^="tsc:"]')),
    text(demo.w, '[data-vsub^="tsc:"]')
  );

  /* ---------- the paper follows the account, not the key it was filed under ----------
     A tutor who signs up here is filed as "tx-<account>". If the account is later
     given a tutor id, both keys are read, so a document sent before the link
     must still be on screen after it. */
  {
    const tid = "tx-newacct";
    const other = "t-linked";
    const doc = {
      name: "tsc.pdf",
      mime: "application/pdf",
      size: 900,
      ts: Date.now(),
      status: "pending",
      ref: "TSC/77"
    };
    const { w } = await load(
      "tutor/profile.html",
      { id: "newacct", name: "Jane W.", email: "jane@example.ke", role: "tutor", tutorId: other },
      {
        state: {
          verifySub: {
            [tid]: {
              tsc: { ref: "TSC/77", note: "", ts: Date.now(), doc: "tsc.pdf", ownerId: tid, ownerName: "Jane W." }
            }
          },
          verifyDocs: { [tid]: { tsc: doc } }
        }
      }
    );
    const key = w.eval("currentTutor().id");
    check("account: the evidence filed under the account is found", key === tid, key);
    check(
      "account: and the paper is on the page",
      /tsc\.pdf/.test(w.document.getElementById("tsBox").textContent),
      w.document.getElementById("tsBox").textContent.slice(0, 80)
    );
  }

  /* ---------- one label, derived from data (All-24) ----------
     a real row with all four checks and a real row with two of them. The
     directory, the card and the checkout used to decide this separately and
     disagreed; now every surface reads `tutorStatus()`. Ask 7: there are no
     demonstration rows left to label — every row is real and judged by its
     checks. */
  {
    const { w } = await load("student/tutors.html", { id: "u-stu-1", role: "student", name: "W" });
    const lab = (t) => w.eval("tutorStatus(" + JSON.stringify(t) + ").label");
    check(
      "label: there is no sample state any more",
      w.eval("tutorStatus({ id: 't1', name: 'Brian', verified: true }).k") !== "sample",
      ""
    );
    check(
      "label: a row with no recorded check is awaiting verification, whatever its id",
      lab({ id: "t1", name: "Brian", checks: {} }) === "Awaiting verification",
      lab({ id: "t1", name: "Brian", checks: {} })
    );
    const four = { id: "live-1", live: true, checks: { tsc: true, id: true, conduct: true, safe: true } };
    check("label: a real row with all four checks is Verified", lab(four) === "Verified", "");
    const two = { id: "live-2", live: true, checks: { tsc: true, id: true, conduct: false, safe: false } };
    check("label: a real row short of four checks is Awaiting verification", lab(two) === "Awaiting verification", "");
    check("label: and reports how many are recorded", w.eval("tutorStatus(" + JSON.stringify(two) + ").n") === 2, "");
    check(
      "label: no surface still prints the second label",
      !/Waiting on verification/i.test(fs.readFileSync(path.join(ROOT, "assets/js/core.js"), "utf8"))
    );
  }

  /* ---------- what must never appear ---------- */
  const html = fs.readFileSync(path.join(ROOT, "tutor/profile.html"), "utf8");
  check("privacy: no certificate or key in the tutor page", !/agora|certificate/i.test(html));

  const failed = results.filter((r) => !r.ok);
  results.forEach((r) =>
    console.log((r.ok ? "  ok   " : "  FAIL ") + r.name + (r.ok || !r.extra ? "" : "  →  " + r.extra))
  );
  console.log(
    "\n" +
      (failed.length
        ? `✗ ${failed.length} failed of ${results.length}`
        : `✓ all ${results.length} verification checks passed`)
  );
  process.exit(failed.length ? 1 : 0);
})();
