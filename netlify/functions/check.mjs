// My Garage's CHECK tab: Sole Index's price check, living inside My Garage.
// The screens are served from /check/ on this site. Its price engine (the shoe database, the paid price feed,
// the hourly refresh) still runs on Sole Index's own site for now, so these routes carry each request across:
// same addresses Sole Index's screens already use, but behind My Garage's login.
//   GET  /api/tracked · /api/search · /api/lookup · /api/mine · /api/export · /api/photo
//   POST /api/tracked · /api/search · /api/mine · /api/photo · /api/log
// When the engine itself moves into My Garage, the real functions take over these addresses and this file goes away.
// Env: SI_ORIGIN (where the engine lives; defaults to Sole Index's site), SI_KEY (sent along once the engine is locked)
import { whoIs, env } from "../lib/my-garage.mjs";
import { withCors } from "../lib/my-garage.mjs";

// Netlify reads this list without running the file, so it has to be written out in full.
export const config = { path: ["/api/tracked", "/api/search", "/api/lookup", "/api/mine", "/api/export", "/api/photo", "/api/log"] };
const ROUTES = config.path.map(p => p.slice(5));

const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export default withCors(async req => {
  const url = new URL(req.url);
  const route = url.pathname.replace(/^\/api\//, "");
  if (!ROUTES.includes(route)) return json({ error: "Not found." }, 404);
  // A shoe photo is fetched by the page as a plain image, which can't carry the key. Everything else needs it.
  const openImage = route === "photo" && req.method === "GET";
  if (!openImage) {
    const user = await whoIs(req);
    if (!user) return json({ error: "Not allowed.", code: "forbidden" }, 403);
    // The shoe list on the other side is Kris's own. Friends get their own once it moves into each person's stash.
    if (!user.owner) return json({ error: "Price check is switched on for the owner only for now.", code: "owner_only" }, 403);
  }
  if (!["GET", "POST"].includes(req.method)) return json({ error: "Method not allowed." }, 405);

  const origin = (env("SI_ORIGIN") || "https://sole-index-app.netlify.app").replace(/\/+$/, "");
  const headers = { accept: req.headers.get("accept") || "*/*" };
  if (req.method === "POST") headers["content-type"] = req.headers.get("content-type") || "application/json";
  if (env("SI_KEY")) headers["x-si-key"] = env("SI_KEY");
  let r;
  try {
    r = await fetch(origin + url.pathname + url.search, { method: req.method, headers, body: req.method === "POST" ? await req.arrayBuffer() : undefined, signal: AbortSignal.timeout(50000) });
  } catch (e) {
    return json({ error: "The price engine didn't answer. Try again.", code: "upstream" }, 502);
  }
  const out = new Headers();
  for (const h of ["content-type", "cache-control"]) { const v = r.headers.get(h); if (v) out.set(h, v); }
  if (!out.has("cache-control")) out.set("cache-control", "no-store");
  return new Response(r.body, { status: r.status, headers: out });
});
