/* My Garage standalone runtime.
   Gives the My Garage page the same window.claude.use(...) surface it has inside Claude,
   backed by My Garage's own server (/api/data, /api/asset, /api/ai, /api/sheet).
   Inside Claude this file is never loaded. */
(() => {
  if (window.claude && window.claude.use) return;
  // One address: my-garage.kriskoivisto.com. Anything opened on the old netlify.app one moves over, taking its key along.
  if (location.hostname === "garage-kk.netlify.app") {
    let k = new URLSearchParams(location.search).get("k") || "";
    try { k = k || localStorage.getItem("my_garage_key") || ""; } catch { /* private mode */ }
    location.replace("https://my-garage.kriskoivisto.com" + location.pathname + (k ? "?k=" + encodeURIComponent(k) : "") + location.hash);
    return;
  }
  window.MY_GARAGE_APP = true;

  // Renamed to My Garage on Dec 7, 2026: settings saved under the old names move over once, then the old ones go.
  try {
    for (const [o, n] of [["garage_key", "my_garage_key"], ["garage_cache_v1", "my_garage_cache_v1"], ["garage_owner", "my_garage_owner"],
      ["garage_days", "my_garage_days"], ["garage_install_hide", "my_garage_install_hide"], ["garage_zip", "my_garage_zip"],
      ["garage_ebay_post", "my_garage_ebay_post"], ["srk", "my_garage_ebay_key"]]) {
      const v = localStorage.getItem(o);
      if (v !== null) { if (localStorage.getItem(n) === null) localStorage.setItem(n, v); localStorage.removeItem(o); }
    }
  } catch { /* private mode */ }

  const BASE = window.MY_GARAGE_BASE || ""; // the iPhone app reaches the server here (see app/index.html); on the web it is ""
  const KEY_LS = "my_garage_key", CACHE_LS = "my_garage_cache_v1";
  const q = new URLSearchParams(location.search);
  // The install file goes on before anything else, key or no key, so Chrome and Edge always offer Install.
  // Not on Apple's browsers: a Home Screen or Dock app there has its own storage and opens at the page's own
  // address, so that address has to keep the key and a manifest start_url would drop it.
  const UA = navigator.userAgent;
  const IOS = /iPhone|iPad|iPod/.test(UA) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const MAC_SAFARI = !IOS && /Macintosh/.test(UA) && /Safari\//.test(UA) && !/Chrome|Chromium|Edg\/|OPR\/|Firefox/.test(UA);
  if (!IOS && !MAC_SAFARI) document.head.append(Object.assign(document.createElement("link"), { rel: "manifest", href: "my-garage.webmanifest" }));
  if ("serviceWorker" in navigator && !window.MY_GARAGE_BUNDLED) addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));

  const AS_APP = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true || window.MY_GARAGE_BUNDLED === true;
  let key = q.get("k") || "";
  try {
    const had = localStorage.getItem(KEY_LS) || "";
    // A link for someone else's account (an invite, say) shouldn't quietly take over a device that already has one.
    if (key && had && key !== had && !confirm("This link opens a different My Garage account than the one on this device. Switch this device over to it?")) {
      key = had;
      const u = new URL(location.href); u.searchParams.delete("k"); history.replaceState(null, "", u);
    }
    if (key && key !== had) { localStorage.setItem(KEY_LS, key); localStorage.removeItem(CACHE_LS); }
    // Ask the browser to keep this key: without it a browser may clear it when space runs low, and the app would lock again.
    if (key && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    if (!key) key = had;
  } catch { /* private mode: key lives in the URL */ }
  if (!key) return; // no key: the page shows its "open from your install link" message

  const err = (code, extra) => Object.assign(new Error(code), { code }, extra || {});
  async function api(path, opts = {}) {
    let r;
    try { r = await fetch(BASE + path, { ...opts, headers: { "x-my-garage-key": key, ...(opts.headers || {}) } }); }
    catch (e) { if (e && e.name === "AbortError") throw err("cancelled"); throw err("network"); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw err(d.code || (r.status === 403 ? "forbidden" : "http_" + r.status), { message: d.error || "", reason: d.reason || "" });
    return d;
  }

  /* ---------- db ---------- */
  const docs = new Map();      // path -> data
  let rev = 0, fromCache = true, pending = 0, live = false, failedOnce = false;
  const subs = new Set();      // { kind: "col"|"doc", path, cb, err }
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_LS) || "null");
    if (c && Array.isArray(c.docs)) for (const [p, d] of c.docs) docs.set(p, d);
  } catch { /* no cache */ }
  const saveCache = () => { try { localStorage.setItem(CACHE_LS, JSON.stringify({ docs: [...docs] })); } catch { /* full */ } };
  const clone = v => v == null ? v : JSON.parse(JSON.stringify(v));

  function snapFor(s) {
    const meta = { fromCache, hasPendingWrites: pending > 0 };
    if (s.kind === "col") {
      const pre = s.path + "/";
      const list = [...docs].filter(([p]) => p.startsWith(pre) && !p.slice(pre.length).includes("/"))
        .map(([p, d]) => ({ id: p.slice(pre.length), exists: true, data: () => clone(d) }));
      return { docs: list, size: list.length, empty: !list.length, metadata: meta };
    }
    const d = docs.get(s.path);
    return { id: s.path.split("/").pop(), exists: d !== undefined, data: () => clone(d), metadata: meta };
  }
  const fire = () => subs.forEach(s => { try { s.cb(snapFor(s)); } catch (e) { console.error(e); } });
  let gotData; const firstData = new Promise(r => { gotData = r; setTimeout(r, 6000); }); // first answer from the server (or 6s)

  async function pull() {
    try {
      const d = await api("/api/data" + (rev ? "?rev=" + rev : ""));
      failedOnce = false; siSoon();
      if (d.same) { if (fromCache) { fromCache = false; fire(); } gotData(); return; }
      if (pending) return; // don't clobber optimistic writes; next poll catches up
      docs.clear();
      for (const x of d.docs || []) docs.set(x.path, x.data);
      rev = d.rev; fromCache = false; saveCache(); fire(); gotData();
    } catch (e) {
      if (e.code === "forbidden" && !failedOnce) { failedOnce = true; subs.forEach(s => s.err && s.err(e)); }
    }
  }
  function startLive() {
    if (live) return; live = true;
    pull();
    setInterval(() => { if (!document.hidden) pull(); }, 4000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) pull(); });
    addEventListener("online", pull);
  }

  async function write(op, path, data) {
    const before = docs.get(path);
    if (op === "set") docs.set(path, clone(data));
    else if (op === "update") {
      if (before === undefined) throw err("not_found");
      const next = { ...before };
      for (const [k, v] of Object.entries(data)) { if (v && typeof v === "object" && v.__delete__ === true) delete next[k]; else next[k] = clone(v); }
      docs.set(path, next);
    } else if (op === "delete") docs.delete(path);
    pending++; fire();
    try {
      const r = await api("/api/data", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op, path, data }) });
      if (r.rev === rev + 1) rev = r.rev; // only our write landed; otherwise the next poll reloads
      saveCache(); siSoon();
    } catch (e) {
      if (before === undefined) docs.delete(path); else docs.set(path, before);
      throw e;
    } finally { pending--; fire(); }
  }

  /* ---------- Sole Index photos ----------
     An item that came over from Sole Index (it.soleIndex.sku) sends its cover photo back, so the shoe shows
     your photo there too. Sole Index keeps a photo you set there by hand, and only swaps out a real stock
     photo if you ask it to. `siPhoto` on the item remembers which photo was sent. */
  const SI_PHOTO = BASE + "/api/photo"; // this site carries it to the price engine (netlify/functions/check.mjs)
  const siTried = new Set();
  let siTimer = 0, siBusy = false;
  const siSoon = () => { clearTimeout(siTimer); siTimer = setTimeout(siSync, 2500); };
  function siJpeg(bmp, max, cap) {
    for (let side = max; side >= 200; side = Math.round(side * 0.8)) {
      const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
      for (const q of [0.82, 0.7, 0.55, 0.4]) { const d = c.toDataURL("image/jpeg", q); if (d.length <= cap) return d; }
    }
    return null;
  }
  async function siSync() {
    if (siBusy || fromCache) return;
    siBusy = true;
    try {
      for (const [path, it] of [...docs]) {
        if (!path.startsWith("items/") || !it || !it.soleIndex) continue;
        const sku = String(it.soleIndex.sku || ""), pid = (Array.isArray(it.photos) ? it.photos : [])[0];
        if (!sku || !pid || it.siPhoto === pid || siTried.has(sku + "|" + pid)) continue;
        siTried.add(sku + "|" + pid); // one try per photo per visit; a failure gets another go next time the app opens
        try {
          const r0 = await fetch(BASE + "/_blob/" + encodeURIComponent(pid));
          if (!r0.ok) continue;
          const bmp = await createImageBitmap(await r0.blob());
          const data = siJpeg(bmp, 1000, 560 * 1024), thumb = siJpeg(bmp, 400, 56 * 1024);
          if (!data) continue;
          const r = await fetch(SI_PHOTO, { method: "POST", headers: { "content-type": "application/json", "x-my-garage-key": key }, body: JSON.stringify({ sku, src: "garage", data, thumb }) }); // "garage": the price engine's own tag for these photos
          if (r.ok && docs.has(path)) await write("update", path, { siPhoto: pid });
        } catch (e) { console.warn("Sole Index photo", sku, e); }
      }
    } finally { siBusy = false; }
  }

  const rid = () => { const a = "abcdefghijklmnopqrstuvwxyz0123456789"; let s = ""; const b = crypto.getRandomValues(new Uint8Array(20)); for (const x of b) s += a[x % a.length]; return s; };
  const docRef = path => ({
    id: path.split("/").pop(), path,
    set: data => write("set", path, data),
    update: data => write("update", path, data),
    delete: () => write("delete", path),
    get: async () => { await pull(); return snapFor({ kind: "doc", path }); },
    onSnapshot(cb, e) { const s = { kind: "doc", path, cb, err: e }; subs.add(s); startLive(); queueMicrotask(() => cb(snapFor(s))); return () => subs.delete(s); },
  });
  const db = {
    doc: docRef,
    collection: name => ({
      doc: id => docRef(name + "/" + (id || rid())),
      onSnapshot(cb, e) { const s = { kind: "col", path: name, cb, err: e }; subs.add(s); startLive(); queueMicrotask(() => cb(snapFor(s))); return () => subs.delete(s); },
    }),
  };

  /* ---------- assets ---------- */
  const assets = {
    async upload(blob) {
      const d = await api("/api/asset", { method: "POST", headers: { "content-type": blob.type || "image/jpeg" }, body: blob });
      return { id: d.id, url: d.url };
    },
    delete: id => api("/api/asset?id=" + encodeURIComponent(id), { method: "DELETE" }),
  };

  /* ---------- sample (Claude photo ID) ---------- */
  const b64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] || ""); r.onerror = rej; r.readAsDataURL(blob); });
  const CODE = { declined: "declined", not_configured: "sampling_disabled", refusal: "refused", rate_limited: "rate_limited", invalid_json: "invalid_json", cancelled: "cancelled" };
  const sample = {
    limits: async () => ({ images: { maxCount: 4 } }),
    async json(prompt, opts = {}) {
      // Apple guideline 5.1.2: say that an outside AI gets the photos, and ask, before the first send.
      let agreed = false;
      try { agreed = localStorage.getItem("my_garage_ai_ok") === "1"; } catch { /* private mode */ }
      if (!agreed) {
        if (!confirm("To write your listing, My Garage sends your photos and item details to Claude, an AI made by Anthropic. Send them?")) throw err("declined");
        try { localStorage.setItem("my_garage_ai_ok", "1"); } catch { /* private mode */ }
      }
      const images = [];
      for (const b of (opts.images || []).slice(0, 4)) images.push({ media_type: /^image\/(png|webp|gif)$/.test(b.type) ? b.type : "image/jpeg", data: await b64(b) });
      try {
        const d = await api("/api/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt, images }), signal: opts.signal });
        return d.result;
      } catch (e) { throw err(CODE[e.code] || e.code || "network", { reason: e.reason || "" }); }
    },
  };

  /* ---------- downloads ---------- */
  const downloads = {
    async save({ filename, data }) {
      const blob = data instanceof Blob ? data : new Blob([data], { type: /\.csv$/i.test(filename) ? "text/csv" : "text/plain" });
      const file = new File([blob], filename, { type: blob.type });
      if (navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) {
        try { await navigator.share({ files: [file] }); return; } catch (e) { if (e && e.name === "AbortError") throw err("declined"); }
      }
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = filename;
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    },
  };

  /* ---------- mcp (My Garage Log sheet) ---------- */
  const mcp = {
    async callTool(server, tool, input) {
      if (server !== "Google Sheets" || tool !== "update_values") throw err("not_in_manifest");
      try { return await api("/api/sheet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) }); }
      catch (e) { throw err(e.code === "not_in_manifest" ? "not_in_manifest" : "server_error"); }
    },
  };

  /* ---------- who's signed in ----------
     Kris is the owner. Friends come in on an invite link and get their own stash. */
  const me = api("/api/me").catch(() => null);
  window.MY_GARAGE_ME = me;

  /* ---------- hooked? ----------
     Features first, set-up later (Kris, Dec 7 2026). A friend lands straight in My Garage. "Get the app" waits until
     they're into it: 3 things in the stash, or My Garage opened on 3 different days. eBay set-up waits until they
     tap Post on eBay (the eBay page asks then). Kris never gets the install nudge: he has the real app. */
  const DAYS_LS = "my_garage_days";
  let days = [];
  try { days = JSON.parse(localStorage.getItem(DAYS_LS) || "[]"); if (!Array.isArray(days)) days = []; } catch { days = []; }
  { const t = new Date(), d = t.getFullYear() + "-" + (t.getMonth() + 1) + "-" + t.getDate();
    if (!days.includes(d)) { days = [...days, d].slice(-5); try { localStorage.setItem(DAYS_LS, JSON.stringify(days)); } catch { /* private mode */ } } }
  const hooked = () => days.length >= 3 || [...docs.keys()].filter(p => /^items\/[^/]+$/.test(p)).length >= 3;

  const caps = { db, assets, sample, downloads, mcp };
  // Sheet sync and photo ID only switch on once the server has them set up.
  // Asked up to three times: one slow or odd answer shouldn't hide Claude or the sheet for the whole visit.
  const ready = async n => { for (let i = 0; i < 3; i++) { try { if ((await api("/api/" + n, { method: "GET" })).ready) return true; } catch { /* try again */ } await new Promise(r => setTimeout(r, 700)); } return false; };
  window.claude = { use: async name => {
    if (!caps[name]) throw err("not_granted");
    if (name === "mcp" && !(await ready("sheet"))) throw err("not_in_manifest");
    if (name === "sample" && !(await ready("ai"))) throw err("not_granted");
    return caps[name];
  } };

  /* ---------- install ("Get the app") ----------
     Chrome, Edge and Android hand the page an install prompt; iPhone, iPad and Safari on Mac have no
     such thing, so there the button shows the two taps instead. Hidden once My Garage runs as an app. */
  (() => {
    const HIDE_LS = "my_garage_install_hide";
    const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props || {}); n.append(...kids); return n; };
    const asApp = AS_APP;
    const ios = IOS, macSafari = MAC_SAFARI, ua = UA;
    const android = /Android/.test(ua);
    const deskChrome = !ios && !macSafari && !android && /Chrome\/|Edg\//.test(ua);
    const iosOther = ios && /CriOS|EdgiOS|FxiOS/.test(ua); // Chrome, Edge or Firefox on iPhone: Share sits in the address bar

    if (ios || macSafari) {
      // Apple gives a Home Screen or Dock app its own storage and opens it at the page's own address.
      // So the address carries the key, and there's no manifest here to send the app to a bare "/".
      if (!asApp) try { const u = new URL(location.href); if (u.searchParams.get("k") !== key) { u.searchParams.set("k", key); history.replaceState(null, "", u); } } catch { /* stays as is */ }
    }

    let hidden = false;
    try { hidden = localStorage.getItem(HIDE_LS) === "1"; } catch { /* private mode */ }
    const main = document.querySelector("main");
    if (asApp || !main) return;
    let prompt = null, box = null;

    function show() {
      if (box) return;
      const css = el("style", { textContent:
        "#getapp{display:grid;grid-template-columns:auto 1fr auto auto;align-items:center;gap:6px 12px;background:var(--surface);border:1px solid var(--line);border-left:4px solid var(--act);padding:10px 8px 10px 12px;margin-bottom:14px}" +
        "#getapp img{width:40px;height:40px;display:block}" +
        "#getapp .ga-t{min-width:0;display:flex;flex-direction:column;gap:2px}" +
        "#getapp .ga-t b{font:400 1.05rem var(--font-d);letter-spacing:.05em;text-transform:uppercase;line-height:1.1}" +
        "#getapp .ga-t span{font:400 .72rem var(--font-m);color:var(--muted)}" +
        "#getapp .ga-x{font:inherit;background:none;border:0;color:var(--muted);min-width:40px;min-height:40px;cursor:pointer;font-size:1rem}" +
        "#getapp ol{grid-column:1/-1;margin:4px 0 2px;padding-left:1.4em;display:flex;flex-direction:column;gap:4px;font-size:.9rem}" +
        "#getapp ol b{color:var(--ink)}" });
      const steps = el("ol", { hidden: true });
      const how = deskChrome
        ? [["Click ", "\u22ee", " at the top right of Chrome."], ["Click ", "Cast, save, and share", "."], ["Click ", "Install page as app", " (or Install My Garage), then Install. My Garage lands in your Dock."]]
        : android ? [["Tap ", "\u22ee", " at the top right of Chrome."], ["Tap ", "Add to Home screen", ", then Install."]]
        : iosOther
        ? [["Tap ", "Share", " (the square with the arrow) in the address bar."], ["Tap ", "Add to Home Screen", ". Not listed? Scroll down or tap Edit Actions."], ["Tap ", "Add", ". My Garage lands on your Home Screen."]]
        : ios
        ? [["Tap ", "Share", " (the square with the arrow). Can't see it? It's in the menu button left of the address bar."], ["Tap ", "Add to Home Screen", ". Not listed? Tap View More first."], ["Tap ", "Add", ". My Garage lands on your Home Screen."]]
        : [["In Safari's menu bar, click ", "File", "."], ["Click ", "Add to Dock", "."], ["Click ", "Add", ". My Garage lands in your Dock."]];
      for (const [a, b, c] of how) steps.append(el("li", null, a, el("b", null, b), c));
      const go = el("button", { className: "btn pri sm", type: "button", textContent: prompt ? "Install" : "Show me" });
      go.addEventListener("click", async () => {
        if (!prompt) { steps.hidden = !steps.hidden; return; }
        const p = prompt; prompt = null;
        p.prompt();
        const pick = await p.userChoice.catch(() => null);
        if (pick && pick.outcome === "accepted") done(false); else go.disabled = true;
      });
      const x = el("button", { className: "ga-x", type: "button", textContent: "\u2715" });
      x.setAttribute("aria-label", "Hide this");
      x.addEventListener("click", () => done(true));
      box = el("div", { id: "getapp" }, css,
        el("img", { src: "icon-192.png?v=12", alt: "" }),
        el("div", { className: "ga-t" }, el("b", null, "Get the app"), el("span", null, "Own icon. Full screen.")),
        go, x, steps);
      box.setAttribute("role", "region");
      box.setAttribute("aria-label", "Install My Garage");
      main.prepend(box);
      btn.hidden = true; // the banner says it already; the header button is for after it's closed
    }
    function done(remember) {
      if (box) { box.remove(); box = null; }
      if (!remember && btn) btn.remove();
      if (remember) { btn.hidden = false; try { localStorage.setItem(HIDE_LS, "1"); } catch { /* private mode */ } }
    }

    // Once the banner's closed, a Get the app button stays in the header until My Garage is installed, so there's
    // always a way in. It sits beside the My Garage word, under the tagline, so it never covers it.
    // Friends only, and only once they're hooked (see "hooked?" above).
    let allowed = false;
    const btn = el("button", { className: "btn pri sm", type: "button", id: "getapp-btn", textContent: "Get the app" });
    btn.style.cssText = "position:absolute;top:calc(env(safe-area-inset-top,0px) + 34px);right:max(16px,env(safe-area-inset-right,0px));z-index:5";
    btn.addEventListener("click", async () => {
      if (prompt) { const p = prompt; prompt = null; p.prompt(); const pick = await p.userChoice.catch(() => null); if (pick && pick.outcome === "accepted") done(false); return; }
      if (!box) show();
      const ol = box && box.querySelector("ol"); if (ol) ol.hidden = false;
      if (box) box.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    addEventListener("beforeinstallprompt", e => { e.preventDefault(); prompt = e; if (!allowed) return; if (box) { box.remove(); box = null; } if (!hidden) show(); });
    addEventListener("appinstalled", () => done(false));
    Promise.all([me, firstData]).then(([m]) => {
      if (!m || m.owner || !hooked()) return;
      allowed = true;
      const top = document.querySelector("header.top .wrap");
      if (top) { top.style.position = "relative"; top.append(btn); }
      if (!hidden && (ios || macSafari || deskChrome || android || prompt)) show();
    });
  })();

  /* ---------- updates ----------
     A phone keeps the page in memory for days, so a new version never showed up until the app was force-quit.
     Each build carries a stamp (scripts/build-app.mjs writes it here and into version.json). When My Garage comes
     back to the front it compares the two and reloads itself, unless you're mid-typing or a save is in flight;
     then it shows a bar with an Update button instead. */
  (() => {
    const BUILD = (document.querySelector('meta[name="my-garage-build"]') || {}).content || "";
    const DONE_SS = "my_garage_reloaded_for";
    let busy = false, bar = null;
    const idle = () => {
      const a = document.activeElement, typing = a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
      // the item page's save label is a role=status span: "Saving…", "Claude is working…", then "Saved"
      const saving = [...document.querySelectorAll('[role="status"]')].some(n => /Saving|working/i.test(n.textContent));
      return !typing && !saving;
    };
    const go = v => { try { sessionStorage.setItem(DONE_SS, v); } catch { /* private mode */ } location.reload(); };
    function offer(v) {
      if (bar) return;
      const btn = Object.assign(document.createElement("button"), { type: "button", className: "btn pri sm", textContent: "Update" });
      btn.addEventListener("click", () => go(v));
      bar = Object.assign(document.createElement("div"), { id: "newver" });
      bar.style.cssText = "position:fixed;left:0;right:0;bottom:0;z-index:50;display:flex;align-items:center;gap:12px;justify-content:space-between;background:var(--surface);border-top:2px solid var(--act);padding:10px max(14px,env(safe-area-inset-right,0px)) calc(10px + env(safe-area-inset-bottom,0px)) max(14px,env(safe-area-inset-left,0px));font-weight:700";
      bar.setAttribute("role", "status");
      bar.append("New version of My Garage is ready.", btn);
      document.body.append(bar);
    }
    async function check() {
      if (!BUILD || window.MY_GARAGE_BUNDLED || busy || document.hidden) return; // the iPhone app updates through TestFlight
      busy = true;
      try {
        const r = await fetch("version.json?t=" + Date.now(), { cache: "no-store" });
        const v = r.ok ? String((await r.json()).build || "") : "";
        if (!v || v === BUILD) return;
        let already = "";
        try { already = sessionStorage.getItem(DONE_SS) || ""; } catch { /* private mode */ }
        // Reload once per version on its own; if that didn't take (stale copy somewhere), ask instead of looping.
        if (already !== v && idle()) go(v); else offer(v);
      } catch { /* offline: try again next time */ } finally { busy = false; }
    }
    document.addEventListener("visibilitychange", check);
    addEventListener("pageshow", e => { if (e.persisted) check(); });
    addEventListener("focus", check);
    setInterval(check, 5 * 60 * 1000);
  })();

})();
