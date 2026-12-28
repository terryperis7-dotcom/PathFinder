/* What this device is actually running.
   Loaded only by /phone-check.html. No dependency on core.js, shell.js or the
   service worker: if any of those are the broken part, this still has to work. */
(async function () {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const rows = [];
  const row = (label, value, tone) => rows.push({ label, value: String(value), tone: tone || "" });

  function buildOf(text) {
    const m = /PF_BUILD\s*=\s*"([^"]+)"/.exec(text || "");
    return m ? m[1] : null;
  }

  const environment = () => {
    const de = document.documentElement;
    const vv = window.visualViewport;
    row("address", location.origin + location.pathname);
    row("screen", `${window.innerWidth} × ${window.innerHeight} (dpr ${window.devicePixelRatio || 1})`);
    row("visible area", vv ? `${Math.round(vv.width)} × ${Math.round(vv.height)}` : "not reported");
    row("page height", `${de.scrollHeight}px (${de.scrollHeight > de.clientHeight + 4 ? "longer than the screen" : "one screen"})`);
    row("body overflow", getComputedStyle(document.body).overflowY + " / " + getComputedStyle(document.body).overflowX);
    row("touch", navigator.maxTouchPoints ? `${navigator.maxTouchPoints} points` : "none");
    row("secure connection", location.protocol === "https:" ? "yes" : `no — ${location.protocol}`);
    row("browser", navigator.userAgent);
  };

  /* ---- what the network says, and what this device would actually run ---- */
  async function builds() {
    let net = null,
      cached = null,
      error = null;
    try {
      const res = await fetch("assets/js/core.js", { cache: "no-store" });
      net = res.ok ? buildOf(await res.text()) : null;
      if (!res.ok) error = "the server answered " + res.status;
    } catch (e) {
      error = "the network would not answer (" + (e && e.message ? e.message : e) + ")";
    }
    try {
      if (window.caches) {
        const hit = await caches.match("assets/js/core.js", { ignoreSearch: true });
        if (hit) cached = buildOf(await hit.text());
      }
    } catch (e) {}
    return { net, cached, error };
  }

  async function workers() {
    const ctrl = navigator.serviceWorker ? navigator.serviceWorker.controller : null;
    let regs = [];
    let keys = [];
    let counts = [];
    try {
      if (navigator.serviceWorker) regs = await navigator.serviceWorker.getRegistrations();
    } catch (e) {}
    try {
      if (window.caches) {
        keys = await caches.keys();
        for (const k of keys) {
          const c = await caches.open(k);
          const entries = await c.keys();
          counts.push(`${k}: ${entries.length} files`);
        }
      }
    } catch (e) {}
    return { ctrl, regs, keys, counts };
  }

  /* ---- can this device scroll and tap at all? ---- */
  function scrollProbe() {
    const box = $("#probe");
    return new Promise((resolve) => {
      box.scrollTop = 0;
      let moved = false;
      box.addEventListener("scroll", () => (moved = true), { once: false });
      setTimeout(() => {
        box.scrollTop = 60;
        setTimeout(() => {
          resolve({ programmatic: box.scrollTop > 0, moved });
        }, 120);
      }, 350);
    });
  }

  /* ---- render ---- */
  const paint = () => {
    const list = $("#rows");
    list.innerHTML = rows
      .map(
        (r) =>
          `<div class="row"><span class="k">${r.label}</span><b class="${r.tone}">${r.value
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")}</b></div>`
      )
      .join("");
  };

  environment();
  paint();

  const [b, w, s] = await Promise.all([builds(), workers(), scrollProbe()]);

  const verdict = $("#verdict");
  const card = $("#card");

  /* the one line that matters */
  let tone = "good",
    headline = "This phone is running the newest build",
    detail = "";
  if (b.error) {
    tone = "bad";
    headline = "This phone cannot reach the server";
    detail = b.error;
  } else if (b.cached && b.net && b.cached !== b.net) {
    tone = "bad";
    headline = "This phone is running an older build";
    detail = `The device would load build ${b.cached}; the server is serving build ${b.net}. That mismatch is exactly what "the page will not scroll and the buttons are dead" looks like.`;
  } else if (b.net && !w.ctrl) {
    tone = "warn";
    headline = `No worker is installed — this page is live at build ${b.net}`;
    detail = "Nothing is cached, so nothing can be stale. If the app still misbehaves, send the report below.";
  } else if (w.ctrl && w.keys.length && !b.cached) {
    tone = "warn";
    headline = "A worker is running but its cache holds no app files";
    detail = "That is not harmful on its own; the worker fetches from the network first.";
  }

  card.className = "card " + tone;
  verdict.innerHTML = `<h2>${headline}</h2>${detail ? `<p>${detail}</p>` : ""}`;

  row("this device's build", b.cached || (w.ctrl ? "cached copy not readable" : "no copy cached"), b.cached && b.net && b.cached !== b.net ? "bad" : "");
  row("the server's build", b.net || "unknown", "");
  row("worker controlling this page", w.ctrl ? w.ctrl.scriptURL : "none", w.ctrl ? "" : "warn");
  row("workers registered", w.regs.length ? w.regs.map((r) => r.active && r.active.scriptURL).join(", ") : "none");
  row("caches on this device", w.counts.length ? w.counts.join(" · ") : "none");
  row("the list inside this page scrolls", s.moved ? "yes" : s.programmatic ? "only when asked to" : "no", s.moved ? "good" : "bad");
  paint();

  $("#report").addEventListener("click", async () => {
    const text = rows.map((r) => `${r.label}: ${r.value}`).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      $("#report").textContent = "Copied — paste it in the chat";
    } catch (e) {
      $("#out").textContent = text;
      $("#out").hidden = false;
    }
  });

  $("#fix").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = "Clearing this phone…";
    try {
      if (window.pfHardReset) await window.pfHardReset();
      else {
        if (navigator.serviceWorker) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((r) => r.unregister()));
        }
        if (window.caches) {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
      }
      btn.textContent = "Cleared — loading the app…";
      location.replace("student/dashboard.html");
    } catch (err) {
      btn.disabled = false;
      btn.textContent = "Fix this phone";
      $("#out").hidden = false;
      $("#out").textContent = "Could not clear: " + (err && err.message ? err.message : err);
    }
  });

  $("#reload").addEventListener("click", () => location.reload());
})();
