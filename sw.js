/* PathFinder Kenya — service worker (offline app shell).

   Strategy
   ---------
   • precache the shell + every page so the app opens with no network
   • navigations: cached page first, refreshed quietly behind the tap — on a
     phone that is the difference between a tab that opens at once and one
     that waits 150–400 ms on the radio every time
   • same-origin GETs: cache first, no revalidation. Every asset is versioned
     by CACHE_VERSION, so re-fetching all twenty-two of them on each page load
     is radio time and battery for nothing
   • cross-origin (fonts): stale-while-revalidate, and never fatal

   Bump CACHE_VERSION whenever you ship changed assets. */

const CACHE_VERSION = "pf-v1.28.0";
const OFFLINE_PAGE = "index.html";

const PRECACHE = [
  "index.html",
  "404.html",
  "signin.html",
  "signup.html",
  "forgot.html",
  "reset.html",
  "legal/privacy.html",
  "legal/terms.html",
  "admin/dashboard.html",
  "admin/data.html",
  "admin/institutions.html",
  "admin/deployment.html",
  "admin/dpa.html",
  "admin/messages.html",
  "admin/requests.html",
  "admin/safety.html",
  "admin/sessions.html",
  "admin/payments.html",
  "admin/users.html",
  "student/cluster.html",
  "student/dashboard.html",
  "student/funding.html",
  "student/institutions.html",
  "student/messages.html",
  "student/onboarding.html",
  "student/profile.html",
  "student/quiz.html",
  "student/sessions.html",
  "student/tracker.html",
  "student/checkout.html",
  "student/room.html",
  "student/tutors.html",
  "student/welcome.html",
  "tutor/dashboard.html",
  "tutor/messages.html",
  "tutor/profile.html",
  "tutor/schedule.html",
  "tutor/sessions.html",
  "tutor/students.html",
  "tutor/welcome.html",
  "assets/css/style.css",
  "assets/css/app.css",
  "assets/css/theme.css",
  "assets/js/theme.js",
  "assets/js/auth.js",
  "assets/js/profcard.js",
  "assets/js/mpesa.js",
  "assets/js/avatar.js",
  "assets/avatars/a1.jpg",
  "assets/avatars/a2.jpg",
  "assets/avatars/a3.jpg",
  "assets/avatars/a4.jpg",
  "assets/avatars/a5.jpg",
  "assets/avatars/a6.jpg",
  "assets/avatars/a7.jpg",
  "assets/avatars/a8.jpg",
  "assets/avatars/a9.jpg",
  "assets/avatars/a10.jpg",
  /* the campuses we actually have a photograph of */
  "assets/img/inst/uon.jpg",
  "assets/img/inst/jkuat.jpg",
  "assets/img/inst/ku.jpg",
  "assets/img/inst/moi.jpg",
  "assets/img/inst/egerton.jpg",
  "assets/img/inst/tuk.jpg",
  "assets/img/inst/maseno.jpg",
  "assets/img/inst/strathmore.jpg",
  "assets/js/charts.js",
  "assets/js/chat.js",
  "assets/js/session.js",
  "assets/js/cluster.js",
  "assets/js/core.js",
  "assets/js/pages/forgot.js",
  "assets/js/pages/reset.js",
  "assets/js/camera.js",
  "assets/js/data.js",
  "assets/js/icons.js",
  "assets/js/inbox.js",
  "assets/js/locked.js",
  "assets/js/motion.js",
  "assets/js/notify.js",
  "assets/js/onboarding.js",
  "assets/js/recommend.js",
  "assets/js/safety.js",
  "assets/js/shell.js",
  "assets/js/stages.js",
  "assets/js/supabase-config.js",
  "assets/js/supabase.js",
  "assets/js/pages/admin.js",
  "assets/js/pages/cluster.js",
  "assets/js/pages/dashboard.js",
  "assets/js/pages/funding.js",
  "assets/js/pages/home.js",
  "assets/js/pages/institutions.js",
  "assets/js/pages/legal.js",
  "assets/js/pages/messages.js",
  "assets/js/pages/profile.js",
  "assets/js/pages/quiz.js",
  "assets/js/pages/sessions.js",
  "assets/js/pages/checkout.js",
  "assets/js/pages/room.js",
  "assets/js/pages/signin.js",
  "assets/js/pages/signup.js",
  "assets/js/pages/tracker.js",
  "assets/js/pages/tutor-workspace.js",
  "assets/js/pages/tutors.js",
  "assets/js/pages/welcome.js",
  "assets/icons/icon.svg",
  "assets/icons/maskable.svg",
  "manifest.json",
  "lesson/index.html",
  "assets/css/lesson.css",
  "assets/js/lesson/core.js",
  "assets/js/lesson/api.js",
  "assets/js/lesson/media.js",
  "assets/js/lesson/board.js",
  "assets/js/lesson/room.js",
  "assets/js/lesson/settle.js",
  "assets/js/lesson/ui.js",
  "assets/js/lesson/app.js",
  "assets/js/lesson/liveui.js",
  "assets/vendor/agora-rtc-sdk-ng.min.js",
  "assets/vendor/supabase-js.min.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(PRECACHE).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  /* navigations — the cached page first, so a tap is instant; the network
     refreshes that copy quietly for the next visit */
  if (req.mode === "navigate") {
    event.respondWith(
      caches.match(req).then((hit) => {
        const fresh = fetch(req)
          .then((res) => {
            if (res && res.ok) {
              const copy = res.clone();
              caches
                .open(CACHE_VERSION)
                .then((c) => c.put(req, copy))
                .catch(() => {});
            }
            return res;
          })
          .catch(() => null);
        if (hit) {
          fresh.catch(() => {});
          return hit;
        }
        return fresh.then((res) => res || caches.match(OFFLINE_PAGE));
      })
    );
    return;
  }

  /* same-origin assets — the cache answers alone; a new CACHE_VERSION is what
     brings a new copy, so a hit never costs a request */
  if (url.origin === location.origin) {
    event.respondWith(
      caches.match(req).then((hit) => {
        if (hit) return hit;
        return fetch(req).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches
              .open(CACHE_VERSION)
              .then((c) => c.put(req, copy))
              .catch(() => {});
          }
          return res;
        });
      })
    );
    return;
  }

  /* cross-origin (Google Fonts) — stale-while-revalidate, never fatal */
  event.respondWith(
    caches.match(req).then((hit) => {
      const network = fetch(req)
        .then((res) => {
          if (res && (res.ok || res.type === "opaque")) {
            const copy = res.clone();
            caches
              .open(CACHE_VERSION)
              .then((c) => c.put(req, copy))
              .catch(() => {});
          }
          return res;
        })
        .catch(() => hit);
      return hit || network;
    })
  );
});
