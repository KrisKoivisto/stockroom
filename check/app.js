import { aggregate, sortSizes, dropJokes } from './agg.js';
import { NET, netFor, FEES_CHECKED, TAX } from './fees.js';
import { openCropper } from './crop.js';
import './install.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => (n == null ? '—' : '$' + Math.round(n).toLocaleString('en-US'));
const store = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

const ORDER = ['stockx', 'goat', 'flightclub', 'kickscrew', 'ebay', 'grailed', 'ebay_used', 'grailed_used'];
const SHORT = { stockx: 'StockX', goat: 'GOAT', ebay: 'eBay', ebay_used: 'eBay Used', flightclub: 'Flight Club', kickscrew: 'KicksCrew', grailed: 'Grailed', grailed_used: 'Grailed Used' };
const SHOE = '<svg class="ph" viewBox="0 0 120 60" aria-hidden="true"><path d="M6 40c10-2 20-12 30-24 6 4 12 6 20 6l10 10c12 2 30 4 44 10 4 2 4 8 0 10H8c-4 0-6-4-2-12z" fill="#AEACAE"/><path d="M4 52h112" stroke="#1E1D1D" stroke-width="3"/></svg>';

const STATUS_WORD = { sell: 'Selling', own: 'Own', target: 'Hunting', browse: 'Looked' };
const urlMode = new URLSearchParams(location.search).get('mode');
let state = {
  data: null, size: null, includeUsed: store.get('includeUsed', false),
  mode: urlMode === 'net' || urlMode === 'price' ? urlMode : 'price', // every open starts on PRICE home
  basis: store.get('basis', 'sold'),
};
const HINTS = {
  price: 'Type what it is, tap PHOTO, or SCAN a barcode. See what it goes for, then add it to your stash.',
  net: 'Sneakers only for now: look one up, punch in what you paid, and see what you’d pocket on every platform after fees and shipping.',
};
function setMode(m) {
  state.mode = m;
  store.set('mode', m);
  document.body.dataset.mode = m;
  if (typeof selectTabs === 'function') selectTabs('main');
  $('#hint').textContent = HINTS[m];
  if (state.data && !$('#result').hidden) render();
}

// ---------- Home ----------
async function loadTracked() {
  try {
    const j = await (await fetch('/api/tracked')).json();
    $('#demo').hidden = !j.demo;
    $('#dbcount').textContent = j.demo ? '' : `${j.selling || 0} selling · ${j.hunting || 0} hunting`;
    $('#kicksfeed').hidden = !j.items.length; // nobody who sells toys needs an empty sneaker shelf
    $('#tracked').innerHTML = j.items.length ? j.items.map((t) => {
      const pic = picOf(t.sku, t.image, t.photo);
      const price = t.mean ? `${money(t.mean)}<small>avg</small>` : t.ask ? `${money(t.ask)}<small>lowest ask</small>` : t.srcLast ? `${money(t.srcLast)}<small>last GOAT sale</small>` : '<small>tap to price</small>';
      const tag = t.status ? `<div class="tag" data-tag="${esc(t.status)}">${esc(STATUS_WORD[t.status] || '')}${t.size ? ` · ${esc(t.size)}` : ''}${t.status === 'sell' && t.cost != null ? ` · paid ${money(t.cost)}` : ''}</div>` : '';
      return `
      <button class="tile" data-sku="${esc(t.sku)}" data-name="${esc(t.name)}" data-q="${esc('id:' + (t.id || '') + '|' + t.sku)}">
        <div class="pic"${picAttrs(pic)}>${pic.url ? '' : SHOE}</div>
        ${tag}
        <div class="name">${esc(t.name)}</div>
        <div class="avg">${price}</div>
        ${t.sales72h ? `<div class="hot">${t.sales72h} sold in 72h</div>` : ''}
      </button>`; }).join('') : '';
  } catch {
    $('#tracked').innerHTML = ''; $('#kicksfeed').hidden = true;
  }
}

// ---------- Lookup ----------
const loadMsg = (t) => { $('#loadmsg').textContent = t || 'Pulling every platform…'; };
// A typed name (or style code) shows every match to pick from. Taps, barcodes and saved links go straight to the shoe.
const isDirect = (q) => /^(id|slug):/.test(q) || /^\d{8,14}$/.test(q);
const found = new Map(); // what each search returned, so Back doesn't spend another search
let lastPhoto = null;
function showFound(j, q) {
  const n = j.items.length;
  $('#searchview').innerHTML = `
    <button class="back" id="back">← Home</button>
    ${j.photo ? `<div class="yours">${j.thumb ? `<img src="${j.thumb}" alt="Your photo">` : ''}<p class="hint">${j.looksLike ? `Looks like: <b>${esc(j.looksLike)}</b>${j.codes?.length ? ` <span class="mono">${esc(j.codes.join(' · '))}</span>` : ''}` : 'Closest matches to your photo.'}</p></div>` : ''}
    <h2 class="label">${j.photo ? 'Tap the one that matches' : `Matches for “${esc(q)}”`} <span class="mono">${n}</span></h2>
    <div class="tracked">${j.items.map((t) => `
      <button class="tile" data-found data-q="${esc('id:' + t.id + '|' + t.sku)}">
        <div class="pic"${picAttrs(picOf(t.sku, t.image))}>${picOf(t.sku, t.image).url ? '' : SHOE}</div>
        <div class="name">${esc(t.name)}</div>
        <div class="code">${esc(t.sku || '')}</div>
        <div class="avg">${t.ask ? `${money(t.ask)}<small>lowest ask</small>` : t.lastSale ? `${money(t.lastSale)}<small>last sale</small>` : '<small>tap to price</small>'}</div>
      </button>`).join('')}</div>
    ${j.more ? `<button type="button" class="morebtn" id="moreshoes" data-fq="${esc(q)}">More matches</button>` : ''}
    <p class="hint">${j.photo ? 'Not here? Photo matching can mix up models that look alike. Its guess is in the search box: fix a word and hit Go.' : 'Not here? Add a word (the model, the year, the color, the size), or tap PHOTO and use a picture.'}</p>`;
  $('#searchview').hidden = false;
}
async function findShoes(q, { push = true, page = 1 } = {}) {
  $('#homeview').hidden = true; $('#mineview').hidden = true; $('#result').hidden = true; $('#error').hidden = true;
  if (page === 1) $('#searchview').hidden = true;
  selectTabs('main');
  if (push) history.pushState({ q }, '', '?q=' + encodeURIComponent(q));
  let j = found.get(q);
  try {
    if (!j || page > 1) {
      loadMsg('Finding matches…'); $('#loading').hidden = false;
      const r = await fetch('/api/search?q=' + encodeURIComponent(q) + (page > 1 ? '&page=' + page : ''), { signal: AbortSignal.timeout(20000) });
      const n = await r.json().catch(() => ({ error: 'upstream' }));
      if (n.error === 'demo') return await lookup(q, { push: false, direct: true });
      if (n.error) throw n;
      if (page > 1 && j) { const have = new Set(j.items.map((t) => t.id)); j = { ...j, items: [...j.items, ...n.items.filter((t) => !have.has(t.id))], more: n.more && n.items.length > 0, page }; }
      else j = { ...n, page: 1 };
      found.set(q, j);
    }
    const one = j.exact || (j.items.length === 1 ? j.items[0] : null);
    if (one && page === 1) { // a style code, or only one shoe it could be
      const dq = 'id:' + one.id + '|' + one.sku;
      history.replaceState({ q: dq }, '', '?q=' + encodeURIComponent(dq));
      return await lookup(dq, { push: false });
    }
    if (!j.items.length) throw { error: 'not-found', query: q };
    showFound(j, q);
  } catch (e) {
    $('#error').innerHTML = e.error === 'not-found'
      ? `Nothing found for “${esc(q)}”. Try fewer words, the model number, or tap PHOTO and use a picture.`
      : 'Search is down right now. Try again in a bit, or scan the barcode.';
    $('#error').hidden = false; $('#homeview').hidden = false;
  } finally { $('#loading').hidden = true; loadMsg(); }
}
// Find it from a picture: eBay matches look-alike listings, and what they share names the thing.
// The picture itself is kept (window.checkPhoto) so "Add to stash" can hand it to My Garage: no second photo.
async function findByPhoto(file) {
  if (!file) return;
  window.checkPhoto = null;
  $('#homeview').hidden = true; $('#mineview').hidden = true; $('#result').hidden = true; $('#error').hidden = true; $('#searchview').hidden = true;
  selectTabs('main');
  loadMsg('Matching your photo…'); $('#loading').hidden = false;
  try {
    let bmp;
    try { bmp = await createImageBitmap(file); } catch { throw { error: 'unreadable' }; }
    const image = jpegUnder(bmp, 1000, 420 * 1024), thumb = jpegUnder(bmp, 200, 30 * 1024);
    if (!image) throw { error: 'unreadable' };
    window.checkPhoto = { file, thumb, looksLike: '' };
    const r = await fetch('/api/search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image }), signal: AbortSignal.timeout(28000) });
    const j = await r.json().catch(() => ({ error: 'upstream' }));
    if (j.error) throw j;
    if (window.checkPhoto) window.checkPhoto.looksLike = j.looksLike || '';
    if (!j.items.length) throw { error: 'no-match', looksLike: j.looksLike };
    lastPhoto = { ...j, thumb };
    $('#q').value = j.looksLike || ''; // its guess, ready to fix a word (high → mid) and search again
    history.pushState({ found: 'photo' }, '', '?found=photo');
    showFound(lastPhoto, '');
  } catch (e) {
    $('#error').innerHTML = e.error === 'unreadable' ? 'Couldn’t open that picture. Try a JPG or a screenshot of it.'
      : e.error === 'no-match' || e.error === 'bad-photo' ? `Couldn’t match that photo${e.looksLike ? ` (closest read: “${esc(e.looksLike)}”)` : ''}. One item, straight on, in good light works best. Or type what you know.`
      : 'Photo search is down right now. Try again in a bit, or type the name.';
    $('#error').hidden = false; $('#homeview').hidden = false;
  } finally { $('#loading').hidden = true; loadMsg(); }
}

async function lookup(q, { fresh = false, push = true, direct = false } = {}) {
  q = String(q || '').trim();
  if (!q) return;
  if (!direct && !isDirect(q)) return findShoes(q, { push });
  $('#searchview').hidden = true;
  $('#homeview').hidden = true;
  $('#mineview').hidden = true;
  selectTabs('main');
  $('#result').hidden = true;
  $('#error').hidden = true;
  $('#loading').hidden = false;
  if (push) history.pushState({ q }, '', '?q=' + encodeURIComponent(q));
  try {
    const r = await fetch('/api/lookup?q=' + encodeURIComponent(q) + (fresh ? '&fresh=1' : ''), { signal: AbortSignal.timeout(28000) });
    const j = await r.json().catch(() => ({ error: 'upstream' }));
    if (j.error) throw j;
    state.data = j;
    $('#demo').hidden = !j.demo;
    const sizes = Object.keys(Object.assign({}, ...j.platforms.filter((p) => p.sizes).map((p) => p.sizes))).sort(sortSizes);
    const myLast = store.get('size', null);
    await loadMine();
    const saved = mine.bySku[j.product.sku || j.product.id]?.size;
    state.size = [j.sizeHint, saved, myLast, '10'].find((s) => s && sizes.includes(s)) || sizes[Math.floor(sizes.length / 2)] || null;
    render();
    if (j.stale) toast('Live feed is down. Showing your saved prices.');
    else if (j.backup) toast('StockX live feed is down. StockX prices are a few hours old; the rest are live.');
  } catch (e) {
    const msg = {
      'barcode-unknown': `Couldn't match barcode ${esc(e.barcode)} yet. Type the name or the model number instead.`,
      'not-found': `Nothing found for “${esc(e.query || q)}”. Try fewer words, the model number, or tap PHOTO and use a picture.`,
      upstream: 'The live price feed is down right now and this one has no saved prices yet. Sneakers you’ve already looked up still work (see OWN). Try this one again in a bit.',
    }[e.error] || (e.name === 'TimeoutError' ? 'The live price feed is too slow right now. Try again in a bit.' : 'Something went wrong. Try again.');
    $('#error').innerHTML = msg;
    $('#error').hidden = false;
    $('#homeview').hidden = false;
  } finally {
    $('#loading').hidden = true;
  }
}

// ---------- Result ----------
const when = (t) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function render() {
  const d = state.data;
  const p = d.product;
  const plats = [...d.platforms].sort((a, b) => {
    const ia = ORDER.indexOf(a.id), ib = ORDER.indexOf(b.id);
    if (a.kind !== b.kind) return a.kind === 'live' ? -1 : 1;
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  const live = dropJokes(plats.filter((x) => x.kind === 'live' && Object.keys(x.sizes || {}).length)).filter((x) => Object.keys(x.sizes).length);
  const links = plats.filter((x) => x.kind === 'link');
  const agg = aggregate(plats, { includeUsed: state.includeUsed });
  const row = agg.sizes.find((s) => s.size === state.size) || agg.sizes[0];
  if (row) state.size = row.size;
  const vsRetail = row?.mean && p.retail ? Math.round((row.mean / p.retail - 1) * 100) : null;
  const sumId = Object.fromEntries(agg.summary.map((s) => [s.id, s]));

  $('#result').innerHTML = `
    <button class="back" id="back">${state.fromFound ? '← Back to matches' : '← Home'}</button>
    <div class="hero">
      ${heroPic(p)}
      <div>
        <div class="brandline">${esc(p.brand || '')}</div>
        <h1>${esc(p.name)}</h1>
        <div class="meta">${esc(p.sku)}${p.colorway ? ' · ' + esc(p.colorway) : ''}${p.retail ? `<br>Retail ${money(p.retail)}` : ''}</div>
        ${statusBar(p.sku || p.id, mine.bySku[p.sku || p.id]?.status || 'browse')}
      </div>
    </div>
    ${d.alternates?.length ? `<details class="alts" ${d.exact === false ? 'open' : ''}><summary>${d.exact === false ? 'Best guess from the name. Not it? Tap the right one' : `Not this one? ${d.alternates.length} close matches`}</summary><div class="chips">
      ${d.alternates.map((a) => `<button data-q="${esc('id:' + a.id + '|' + a.sku)}">${esc(a.name)} <span class="mono">${esc(a.sku)}</span></button>`).join('')}</div></details>` : ''}

    <h2 class="label">Pick your size</h2>
    <div class="sizes" id="sizes">
      ${agg.sizes.map((s) => `<button class="sz" data-size="${s.size}" aria-pressed="${s.size === state.size}"><b>${s.size}</b><small>${state.mode === 'net' ? netChip(d, live, s) : money(s.mean)}</small></button>`).join('')}
    </div>

    ${state.mode === 'net' ? netBody(d, live, agg, row) : `
    ${row ? `<div class="yours">
      <div class="k">Size ${row.size} · average across ${row.count} platform${row.count === 1 ? '' : 's'}</div>
      <div class="big">${money(row.mean)}</div>
      <div class="vs">${vsRetail == null ? '' : (vsRetail >= 0 ? '+' : '') + vsRetail + '% vs retail'}</div>
      <div class="line">Low ${money(row.low)} on ${esc(SHORT[row.lowId] || row.lowId)} · High ${money(row.high)}</div>
    </div>` : '<div class="error">No live prices for this shoe right now.</div>'}
    <label class="toggle"><input type="checkbox" id="used" ${state.includeUsed ? 'checked' : ''}> Count used pairs in the average</label>

    <h2 class="label">Quick look · size ${esc(state.size || '')}</h2>
    <div class="plats">
      ${live.map((x) => {
        const v = x.sizes[state.size];
        const s = sumId[x.id];
        const best = row && row.lowId === x.id;
        return `<a class="plat ${best ? 'best' : ''} ${x.condition === 'used' ? 'used' : ''} ${x.condition === 'used' && state.includeUsed ? 'counted' : ''}" href="${esc(x.url)}" target="_blank" rel="noopener">
          ${best ? '<span class="tag">LOWEST</span>' : ''}
          <span class="n">${esc(x.name)}</span>
          ${v != null ? `<span class="p">${money(v)}</span>` : `<span class="p none">none in ${esc(state.size)}</span>`}
          <span class="f">${s ? `from ${money(s.low)} (sz ${esc(s.lowSize)}) · ${s.sizeCount} sizes` : ''}</span>
        </a>`;
      }).join('')}
      ${links.map((x) => `<a class="plat link" href="${esc(x.url)}" target="_blank" rel="noopener">
          <span class="n">${esc(x.name)}</span><span class="p">SEARCH IT →</span><span class="f">no price feed · opens their search</span></a>`).join('')}
    </div>

    <h2 class="label">Every size · lowest price per platform</h2>
    <div class="tablewrap"><table>
      <thead><tr><th>Size</th><th>Avg</th>${live.map((x) => `<th>${esc(SHORT[x.id] || x.name)}</th>`).join('')}</tr></thead>
      <tbody>${agg.sizes.map((s) => `<tr data-size="${s.size}" class="${s.size === state.size ? 'sel' : ''}">
        <td>${s.size}</td><td class="avg">${money(s.mean)}</td>
        ${live.map((x) => { const v = s.prices[x.id]; return v == null ? '<td class="dash">—</td>' : `<td class="${s.lowId === x.id ? 'lo' : ''}">${money(v)}</td>`; }).join('')}
      </tr>`).join('')}</tbody>
    </table></div>

    <h2 class="label">Average price over time</h2>
    ${trend(d.history || [])}`}

    <div class="foot">
      <span>${d.stale ? '<b class="stale">Live feed down · saved prices from</b> ' : 'Prices updated '}${when(d.updated)}${d.backup && !d.stale ? ` · <b class="stale">StockX live feed down</b> · StockX prices from ${when(d.platforms.find((x) => x.id === 'stockx')?.updated || d.updated)}` : ''}</span>
      <span>${state.mode === 'net' ? `Fees checked ${esc(FEES_CHECKED)} from each platform's own fee pages, new-seller level. Payout = sale price minus every fee and your shipping.` : 'Lowest asking price incl. eBay shipping. Avg = mean of platforms with that size.'}</span>
      ${d.demo ? '' : '<button id="fresh">Refresh now</button>'}
    </div>`;
  $('#result').hidden = false;
  if (state.mode === 'net') fillNet();
  const strip = $('#sizes'), chip = strip?.querySelector('[aria-pressed="true"]');
  if (chip) strip.scrollLeft = chip.offsetLeft - strip.clientWidth / 2 + chip.clientWidth / 2;
}

// ---------- NET: what you'd actually pocket ----------
const costKey = () => 'cost:' + (state.data?.product?.sku || state.data?.product?.id);
const getCost = () => {
  const v = store.get(costKey(), null);
  if (v != null && v !== '') return Number(v);
  const c = mine.bySku[state.data?.product?.sku || state.data?.product?.id]?.cost;
  return c == null ? null : Number(c);
};
const signed = (n) => (n == null ? '—' : (n < 0 ? '−$' : '+$') + Math.abs(Math.round(n)).toLocaleString('en-US'));
const ago = (iso) => {
  if (!iso) return '';
  const h = (Date.now() - Date.parse(iso)) / 36e5;
  return h < 1 ? 'just now' : h < 24 ? Math.round(h) + 'h ago' : Math.round(h / 24) + 'd ago';
};

// Every platform's payout for one size, best first.
function netRows(d, live, size) {
  const m = d.market?.sizes?.[size] || {};
  const meanRow = aggregate(d.platforms).sizes.find((s) => s.size === size);
  const market = m.soldAvg ?? m.lastSold ?? meanRow?.mean ?? null;
  const asks = Object.fromEntries(live.filter((x) => x.condition !== 'used').map((x) => [x.id, x.sizes[size]]));
  return NET.map((cfg) => {
    const ask = cfg.priceFrom ? asks[cfg.priceFrom] : null;
    let sell, how;
    if (state.basis === 'ask' && ask != null) { sell = Math.max(1, ask - 1); how = `$1 under their lowest ask (${money(ask)})`; }
    else if (market != null) { sell = market; how = (m.soldAvg != null ? 'recent sales average' : m.lastSold != null ? 'last sale' : 'average asking price') + (cfg.priceFrom ? '' : ' (no price feed here, so a guess)'); }
    else return null;
    const n = netFor(cfg, sell);
    return { cfg, sell, how, ask, ...n };
  }).filter(Boolean).sort((a, b) => (estimated(a) - estimated(b)) || (b.payout - a.payout));
}
// Only platforms with their own price feed get crowned. The rest (Depop, Mercari, Facebook...) borrow
// the GOAT sales price as a guess, so they're shown as estimates, never "best".
const estimated = (r) => (!r.cfg.priceFrom || !!r.cfg.noBest ? 1 : 0);
const pickBest = (rows) => rows.find((r) => !estimated(r)) || null;

function netChip(d, live, s) {
  const b = pickBest(netRows(d, live, s.size));
  return b ? money(b.payout) : '—';
}

function netBody(d, live, agg, row) {
  const cost = getCost();
  return `
    <div class="costbox">
      <label for="cost">What you paid <small>incl. tax</small></label>
      <div class="costin"><span>$</span><input id="cost" type="text" inputmode="decimal" placeholder="0" value="${cost ?? ''}" autocomplete="off"></div>
    </div>
    <div class="basis" role="radiogroup" aria-label="Sell price based on">
      <span>Sell at</span>
      <button type="button" data-basis="sold" aria-pressed="${state.basis === 'sold'}">What it’s selling for</button>
      <button type="button" data-basis="ask" aria-pressed="${state.basis === 'ask'}">$1 under lowest ask</button>
    </div>
    <div id="netout"></div>`;
}

function fillNet() {
  const d = state.data, size = state.size, el = $('#netout');
  if (!el || !d) return;
  const live = dropJokes(d.platforms.filter((x) => x.kind === 'live' && Object.keys(x.sizes || {}).length));
  const rows = netRows(d, live, size);
  const cost = getCost();
  const m = d.market?.sizes?.[size] || {};
  if (!rows.length) { el.innerHTML = '<div class="error">No sale prices for this size yet, so no net math. Try another size.</div>'; return; }
  const best = pickBest(rows) || rows[0];
  const profit = cost != null ? best.payout - cost : null;
  const roi = cost ? Math.round((profit / cost) * 100) : null;
  const verdict = cost == null ? null : profit < 0 ? 'FLOP' : profit >= 20 && roi >= 10 ? 'FLIP' : 'BARELY';
  const sellNow = m.bid ? netFor(NET.find((c) => c.id === 'goat'), m.bid) : null;

  el.innerHTML = `
    <div class="verdict ${verdict ? verdict.toLowerCase() : 'none'}">
      ${verdict ? `<div class="vword">${verdict}</div>` : '<div class="vword sm">Enter what you paid</div>'}
      <div class="vline">${verdict
        ? `Best: <b>${signed(profit)}</b> on ${esc(best.cfg.name)} · ${roi >= 0 ? '+' : ''}${roi}% return`
        : `Best payout: <b>${money(best.payout)}</b> on ${esc(best.cfg.name)}`}</div>
      <div class="vsub">Size ${esc(size)} · sells at ${money(best.sell)} · you get ${money(best.payout)} after fees + shipping${cost != null ? ` · paid ${money(cost)}` : ''}</div>
    </div>

    ${m.soldCount || m.lastSold || m.bid ? `<div class="reality">
      ${m.soldCount ? `<div><b>${m.soldCount}</b> sold in size ${esc(size)} on GOAT over the last ${d.market.salesWindowDays} days · avg <b>${money(m.soldAvg)}</b>${m.soldCount > 1 ? ` · ${money(m.soldLow)}–${money(m.soldHigh)}` : ''}</div>` : ''}
      ${m.lastSold ? `<div>Last sale ${money(m.lastSold)} ${esc(ago(m.lastSoldAt))}</div>` : ''}
      ${sellNow ? `<div>Sell now (top offer on GOAT/Alias): ${money(m.bid)} → you get <b>${money(sellNow.payout)}</b>${cost != null ? ` · ${signed(sellNow.payout - cost)}` : ''}</div>` : ''}
    </div>` : `<div class="reality"><div>No recent sales data for size ${esc(size)}; using asking prices.</div></div>`}

    <h2 class="label">Every platform · size ${esc(size)} · after fees</h2>
    <div class="nets">
      ${rows.map((r, i) => {
        const pr = cost != null ? r.payout - cost : null;
        return `<a class="net ${r === best ? 'best' : ''}" href="${esc(r.cfg.sellUrl || '#')}" target="_blank" rel="noopener">
          ${r === best ? '<span class="tag">BEST</span>' : estimated(r) ? '<span class="tag est">EST.</span>' : ''}
          <div class="nh"><span class="n">${esc(r.cfg.name)}</span><span class="pay">${money(r.payout)}</span></div>
          <div class="math">Sell ${money(r.sell)} <i>${esc(r.how)}</i></div>
          <div class="math">${r.lines.map((l) => `−${money(l.amt)} ${esc(l.label)}`).join(' · ') || 'no fees'}</div>
          ${pr != null ? `<div class="pr ${pr < 0 ? 'neg' : ''}">${signed(pr)} profit</div>` : ''}
          ${r.cfg.note ? `<div class="note">${esc(r.cfg.note)}</div>` : ''}
        </a>`;
      }).join('')}
    </div>

    <h2 class="label">Every size · best payout</h2>
    <div class="tablewrap"><table>
      <thead><tr><th>Size</th><th>Sold avg</th><th>Top offer</th><th>Best payout</th><th>Where</th>${cost != null ? '<th>Profit</th>' : ''}</tr></thead>
      <tbody>${aggregate(d.platforms).sizes.map((s) => {
        const b = pickBest(netRows(d, live, s.size)); const mm = d.market?.sizes?.[s.size] || {};
        const pf = b && cost != null ? b.payout - cost : null;
        return `<tr data-size="${s.size}" class="${s.size === size ? 'sel' : ''}"><td>${s.size}</td><td>${money(mm.soldAvg ?? null)}</td><td>${money(mm.bid ?? null)}</td>
          <td class="avg">${b ? money(b.payout) : '—'}</td><td>${b ? esc(b.cfg.short || b.cfg.name) : '—'}</td>${cost != null ? `<td class="${pf < 0 ? 'neg' : 'pos'}">${signed(pf)}</td>` : ''}</tr>`;
      }).join('')}</tbody>
    </table></div>
    <details class="alts"><summary>Where these fees come from (checked ${esc(FEES_CHECKED)})</summary><div class="srcs">
      ${NET.map((c) => `<a href="${esc(c.src)}" target="_blank" rel="noopener">${esc(c.name)}</a>`).join('')}
      <p>Flight Club stopped taking new sellers (it sends them to Alias) and KicksCrew doesn’t take individual sellers, so neither shows here. eBay, Facebook and Depop take their cut on price + sales tax (figured at ${Math.round(TAX * 1000) / 10}%).</p>
    </div></details>`;
}

function trend(h) {
  const pts = h.filter((x) => x.mean != null);
  if (pts.length < 2) return '<div class="trend"><div class="row"><span>Starts today. The database adds a point every day.</span></div></div>';
  const vals = pts.map((x) => x.mean);
  const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
  const W = 300, H = 90;
  const xy = pts.map((x, i) => [(i / (pts.length - 1)) * W, H - 8 - ((x.mean - lo) / span) * (H - 16)]);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
  const first = vals[0], last = vals[vals.length - 1];
  const chg = Math.round((last / first - 1) * 100);
  return `<div class="trend">
    <div class="row"><span>${pts.length} days · ${money(lo)}–${money(hi)}</span><span>now <b>${money(last)}</b> · ${chg >= 0 ? '+' : ''}${chg}%</span></div>
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="Average price trend">
      <path d="${line}L${W} ${H}L0 ${H}Z" fill="currentColor" fill-opacity=".07"/>
      <path d="${line}" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/>
      <circle cx="${xy[xy.length - 1][0]}" cy="${xy[xy.length - 1][1]}" r="3.5" fill="#CF1920"/>
    </svg></div>`;
}

// ---------- Scanner ----------
// iPhone Safari has no built-in barcode reader, so it loads a WebAssembly one (ZXing-C++).
// Live camera first; "Take photo" is the backup that works even when live scanning struggles.
const FORMATS = ['upc_a', 'upc_e', 'ean_13', 'ean_8', 'code_128'];
const POLYFILL = 'https://cdn.jsdelivr.net/npm/barcode-detector@3.2.3/dist/iife/ponyfill.js';
let detectorP = null, stopScan = null;
const goodCode = (codes) => (codes || []).map((x) => x.rawValue).find((v) => /^\d{8,14}$/.test(v || ''));

function getDetector() {
  if (!detectorP) {
    detectorP = (async () => {
      if ('BarcodeDetector' in window) {
        try {
          const have = await window.BarcodeDetector.getSupportedFormats();
          const f = FORMATS.filter((x) => have.includes(x));
          if (f.length) { diag.engine = 'native reader'; return new window.BarcodeDetector({ formats: f }); }
        } catch {}
      }
      await loadScript(POLYFILL);
      const d = new window.BarcodeDetectionAPI.BarcodeDetector({ formats: FORMATS });
      // Warm up the WebAssembly reader so the first real look isn't the slow one.
      try { const c = document.createElement('canvas'); c.width = c.height = 8; await d.detect(c); } catch (e) { oops('warmup', e); }
      diag.engine = 'wasm reader';
      return d;
    })();
    detectorP.catch(() => { detectorP = null; });
  }
  return detectorP;
}

const scanMsg = (t) => { $('#scanmsg').textContent = t; };
const APP_V = 'v22';
const diag = { v: APP_V, engine: null, cam: null, tries: 0, errs: [] };
const showDiag = () => { const el = $('#scandiag'); if (el) el.textContent = `${diag.v} · ${diag.engine || 'loading reader'} · ${diag.cam || 'no camera yet'} · ${diag.tries} looks${diag.errs.length ? ' · ' + diag.errs[diag.errs.length - 1] : ''}`; };
const report = (step, extra = {}) => {
  try {
    fetch('/api/log', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ step, ...diag, errs: diag.errs.slice(-5), standalone: !!navigator.standalone || matchMedia('(display-mode: standalone)').matches, ...extra }) });
  } catch {}
};
const oops = (where, e) => { diag.errs.push(`${where}: ${(e && (e.name || '') + ' ' + (e.message || '')).trim() || e}`.slice(0, 160)); showDiag(); };
const scanHit = (code) => { closeScan(); if (navigator.vibrate) navigator.vibrate(40); $('#q').value = code; lookup(code); };

async function startScan() {
  $('#scanner').hidden = false;
  scanMsg('Point at the barcode');
  diag.tries = 0; diag.errs = []; diag.cam = null; showDiag();
  report('open');
  const video = $('#video');
  const det = getDetector(); // starts loading the reader while the camera spins up
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
  } catch (e) {
    oops('camera', e); report('camera-fail');
    scanMsg(e && e.name === 'NotAllowedError'
      ? 'Camera is blocked. On iPhone: Settings → Apps → Safari → Camera → Allow, then reopen. Or tap Take photo.'
      : 'Couldn’t open the live camera. Tap Take photo instead.');
    return;
  }
  video.srcObject = stream;
  try { await video.play(); } catch (e) { oops('play', e); }
  const track = stream.getVideoTracks()[0];
  // Newer iPhones can't focus closer than ~8 inches on the main lens: zoom in a bit so the
  // barcode is big while the phone stays far enough back to be sharp.
  let caps = {};
  try { caps = track.getCapabilities ? track.getCapabilities() : {}; } catch {}
  const adv = [];
  if (caps.focusMode?.includes?.('continuous')) adv.push({ focusMode: 'continuous' });
  if (caps.zoom) adv.push({ zoom: Math.min(caps.zoom.max || 1, 2) });
  if (adv.length) { try { await track.applyConstraints({ advanced: adv }); } catch (e) { oops('zoom', e); } }
  const st = track.getSettings ? track.getSettings() : {};
  diag.cam = `${video.videoWidth || st.width}x${video.videoHeight || st.height}${st.zoom ? ' zoom ' + st.zoom : ''}`;
  showDiag(); report('camera-on', { caps: Object.keys(caps).join(',') });

  let alive = true;
  stopScan = () => { alive = false; stream.getTracks().forEach((t) => t.stop()); };
  let detector;
  try { detector = await det; } catch (e) { oops('reader', e); report('reader-fail'); scanMsg('Barcode reader didn’t load. Check your connection, or type the number.'); return; }
  showDiag();

  // Read the middle band of the picture (where the frame is): sharper and faster than the whole image.
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const started = Date.now();
  const tick = async () => {
    if (!alive) return;
    const w = video.videoWidth, h = video.videoHeight;
    if (w && h) {
      const cw = Math.round(w * 0.9), ch = Math.round(h * 0.5);
      canvas.width = cw; canvas.height = ch;
      ctx.drawImage(video, (w - cw) / 2, (h - ch) / 2, cw, ch, 0, 0, cw, ch);
      try {
        diag.tries++;
        const code = goodCode(await detector.detect(canvas)) || (diag.tries % 4 === 0 ? goodCode(await detector.detect(video)) : null);
        if (code && alive) { report('hit', { code }); return scanHit(code); }
      } catch (e) { if (diag.errs.length < 3) oops('detect', e); }
      if (diag.tries % 10 === 0) showDiag();
      if (diag.tries === 40) report('no-hit-yet');
      if (Date.now() - started > 9000) scanMsg('Hold it 8–12 inches away, barcode flat and lit. Or tap Take photo.');
    }
    setTimeout(tick, 150);
  };
  tick();
}

async function scanPhoto(file) {
  if (!file) return;
  scanMsg('Reading the photo…');
  try {
    const detector = await getDetector();
    const img = await createImageBitmap(file);
    let code = goodCode(await detector.detect(img));
    if (!code) {
      // Second try on a shrunk copy: huge iPhone photos sometimes read better smaller.
      const c = document.createElement('canvas');
      const k = Math.min(1, 1600 / Math.max(img.width, img.height));
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      code = goodCode(await detector.detect(c));
    }
    report('photo', { code: code || null, w: img.width, h: img.height });
    if (code) return scanHit(code);
    scanMsg('No barcode in that photo. Get closer so the barcode fills the middle, keep it sharp, and try again.');
  } catch (e) {
    oops('photo', e); report('photo-fail');
    scanMsg('Couldn’t read that photo. Try again, or type the number.');
  }
}

function closeScan() {
  if (stopScan) { try { stopScan(); } catch {} stopScan = null; }
  const v = $('#video');
  if (v.srcObject) { v.srcObject.getTracks().forEach((t) => t.stop()); v.srcObject = null; }
  $('#scanner').hidden = true;
}

function loadScript(src) {
  return new Promise((ok, bad) => {
    if ([...document.scripts].some((s) => s.src === src)) return ok();
    const s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = bad;
    document.head.appendChild(s);
  });
}

// ---------- MINE: everything you've looked up, tagged Own / Hunting / Looked ----------
const STATUS = [['sell', 'Selling'], ['own', 'Own'], ['target', 'Hunting'], ['browse', 'Looked']];
// A shoe you're selling is still one you own: the Own filter shows both.
const inFilter = (m, f) => f === 'all' || m.status === f || (f === 'own' && m.status === 'sell');
let mine = { items: [], counts: {}, bySku: {} };
state.mineFilter = store.get('mineFilter', 'all');

async function loadMine() {
  try {
    const j = await (await fetch('/api/mine')).json();
    mine = { ...j, loaded: true, bySku: Object.fromEntries((j.items || []).map((m) => [m.sku, m])) };
  } catch {}
  return mine;
}
async function saveMine(sku, patch) {
  const m = mine.bySku[sku];
  if (m) Object.assign(m, patch);
  try {
    const r = await fetch('/api/mine', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sku, ...patch }) });
    if (!r.ok) throw new Error(r.status);
    return await r.json();
  } catch { toast('Didn’t save. Check your connection.'); return null; }
}
let toastT;
function toast(msg, action) {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.hidden = false;
  if (action) { // e.g. Undo: stays up longer
    const b = document.createElement('button'); b.type = 'button'; b.textContent = action.label;
    b.onclick = (e) => { e.stopPropagation(); t.hidden = true; action.run(); };
    t.appendChild(b);
  }
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, action ? 7000 : 2600);
}
const statusBar = (sku, cur) => `<div class="status" role="radiogroup" aria-label="Is this yours?">${STATUS.map(([k, l]) =>
  `<button type="button" data-status="${k}" data-sku="${esc(sku)}" aria-pressed="${cur === k}">${l}</button>`).join('')}</div>`;

// ---------- Your own photo of a shoe ----------
// Tap the picture on a shoe page to add one. It shows in place of the stock photo here, in MINE and in the
// My Garage export. My Garage sends its item's cover photo over too; one you set here always wins.
const CAM = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="13" r="3.5" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
const noStock = (u) => !u || /Product-Placeholder/i.test(u);
function picOf(sku, stock, ph) {
  ph = ph || mine.bySku[sku]?.photo;
  if (ph && !ph.off) return { url: `/api/photo?sku=${encodeURIComponent(sku)}&v=${encodeURIComponent(ph.at)}`, mine: true };
  return { url: noStock(stock) ? '' : stock, mine: false };
}
const picAttrs = (pic) => `${pic.mine ? ' data-mine' : ''} style="${pic.url ? `background-image:url('${esc(pic.url)}')` : ''}"`;
function heroPic(p) {
  const sku = p.sku || p.id, ph = mine.bySku[sku]?.photo || state.data?.photo || null, pic = picOf(sku, p.image, ph);
  const word = ph ? 'Photo' : pic.url ? 'Photo' : 'Add photo';
  return `<button type="button" class="pic" id="heropic" data-sku="${esc(sku)}" aria-label="${ph ? 'Change the photo' : 'Add your own photo'}"${picAttrs(pic)}>${pic.url ? '' : SHOE}<span class="cam">${CAM}${word}</span></button>`;
}
// Draw a picked photo at a sane size. Starts sharp, steps the quality (then the size) down until it fits.
function jpegUnder(bmp, max, cap) {
  for (let side = max; side >= 200; side = Math.round(side * 0.8)) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    for (const q of [0.82, 0.7, 0.55, 0.4]) { const d = c.toDataURL('image/jpeg', q); if (d.length <= cap) return d; }
  }
  return null;
}
async function postPhoto(body) {
  const r = await fetch('/api/photo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || r.status);
  return j;
}
function photoChanged(sku, ph) {
  const m = mine.bySku[sku];
  if (m) { if (ph) m.photo = ph; else delete m.photo; }
  if (state.data && (state.data.product.sku || state.data.product.id) === sku) { if (ph) state.data.photo = ph; else delete state.data.photo; if (!$('#result').hidden) render(); }
  if (!$('#mineview').hidden) renderMine();
}
async function savePickedPhoto(sku, file) {
  if (!sku || !file) return;
  // Every photo goes through the editor first (crop, rotate, brighten). The shoe picture is a square, so it opens on Square.
  const edited = await openCropper(file, { ratio: 1 });
  if (!edited) return;
  toast('Saving your photo…');
  try {
    const bmp = await createImageBitmap(edited);
    const data = jpegUnder(bmp, 1000, 560 * 1024), thumb = jpegUnder(bmp, 400, 56 * 1024);
    if (!data) throw new Error('too-big');
    photoChanged(sku, (await postPhoto({ sku, data, thumb, src: 'mine' })).photo);
    toast('Photo saved.');
  } catch (e) { toast(e.message === 'not-in-catalog' ? 'Look the shoe up first, then add a photo.' : 'Couldn’t save that photo. Try another one.'); }
}
function pickPhoto(sku) {
  const inp = $('#mypic'); inp.dataset.sku = sku; inp.value = ''; inp.click();
}
function closePicSheet() { $('#picsheet')?.remove(); }
function openPicSheet(sku) {
  closePicSheet();
  const ph = mine.bySku[sku]?.photo || state.data?.photo, stock = !noStock(state.data?.product?.image);
  const el = document.createElement('div');
  el.id = 'picsheet'; el.className = 'picsheet';
  el.innerHTML = `<div class="ps-box" role="dialog" aria-label="Photo">
    <div class="ps-t">${ph.src === 'garage' ? 'Photo from My Garage' : 'Your photo'}${ph.off ? ' · hidden' : ''}</div>
    <button type="button" data-pic="new">${CAM} New photo</button>
    ${ph.off ? '' : '<button type="button" data-pic="edit">Crop / edit</button>'}
    ${ph.off ? '<button type="button" data-pic="on">Show my photo</button>' : stock ? '<button type="button" data-pic="off">Show stock photo</button>' : ''}
    <button type="button" data-pic="remove">Delete my photo</button>
    <button type="button" data-pic="cancel" class="ps-x">Cancel</button>
  </div>`;
  el.dataset.sku = sku;
  document.body.appendChild(el);
}

function selectTabs(view) {
  document.querySelectorAll('#modes [data-mode]').forEach((b) => b.setAttribute('aria-selected', String(view !== 'mine' && b.dataset.mode === state.mode)));
  const mt = $('#modes [data-view="mine"]');
  if (mt) mt.setAttribute('aria-selected', String(view === 'mine'));
}
async function showMine({ push = true } = {}) {
  selectTabs('mine');
  $('#homeview').hidden = true; $('#result').hidden = true; $('#error').hidden = true; $('#searchview').hidden = true;
  $('#mineview').hidden = false;
  if (push && location.search !== '?view=mine') history.pushState({ view: 'mine' }, '', '?view=mine');
  if (!mine.items.length) $('#minelist').innerHTML = '<p class="hint">Loading your sneakers…</p>';
  await loadMine();
  renderMine();
}
function renderMine() {
  const f = state.mineFilter;
  const c = mine.counts || {};
  $('#mfilter').innerHTML = [['all', 'All'], ...STATUS].map(([k, l]) =>
    `<button type="button" data-mfilter="${k}" aria-pressed="${f === k}">${l}<b>${c[k] || 0}</b></button>`).join('');
  const rows = mine.items.filter((m) => inFilter(m, f));
  const exp = f === 'all' ? 'all' : f;
  const n = rows.length;
  $('#exportbar').innerHTML = n ? `
    <div class="ex-t"><b>Export this list</b>${n} ${f === 'all' ? '' : esc(STATUS_WORD[f]).toLowerCase() + ' '}sneaker${n === 1 ? '' : 's'} with size, cost and prices, as a file. The sync button on your stash already pulls in the ones you own. This is only for a copy to keep.</div>
    <button type="button" id="excopy" data-exp="${exp}">COPY</button>
    <button type="button" id="exshare" data-exp="${exp}">SAVE FILE</button>
    <a class="ghost" href="/api/export?status=${exp}" target="_blank" rel="noopener">raw link</a>` : '';
  $('#exportbar').hidden = !n;
  $('#minelist').innerHTML = rows.length ? rows.map((m) => {
    const price = m.mean ? `${money(m.mean)} avg` : m.ask ? `${money(m.ask)} lowest ask` : m.srcLast ? `${money(m.srcLast)} last GOAT sale` : '';
    const q = 'id:' + (m.id || '') + '|' + m.sku;
    return `<div class="mrow" data-sku="${esc(m.sku)}">
      <button class="pic" data-q="${esc(q)}" aria-label="Open ${esc(m.name)}"${picAttrs(picOf(m.sku, m.image, m.photo))}>${picOf(m.sku, m.image, m.photo).url ? '' : SHOE}</button>
      <div>
        <button class="mn" data-q="${esc(q)}">${esc(m.name)}</button>
        <div class="mm">${esc(m.sku)}${price ? ` · <b>${price}</b>` : ''}${m.sales72h ? ` · ${m.sales72h} sold 72h` : ''}<br>${!m.looks && m.src === 'goat' ? `from your GOAT Wants · added ${esc(ago(m.first))}` : `looked ${m.looks || 1}× · ${esc(ago(m.last))}`}</div>
        <div class="mfields">
          <label>Size <input inputmode="decimal" data-mfield="size" data-sku="${esc(m.sku)}" value="${esc(m.size ?? '')}" placeholder="?"></label>
          <label>Paid $<input inputmode="decimal" data-mfield="cost" data-sku="${esc(m.sku)}" value="${esc(m.cost ?? '')}" placeholder="0"></label>
          <button type="button" class="x" data-mremove="${esc(m.sku)}">remove</button>
        </div>
      </div>
      ${statusBar(m.sku, m.status)}
    </div>`;
  }).join('') : `<p class="hint">${mine.items.length ? 'Nothing tagged that way yet.' : 'Nothing here yet. Every sneaker you scan or search lands here.'}</p>`;
}
// ---------- Press and hold a Stockroom row: status, order, remove ----------
// Order: a row you move gets a `rank`; rows without one sort by when you last looked. Newest/highest first.
const orderKey = (m) => m.rank ?? (Date.parse(m.last || '') || 0);
function moveRow(sku, how) {
  const f = state.mineFilter, rows = mine.items.filter((m) => inFilter(m, f)), i = rows.findIndex((m) => m.sku === sku);
  if (i < 0) return;
  let rank;
  if (how === 'top') { if (i === 0) return toast('Already at the top.'); rank = Math.max(Date.now(), ...mine.items.map(orderKey)) + 1; }
  else {
    const j = how === 'up' ? i - 1 : i + 1;
    if (j < 0 || j >= rows.length) return toast(how === 'up' ? 'Already at the top.' : 'Already at the bottom.');
    const near = orderKey(rows[j]), past = rows[how === 'up' ? j - 1 : j + 1];
    rank = past ? (near + orderKey(past)) / 2 : near + (how === 'up' ? 1 : -1); // land just past the neighbour
  }
  saveMine(sku, { rank });
  mine.items.sort((a, b) => orderKey(b) - orderKey(a));
  renderMine();
}
let rowSheetAt = 0;
function closeRowSheet() { $('#rowsheet')?.remove(); }
// From a Stockroom row: status, order, remove. From a home-screen shoe: remove from feed, feed order, and status
// (which adds it to your Stockroom if it isn't there yet).
function openRowSheet(sku, tile) {
  const m = mine.bySku[sku] || (tile ? { sku, name: tile.name, status: '' } : null);
  if (!m) return;
  const inList = !!mine.bySku[sku];
  closeRowSheet(); closePicSheet();
  const el = document.createElement('div');
  el.id = 'rowsheet'; el.className = 'picsheet'; el.dataset.sku = sku;
  el.innerHTML = `<div class="ps-box" role="dialog" aria-label="Quick changes">
    <div class="ps-t">${esc(m.sku)}</div>
    <div class="ps-name">${esc(m.name)}</div>
    ${tile ? '<button type="button" data-row="hide" class="ps-main">Remove from feed</button>' : ''}
    ${statusBar(sku, m.status)}
    <div class="ps-row">
      <button type="button" data-row="${tile ? 'ftop' : 'top'}">To top</button>
      <button type="button" data-row="${tile ? 'fup' : 'up'}">${tile ? 'Earlier' : 'Up'}</button>
      <button type="button" data-row="${tile ? 'fdown' : 'down'}">${tile ? 'Later' : 'Down'}</button>
    </div>
    ${tile ? '<div class="ps-t">Selling and Hunting show on the home feed. Own and Looked don’t.</div>' : ''}
    ${inList ? '<button type="button" data-row="remove">Remove from my sneakers</button>' : '<div class="ps-t">Not in your sneakers yet. Pick one to add it.</div>'}
    <button type="button" data-row="cancel" class="ps-x">Cancel</button>
  </div>`;
  document.body.appendChild(el);
  rowSheetAt = Date.now();
}
// Take a shoe off the home feed (it stays searchable and stays in your Stockroom). The toast offers Undo.
async function hideFromFeed(sku, hide) {
  const tile = document.querySelector(`.tile[data-sku="${CSS.escape(sku)}"]`);
  if (hide && tile) tile.hidden = true;
  try {
    const r = await fetch('/api/tracked', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sku, hide }) });
    if (!r.ok) throw new Error(r.status);
  } catch { if (tile) tile.hidden = false; toast('Couldn’t save that. Try again.'); return; }
  if (!hide) { await loadTracked(); toast('Back in the feed.'); return; }
  toast('Removed from feed.', { label: 'Undo', run: () => hideFromFeed(sku, false) });
}
// Reorder the home feed. The grid reads left to right, so "Earlier" = one spot toward the start.
async function moveInFeed(sku, move) {
  try {
    const r = await fetch('/api/tracked', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sku, move }) });
    const j = await r.json();
    if (!r.ok) throw new Error(r.status);
    if (!j.moved) return toast(move === 'down' ? 'Already last.' : 'Already first.');
  } catch { return toast('Couldn’t save that. Try again.'); }
  await loadTracked();
  const t = document.querySelector(`.tile[data-sku="${CSS.escape(sku)}"]`);
  if (t) { t.classList.add('moved'); setTimeout(() => t.classList.remove('moved'), 1200); if (move !== 'top') t.scrollIntoView({ block: 'nearest' }); }
  toast(move === 'top' ? 'Moved to the top.' : 'Moved.');
}
// The hold itself. Moving a finger (scrolling) or lifting early cancels it; the tap that follows a hold is swallowed.
let holdT = 0, holdFrom = null, held = false;
const holdOff = () => { clearTimeout(holdT); holdFrom = null; };
document.addEventListener('pointerdown', (e) => {
  const row = e.target.closest('.mrow, .tile');
  if (!row || !row.dataset.sku || e.target.closest('input') || (e.pointerType === 'mouse' && e.button !== 0)) return;
  held = false; holdFrom = { x: e.clientX, y: e.clientY };
  clearTimeout(holdT);
  holdT = setTimeout(() => { held = true; holdFrom = null; holdOpen(row); }, 480);
});
document.addEventListener('pointermove', (e) => { if (holdFrom && Math.hypot(e.clientX - holdFrom.x, e.clientY - holdFrom.y) > 10) holdOff(); });
document.addEventListener('pointerup', () => { holdOff(); setTimeout(() => { held = false; }, 400); });
document.addEventListener('pointercancel', holdOff);
document.addEventListener('scroll', holdOff, true);
document.addEventListener('contextmenu', (e) => {
  const row = e.target.closest('.mrow, .tile');
  if (!row || !row.dataset.sku || e.target.closest('input')) return;
  e.preventDefault(); holdOff();
  if (!$('#rowsheet')) holdOpen(row);
});
// A home-screen shoe needs your Stockroom loaded first, to know whether it's already in it.
async function holdOpen(row) {
  const tile = row.classList.contains('tile') ? { name: row.dataset.name || row.dataset.sku } : null;
  if (tile && !mine.loaded) await loadMine();
  openRowSheet(row.dataset.sku, tile);
}

function recount() {
  const c = { all: mine.items.length, sell: 0, own: 0, target: 0, browse: 0 };
  mine.items.forEach((m) => { c[m.status] = (c[m.status] || 0) + 1; });
  c.own += c.sell;
  mine.counts = c;
}
async function exportJson(exp) {
  const r = await fetch('/api/export?status=' + encodeURIComponent(exp));
  if (!r.ok) throw new Error(r.status);
  return r.text();
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
  let ok = false; try { ok = document.execCommand('copy'); } catch {}
  ta.remove(); return ok;
}
async function doExport(exp, how) {
  toast('Building the export…');
  let text;
  try { text = await exportJson(exp); } catch { toast('Export failed. Try again.'); return; }
  const n = JSON.parse(text).count;
  const name = `my-garage-sneakers-${exp}-${new Date().toISOString().slice(0, 10)}.json`;
  if (how === 'copy') { toast((await copyText(text)) ? `Copied ${n} sneaker${n === 1 ? '' : 's'}.` : 'Copy blocked here. Use Save file.'); return; }
  const file = new File([text], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  toast(`Saved ${name}`);
}
const fieldTimers = {};

// ---------- Wiring ----------
$('#search').addEventListener('submit', (e) => {
  e.preventDefault(); $('#q').blur();
  // A photo stays with the search while the words still describe it (fixing "high" to "mid"). A different thing drops it.
  const ph = window.checkPhoto, w = (t) => String(t || '').toLowerCase().split(/[^a-z0-9]+/).filter((x) => x.length > 2);
  if (ph && !w($('#q').value).some((x) => w(ph.looksLike).includes(x))) window.checkPhoto = null;
  lookup($('#q').value);
});
$('#scan').addEventListener('click', startScan);
$('#scan').addEventListener('pointerdown', () => { getDetector().catch(() => {}); }, { once: true });
$('#scancancel').addEventListener('click', closeScan);
$('#scanphoto').addEventListener('click', () => { $('#photo').value = ''; $('#photo').click(); });
$('#photo').addEventListener('change', (e) => scanPhoto(e.target.files[0]));
$('#findpic').addEventListener('click', () => { $('#findfile').value = ''; $('#findfile').click(); });
$('#findfile').addEventListener('change', (e) => findByPhoto(e.target.files[0]));
$('#mypic').addEventListener('change', (e) => savePickedPhoto(e.target.dataset.sku, e.target.files[0]));
$('#scantype').addEventListener('click', () => { closeScan(); $('#q').value = ''; $('#q').setAttribute('inputmode', 'numeric'); $('#q').focus(); });
$('#q').addEventListener('blur', () => $('#q').setAttribute('inputmode', 'search'));

const goHome = () => {
  $('#result').hidden = true; $('#error').hidden = true; $('#mineview').hidden = true; $('#searchview').hidden = true; $('#homeview').hidden = false; $('#q').value = '';
  state.fromFound = false;
  window.checkPhoto = null;
  selectTabs('main');
  loadTracked();
};
$('#allmine').addEventListener('click', () => showMine());
$('#home').addEventListener('click', () => { history.pushState({}, '', '/'); goHome(); });

document.addEventListener('click', (e) => {
  if (held) { held = false; e.preventDefault(); return; } // the finger coming up after a press-and-hold
  const rs = e.target.closest('#rowsheet');
  if (rs) {
    if (Date.now() - rowSheetAt < 350) return; // still the same press that opened it
    const sku = rs.dataset.sku, act = e.target.closest('[data-row]')?.dataset.row, rmv = e.target.closest('[data-row="remove"]');
    if (rmv && rmv.dataset.armed !== '1') { rmv.dataset.armed = '1'; rmv.textContent = 'Tap again to remove'; return; }
    if (!act && !e.target.closest('[data-status]') && e.target !== rs) return; // a tap on the box itself
    closeRowSheet();
    if (act === 'top' || act === 'up' || act === 'down') { moveRow(sku, act); return; }
    if (act === 'hide') { hideFromFeed(sku, true); return; }
    if (act === 'ftop' || act === 'fup' || act === 'fdown') { moveInFeed(sku, act.slice(1)); return; }
    if (act === 'remove') { saveMine(sku, { remove: true }).then((r) => { if (r) { mine.items = mine.items.filter((m) => m.sku !== sku); delete mine.bySku[sku]; recount(); renderMine(); toast('Removed.'); } }); return; }
    if (!e.target.closest('[data-status]')) return; // cancel, or a tap outside
    // a status tap carries on to the status handler below
  }
  const hp = e.target.closest('#heropic');
  if (hp) { const sku = hp.dataset.sku; (mine.bySku[sku]?.photo || state.data?.photo) ? openPicSheet(sku) : pickPhoto(sku); return; }
  const sheet = e.target.closest('#picsheet');
  if (sheet) {
    const act = e.target.closest('[data-pic]')?.dataset.pic, sku = sheet.dataset.sku;
    if (!act && e.target !== sheet) return; // a tap inside the box that isn't a button
    closePicSheet();
    if (act === 'new') pickPhoto(sku);
    else if (act === 'edit') fetch(picOf(sku, '').url).then((r) => (r.ok ? r.blob() : Promise.reject())).then((b) => savePickedPhoto(sku, b)).catch(() => toast('Couldn’t open that photo.'));
    else if (act === 'on' || act === 'off') postPhoto({ sku, off: act === 'off' }).then((j) => photoChanged(sku, j.photo)).catch(() => toast('Didn’t save. Check your connection.'));
    else if (act === 'remove') postPhoto({ sku, remove: true }).then(() => { photoChanged(sku, null); toast('Photo deleted.'); }).catch(() => toast('Didn’t save. Check your connection.'));
    return;
  }
  if (e.target.id === 'moreshoes') { const fq = e.target.dataset.fq; e.target.textContent = 'Finding more…'; findShoes(fq, { push: false, page: (found.get(fq)?.page || 1) + 1 }); return; }
  const t = e.target.closest('[data-q]');
  if (t) { $('#q').value = ''; state.fromFound = t.hasAttribute('data-found'); lookup(t.dataset.q); window.scrollTo(0, 0); return; }
  const s = e.target.closest('[data-size]');
  if (s && state.data) {
    state.size = s.dataset.size; store.set('size', state.size);
    const sku = state.data.product.sku || state.data.product.id, m = mine.bySku[sku];
    if (m && m.status !== 'browse' && m.size !== state.size) saveMine(sku, { size: state.size });
    render(); return;
  }
  const mv = e.target.closest('#modes [data-view="mine"]');
  if (mv) { showMine(); return; }
  const md = e.target.closest('#modes [data-mode]');
  if (md) {
    const wasMine = !$('#mineview').hidden;
    setMode(md.dataset.mode);
    if (wasMine) { $('#mineview').hidden = true; if (state.data) { history.pushState({}, '', '?q=' + encodeURIComponent('id:' + state.data.product.id + '|' + state.data.product.sku)); render(); } else { history.pushState({}, '', '/'); goHome(); } }
    return;
  }
  const st = e.target.closest('[data-status]');
  if (st) {
    const sku = st.dataset.sku, status = st.dataset.status;
    st.parentElement.querySelectorAll('[data-status]').forEach((b) => b.setAttribute('aria-pressed', String(b === st)));
    const patch = { status };
    if (!$('#result').hidden && state.size && !mine.bySku[sku]?.size) patch.size = state.size;
    saveMine(sku, patch).then((r) => {
      if (!r) return;
      if (!mine.bySku[sku] && r.sku) { mine.items.unshift(r); mine.bySku[sku] = r; } // tagged straight from the home screen
      recount(); if (!$('#mineview').hidden) renderMine();
      if (!$('#homeview').hidden) loadTracked(); // Selling and Hunting are what the home feed shows
      toast(`${STATUS_WORD[status]}${patch.size ? ' · size ' + patch.size : ''}`);
    });
    return;
  }
  const mf = e.target.closest('[data-mfilter]');
  if (mf) { state.mineFilter = mf.dataset.mfilter; store.set('mineFilter', state.mineFilter); renderMine(); return; }
  const rm = e.target.closest('[data-mremove]');
  if (rm) {
    const sku = rm.dataset.mremove;
    if (rm.dataset.armed !== '1') { rm.dataset.armed = '1'; rm.textContent = 'tap again to remove'; setTimeout(() => { rm.dataset.armed = ''; rm.textContent = 'remove'; }, 3500); return; }
    saveMine(sku, { remove: true }).then((r) => { if (r) { mine.items = mine.items.filter((m) => m.sku !== sku); delete mine.bySku[sku]; recount(); renderMine(); } });
    return;
  }
  if (e.target.id === 'excopy') { doExport(e.target.dataset.exp, 'copy'); return; }
  if (e.target.id === 'exshare') { doExport(e.target.dataset.exp, 'file'); return; }
  const bs = e.target.closest('[data-basis]');
  if (bs) { state.basis = bs.dataset.basis; store.set('basis', state.basis); render(); return; }
  if (e.target.id === 'back') { if (state.fromFound && $('#searchview').hidden) { state.fromFound = false; history.back(); return; } history.pushState({}, '', '/'); goHome(); } // from a picked match: back to the matches
  if (e.target.id === 'fresh' && state.data) lookup('id:' + state.data.product.id + '|' + state.data.product.sku, { fresh: true, push: false });
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'cost') {
    const v = e.target.value.replace(/[^0-9.]/g, '');
    store.set(costKey(), v === '' ? null : v);
    fillNet();
    const sku = state.data?.product?.sku || state.data?.product?.id;
    if (sku && mine.bySku[sku]) { clearTimeout(fieldTimers.cost); fieldTimers.cost = setTimeout(() => saveMine(sku, { cost: v }), 800); }
  }
  const mfld = e.target.dataset?.mfield;
  if (mfld) {
    const sku = e.target.dataset.sku, v = e.target.value.replace(/[^0-9.]/g, '');
    if (mfld === 'cost') store.set('cost:' + sku, v === '' ? null : v);
    clearTimeout(fieldTimers[sku + mfld]);
    fieldTimers[sku + mfld] = setTimeout(() => saveMine(sku, { [mfld]: v }), 800);
  }
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'used') { state.includeUsed = e.target.checked; store.set('includeUsed', state.includeUsed); render(); }
});
window.addEventListener('popstate', () => {
  const sp = new URLSearchParams(location.search);
  if (sp.get('view') === 'mine') showMine({ push: false });
  else if (sp.get('found') === 'photo' && lastPhoto) { $('#result').hidden = true; $('#homeview').hidden = true; $('#mineview').hidden = true; $('#error').hidden = true; showFound(lastPhoto, ''); }
  else if (sp.get('q')) lookup(sp.get('q'), { push: false }); else goHome();
});

setMode(state.mode);
// Opening the app always lands on the PRICE home screen. Only a fresh link click (not a reopen/restore) deep-links.
const nav0 = performance.getEntriesByType('navigation')[0];
const reopened = nav0?.type === 'reload' || nav0?.type === 'back_forward' || matchMedia('(display-mode: standalone)').matches || !!window.Capacitor || navigator.standalone;
const sp0 = new URLSearchParams(location.search);
if (reopened && location.search) history.replaceState({}, '', '/');
if (!reopened && sp0.get('view') === 'mine') showMine({ push: false });
else if (!reopened && sp0.get('q')) lookup(sp0.get('q'), { push: false }); else loadTracked();

// Coming back to the app after a minute or more away also resets to home.
let hiddenAt = 0;
const resetHome = () => {
  if (state.mode !== 'price') setMode('price');
  history.replaceState({}, '', '/'); goHome(); window.scrollTo(0, 0);
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (hiddenAt && Date.now() - hiddenAt > 60e3) resetHome();
});
window.addEventListener('pageshow', (e) => { if (e.persisted) resetHome(); });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
