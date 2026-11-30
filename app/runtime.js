/* Garage standalone runtime.
   Gives the Garage page the same window.claude.use(...) surface it has inside Claude,
   backed by Garage's own server (/api/data, /api/asset, /api/ai, /api/sheet).
   Inside Claude this file is never loaded. */
(() => {
  if (window.claude && window.claude.use) return;
  window.GARAGE_APP = true;

  const KEY_LS = "garage_key", CACHE_LS = "garage_cache_v1";
  const q = new URLSearchParams(location.search);
  let key = q.get("k") || "";
  try { if (key) localStorage.setItem(KEY_LS, key); else key = localStorage.getItem(KEY_LS) || ""; } catch { /* private mode: key lives in the URL */ }
  if (!key) return; // no key: the page shows its "open from your install link" message

  const err = (code, extra) => Object.assign(new Error(code), { code }, extra || {});
  async function api(path, opts = {}) {
    let r;
    try { r = await fetch(path, { ...opts, headers: { "x-garage-key": key, ...(opts.headers || {}) } }); }
    catch (e) { if (e && e.name === "AbortError") throw err("cancelled"); throw err("network"); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw err(d.code || (r.status === 403 ? "forbidden" : "http_" + r.status), { message: d.error || "" });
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
      failedOnce = false;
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
      saveCache();
    } catch (e) {
      if (before === undefined) docs.delete(path); else docs.set(path, before);
      throw e;
    } finally { pending--; fire(); }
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
      } catch (e) { throw err(CODE[e.code] || e.code || "network"); }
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

  const caps = { db, assets, sample, downloads, mcp };
  // Sheet sync and photo ID only switch on once the server has them set up.
  const ready = n => api("/api/" + n, { method: "GET" }).then(d => !!d.ready).catch(() => false);
  window.claude = { use: async name => {
    if (!caps[name]) throw err("not_granted");
    if (name === "mcp" && !(await ready("sheet"))) throw err("not_in_manifest");
    if (name === "sample" && !(await ready("ai"))) throw err("not_granted");
    return caps[name];
  } };

  if ("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
})();
