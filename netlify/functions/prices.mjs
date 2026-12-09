// My Garage's live prices: what an item is listed for on eBay right now, used and new, plus the details worth asking about.
// GET  /api/prices                               -> { ready }
// POST /api/prices { q, cat?, picked? }          -> { q, cat, cats, picked, total, groups, listings, counts, questions, at }
//   q can also be a scanned barcode (8 to 14 digits): the answer then carries barcode: true and name (what it turned out to be)
//   wide    true for the CHECK tab's search: more listings back (24 a group, not 5) and more answers per question
//   q       what the seller typed, or the listing's search words
//   cat     an eBay category id to look in (left out: eBay's first suggestion for where a seller would list it)
//   picked  answers so far, by eBay detail name: { "Model": ["Oculus Quest 2", "Meta Quest 2"], "Storage Capacity": ["128 GB"] }
// These are asking prices from live listings (eBay's Browse API). eBay doesn't share sold prices through it.
// Env: EBAY_CLIENT_ID, EBAY_CLIENT_SECRET (the same app My Garage posts with), EBAY_ZIP
import { getStore } from "@netlify/blobs";
import { createHash } from "node:crypto";
import { json, whoIs, env } from "../lib/my-garage.mjs";
import { summarize, aspectFilter } from "../lib/prices.mjs";
import { withCors } from "../lib/my-garage.mjs";

export const config = { path: "/api/prices" };

const API = "https://api.ebay.com";
const KEEP_MIN = 20; // how long one answer is reused before asking eBay again
const USED_IDS = "2750|2990|3000|3010|4000|5000|6000";

const fail = (message, code, status) => Object.assign(new Error(message), { code, status });

// Shared with the eBay connector: one app login for the whole site, renewed when it runs out.
export async function appToken() {
  const s = getStore("ebay"), t = await s.get("app", { type: "json" });
  if (t && t.exp > Date.now() + 60000) return t.access;
  const r = await fetch(API + "/identity/v1/oauth2/token", { method: "POST",
    headers: { authorization: "Basic " + Buffer.from(env("EBAY_CLIENT_ID") + ":" + env("EBAY_CLIENT_SECRET")).toString("base64"), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", scope: "https://api.ebay.com/oauth/api_scope" }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw fail("eBay sign-in failed.", "not_configured", 503);
  await s.setJSON("app", { access: d.access_token, exp: Date.now() + d.expires_in * 1000 });
  return d.access_token;
}

async function search(token, params) {
  const zip = /^\d{5}$/.test(env("EBAY_ZIP")) ? env("EBAY_ZIP") : "97201";
  const r = await fetch(API + "/buy/browse/v1/item_summary/search?" + new URLSearchParams(params), { headers: {
    authorization: "Bearer " + token, accept: "application/json", "X-EBAY-C-MARKETPLACE-ID": "EBAY_US",
    "X-EBAY-C-ENDUSERCTX": "contextualLocation=" + encodeURIComponent("country=US,zip=" + zip) } });
  const d = await r.json().catch(() => null);
  if (r.status === 429) throw fail("eBay's daily lookup limit is used up. It resets overnight.", "rate_limited", 429);
  if (!r.ok || !d) throw fail((d && d.errors && d.errors[0] && (d.errors[0].longMessage || d.errors[0].message)) || "eBay error " + r.status, "upstream", 502);
  return d;
}

// Buy It Now listings shipping from the US: what a buyer here is actually choosing between.
const BASE_FILTER = "buyingOptions:{FIXED_PRICE},itemLocationCountry:US";

// Where would a seller list this? eBay's own answer, best three. The first is where My Garage looks:
// tried on real searches, it lands on the thing itself ("ps5" -> consoles, not games or controllers).
async function categories(token, q) {
  const r = await fetch(API + "/commerce/taxonomy/v1/category_tree/0/get_category_suggestions?q=" + encodeURIComponent(q), { headers: { authorization: "Bearer " + token, accept: "application/json" } });
  const d = await r.json().catch(() => ({}));
  return ((d && d.categorySuggestions) || []).slice(0, 3).map(c => ({ id: String(c.category.categoryId), name: String(c.category.categoryName || "") }));
}

// The words most of the listings share, in the order the first one uses them: what a barcode turned out to be.
function sharedName(titles) {
  if (!titles.length) return "";
  const toks = t => String(t).replace(/[^A-Za-z0-9.+\- ]+/g, " ").split(/\s+/).filter(Boolean);
  const seen = new Map();
  for (const t of titles) for (const w of new Set(toks(t).map(x => x.toLowerCase()))) seen.set(w, (seen.get(w) || 0) + 1);
  const need = Math.max(1, Math.ceil(titles.length * 0.5));
  return toks(titles[0]).filter(w => seen.get(w.toLowerCase()) >= need).slice(0, 8).join(" ");
}

export async function lookup(token, { q, cat, picked, wide }) {
  const size = wide ? { per: 24, top: 12, wide: true } : {};
  // A scanned barcode: eBay matches it to the listings that carry the same product code. No category or questions needed.
  if (/^\d{8,14}$/.test(q)) {
    const hit = await search(token, { gtin: q, limit: "200", filter: BASE_FILTER, fieldgroups: "MATCHING_ITEMS,CONDITION_REFINEMENTS" });
    const out = summarize(hit, { q: "", per: size.per });
    const first = ((hit.itemSummaries || [])[0] || {}).categories || [];
    return { q, barcode: true, name: sharedName((hit.itemSummaries || []).map(i => i.title)), cat: first[0] ? { id: String(first[0].categoryId), name: String(first[0].categoryName || "") } : null, cats: [], picked: {}, ...out, questions: [] };
  }
  let cats = await categories(token, q).catch(() => []);
  if (!cat) {
    cat = cats[0] ? cats[0].id : "";
    if (!cat) {
      // eBay had no suggestion: fall back to the category most matching listings are in.
      const first = await search(token, { q, auto_correct: "KEYWORD", limit: "1", filter: BASE_FILTER, fieldgroups: "ASPECT_REFINEMENTS" });
      cat = String((first.refinement || {}).dominantCategoryId || "");
      if (!cat) return { q, cat: null, cats, picked: {}, total: Number(first.total) || 0, groups: {}, listings: {}, counts: {}, questions: [] };
    }
  }
  const params = { category_ids: cat, limit: "200", filter: BASE_FILTER, fieldgroups: "MATCHING_ITEMS,ASPECT_REFINEMENTS,CONDITION_REFINEMENTS" };
  // eBay wants every typed word in the listing. Once the exact model is picked, the typed words only get in the way
  // ("Oculus VR headset" would hide every listing titled "Meta Quest 3"), so the model does the narrowing instead.
  if (!(picked && picked.Model)) { params.q = q; params.auto_correct = "KEYWORD"; }
  const af = aspectFilter(cat, picked);
  if (af) params.aspect_filter = af;
  const main = await search(token, params);
  let out = summarize(main, { picked, q, ...size });
  // Best-match order can crowd out used ones behind a wall of new stock. If so, ask for used on their own.
  if ((!out.groups.used || out.groups.used.n < 8) && (out.counts.used || 0) > ((out.groups.used && out.groups.used.n) || 0)) {
    const used = await search(token, { ...params, limit: "100", fieldgroups: "MATCHING_ITEMS", filter: BASE_FILTER + ",conditionIds:{" + USED_IDS + "}" });
    const merged = { ...main, itemSummaries: [...(main.itemSummaries || []).filter(i => !USED_IDS.split("|").includes(String(i.conditionId))), ...(used.itemSummaries || [])] };
    out = summarize(merged, { picked, q, ...size });
  }
  const name = (cats.find(c => c.id === cat) || {}).name
    || (((main.itemSummaries || [])[0] || {}).categories || []).filter(c => String(c.categoryId) === cat).map(c => c.categoryName)[0] || "";
  return { q, cat: { id: cat, name: String(name) }, cats, picked, ...out };
}

export function cleanInput(body) {
  // eBay reads commas and brackets as "or", and refuses *. Plain words only.
  const q = String(body.q || "").replace(/[*(){}\[\],|"]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  const cat = /^\d{1,10}$/.test(String(body.cat || "")) ? String(body.cat) : "";
  const picked = {};
  if (cat && body.picked && typeof body.picked === "object") for (const [k, v] of Object.entries(body.picked).slice(0, 6)) {
    const key = String(k).replace(/[:{},]/g, " ").trim().slice(0, 60);
    const vals = (Array.isArray(v) ? v : [v]).map(x => String(x == null ? "" : x).trim().slice(0, 80)).filter(Boolean).slice(0, 4);
    if (key && vals.length) picked[key] = vals;
  }
  return { q, cat, picked, wide: body.wide === true };
}

export default withCors(async req => {
  const user = await whoIs(req);
  if (!user) return json({ error: "Not allowed.", code: "forbidden" }, 403);
  const ready = !!(env("EBAY_CLIENT_ID") && env("EBAY_CLIENT_SECRET"));
  if (req.method === "GET") return json({ ready });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (!ready) return json({ error: "Live prices aren't set up yet.", code: "not_configured" }, 503);
  const input = cleanInput(await req.json().catch(() => ({})));
  if (input.q.length < 2) return json({ error: "Type what it is first.", code: "bad_request" }, 400);

  const cache = getStore({ name: "my-garage-prices", consistency: "strong" });
  const key = "q/" + createHash("sha256").update(JSON.stringify(input.wide ? [input.q.toLowerCase(), input.cat, input.picked, "wide"] : [input.q.toLowerCase(), input.cat, input.picked])).digest("hex").slice(0, 40);
  try {
    const hit = await cache.get(key, { type: "json" });
    if (hit && Date.now() - new Date(hit.at).getTime() < KEEP_MIN * 60000) return json(hit);
    const out = { ...(await lookup(await appToken(), input)), at: new Date().toISOString() };
    await cache.setJSON(key, out);
    return json(out);
  } catch (e) {
    return json({ error: e.message, code: e.code || "network" }, e.status || 502);
  }
});
