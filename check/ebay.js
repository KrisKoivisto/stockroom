/* My Garage's side of search in the CHECK tab. Runs inside the /check/ frame, next to Sole Index's own code.
   Sole Index looks things up in a sneaker database. Search anything else (a Theragun, a console, a vacuum) and it
   comes back with a couple of hits and some strays, or nothing. This changes the result from the outside,
   without touching that code, for all three ways in: typing a name, a photo, a scanned barcode.
   1. Strays go: a match that shares too few words with what was searched is taken off the list.
   2. eBay comes in: what the thing is listed for right now, questions that narrow it down (which model, storage,
      color...) and the listings themselves. It is My Garage's own live-prices lookup (/api/prices), the one an item's
      page uses. A photo is searched by what the photo match read off it; a barcode by its number.
   A search that is clearly a shoe keeps its matches as they are and gets one button that pulls eBay in.
   3. Five sites side by side, at the top of the results: what it sold for on eBay and Mercari, and what it is
      listed for on Depop, OfferUp and Facebook (those two near home). One button, My Garage's /api/market.
   4. On top of all of it: what the thing is (with the photo, when it came from one) and ADD TO STASH. One tap hands
      My Garage the name, the photo and these exact prices, so the item opens in the stash with the same numbers. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = n => "$" + (n >= 100 ? Math.round(n).toLocaleString("en-US") : (Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, ""));
  const count = n => (Number(n) || 0).toLocaleString("en-US");
  const GROUPS = [["used", "Used"], ["new", "New"], ["refurb", "Refurb"], ["parts", "For parts"]];
  const STOP = new Set(["the", "and", "for", "with", "of", "in", "on", "by", "new", "used", "size", "mens", "womens", "men", "women"]);
  const words = s => [...new Set(String(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter(w => w && (w.length > 1 || /\d/.test(w)) && !STOP.has(w)))];

  const memo = new Map();   // one answer per question asked of eBay, so Back and re-renders don't ask again
  const asked = new Map();  // per search: the answers picked so far, the category, the condition tab showing
  let turn = 0;

  // What was typed. A tapped shoe, a barcode or a saved link isn't a search.
  const typed = () => { const q = (new URLSearchParams(location.search).get("q") || "").trim(); return /^(id|slug):/.test(q) || /^\d{8,14}$/.test(q) ? "" : q; };
  const stateOf = q => { const k = q.toLowerCase(); if (!asked.has(k)) asked.set(k, { picked: {}, labels: {}, extra: [], cat: "", tab: "", on: false }); return asked.get(k); };

  // 2. eBay.
  async function ask(q, st) {
    // "Which one?" answers are words added to the search: Theragun -> Theragun Mini -> Theragun Mini 2nd
    const full = [q, ...st.extra].join(" ");
    const key = JSON.stringify([full.toLowerCase(), st.cat, st.picked]);
    if (memo.has(key)) return memo.get(key);
    const r = await fetch("/api/prices", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: full, cat: st.cat || undefined, picked: st.cat ? st.picked : undefined, wide: true }), signal: AbortSignal.timeout(30000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || "eBay didn't answer."), { code: d.code || "" });
    memo.set(key, d);
    return d;
  }

  // 3. Five sites.
  const mk = new Map(); // per thing compared: { state: "busy" | "done" | "error", d, tab, open, msg }
  let mkReady = false;
  // What to compare: the search as typed plus any "Which one?" answers. A barcode waits for eBay to say what it is.
  const mkName = q => {
    const e = $("#ebx"), d = e && e.dataset.ebq === q ? e._d : null;
    return (/^\d{8,14}$/.test(q) ? (d && d.barcode && d.name) || "" : [q, ...stateOf(q).extra].join(" ")).trim();
  };
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  // "Nov 26" this year, "Dec 2025" for anything older.
  const day = s => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s || ""); return !m ? "" : Number(m[1]) === new Date().getFullYear() ? MONTHS[m[2] - 1] + " " + Number(m[3]) : MONTHS[m[2] - 1] + " " + m[1]; };
  const mkBand = (s, tab) => (s.ok ? (s.said ? s[tab] : s.any) : null);
  const bucks = n => (n >= 20 ? "$" + Math.round(n).toLocaleString("en-US") : money(n)); // whole dollars read faster side by side

  function market(name) {
    if (!mkReady || !name) return "";
    const m = mk.get(name.toLowerCase());
    if (!m) return `<button type="button" class="morebtn" data-mk>Compare 5 sites</button><p class="ebx-line mkx-note">Sold prices on eBay and Mercari · asking on Depop, OfferUp and Facebook</p>`;
    if (m.state === "busy") return `<div class="loading"><span></span><b>Checking 5 sites…</b></div>`;
    if (m.state === "error") return `<h3 class="label">5 sites</h3><div class="error">${esc(m.msg)} ${m.again ? '<button type="button" class="ebx-chip" data-mk>Try again</button>' : ""}</div>`;
    const src = m.d.sources || [], split = src.some(s => s.ok && s.said && (s.used || s.new));
    const bands = src.map(s => mkBand(s, m.tab)), live = bands.filter(Boolean);
    const lo = Math.min(...live.map(b => b.low)), hi = Math.max(...live.map(b => b.high)), span = hi - lo || 1;
    const at = v => Math.max(0, Math.min(100, (v - lo) / span * 100));
    const tabN = t => src.reduce((n, s) => n + ((s.ok && s.said && s[t] && s[t].n) || 0), 0);
    const left = typeof m.d.left === "number" ? Math.floor(m.d.left / (m.d.per || 5)) : null;
    // Not an h2: the screen's own code and reading() below take the first h2.label in the box as the results heading.
    return `<h3 class="label">5 sites <span class="mono">“${esc(name)}”</span></h3>
      ${split ? `<div class="ebx-tabs" role="tablist">${[["used", "Used"], ["new", "New"]].map(([k, t]) => `<button type="button" role="tab" data-mktab="${k}" aria-selected="${k === m.tab}">${t}<small>${count(tabN(k))} priced</small></button>`).join("")}</div>` : ""}
      <div class="mkx-rows">${src.map((s, i) => {
        const b = bands[i], open = m.open === s.id && b;
        const tag = s.kind === "sold" ? "Sold" : s.local ? "Asking · local" : "Asking";
        const sub = !s.ok ? "Didn’t answer this time" : !b ? "Nothing matching" + (s.said ? " in " + m.tab : "")
          : `${b.high > b.low ? bucks(b.low) + "–" + bucks(b.high) + " · " : ""}${count(b.n)} ${s.kind === "sold" ? "sold" + (day(b.from) ? " since " + day(b.from) : "") : "listed" + (s.local && s.miles ? " within " + s.miles + " mi" : "")}${s.said ? "" : " · any condition"}`;
        return `<button type="button" class="mkx-row ${s.kind}${b ? "" : " none"}" data-src="${esc(s.id)}" aria-expanded="${!!open}"${b ? "" : " disabled"}>
          <span class="mkx-name">${esc(s.name)}<small>${tag}</small></span>
          <span class="mkx-bar">${b ? `<i style="left:${at(b.low)}%;width:${Math.max(1.5, at(b.high) - at(b.low))}%"></i><b style="left:${at(b.mid)}%"></b>` : ""}</span>
          <span class="mkx-mid">${b ? bucks(b.mid) : "—"}</span>
          <span class="mkx-sub">${sub}</span>
        </button>${open ? `<div class="mkx-open"><div class="tracked">${b.rows.map(r => `
          <a class="tile ebx-tile" href="${esc(r.url)}" target="_blank" rel="noopener">
            <div class="pic"${/^https:\/\/[^"'()\s]+$/.test(r.img) ? ` style="background-image:url('${esc(r.img)}')"` : ""}></div>
            <div class="name">${esc(r.title)}</div>
            <div class="code">${esc([r.cond, r.where, s.kind === "sold" ? day(r.date) : ""].filter(Boolean).join(" · "))}</div>
            <div class="avg">${money(r.total)}<small>${s.kind === "sold" ? "sold on" : "on"} ${esc(s.name)}</small></div>
          </a>`).join("")}</div></div>` : ""}`;
      }).join("")}</div>
      <p class="ebx-line mkx-note">Middle price, with the usual low to high. Tap a site for its listings.${m.d.kept ? " Saved from earlier today." : ""}${left != null ? ` ${count(left)} compares left.` : ""}</p>`;
  }
  function drawMk() {
    const box = $("#mkx"); if (!box) return;
    const html = market(mkName(box.dataset.ebq));
    if (box._html !== html) { box.innerHTML = html; box._html = html; }
    box.hidden = !html;
  }
  function mkSection(q) {
    const box = document.createElement("section");
    box.id = "mkx"; box.className = "mkx"; box.dataset.ebq = q; box.hidden = true;
    return box;
  }

  async function compare(name) {
    const k = name.toLowerCase();
    if (!name || (mk.get(k) || {}).state === "busy") return;
    const m = { state: "busy", tab: "used", open: "" }; mk.set(k, m);
    drawMk();
    try {
      let d, batch;
      for (let i = 0; i < 8; i++) { // the sites answer in 1 to 10 seconds; each ask waits up to 5
        const r = await fetch("/api/market", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ q: name, batch }), signal: AbortSignal.timeout(20000) });
        d = await r.json().catch(() => ({}));
        if (!r.ok) throw Object.assign(new Error(d.error || "Couldn't check the other sites just now."), { code: d.code || "" });
        if (!d.pending) break;
        batch = d.batch;
      }
      if (!d || d.pending) throw Object.assign(new Error("The sites are slow right now."), { code: "slow" });
      m.state = "done"; m.d = d;
      if (!(d.sources || []).some(s => s.ok && s.said && s.used) && (d.sources || []).some(s => s.ok && s.said && s.new)) m.tab = "new";
    } catch (e) {
      m.state = "error"; m.again = !["quota", "owner_only", "not_configured"].includes(e.code);
      m.msg = e.code ? e.message : "Couldn't check the other sites just now.";
    }
    drawMk();
  }

  // 4. What it is, and the way into the stash.
  const framed = window.parent !== window;
  const nameOf = q => { const e = $("#ebx"), d = e && e.dataset.ebq === q ? e._d : null; return (/^\d{8,14}$/.test(q) ? (d && d.name) || "" : [q, ...stateOf(q).extra].join(" ")).trim(); };
  function drawHead() {
    const box = $("#ebh"); if (!box) return;
    const q = box.dataset.ebq, e = $("#ebx"), d = e && e.dataset.ebq === q ? e._d : null, name = nameOf(q), ph = window.checkPhoto;
    const thumb = ph && /^data:image\//.test(ph.thumb || "") ? ph.thumb : "";
    const html = name ? `${box.parentNode === $("main") ? '<button type="button" class="back" data-home>← Home</button>' : ""}${thumb ? `<img src="${thumb}" alt="Your photo">` : ""}
      <div class="ebh-what"><span class="ebx-k">${thumb ? "Looks like" : /^\d{8,14}$/.test(q) ? "That barcode is" : "Price check"}</span><b>${esc(name)}</b></div>
      ${framed && d && d.total > 0 ? `<button type="button" class="ebh-add" data-stash${box._sent ? " disabled" : ""}>${box._sent ? "Adding…" : "+ Add to stash"}</button>` : ""}` : "";
    if (box._html !== html) { box.innerHTML = html; box._html = html; }
    box.hidden = !html;
  }
  function headSection(q) {
    const box = document.createElement("section");
    box.id = "ebh"; box.className = "ebh"; box.dataset.ebq = q; box.hidden = true;
    return box;
  }
  function stash(box) {
    const q = box.dataset.ebq, e = $("#ebx"), d = e && e.dataset.ebq === q ? e._d : null, st = stateOf(q), ph = window.checkPhoto;
    if (!d || !framed || box._sent) return;
    box._sent = true; drawHead();
    setTimeout(() => { box._sent = false; drawHead(); }, 4000); // My Garage takes it from here; if it didn't, the button comes back
    window.parent.postMessage({ myGarage: "stash", name: nameOf(q), q: [/^\d{8,14}$/.test(q) ? d.name || q : q, ...st.extra].join(" ").trim(), prices: d,
      picked: st.cat ? st.picked : {}, labels: st.cat ? st.labels : {}, tab: st.tab, photo: ph && ph.file ? ph.file : null }, location.origin);
  }
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("#ebh [data-stash]");
    if (b) return stash(b.closest("#ebh"));
    if (e.target.closest && e.target.closest("#ebh [data-home]")) { const h = $("#home"); if (h) h.click(); }
  });

  function draw(sec, q, st, d) {
    const groups = GROUPS.filter(([g]) => d.groups && d.groups[g]);
    if (!groups.some(([g]) => g === st.tab)) st.tab = (groups.find(([g]) => g === "used") || groups[0] || [""])[0];
    const g = st.tab && d.groups[st.tab], rows = (st.tab && d.listings && d.listings[st.tab]) || [];
    const answered = Object.keys(st.picked), narrowed = st.extra.length + answered.length;
    const last = st.extra.length ? st.extra[st.extra.length - 1] + " " : "";
    // eBay offers its nearest aisles as "look in" choices. An adult aisle is never offered next to a massager or a toy.
    const cats = (d.cats || []).filter(c => c && c.id && (!/\b(sex|adult)\b/i.test(c.name || "") || (d.cat && c.id === d.cat.id)));
    // With a "Which one?" row on screen, eBay's own thin Model question (two choices) only repeats it.
    const qs = (d.questions || []).filter(qu => !((d.variants || []).length && qu.aspect === "Model"));
    sec.innerHTML = `
      <h2 class="label">On eBay now <span class="mono">${count(d.total)} listed${d.cat && d.cat.name ? " · " + esc(d.cat.name) : ""}</span></h2>
      ${d.barcode && d.name ? `<div class="ebx-row"><button type="button" class="ebx-chip" data-name="${esc(d.name)}">See every listing for it</button></div>` : ""}
      ${narrowed ? `<div class="ebx-row"><span class="ebx-k">Narrowed to</span>${st.extra.map((w, i) => `<button type="button" class="ebx-chip on" data-drop="${i}" aria-label="Clear ${esc(w)}">${esc(w)} <i>×</i></button>`).join("")}${answered.map(a => `<button type="button" class="ebx-chip on" data-clear="${esc(a)}" aria-label="Clear ${esc(a)}">${esc(st.labels[a] || a)} <i>×</i></button>`).join("")}</div>` : ""}
      ${(d.variants || []).length && st.extra.length < 3 ? `<div class="ebx-row"><span class="ebx-k">Which one?</span>${d.variants.map((v, i) => `<button type="button" class="ebx-chip" data-v="${i}">${esc(last + v.v)}</button>`).join("")}</div>` : ""}
      ${qs.map(qu => `<div class="ebx-row"><span class="ebx-k">${esc(qu.aspect)}?</span>${qu.options.map((o, i) => `<button type="button" class="ebx-chip" data-a="${esc(qu.aspect)}" data-i="${i}">${esc(o.v)} <small>${count(o.n)}</small></button>`).join("")}</div>`).join("")}
      ${groups.length ? `<div class="ebx-tabs" role="tablist">${groups.map(([k, name]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === st.tab}">${name}<small>${money(d.groups[k].low)}–${money(d.groups[k].high)}</small></button>`).join("")}</div>` : ""}
      ${g ? `<p class="ebx-line"><b>${money(g.mid)}</b> is the middle ${esc((GROUPS.find(([k]) => k === st.tab) || [])[1] || "").toLowerCase()} ask · ${count(g.n)} compared · asking prices with shipping, not sold prices</p>` : ""}
      ${rows.length ? `<div class="tracked">${rows.map(r => `
        <a class="tile ebx-tile" href="${esc(r.url)}" target="_blank" rel="noopener">
          <div class="pic"${/^https:\/\/[^"'()\s]+$/.test(r.img) ? ` style="background-image:url('${esc(r.img)}')"` : ""}></div>
          <div class="name">${esc(r.title)}</div>
          <div class="code">${esc(r.cond)}${r.ship ? " · +" + money(r.ship) + " ship" : " · free ship"}</div>
          <div class="avg">${money(r.total)}<small>on eBay</small></div>
        </a>`).join("")}</div>` : `<p class="hint">${d.barcode ? "No eBay listing carries that barcode. Type the name, or tap PHOTO." : "Nothing listed on eBay matches that" + (narrowed ? ". Clear an answer above to widen it." : " in this category.")}</p>`}
      ${cats.length > 1 && !narrowed ? `<div class="ebx-row ebx-cats"><span class="ebx-k">Wrong kind of thing? Look in</span>${cats.map(c => `<button type="button" class="ebx-chip" data-cat="${esc(c.id)}" aria-pressed="${d.cat && c.id === d.cat.id}">${esc(c.name)}</button>`).join("")}</div>` : ""}`;
    sec._d = d;
    drawMk(); // a "Which one?" answer changes what's compared; a barcode now has a name
    drawHead();
  }

  async function load(sec, q) {
    const st = stateOf(q), mine = ++turn;
    st.on = true;
    if (!sec._d) sec.innerHTML = '<div class="loading"><span></span><b>Asking eBay…</b></div>'; else sec.classList.add("busy");
    try {
      const d = await ask(q, st);
      if (mine !== turn || !sec.isConnected) return;
      if (d.cat && d.cat.id) st.cat = d.cat.id;
      draw(sec, q, st, d);
      // Under a "no shoe found" line: once eBay has it, that line's advice (style code, box label) no longer fits.
      const err = $("#error"); let above = sec.previousElementSibling;
      while (above && (above.id === "mkx" || above.id === "ebh")) above = above.previousElementSibling; // the compare and the head sit between the two
      if (err && sec.parentNode === err.parentNode && above === err) err.classList.toggle("ebx-has", d.total > 0);
    } catch (e) {
      if (mine !== turn || !sec.isConnected) return;
      sec._d = null;
      sec.innerHTML = `<h2 class="label">On eBay now</h2><div class="error">${esc(e.code === "not_configured" ? "eBay prices aren't switched on in My Garage yet." : e.code === "rate_limited" ? "eBay's daily lookup limit is used up. It resets overnight." : "Couldn't reach eBay just now.")} <button type="button" class="ebx-chip" data-again>Try again</button></div>`;
    } finally { sec.classList.remove("busy"); }
  }

  function section(q, auto) {
    const sec = document.createElement("section");
    // Not data-q: Sole Index's own code treats a tap inside anything carrying data-q as "open this shoe".
    sec.id = "ebx"; sec.className = "ebx"; sec.dataset.ebq = q;
    if (auto || stateOf(q).on) load(sec, q);
    else sec.innerHTML = `<button type="button" class="morebtn" data-go>Check eBay for “${esc(q)}”</button>`;
    return sec;
  }

  document.addEventListener("click", e => {
    const sec = e.target.closest && e.target.closest("#ebx"); if (!sec) return;
    const b = e.target.closest("button"); if (!b) return;
    const q = sec.dataset.ebq, st = stateOf(q), d = sec._d;
    if (b.dataset.go != null || b.dataset.again != null) return load(sec, q);
    if (b.dataset.name) { const f = $("#search"), i = $("#q"); if (f && i) { i.value = b.dataset.name; f.requestSubmit(); } return; } // on to the full search by name
    if (b.dataset.tab) { st.tab = b.dataset.tab; if (d) draw(sec, q, st, d); return; }
    if (b.dataset.cat) { if (b.dataset.cat === st.cat) return; st.cat = b.dataset.cat; st.picked = {}; st.labels = {}; return load(sec, q); }
    if (b.dataset.v && d) { const v = (d.variants || [])[Number(b.dataset.v)]; if (!v) return; st.extra.push(v.v); st.picked = {}; st.labels = {}; return load(sec, q); }
    if (b.dataset.drop) { st.extra.length = Number(b.dataset.drop); st.picked = {}; st.labels = {}; return load(sec, q); }
    if (b.dataset.clear) { delete st.picked[b.dataset.clear]; delete st.labels[b.dataset.clear]; return load(sec, q); }
    if (b.dataset.a && d) {
      const qu = (d.questions || []).find(x => x.aspect === b.dataset.a), o = qu && qu.options[Number(b.dataset.i)];
      if (!o) return;
      st.picked[qu.aspect] = (o.also && o.also.length ? o.also : [o.v]).slice(0, 4); st.labels[qu.aspect] = o.v;
      return load(sec, q);
    }
  });

  document.addEventListener("click", e => {
    const box = e.target.closest && e.target.closest("#mkx"); if (!box) return;
    const b = e.target.closest("button"); if (!b) return;
    const name = mkName(box.dataset.ebq), m = mk.get(name.toLowerCase());
    if (b.dataset.mk != null) return compare(name);
    if (!m) return;
    if (b.dataset.mktab) { m.tab = b.dataset.mktab; m.open = ""; } else if (b.dataset.src) m.open = m.open === b.dataset.src ? "" : b.dataset.src; else return;
    drawMk();
  });

  // What to ask eBay, from whatever the screen just did. Typing, a photo and a barcode all end up here.
  function reading() {
    const box = $("#searchview"), err = $("#error");
    if (err && !err.hidden) {
      const t = err.textContent.trim();
      let m = /barcode (\d{8,14})\b/.exec(t);                                           // scanned, and it isn't a shoe box
      if (!m) m = /^(?:Nothing found for|No shoe found for) “(.+?)”/.exec(t);           // typed, and no shoe by that name
      if (!m) m = /closest read: “(.+?)”/.exec(t);                                      // a photo that isn't a shoe
      return m && !/^(id|slug):/.test(m[1]) ? { q: m[1].trim(), under: err } : null;
    }
    if (!box || box.hidden) return null;
    const label = $("h2.label", box), grid = $(":scope > .tracked", box);
    if (!label || !grid) return null;
    const head = label.textContent.trim();
    if (/^Matches for/.test(head)) return { q: typed(), box, label, grid, hide: true };
    // A photo: the screen lists look-alike shoes, and its read of the picture sits in the search box.
    if (/^Tap the one that matches/.test(head)) return { q: (($(".yours b", box) || {}).textContent || $("#q").value || "").trim(), box, label, grid, hide: true };
    return null;
  }

  function prune(grid, q, hide) {
    const tiles = [...grid.querySelectorAll(".tile")], want = words(q);
    if (!want.length) return { kept: tiles.length, cut: 0 };
    const need = Math.ceil(want.length / 2);
    let cut = 0;
    for (const t of tiles) {
      const text = (($(".name", t) || {}).textContent || "") + " " + (($(".code", t) || {}).textContent || "");
      const low = " " + text.toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ", flat = low.replace(/ /g, "");
      const hits = want.filter(w => /^\d+$/.test(w) ? low.includes(" " + w + " ") : flat.includes(w)).length;
      if (hits < need) { cut++; if (hide) t.hidden = true; }
    }
    return { kept: tiles.length - cut, cut };
  }

  function dress() {
    const now = reading(), loose = $("main > #ebx"), looseMk = $("main > #mkx");
    if (loose && !(now && now.under && loose.dataset.ebq === now.q)) { loose.remove(); if (looseMk) looseMk.remove(); const h = $("main > #ebh"); if (h) h.remove(); const err = $("#error"); if (err) err.classList.remove("ebx-has"); }
    if (!now || !now.q) return;
    // 3. The compare goes on top of whatever the search found; eBay's listings go under it.
    if (now.under) { if (!$("main > #ebx")) { now.under.after(headSection(now.q), mkSection(now.q), section(now.q, true)); drawMk(); drawHead(); } return; }
    const { box, label, grid } = now;
    if ($("#ebx", box)) return;
    label.before(headSection(now.q), mkSection(now.q));
    // 1. Strays: a match has to share at least half of the typed words (one of one, one of two, two of three...).
    const { kept, cut } = prune(grid, now.q, now.hide);
    const shown = now.hide ? kept : kept + cut;
    if (now.hide) { const n = $(".mono", label); if (n) n.textContent = kept; }
    const auto = kept === 0 || cut >= kept; // mostly strays: this isn't a shoe search
    const hint = box.querySelector(":scope > .hint:last-of-type"), more = $("#moreshoes", box);
    if (shown === 0) { label.hidden = true; grid.hidden = true; if (more) more.hidden = true; }
    if (auto && hint) hint.hidden = true; // "add the year, the color, GS" is advice for a shoe
    (more && !more.hidden ? more : grid).after(section(now.q, auto));
    drawMk(); drawHead();
  }

  const start = () => {
    const box = $("#searchview"), err = $("#error"); if (!box) return;
    new MutationObserver(dress).observe(box, { childList: true });
    if (err) new MutationObserver(dress).observe(err, { childList: true, attributes: true, attributeFilter: ["hidden"] });
    dress();
    // Is the compare switched on for whoever is signed in? Then show its button (on a search already on screen too).
    fetch("/api/market").then(r => (r.ok ? r.json() : {})).then(j => {
      mkReady = !!j.ready; drawMk();
    }).catch(() => {});
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
