// My Garage Autofill: My Garage's Publish button opens a sell page with "#my-garage=<listing>".
// This script saves that listing, waits for the sell form, fills the fields it can find, drops in the photos,
// and leaves Post to you.
(() => {
  "use strict";
  const KEY = "my_garage_payload";
  const MAX_AGE = 60 * 60 * 1000;
  const HOSTS = { ebay: "ebay.com", fb: "facebook.com", mercari: "mercari.com", depop: "depop.com", grailed: "grailed.com",
    vinted: "vinted.com", swappa: "swappa.com", poshmark: "poshmark.com", craigslist: "craigslist.org", stockx: "stockx.com", etsy: "etsy.com", offerup: "offerup.com" };

  function decode(s) {
    const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  const m = location.hash.match(/(?:my-)?garage=([A-Za-z0-9_-]+)/);
  if (m) {
    try {
      const data = decode(m[1]);
      chrome.storage.local.set({ [KEY]: { data, at: Date.now(), done: false } });
      history.replaceState(null, "", location.pathname + location.search);
    } catch (e) { /* not a My Garage link */ }
  }

  const onSite = d => d && HOSTS[d.site] && location.hostname.endsWith(HOSTS[d.site]);

  chrome.storage.local.get(KEY, r => {
    const p = r && r[KEY];
    if (!p || Date.now() - p.at > MAX_AGE || !onSite(p.data)) return;
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => start(p), { once: true });
    else start(p);
  });

  /* ---------- finding fields ---------- */
  const FIELDS = [
    { key: "title", re: /(\btitle\b|item name|listing name|what are you selling|name your item|posting ?title)/i },
    { key: "description", re: /(descri|details|tell buyers|about (this|the) item|posting ?body|\bbody\b)/i, prefer: "textarea" },
    { key: "price", re: /(\bprice\b|asking|how much)/i, not: /(original|retail|shipping|minimum|floor|offer|smart|compare)/i },
    { key: "brand", re: /\b(brand|designer|manufacturer|make)\b/i },
    { key: "size", re: /\bsize\b/i },
    { key: "color", re: /\bcolou?r\b/i },
    { key: "model", re: /\b(model|style ?code|sku|mpn)\b/i },
  ];

  function textOf(id) { const el = id && document.getElementById(id); return el ? el.textContent : ""; }
  function describe(el) {
    const bits = [el.getAttribute("aria-label"), el.getAttribute("placeholder"), el.getAttribute("name"), el.id,
      el.getAttribute("data-testid"), el.getAttribute("title")];
    (el.getAttribute("aria-labelledby") || "").split(/\s+/).forEach(id => bits.push(textOf(id)));
    if (el.labels) for (const l of el.labels) bits.push(l.textContent);
    const wrap = el.closest("label"); if (wrap) bits.push(wrap.getAttribute("aria-label"), wrap.textContent.slice(0, 80));
    const prev = el.previousElementSibling; if (prev && prev.textContent.length < 60) bits.push(prev.textContent);
    return bits.filter(Boolean).join(" | ");
  }
  function visible(el) {
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && !el.disabled && !el.readOnly;
  }
  function candidates() {
    return [...document.querySelectorAll('input:not([type]),input[type=text],input[type=search],input[type=number],input[type=tel],textarea,[contenteditable="true"],[role="textbox"]')]
      .filter(visible);
  }
  function setValue(el, value) {
    el.focus();
    if (el.isContentEditable || el.getAttribute("role") === "textbox" && !("value" in el)) {
      document.execCommand("selectAll", false, null);
      document.execCommand("insertText", false, value);
    } else {
      const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    el.blur();
    el.style.outline = "2px solid #1E1D1D"; el.style.boxShadow = "0 0 0 5px #CEFF00";
  }
  const isEmpty = el => !(el.isContentEditable ? el.textContent.trim() : String(el.value || "").trim());

  function fill(d, force) {
    const used = new Set(), filled = [];
    const vals = { title: d.title, description: d.description, price: d.price != null ? String(Math.round(d.price)) : "",
      brand: d.brand, size: d.size, color: d.color, model: d.model };
    const els = candidates();
    for (const f of FIELDS) {
      const v = vals[f.key]; if (!v) continue;
      let best = null;
      for (const el of els) {
        if (used.has(el)) continue;
        const desc = describe(el);
        if (!f.re.test(desc) || (f.not && f.not.test(desc))) continue;
        if (!force && !isEmpty(el)) { used.add(el); best = null; break; }
        if (!best || (f.prefer && el.tagName.toLowerCase() === f.prefer)) best = el;
        if (f.prefer && el.tagName.toLowerCase() === f.prefer) break;
      }
      if (best) { setValue(best, v); used.add(best); filled.push(f.key); }
    }
    return filled;
  }

  /* ---------- photos ---------- */
  let files = null, filesP = null, photosIn = 0;
  const getPhoto = url => new Promise(res => {
    try { chrome.runtime.sendMessage({ type: "my-garage-photo", url }, r => { void chrome.runtime.lastError; res(r && r.ok ? r : null); }); } catch (e) { res(null); }
  });
  function loadPhotos(d) {
    if (filesP) return filesP;
    const urls = (Array.isArray(d.photos) ? d.photos : []).filter(u => typeof u === "string").slice(0, 12);
    filesP = (async () => {
      const out = [];
      for (let i = 0; i < urls.length; i++) {
        const r = await getPhoto(urls[i]);
        if (!r) continue;
        const bytes = Uint8Array.from(atob(r.b64), c => c.charCodeAt(0));
        const ext = (r.type.split("/")[1] || "jpg").replace("jpeg", "jpg");
        out.push({ file: new File([bytes], "my-garage-" + (i + 1) + "." + ext, { type: r.type }), src: "data:" + r.type + ";base64," + r.b64 });
      }
      files = out;
      return out;
    })();
    return filesP;
  }
  function photoInput() {
    const ins = [...document.querySelectorAll("input[type=file]")].filter(el => !el.disabled && (!el.accept || /image|jpe?g|png|\*/i.test(el.accept)));
    return ins.find(el => el.multiple) || ins[0] || null;
  }
  // Hands the photos to the site's own "add photos" picker, the same as if you'd chosen the files yourself.
  function addPhotos() {
    if (!files || !files.length) return 0;
    const input = photoInput();
    if (!input) return 0;
    const dt = new DataTransfer();
    for (const f of (input.multiple ? files : files.slice(0, 1))) dt.items.add(f.file);
    input.files = dt.files;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return dt.files.length;
  }

  /* ---------- panel ---------- */
  function panel(d) {
    const host = document.createElement("div");
    host.id = "my-garage-autofill";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>
      .p{position:fixed;right:16px;bottom:16px;z-index:2147483647;width:300px;background:#141313;color:#F3F1EC;border:1px solid #2f2d2d;border-left:4px solid #CEFF00;border-radius:0;
        font:500 14px/1.4 Manrope,-apple-system,system-ui,sans-serif;box-shadow:0 18px 40px rgba(0,0,0,.45);padding:14px;display:flex;flex-direction:column;gap:10px}
      .h{display:flex;align-items:center;gap:8px;font:700 11px ui-monospace,Menlo,monospace;letter-spacing:.08em;text-transform:uppercase;color:#AEACAE}
      .t{width:22px;height:22px;background:#CEFF00;display:grid;place-items:center;color:#141313;font-size:13px}
      .ph{display:flex;gap:6px;flex-wrap:wrap}.ph img{width:52px;height:52px;object-fit:cover;border:1px solid #2f2d2d;cursor:grab;display:block}
      .pn{color:#AEACAE;font:400 12px ui-monospace,Menlo,monospace}
      .x{margin-left:auto;background:none;border:0;color:#8E8E97;font-size:18px;cursor:pointer}
      .n{font:400 20px/1.1 Anton,Impact,sans-serif;text-transform:uppercase;letter-spacing:.01em}.s{color:#AEACAE;font:400 12px ui-monospace,Menlo,monospace}
      ul{margin:0;padding-left:18px;color:#AEACAE;font-size:12.5px}
      .r{display:flex;gap:8px}
      button.b{flex:1;font:700 12px ui-monospace,Menlo,monospace;border-radius:0;border:1px solid #2f2d2d;background:transparent;color:#AEACAE;padding:9px;cursor:pointer}
      button.b.o{background:#CEFF00;border-color:#CEFF00;color:#141313;font:400 16px Anton,Impact,sans-serif;letter-spacing:.05em;text-transform:uppercase}</style>
      <div class="p" role="dialog" aria-label="My Garage Autofill">
        <div class="h"><span class="t">⌁</span>/// My Garage<button class="x" aria-label="Close">×</button></div>
        <div class="n"></div><div class="s"></div>
        <div class="ph"></div><div class="pn"></div>
        <ul><li>Pick the category and condition</li><li>Hit Post</li></ul>
        <div class="r"><button class="b o fill">Fill again</button><button class="b addph">Add photos</button></div>
        <div class="r"><button class="b copy">Copy description</button></div>
      </div>`;
    const $ = s => root.querySelector(s);
    $(".n").textContent = d.title || "Your listing";
    $(".x").onclick = () => host.remove();
    $(".fill").onclick = () => report(fill(d, true));
    const photoNote = () => {
      const n = files ? files.length : 0;
      $(".pn").textContent = !Array.isArray(d.photos) || !d.photos.length ? "No photos on this item in My Garage."
        : !files ? "Getting your photos…" : !n ? "Couldn't load the photos. Add them by hand."
        : photosIn ? "Photos: " + photosIn + " of " + n + " added." + (photosIn < n ? " Drag the rest from here." : "")
        : n + " photo" + (n === 1 ? "" : "s") + " ready. Drag them onto the page, or tap Add photos.";
    };
    $(".addph").onclick = () => { const n = addPhotos(); if (n) photosIn = n; photoNote(); if (!n && files && files.length) $(".pn").textContent = "No photo box found yet. Open it on the page, or drag these in."; };
    photoNote();
    loadPhotos(d).then(list => {
      for (const f of list) {
        const img = document.createElement("img"); img.src = f.src; img.alt = ""; img.draggable = true; img.title = "Drag onto the page";
        img.addEventListener("dragstart", e => { try { e.dataTransfer.items.add(f.file); e.dataTransfer.effectAllowed = "copy"; } catch (err) { /* older Chrome */ } });
        $(".ph").append(img);
      }
      photoNote();
    });
    report.photos = photoNote;
    $(".copy").onclick = () => navigator.clipboard.writeText(d.description || "").then(() => { $(".copy").textContent = "Copied"; }, () => {});
    function report(got) { $(".s").textContent = got.length ? "Filled: " + got.join(", ") + (d.price ? " · $" + Math.round(d.price) : "") : "Waiting for the form… tap Fill again once it shows."; }
    document.documentElement.appendChild(host);
    return report;
  }

  function start(p) {
    const d = p.data;
    const report = panel(d);
    let tries = 0, best = [];
    const tick = () => {
      const got = fill(d, false);
      if (got.length > best.length) best = got;
      report(best);
      // once the form is there and the photos have arrived, hand them to the site's photo picker (one time)
      if (!photosIn && files && files.length && best.includes("title")) { photosIn = addPhotos(); if (report.photos) report.photos(); }
      const photosSettled = !Array.isArray(d.photos) || !d.photos.length || photosIn > 0 || (files && !files.length) || tries > 25;
      if (best.includes("title") && (best.includes("price") || tries > 20) && photosSettled) { chrome.storage.local.set({ [KEY]: { ...p, done: true } }); return; }
      if (++tries < 60) setTimeout(tick, 1000);
    };
    tick();
  }
})();
