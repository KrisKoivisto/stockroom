// Live prices: turns "what's this thing listed for right now" into numbers, using eBay's own listing search.
// Everything here is plain logic (no network), so it can be tested on saved eBay answers.

// eBay condition ids, grouped the way a reseller thinks about them.
const GROUPS = {
  new: new Set(["1000", "1500", "1750"]),
  refurb: new Set(["2000", "2010", "2020", "2030", "2500"]),
  used: new Set(["2750", "2990", "3000", "3010", "4000", "5000", "6000"]),
  parts: new Set(["7000"]),
};
export const groupOf = id => Object.keys(GROUPS).find(g => GROUPS[g].has(String(id))) || "";

// The details worth a tap: the ones that change what a thing sells for, best first.
// eBay offers dozens more per category (zoom, aperture, country of origin...). Those aren't asked.
const ASK = ["Model", "Storage Capacity", "SSD Capacity", "Hard Drive Capacity", "Capacity", "Processor", "RAM Size", "Memory", "Screen Size",
  "Network", "Generation", "Series", "Edition", "Size", "US Shoe Size"];
const STORAGE = ["Storage Capacity", "SSD Capacity", "Hard Drive Capacity", "Capacity"]; // the same question under four names: ask it once
const NO_VALUE = /^(not specified|does not apply|n\/a|na|unbranded|unknown|other|none|see description|generic|various|mixed lot|assorted)$/i;

const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const round = n => n >= 100 ? Math.round(n) : Math.round(n * 100) / 100;
const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)))];

// One eBay search result -> the handful of fields Garage shows.
export function listing(it) {
  const price = it && it.price && it.price.currency === "USD" ? num(it.price.value) : null;
  if (!price || price <= 0) return null;
  const so = (it.shippingOptions || [])[0];
  const ship = so && so.shippingCost && so.shippingCost.currency === "USD" ? num(so.shippingCost.value) || 0 : 0;
  const url = String(it.itemWebUrl || "");
  return {
    title: String(it.title || "").slice(0, 120), price, ship, total: round(price + ship),
    cond: String(it.condition || ""), group: groupOf(it.conditionId),
    url: /^https:\/\/www\.ebay\.com\//.test(url) ? url.split("?")[0] : "",
    img: String((it.thumbnailImages && it.thumbnailImages[0] && it.thumbnailImages[0].imageUrl) || (it.image && it.image.imageUrl) || ""),
  };
}

// Low / middle / high for one group of listings. Junk at either end (a strap priced at $9 in a headset search,
// a "price is a joke" listing at 10x) is dropped before measuring.
export function stats(rows) {
  const all = rows.map(r => r.total).sort((a, b) => a - b);
  if (!all.length) return null;
  const mid0 = pct(all, 0.5);
  const kept = rows.filter(r => r.total >= mid0 * 0.4 && r.total <= mid0 * 2.5).sort((a, b) => a.total - b.total);
  const t = kept.map(r => r.total);
  if (!t.length) return null;
  return { n: t.length, low: round(pct(t, 0.1)), mid: round(pct(t, 0.5)), high: round(pct(t, 0.9)), kept };
}

// A few real listings from the cheapest to the dearest, evenly spaced, so the range has faces:
// the cheapest ones alone are mostly "headset only, no charger".
export function spread(sorted, k) {
  if (sorted.length <= k) return sorted;
  const out = [];
  for (let i = 0; i < k; i++) { const r = sorted[Math.round(i * (sorted.length - 1) / (k - 1))]; if (!out.includes(r)) out.push(r); }
  return out;
}

// Sellers file the same product under its old and new names ("Oculus Quest 2", "Meta Quest 2").
// Two values are the same thing when they match once a leading brand word is set aside.
const REBRANDS = [["oculus", "meta", "facebook"], ["beats", "beats by dr. dre", "beats by dre"]];
const sameBrand = (a, b) => a === b || REBRANDS.some(g => g.includes(a) && g.includes(b));
function sameThing(a, b) {
  const x = a.toLowerCase().split(/\s+/), y = b.toLowerCase().split(/\s+/);
  const tail = t => t.slice(1).join(" ");
  if (x.length > 1 && y.length > 1 && tail(x) === tail(y) && sameBrand(x[0], y[0])) return true;        // Oculus Quest 2 = Meta Quest 2
  const strong = t => t.length >= 2 || /\d/.test(t.join(""));
  if (x.length > 1 && tail(x) === y.join(" ") && strong(y)) return true;                                 // Apple iPhone 12 = iPhone 12
  if (y.length > 1 && tail(y) === x.join(" ") && strong(x)) return true;
  return false;
}
export function mergeValues(vals) {
  const out = [];
  for (const v of vals) {
    const hit = out.find(o => o.also.some(name => sameThing(name, v.v)));
    if (hit) { hit.n += v.n; hit.also.push(v.v); } else out.push({ v: v.v, n: v.n, also: [v.v] });
  }
  return out.sort((x, y) => y.n - x.n);
}

// Which details to ask about, from eBay's count of listings per detail value.
// picked: the answers already given ({ "Model": "Meta Quest 2" }).
export function questions(aspectDistributions, picked = {}, max = 3) {
  const out = [];
  const storageDone = STORAGE.some(k => picked[k]);
  for (const a of aspectDistributions || []) {
    const name = String(a.localizedAspectName || "").trim();
    const rank = ASK.findIndex(k => k.toLowerCase() === name.toLowerCase());
    if (rank < 0 || picked[name] || (storageDone && STORAGE.includes(ASK[rank]))) continue;
    const vals = (a.aspectValueDistributions || []).map(v => ({ v: String(v.localizedAspectValue || "").trim(), n: Number(v.matchCount) || 0 }))
      .filter(v => v.v && !NO_VALUE.test(v.v) && v.n > 0).sort((x, y) => y.n - x.n);
    const merged = mergeValues(vals);
    const sum = merged.reduce((s, v) => s + v.n, 0);
    if (merged.length < 2 || sum < 6) continue;
    // Worth asking only if the answer isn't already obvious (one value owning nearly every listing).
    if (merged[0].n / sum > 0.88) continue;
    const options = merged.filter(v => v.n / sum >= 0.03).slice(0, 6);
    if (options.length < 2) continue;
    out.push({ aspect: name, options, rank });
  }
  out.sort((a, b) => a.rank - b.rank);
  const firstStorage = out.find(q => STORAGE.includes(ASK[q.rank]));
  return out.filter(q => !STORAGE.includes(ASK[q.rank]) || q === firstStorage).slice(0, max).map(({ rank, ...q }) => q);
}

// Add-ons and spare parts get filed in the product's own category ("128GB main board", "head strap for Quest 2").
// They aren't what the seller is competing with, so they're left out, unless that's the thing being sold.
const ADDONS = ["strap", "case", "cover", "cable", "cord", "charger", "charging", "dock", "stand", "mount", "bracket", "lens", "lenses", "protector", "skin", "grip", "grips",
  "battery", "batteries", "adapter", "replacement", "motherboard", "board", "manual", "box only", "empty box", "controller only", "controllers only", "remote only",
  "facial interface", "face pad", "face cover", "filter", "filters", "bag", "pouch", "sticker", "decal", "keycap", "screen only", "housing", "shell", "faceplate", "lot of"];
const escRe = t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function addonTest(q) {
  const typed = " " + String(q || "").toLowerCase() + " ";
  const terms = ADDONS.filter(t => !typed.includes(t));
  if (!terms.length) return () => false;
  const re = new RegExp("\\b(" + terms.map(escRe).join("|") + ")\\b", "gi");
  // "Quest 2 with controllers and case" is the product plus extras, not an add-on.
  const bundled = /(\bwith|\bw\/|\band|&|\+|\bplus|\binclud\w*|\bbundle)[\w\s,]{0,24}$/i;
  return title => {
    for (const m of String(title).matchAll(re)) if (!bundled.test(title.slice(0, m.index))) return true;
    return false;
  };
}

// The full answer for the app, from eBay's search response. q: what the seller typed.
export function summarize(search, { picked = {}, per = 5, q = "" } = {}) {
  const isAddon = addonTest(q);
  const rows = (search.itemSummaries || []).map(listing).filter(Boolean).filter(r => r.group && !isAddon(r.title));
  const by = g => rows.filter(r => r.group === g);
  // Used listings are the anchor: there are the most of them and the fewest stray add-ons.
  const used = stats(by("used"));
  const floor = { new: 0.7, refurb: 0.6, parts: 0.15 }, ceil = { parts: 1.2 };
  const groups = {}, listings = {};
  for (const g of Object.keys(GROUPS)) {
    let pool = by(g);
    // A "new" one can't cost a fraction of a used one, and a broken one can't cost more than a working one. Whatever does is something else.
    if (g !== "used" && used && used.n >= 8) pool = pool.filter(r => r.total >= used.mid * floor[g] && (!ceil[g] || r.total <= used.mid * ceil[g]));
    const st = g === "used" ? used : stats(pool);
    if (!st) continue;
    const { kept, ...numbers } = st;
    groups[g] = numbers;
    listings[g] = spread(kept.filter(r => r.url), per).map(({ group, ...r }) => r);
  }
  const ref = search.refinement || {};
  const conds = {};
  for (const c of ref.conditionDistributions || []) { const g = groupOf(c.conditionId); if (g) conds[g] = (conds[g] || 0) + (Number(c.matchCount) || 0); }
  return { total: Number(search.total) || 0, groups, listings, counts: conds, questions: questions(ref.aspectDistributions, picked) };
}

// eBay's detail filter: categoryId:123,Model:{Oculus Quest 2|Meta Quest 2},Storage Capacity:{128 GB}
export function aspectFilter(catId, picked) {
  const esc = v => String(v).replace(/[|{}]/g, m => "\\" + m);
  const parts = Object.entries(picked || {}).map(([k, v]) => [k, (Array.isArray(v) ? v : [v]).filter(Boolean)]).filter(([k, v]) => k && v.length)
    .map(([k, v]) => `${k}:{${v.map(esc).join("|")}}`);
  return parts.length ? `categoryId:${catId},` + parts.join(",") : "";
}
