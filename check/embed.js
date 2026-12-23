/* My Garage's side of the CHECK tab. Runs inside the /check/ frame, before Sole Index's own code.
   Sole Index's screens were written as a whole app at the top of their own site. Here they are one tab of My Garage,
   so three things are adjusted from the outside, without touching that code:
   1. Every request to the price engine carries My Garage's key (the engine sits behind My Garage's login).
   2. Addresses the screens write for themselves ("/", "?q=…") stay under /check/. Left alone, "/" would be
      My Garage's own front page, and a restored tab could load My Garage inside itself.
   3. Links that leave for other sites open outside the frame. */
(() => {
  const BASE = window.MY_GARAGE_BASE || "";
  let key = "";
  try { key = localStorage.getItem("my_garage_key") || localStorage.getItem("garage_key") || ""; } catch { /* private mode */ } // the second: saved before the rename

  const realFetch = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    const url = typeof input === "string" ? input : input && input.url;
    let mine = false, to = input;
    try {
      const u = new URL(url, location.href); mine = u.origin === location.origin && u.pathname.startsWith("/api/");
      // In the iPhone app these screens sit inside the app; the server is at MY_GARAGE_BASE (set by scripts/bundle-ios.mjs).
      if (mine && BASE) to = typeof input === "string" ? BASE + u.pathname + u.search : new Request(BASE + u.pathname + u.search, input);
    } catch { /* not an address */ }
    if (!mine) return realFetch(input, init);
    const headers = new Headers(init.headers || (typeof input !== "string" && input.headers) || {});
    headers.set("x-my-garage-key", key);
    return realFetch(to, { ...init, headers });
  };

  const HOME = window.MY_GARAGE_BUNDLED ? "/check/index.html" : "/check/"; // the app serves files by name: a bare folder would come back as My Garage itself
  const keep = url => {
    if (url == null) return url;
    try { const u = new URL(String(url), location.href); if (u.origin === location.origin) return HOME + u.search + u.hash; } catch { /* leave it */ }
    return url;
  };
  for (const fn of ["pushState", "replaceState"]) {
    const real = history[fn].bind(history);
    history[fn] = (state, title, url) => real(state, title, keep(url));
  }

  // My Garage already has a service worker for this site; the frame doesn't register a second one.
  if (navigator.serviceWorker) try { navigator.serviceWorker.register = () => Promise.resolve(); } catch { /* read-only in some browsers */ }

  document.addEventListener("click", e => {
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a) return;
    let u; try { u = new URL(a.href, location.href); } catch { return; }
    if (u.origin !== location.origin && !a.target) { a.target = "_blank"; a.rel = "noopener"; }
  }, true);

  // My Garage can hand over a thing to open ("Open in price check" on an item), or ask for the sneaker list.
  window.addEventListener("message", e => {
    if (e.origin !== location.origin || !e.data) return;
    if (e.data.myGarage === "toastAction") { const b = document.querySelector("#toast button"); if (b) b.click(); return; }
    if (e.data.myGarage !== "check") return;
    const q = String(e.data.q || "").slice(0, 200);
    location.href = HOME + (e.data.view === "mine" ? "?view=mine" : q ? "?q=" + encodeURIComponent(q) : "");
  });

  /* Inside the Stash (Dec 12, 2026: Kris moved the price check onto the Stash and dropped the CHECK tab).
     The frame is named "stash-check" there, and the name survives this page's own reloads. The frame has no scroll
     of its own: it is exactly as tall as what's in it, and the Stash scrolls. So it tells My Garage its height,
     asks for the whole screen while the camera or a bottom sheet is open, and hands its toasts up to My Garage,
     because a toast pinned to the bottom of a tall frame can sit below the screen. */
  if (window.name !== "stash-check" || window.parent === window) return;
  document.documentElement.classList.add("inline");
  const up = m => { try { window.parent.postMessage({ myGarage: "frame", ...m }, location.origin); } catch { /* parent gone */ } };
  let lastH = 0, lastFull = null, lastToast = "", lastQ = null;
  const measure = () => {
    if (!document.body) return;
    const h = Math.ceil(Math.max(document.body.getBoundingClientRect().height, document.body.scrollHeight)); // scrollHeight: a last row that overflows its box
    if (h && h !== lastH) { lastH = h; up({ h }); }
    const full = !!document.querySelector("#scanner:not([hidden]), .picsheet");
    if (full !== lastFull) { lastFull = full; up({ full }); }
    const box = document.getElementById("q"), qv = box ? box.value.slice(0, 120) : "";
    if (qv !== lastQ) { lastQ = qv; up({ q: qv }); } // what's typed in the box also narrows the Stash below it
    const t = document.getElementById("toast");
    const tt = t && !t.hidden ? t.textContent : "";
    if (tt !== lastToast) {
      lastToast = tt;
      if (tt) { const b = t.querySelector("button"); up({ toast: b ? tt.slice(0, tt.length - b.textContent.length) : tt, action: b ? b.textContent : "" }); }
    }
  };
  let queued = false;
  const soon = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; measure(); }); } };
  const start = () => {
    new MutationObserver(soon).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    if (window.ResizeObserver) new ResizeObserver(soon).observe(document.body);
    addEventListener("load", soon); addEventListener("input", soon, true); soon();
  };
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start, { once: true });
})();
