/* PathFinder Kenya — light and dark, chosen by the person reading.
 *
 * This file is loaded in <head>, synchronously, before the page is painted.
 * That is the whole point: if the choice were applied after the page appeared,
 * a dark-mode reader would get a flash of white every time they moved between
 * pages. The site allows no inline script (Content-Security-Policy: script-src
 * 'self'), so this small same-origin file is the only place it can happen.
 *
 * Three answers are possible:
 *   "light"   the person chose light
 *   "dark"    the person chose dark
 *   "system"  nobody has chosen: follow the phone (the default)
 *
 * The choice is stored in localStorage under pf-theme-v1 and is per browser,
 * not per account: a shared phone in a cyber café should not carry somebody
 * else's preference into the next person's session.
 */
(function () {
  "use strict";

  var KEY = "pf-theme-v1";
  var root = document.documentElement;
  var META_LIGHT = "#0e7357";
  var META_DARK = "#0f1013";

  function read() {
    try {
      var v = localStorage.getItem(KEY);
      return v === "light" || v === "dark" ? v : "system";
    } catch (e) {
      /* private mode, or storage turned off: follow the phone */
      return "system";
    }
  }

  function write(v) {
    try {
      localStorage.setItem(KEY, v);
    } catch (e) {
      /* the page still switches; it just will not be remembered */
    }
  }

  function phonePrefersDark() {
    return !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  }

  function resolve(choice) {
    if (choice === "light" || choice === "dark") return choice;
    return phonePrefersDark() ? "dark" : "light";
  }

  function apply(choice) {
    var now = resolve(choice);
    /* "system" is the absence of a decision, and the stylesheet reads it that
       way: with no attribute, the phone's own setting wins */
    if (choice === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", now);
    root.style.colorScheme = now;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", now === "dark" ? META_DARK : META_LIGHT);
    return now;
  }

  function paint() {
    var now = resolve(read());
    var isDark = now === "dark";
    var btns = document.querySelectorAll("[data-theme-btn]");
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      b.setAttribute("aria-pressed", isDark ? "true" : "false");
      b.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
      b.setAttribute("title", isDark ? "Switch to light mode" : "Switch to dark mode");
      var ic = b.querySelector("svg use");
      if (ic) ic.setAttribute("href", isDark ? "#i-sun" : "#i-moon");
      var label = b.querySelector(".theme-btn-label");
      if (label) label.textContent = isDark ? "Light" : "Dark";
    }
    return isDark;
  }

  function set(choice) {
    var next = choice === "light" || choice === "dark" ? choice : "system";
    write(next);
    apply(next);
    paint();
    return next;
  }

  function toggle() {
    /* a tap always makes a choice, even if the phone was deciding before */
    return set(resolve(read()) === "dark" ? "light" : "dark");
  }

  /* the button does not exist yet when this file runs, so one listener on the
     document covers every page and every later re-render */
  document.addEventListener("click", function (e) {
    var t = e.target;
    while (t && t !== document) {
      if (t.hasAttribute && t.hasAttribute("data-theme-btn")) {
        e.preventDefault();
        toggle();
        return;
      }
      t = t.parentNode;
    }
  });

  /* a phone that switches itself at sunset should carry the page with it */
  if (window.matchMedia) {
    try {
      var mq = window.matchMedia("(prefers-color-scheme: dark)");
      var onChange = function () {
        if (read() === "system") {
          apply("system");
          paint();
        }
      };
      if (mq.addEventListener) mq.addEventListener("change", onChange);
      else if (mq.addListener) mq.addListener(onChange);
    } catch (e) {
      /* old browsers simply keep the theme they painted with */
    }
  }

  apply(read());
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", paint);
  } else {
    paint();
  }

  window.pfTheme = {
    key: KEY,
    get: read,
    resolve: resolve,
    set: set,
    toggle: toggle,
    paint: paint,
    /* the markup both the top bar and the public header use */
    button: function () {
      return (
        '<button type="button" class="theme-btn" data-theme-btn aria-pressed="false" aria-label="Switch to dark mode" title="Switch to dark mode">' +
        '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-moon" /></svg>' +
        '<span class="theme-btn-label">Dark</span>' +
        "</button>"
      );
    }
  };
})();
