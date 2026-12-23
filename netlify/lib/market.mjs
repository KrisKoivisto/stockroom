// The other places a thing sells, next to eBay's live listings: what one search of each came back with,
// boiled down to the same shape whatever the site. The lookups themselves go through Soldgraph
// (netlify/functions/market.mjs); this file only reads its answers, so it can be tried without a key.
import { stats, spread, addonTest } from "./prices.mjs";

// kind "sold": prices things actually went for. "asking": what sellers want right now.
// local: searched around a ZIP (pickup sites), so the numbers are for the area, not the country.
export const SOURCES = [
  { id: "ebay", name: "eBay", endpoint: "ebay/sold", kind: "sold", count: 120 },
  { id: "mercari", name: "Mercari", endpoint: "mercari/sold", kind: "sold", count: 100 },
  { id: "depop", name: "Depop", endpoint: "depop/listings", kind: "asking", count: 60 },
  { id: "offerup", name: "OfferUp", endpoint: "offerup/listings", kind: "asking", local: true },
  { id: "facebook", name: "Facebook", endpoint: "facebook/listings", kind: "asking", local: true },
];

// One search per site, as Soldgraph's batch call wants them.
export const searches = (q, zip) => SOURCES.map(s => ({ endpoint: s.endpoint, q, ...(s.count ? { count: s.count } : {}), ...(s.local ? { zip } : {}) }));

const STOP = new Set(["the", "and", "for", "with", "of", "in", "on", "by", "new", "used", "size", "mens", "womens", "men", "women"]);
export const words = s => [...new Set(String(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter(w => w && (w.length > 1 || /\d/.test(w)) && !STOP.has(w)))];

// Every typed word has to be in the listing. These sites match loosely: "theragun mini" also brings back a
// "Pulsio Elite Massage Gun" and a "Mini Split AC Unit".
export function onTopic(q) {
  const want = words(q);
  return text => {
    const low = " " + String(text).toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ", flat = low.replace(/ /g, "");
    // A number has to stand on its own ("128GB" has 128, "1128" doesn't). A word can be run together ("TheraGun").
    return want.every(w => /^\d+$/.test(w) ? new RegExp("(^|[^0-9])" + w + "([^0-9]|$)").test(low) : flat.includes(w));
  };
}

// New, used, for parts, or not said (OfferUp and Facebook don't say).
export function shape(cond) {
  const c = String(cond == null ? "" : cond).toLowerCase().replace(/[_-]+/g, " ").trim();
  if (!c) return "any";
  if (/part|not working|broken|salvage/.test(c)) return "parts";
  if (/^(brand )?new( with (tags|box))?$/.test(c)) return "new";
  return "used";
}
const pretty = cond => { const c = String(cond == null ? "" : cond).replace(/[_]+/g, " ").replace(/^used /i, "").trim(); return c ? c[0].toUpperCase() + c.slice(1) : ""; };
const amount = p => p && typeof p.amount === "number" && p.amount > 0 && (!p.currency || p.currency === "USD") ? p.amount : 0;
const httpsUrl = u => (/^https:\/\/[^"'()\s<>]+$/.test(String(u || "")) ? String(u) : "");
const round = n => Math.round(n * 100) / 100;
// Parts of a thing that the shared add-on list (cases, straps, chargers...) doesn't name. Same rule as there:
// "Theragun Mini with attachments" is the thing plus extras and stays.
const PIECES = /\b(attachments?|accessor(?:y|ies)|heads?|parts?|tips?)\b/gi, BUNDLED = /(\bwith|\bw\/|\band|&|\+|\bplus|\binclud\w*|\bbundle)[\w\s,]{0,24}$/i;
const piece = (title, q) => { const typed = String(q).toLowerCase(); for (const m of String(title).matchAll(PIECES)) if (!typed.includes(m[1].toLowerCase()) && !BUNDLED.test(title.slice(0, m.index))) return true; return false; };

function row(r, src) {
  const price = amount(r.displayed_price);
  if (!price || r.call_for_price || r.pending) return null;
  const ship = src.id === "ebay" ? amount(r.displayed_shipping) : 0;
  // Depop has no title: its "title" is the whole description. The first line of it is the name.
  const full = String(r.title || ""), title = src.id === "depop" ? full.split(/\s(?:Brand:|#|✨|-{2,}|\|)|[.!\n]/)[0].slice(0, 90).trim() || full.slice(0, 90) : full.slice(0, 140);
  const where = src.local ? (r.location_text || [r.city, r.state].filter(Boolean).join(", ") || "") : "";
  return { title, full, total: round(price + ship), url: httpsUrl(r.link), img: httpsUrl(r.image), cond: pretty(r.condition), shape: shape(r.condition),
    where: String(where).slice(0, 40), miles: typeof r.approx_distance_miles === "number" ? Math.round(r.approx_distance_miles) : null,
    date: String(r.sold_date || r.listed_at || "").slice(0, 10) };
}

const band = (rows, per) => {
  const s = stats(rows);
  if (!s) return null;
  const dates = s.kept.map(r => r.date).filter(Boolean).sort();
  return { n: s.n, low: s.low, mid: s.mid, high: s.high, from: dates[0] || "", rows: spread(s.kept, per).map(({ full, shape, ...r }) => r) };
};

// One site's answer -> { id, name, kind, local, ok, total, seen, used, new, any }
//   used / new / any   { n, low, mid, high, from, rows } or null (from: the oldest date among them). "any" is every working one, whatever its condition:
//                      the only number a site that doesn't give conditions has.
export function tidy(item, src, q, per = 12) {
  const base = { id: src.id, name: src.name, kind: src.kind, local: !!src.local };
  if (!item || item.status !== "complete" || !item.result) return { ...base, ok: false, why: (item && item.error && item.error.code) || (item && item.status) || "missing" };
  const fits = onTopic(q), addon = addonTest(q);
  const data = Array.isArray(item.result.data) ? item.result.data : [];
  const rows = data.map(r => row(r, src)).filter(r => r && r.url && fits(r.full) && !addon(r.title) && !piece(r.title, q) && r.shape !== "parts");
  const said = rows.some(r => r.shape !== "any");
  return { ...base, ok: true, total: Number(item.result.reported_total) || data.length, seen: data.length, said,
    used: said ? band(rows.filter(r => r.shape === "used"), per) : null,
    new: said ? band(rows.filter(r => r.shape === "new"), per) : null,
    any: band(rows, per),
    miles: src.local && item.result.location ? Number(item.result.location.radius_miles) || null : null };
}

export const tidyAll = (batch, q, per) => SOURCES.map((src, i) => tidy(((batch && batch.items) || []).find(it => it.index === i), src, q, per));
