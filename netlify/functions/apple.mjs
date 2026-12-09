// Sign in with Apple for the My Garage iPhone app.
// POST /api/apple { identityToken, nonce }
//   with a key (already signed in)  -> ties this Apple ID to that stash        -> { linked: true }
//   without a key                   -> signs in the stash this Apple ID is tied to
//                                      -> { key, name, owner } (a fresh key for this phone; nothing else changes)
//                                      -> 404 { code: "no_account" } when no stash is tied to it yet
// Invite-only for now: an Apple ID that no stash is tied to can't make a new one here.
import { json, whoIs, users, hashKey, newKey, withCors } from "../lib/my-garage.mjs";
import { verifyAppleToken } from "../lib/apple.mjs";

export const config = { path: "/api/apple" };

export default withCors(async req => {
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const body = await req.json().catch(() => ({}));
  let apple;
  try { apple = await verifyAppleToken(body.identityToken, body.nonce); }
  catch (e) { return json({ error: e.message, code: e.code || "bad_token" }, e.code === "expired" ? 401 : e.code ? 400 : 502); }
  const u = users(), link = await u.get("apple/" + apple.sub, { type: "json" });
  const me = await whoIs(req);
  if (me) {
    if (link && link.id !== me.id) return json({ error: "That Apple ID is already tied to another My Garage stash.", code: "taken" }, 409);
    await u.setJSON("apple/" + apple.sub, { id: me.id, name: me.name, owner: !!me.owner, at: new Date().toISOString() });
    return json({ linked: true, name: me.name, owner: !!me.owner });
  }
  if (!link) return json({ error: "No My Garage stash is tied to that Apple ID yet.", code: "no_account" }, 404);
  const key = newKey();
  await u.setJSON("key/" + hashKey(key), { id: link.id, name: link.name, owner: !!link.owner, apple: apple.sub });
  return json({ key, name: link.name, owner: !!link.owner });
});
