// Sign in with Apple for the My Garage iPhone app.
// POST /api/apple { identityToken, nonce }
//   with a key (already signed in)  -> ties this Apple ID to that stash        -> { linked: true }
//   without a key                   -> signs in the stash this Apple ID is tied to
//                                      -> { key, name, owner } (a fresh key for this phone; nothing else changes)
// Public sign-up (Dec 22, 2026, for the App Store): an Apple ID that no stash is tied to gets a new empty one.
// Those accounts are marked public, and their Claude use is capped (netlify/functions/ai.mjs).
// The owner can also open a short, one-time claim (POST /api/apple/claim with the owner key).
// While it is open, the first Apple ID to sign in is tied to the owner stash and the claim closes. That is how Kris
// gets into his own stash on a new phone with nothing to paste.
//   POST   /api/apple/claim { hours }  -> owner only: open the claim (1 to 168 hours, default 72)
//   GET    /api/apple/claim            -> owner only: { open, until }
//   DELETE /api/apple/claim            -> owner only: close it
import { json, whoIs, users, hashKey, newKey, newId, dbFor, withCors } from "../lib/my-garage.mjs";
import { verifyAppleToken } from "../lib/apple.mjs";
import { appleSignIn, claimOpen } from "../lib/apple-signin.mjs";

export const config = { path: ["/api/apple", "/api/apple/claim"] };

export default withCors(async req => {
  const url = new URL(req.url), u = users();
  if (url.pathname === "/api/apple/claim") {
    const me = await whoIs(req);
    if (!me || !me.owner) return json({ error: "Not allowed." }, 403);
    if (req.method === "GET") { const c = await u.get("claim/owner", { type: "json" }); return json({ open: claimOpen(c), until: c ? c.until : null }); }
    if (req.method === "DELETE") { await u.delete("claim/owner"); return json({ open: false }); }
    if (req.method === "POST") {
      const body = await req.json().catch(() => ({}));
      const hours = Math.min(168, Math.max(1, Number(body.hours) || 72));
      const until = new Date(Date.now() + hours * 3600 * 1000).toISOString();
      await u.setJSON("claim/owner", { until, at: new Date().toISOString() });
      return json({ open: true, until });
    }
    return json({ error: "Method not allowed." }, 405);
  }
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const body = await req.json().catch(() => ({}));
  let apple;
  try { apple = await verifyAppleToken(body.identityToken, body.nonce); }
  catch (e) { return json({ error: e.message, code: e.code || "bad_token" }, e.code === "expired" ? 401 : e.code ? 400 : 502); }
  const r = await appleSignIn(u, await whoIs(req), apple.sub, { newKey, hashKey, newId, signUp: true });
  if (r.created) { const at = new Date().toISOString(); await dbFor({ id: r.created }).setJSON("config/app", { data: { sites: { ebay: true, fb: true }, updatedAt: at }, v: 1, at }); }
  return json(r.body, r.status);
});
