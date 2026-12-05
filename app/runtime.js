/* Garage standalone runtime.
   Gives the Garage page the same window.claude.use(...) surface it has inside Claude,
   backed by Garage's own server (/api/data, /api/asset, /api/ai, /api/sheet).
   Inside Claude this file is never loaded. */
(() => {
  if (window.claude && window.claude.use) return;
  window.GARAGE_APP = true;

  const KEY_LS = "garage_key", CACHE_LS = "garage_cache_v1";
  const q = new URLSearchParams(location.search);
  // The install file goes on before anything else, key or no key, so Chrome and Edge always offer Install.
  // Not on Apple's browsers: a Home Screen or Dock app there has its own storage and opens at the page's own
  // address, so that address has to keep the key and a manifest start_url would drop it.
  const UA = navigator.userAgent;
  const IOS = /iPhone|iPad|iPod/.test(UA) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const MAC_SAFARI = !IOS && /Macintosh/.test(UA) && /Safari\//.test(UA) && !/Chrome|Chromium|Edg\/|OPR\/|Firefox/.test(UA);
  if (!IOS && !MAC_SAFARI) document.head.append(Object.assign(document.createElement("link"), { rel: "manifest", href: "garage.webmanifest" }));
  if ("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));

  const AS_APP = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  let key = q.get("k") || "";
  try {
    const had = localStorage.getItem(KEY_LS) || "";
    // A link for someone else's Garage (an invite, say) shouldn't quietly take over a device that already has one.
    if (key && had && key !== had && !confirm("This link opens a different Garage than the one on this device. Switch this device over to it?")) {
      key = had;
      const u = new URL(location.href); u.searchParams.delete("k"); history.replaceState(null, "", u);
    }
    if (key && key !== had) { localStorage.setItem(KEY_LS, key); localStorage.removeItem(CACHE_LS); }
    if (!key) key = had;
  } catch { /* private mode: key lives in the URL */ }
  if (!key) return; // no key: the page shows its "open from your install link" message

  const err = (code, extra) => Object.assign(new Error(code), { code }, extra || {});
  async function api(path, opts = {}) {
    let r;
    try { r = await fetch(path, { ...opts, headers: { "x-garage-key": key, ...(opts.headers || {}) } }); }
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

  async function pull() {
    try {
      const d = await api("/api/data" + (rev ? "?rev=" + rev : ""));
      failedOnce = false; siSoon();
      if (d.same) { if (fromCache) { fromCache = false; fire(); } return; }
      if (pending) return; // don't clobber optimistic writes; next poll catches up
      docs.clear();
      for (const x of d.docs || []) docs.set(x.path, x.data);
      rev = d.rev; fromCache = false; saveCache(); fire();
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
  const SI_PHOTO = "/api/photo"; // this site carries it to the price engine (netlify/functions/check.mjs)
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
          const r0 = await fetch("/_blob/" + encodeURIComponent(pid));
          if (!r0.ok) continue;
          const bmp = await createImageBitmap(await r0.blob());
          const data = siJpeg(bmp, 1000, 560 * 1024), thumb = siJpeg(bmp, 400, 56 * 1024);
          if (!data) continue;
          const r = await fetch(SI_PHOTO, { method: "POST", headers: { "content-type": "application/json", "x-garage-key": key }, body: JSON.stringify({ sku, src: "garage", data, thumb }) });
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
  const CODE = { not_configured: "sampling_disabled", refusal: "refused", rate_limited: "rate_limited", invalid_json: "invalid_json", cancelled: "cancelled" };
  const sample = {
    limits: async () => ({ images: { maxCount: 4 } }),
    async json(prompt, opts = {}) {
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

  /* ---------- mcp (Garage Log sheet) ---------- */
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
  window.GARAGE_ME = me;

  /* ---------- welcome ----------
     A friend's first visit in the browser: one screen that walks them through putting Garage on the Home Screen.
     Once it's opened from the Home Screen this never shows. */
  const WEL_CSS =
      ".gwel{position:fixed;inset:0;z-index:70;overflow-y:auto;background:var(--bg);padding:calc(env(safe-area-inset-top,0px) + 28px) max(20px,env(safe-area-inset-right,0px)) calc(env(safe-area-inset-bottom,0px) + 28px) max(20px,env(safe-area-inset-left,0px))}" +
      ".gwel .w{max-width:460px;margin:0 auto;display:flex;flex-direction:column;gap:18px}" +
      ".gwel img{width:72px;height:72px}" +
      ".gwel h2{font:400 2rem/1.05 var(--font-d);letter-spacing:.01em;text-transform:uppercase;margin:0}" +
      ".gwel h2 b{font-weight:400;color:var(--act)}" +
      ".gwel p{font-size:1.05rem;color:var(--cement);margin:0}" +
      ".gwel ol{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px;counter-reset:w}" +
      ".gwel li{counter-increment:w;display:flex;gap:14px;align-items:flex-start;background:var(--surface);border:1px solid var(--line);padding:14px;font-size:1.08rem;line-height:1.4}" +
      ".gwel li::before{content:counter(w);flex:none;display:grid;place-items:center;width:34px;height:34px;background:var(--act);color:var(--act-ink);font:400 1.2rem var(--font-d)}" +
      ".gwel li b{color:var(--ink)}" +
      ".gwel .btn{min-height:52px;width:100%}" +
      ".gwel .in{font-size:1.2rem;min-height:52px}" +
      ".gwel .ok{background:var(--surface);border-left:4px solid var(--act);padding:14px;color:var(--ink);font-size:1.08rem}";

  /* ---------- set-up, step 2 (optional): connect eBay ----------
     Shown once to a friend, the first time Garage opens as an app (or right after they skip the Home Screen step).
     Skipping is fine: it lives on the Sites tab for later. */
  let ebayStepOpen = false;
  async function ebayStep(m) {
    if (!m || m.owner || ebayStepOpen) return;
    try { if (localStorage.getItem("garage_setup_ebay") === "1") return; } catch { /* private mode: show it */ }
    let st = null; try { st = await api("/api/ebay/status"); } catch { return; }
    const finish = () => { try { localStorage.setItem("garage_setup_ebay", "1"); } catch { /* fine */ } };
    if (st && st.connected) { finish(); return; }
    ebayStepOpen = true;
    const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props || {}); n.append(...kids.filter(k => k != null)); return n; };
    const html = (tag, h) => { const n = document.createElement(tag); n.innerHTML = h; return n; };
    const zip = el("input", { className: "in", id: "setup-zip", inputMode: "numeric", maxLength: 5, placeholder: "ZIP you ship from", autocomplete: "postal-code" });
    const note = el("p", { className: "small", textContent: "" });
    const go = el("a", { className: "btn pri", id: "setup-ebay", href: "#", target: "_blank", rel: "noopener", textContent: "Connect eBay" });
    go.addEventListener("click", e => {
      const z = zip.value.trim();
      if (!/^\d{5}$/.test(z)) { e.preventDefault(); note.textContent = "Type the 5-digit ZIP you ship from first."; zip.focus(); return; }
      go.href = "/api/ebay/connect?key=" + encodeURIComponent(key) + "&zip=" + z;
      note.textContent = "Sign in to eBay, tap Agree, then come back here.";
    });
    const skip = el("button", { className: "btn", type: "button", id: "setup-skip", textContent: "Skip for now" });
    const list = el("ol", null,
      html("li", "<span>Type the <b>ZIP code</b> you'd ship from.</span>"),
      html("li", "<span>Tap <b>Connect eBay</b> and sign in to your eBay account.</span>"),
      html("li", "<span>Tap <b>Agree</b>. That lets Garage post for you. It can't see your password.</span>"),
      html("li", "<span>Come back here. You're set.</span>"));
    const box = el("div", { className: "gwel", id: "setup-ebay-box" }, el("style", { textContent: WEL_CSS }), el("div", { className: "w" },
      el("span", { className: "kicker", textContent: "/// Optional" }),
      html("h2", "Sell on <b>eBay</b>?"),
      el("p", { textContent: "Connect your eBay once and Garage posts there for you: photos, title and price. No eBay, or not sure? Skip it. Garage works fine without." }),
      zip, go, note, skip,
      el("p", { className: "small", textContent: "You can always do this later under Sites." }),
      el("span", { className: "kicker", textContent: "/// How it goes" }), list));
    box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Connect eBay (optional)");
    const close = () => { finish(); ebayStepOpen = false; document.removeEventListener("visibilitychange", back); box.remove(); };
    skip.onclick = close;
    // back from eBay: if it took, say so and move on
    async function back() {
      if (document.hidden || !box.isConnected) return;
      let now = null; try { now = await api("/api/ebay/status"); } catch { return; }
      if (!now || !now.connected) return;
      const w = box.querySelector(".w");
      w.replaceChildren(el("span", { className: "kicker", textContent: "/// Done" }), html("h2", "eBay <b>connected</b>"),
        el("div", { className: "ok", textContent: "Garage can post to your eBay now. Open any item and tap Post." }),
        Object.assign(el("button", { className: "btn pri", type: "button", id: "setup-done", textContent: "Start using Garage" }), { onclick: close }));
    }
    document.addEventListener("visibilitychange", back);
    addEventListener("focus", back);
    document.body.append(box);
  }

  me.then(m => {
    if (!m || m.owner) return;
    let welcomed = false; try { welcomed = localStorage.getItem("garage_welcomed") === "1"; } catch { /* private mode */ }
    // already on the Home Screen (or they passed on that): straight to the optional eBay step
    if (AS_APP || welcomed) { const run = () => ebayStep(m); if (document.body) run(); else addEventListener("DOMContentLoaded", run); return; }
    const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props || {}); n.append(...kids.filter(k => k != null)); return n; };
    const android = /Android/.test(UA), inApp = /FBAN|FBAV|FB_IAB|Instagram|Line\/|Snapchat|TikTok|musical_ly|GSA\//.test(UA);
    const phone = IOS || android;
    const share = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-5px"><path d="M12 15V3M8 7l4-4 4 4M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>';
    const steps = inApp ? ["Tap the <b>\u2022\u2022\u2022</b> or <b>compass</b> button on this screen.", "Tap <b>Open in " + (IOS ? "Safari" : "Chrome") + "</b>.", "Then follow the steps you see there."]
      : IOS ? ["Tap the <b>Share</b> button " + share + ". Don't see it? Tap <b>\u2022\u2022\u2022</b> next to the address bar first.", "Scroll down and tap <b>Add to Home Screen</b>.", "Tap <b>Add</b>, top right.", "Close this, then open <b>Garage</b> from your Home Screen."]
      : android ? ["Tap <b>\u22ee</b> at the top right of Chrome.", "Tap <b>Add to Home screen</b> (or <b>Install app</b>).", "Tap <b>Install</b>.", "Open <b>Garage</b> from your Home screen."]
      : ["Garage works best on your phone.", "Open this same link on your phone.", "It'll show you how to add it to your Home Screen."];
    const css = el("style", { textContent: WEL_CSS });
    const list = el("ol"); for (const t of steps) { const li = el("li"); const sp = el("span"); sp.innerHTML = t; li.append(sp); list.append(li); }
    const done = () => { try { localStorage.setItem("garage_welcomed", "1"); } catch { /* fine */ } box.remove(); ebayStep(m); };
    const first = String(m.name || "").split(" ")[0];
    const title = el("h2"); title.innerHTML = inApp ? "Open this in <b>" + (IOS ? "Safari" : "Chrome") + "</b> first" : phone ? "Put <b>Garage</b> on your Home Screen" : "Open <b>Garage</b> on your phone";
    const box = el("div", { id: "welcome", className: "gwel" }, css, el("div", { className: "w" },
      el("img", { src: "icon-192.png?v=3", alt: "" }),
      el("span", { className: "kicker", textContent: "/// Welcome" + (first ? ", " + first : "") }),
      title,
      el("p", { textContent: inApp ? "You're inside another app's browser, and it can't save Garage to your phone." : phone ? "It takes 10 seconds. After that it opens like any other app, with its own icon." : "You can still look around here." }),
      list,
      phone && !inApp ? el("p", { textContent: "This is your own private Garage. Nobody else sees what's in it." }) : null,
      Object.assign(el("button", { className: "btn", type: "button", textContent: phone && !inApp ? "I'll do it later" : "Keep going here" }), { onclick: done })));
    box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Welcome to Garage");
    const put = () => document.body.append(box);
    if (document.body) put(); else addEventListener("DOMContentLoaded", put);
  });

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
     such thing, so there the button shows the two taps instead. Hidden once Garage runs as an app. */
  (() => {
    const HIDE_LS = "garage_install_hide";
    const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props || {}); n.append(...kids); return n; };
    const asApp = AS_APP;
    const ios = IOS, macSafari = MAC_SAFARI, ua = UA;
    const android = /Android/.test(ua);
    const deskChrome = !ios && !macSafari && !android && /Chrome\/|Edg\//.test(ua);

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
        ? [["Click ", "\u22ee", " at the top right of Chrome."], ["Click ", "Cast, save, and share", "."], ["Click ", "Install page as app", " (or Install Garage), then Install. Garage lands in your Dock."]]
        : android ? [["Tap ", "\u22ee", " at the top right of Chrome."], ["Tap ", "Add to Home screen", ", then Install."]]
        : ios
        ? [["Tap ", "Share", " (the square with the arrow). Can't see it? It's in the menu button left of the address bar."], ["Tap ", "Add to Home Screen", ". Not listed? Tap View More first."], ["Tap ", "Add", ". Garage lands on your Home Screen."]]
        : [["In Safari's menu bar, click ", "File", "."], ["Click ", "Add to Dock", "."], ["Click ", "Add", ". Garage lands in your Dock."]];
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
        el("img", { src: "icon-192.png?v=3", alt: "" }),
        el("div", { className: "ga-t" }, el("b", null, "Get the app"), el("span", null, "Own icon. Full screen.")),
        go, x, steps);
      box.setAttribute("role", "region");
      box.setAttribute("aria-label", "Install Garage");
      main.prepend(box);
    }
    function done(remember) {
      if (box) { box.remove(); box = null; }
      if (!remember && btn) btn.remove();
      if (remember) try { localStorage.setItem(HIDE_LS, "1"); } catch { /* private mode */ }
    }

    // A Get the app button that stays in the header until Garage is installed, so there's always a way in.
    const btn = el("button", { className: "btn pri sm", type: "button", id: "getapp-btn", textContent: "Get the app" });
    btn.style.cssText = "position:absolute;top:calc(env(safe-area-inset-top,0px) + 16px);right:max(16px,env(safe-area-inset-right,0px));z-index:5";
    btn.addEventListener("click", async () => {
      if (prompt) { const p = prompt; prompt = null; p.prompt(); const pick = await p.userChoice.catch(() => null); if (pick && pick.outcome === "accepted") done(false); return; }
      if (!box) show();
      const ol = box && box.querySelector("ol"); if (ol) ol.hidden = false;
      if (box) box.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    const top = document.querySelector("header.top .wrap");
    if (top) { top.style.position = "relative"; top.append(btn); }

    addEventListener("beforeinstallprompt", e => { e.preventDefault(); prompt = e; if (box) { box.remove(); box = null; } if (!hidden) show(); });
    addEventListener("appinstalled", () => done(false));
    if (!hidden && (ios || macSafari || deskChrome || android)) show();
  })();

  /* ---------- updates ----------
     A phone keeps the page in memory for days, so a new version never showed up until the app was force-quit.
     Each build carries a stamp (scripts/build-app.mjs writes it here and into version.json). When Garage comes
     back to the front it compares the two and reloads itself, unless you're mid-typing or a save is in flight;
     then it shows a bar with an Update button instead. */
  (() => {
    const BUILD = (document.querySelector('meta[name="garage-build"]') || {}).content || "";
    const DONE_SS = "garage_reloaded_for";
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
      bar.append("New version of Garage is ready.", btn);
      document.body.append(bar);
    }
    async function check() {
      if (!BUILD || busy || document.hidden) return;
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
