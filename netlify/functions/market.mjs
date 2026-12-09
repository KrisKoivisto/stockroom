// My Garage's price compare: the same thing on five sites, in one go. eBay and Mercari give sold prices (what it
// actually went for). Depop, OfferUp and Facebook give asking prices; the last two are searched around a ZIP.
// GET  /api/market              -> { ready }
// POST /api/market { q }        -> { q, sources: [{ id, name, kind, local, ok, used, new, any, ... }], left, at }
//                                  or { pending: true, batch } while the sites are still answering
// POST /api/market { q, batch } -> the same, picking a started lookup back up (costs nothing extra)
// The lookups go through Soldgraph, one request per site (5 a compare). A compare is kept for a day, so checking
// the same thing again is free. Owner only for now: the plan's requests are one shared pot.
// Env: SOLDGRAPH_KEY, EBAY_ZIP (where OfferUp and Facebook look; the same ZIP eBay shipping is worked out from)
import { getStore } from "@netlify/blobs";
import { createHash } from "node:crypto";
import { json, whoIs, env } from "../lib/my-garage.mjs";
import { searches, tidyAll } from "../lib/market.mjs";
import { withCors } from "../lib/my-garage.mjs";

export const config = { path: "/api/market" };

const API = "https://api.soldgraph.com/v1";
const KEEP_HOURS = 24;
const WAIT = 5; // seconds one call here waits on the sites; the page asks again if they need longer

const fail = (message, code, status) => Object.assign(new Error(message), { code, status });
const hash = v => createHash("sha256").update(JSON.stringify(v)).digest("hex");

async function sg(path, init = {}) {
  let r;
  try { r = await fetch(API + path, { ...init, headers: { authorization: "Bearer " + env("SOLDGRAPH_KEY"), accept: "application/json", ...(init.headers || {}) }, signal: AbortSignal.timeout(init.ms || 9000) }); }
  catch { throw fail("The price lookup didn't answer.", "upstream", 502); }
  const d = await r.json().catch(() => null);
  if (r.ok && d) return d;
  const code = (d && d.error && d.error.code) || "";
  if (code === "quota_exceeded") throw fail("The price compares on this plan are used up.", "quota", 429);
  if (r.status === 401 || r.status === 403) throw fail("Price compare isn't switched on in My Garage yet.", "not_configured", 503);
  if (code === "too_many_pending" || code === "rate_limited") throw fail("Too many lookups at once. Give it a few seconds.", "busy", 429);
  if (code === "batch_not_found") throw fail("That lookup is gone.", "gone", 404);
  throw fail("The price lookup failed (" + (code || r.status) + ").", "upstream", 502);
}

export default withCors(async req => {
  const user = await whoIs(req);
  if (!user) return json({ error: "Not allowed.", code: "forbidden" }, 403);
  if (req.method === "GET") return json({ ready: !!(env("SOLDGRAPH_KEY") && user.owner) });
  if (req.method !== "POST") return json({ error: "Not found.", code: "not_found" }, 404);
  if (!user.owner) return json({ error: "Price compare is switched on for the owner only for now.", code: "owner_only" }, 403);
  if (!env("SOLDGRAPH_KEY")) return json({ error: "Price compare isn't switched on in My Garage yet.", code: "not_configured" }, 503);

  const body = await req.json().catch(() => ({}));
  const q = String((body && body.q) || "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (q.length < 2 || /^\d{8,14}$/.test(q)) return json({ error: "Type what it is.", code: "bad_request" }, 400);
  const zip = /^\d{5}$/.test(env("EBAY_ZIP")) ? env("EBAY_ZIP") : "97201";
  const cache = getStore({ name: "my-garage-market", consistency: "strong" });
  const key = "q/" + hash([q.toLowerCase(), zip]).slice(0, 40);

  try {
    const hit = await cache.get(key, { type: "json" });
    if (hit && Date.now() - new Date(hit.at).getTime() < KEEP_HOURS * 3600000) return json({ ...hit, kept: true });

    let id = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(String(body.batch || "")) ? body.batch : "";
    if (!id) {
      // The same compare asked twice within ten minutes (a double tap, a retry) is one lookup, not two.
      const started = await sg("/batches", { method: "POST", body: JSON.stringify({ searches: searches(q, zip) }),
        headers: { "content-type": "application/json", "idempotency-key": "my-garage-" + hash([q.toLowerCase(), zip, Math.floor(Date.now() / 600000)]).slice(0, 32) } });
      id = started.batch_id;
    }
    const b = await sg("/batches/" + id + "?wait=" + WAIT + "&include=results", { ms: (WAIT + 3) * 1000 });
    if (b.status === "pending" || (b.counts && b.counts.pending > 0)) return json({ pending: true, batch: id });

    const sources = tidyAll(b, q);
    const usage = await sg("/usage", { ms: 4000 }).catch(() => null);
    const out = { q, sources, left: usage && typeof usage.remaining === "number" ? usage.remaining : null, per: sources.length, at: new Date().toISOString() };
    // A compare where a site didn't answer isn't kept, so asking again tries that site again.
    if (sources.every(s => s.ok)) await cache.setJSON(key, out);
    return json(out);
  } catch (e) {
    if (!e.code) console.error("market", e);
    return json({ error: e.code ? e.message : "The price lookup failed.", code: e.code || "error" }, e.status || 500);
  }
});
