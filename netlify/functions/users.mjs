// Who's who in My Garage.
// GET    /api/me            -> { id, name, owner, apple }              (anyone with a valid key; apple = an Apple ID is tied to it)
// DELETE /api/me            -> a friend deletes their own account and everything in it
// GET    /api/users         -> Kris only: the friends list
// POST   /api/users {name}  -> Kris only: invite a friend, returns their link (shown once; only a hash of the key is kept)
// POST   /api/users {id, relink: true} -> Kris only: a fresh link for a friend (the old one stops working)
// DELETE /api/users?id=     -> Kris only: remove a friend and delete their stuff
import { getStore } from "@netlify/blobs";
import { json, whoIs, users, hashKey, newKey, newId, dbFor, month } from "../lib/my-garage.mjs";
import { withCors } from "../lib/my-garage.mjs";

export const config = { path: ["/api/me", "/api/users"] };
const MAX_FRIENDS = 25;

// everything My Garage holds for one friend: their login, stash, photos, eBay connection and counters
async function purge(id) {
  const u = users(), rec = await u.get("user/" + id, { type: "json" });
  if (rec && rec.keyHash) await u.delete("key/" + rec.keyHash);
  await u.delete("user/" + id);
  for (const pre of ["ai/" + id + "/", "up/" + id + "/"]) for (const b of (await u.list({ prefix: pre })).blobs) await u.delete(b.key);
  const db = dbFor({ id });
  for (const b of (await db.list()).blobs) await db.delete(b.key);
  const eb = getStore("ebay");
  await eb.delete("tokens:" + id); await eb.delete("setup:" + id);
  // Apple ID links and the keys Sign in with Apple made for their phones go too
  for (const pre of ["apple/", "key/"]) for (const b of (await u.list({ prefix: pre })).blobs) {
    const r = await u.get(b.key, { type: "json" });
    if (r && r.id === id) await u.delete(b.key);
  }
  const files = getStore({ name: "my-garage-assets", consistency: "strong" });
  for (const b of (await files.list()).blobs) {
    const m = await files.getMetadata(b.key);
    if (m && m.metadata && m.metadata.owner === id) await files.delete(b.key);
  }
}

export default withCors(async req => {
  const user = await whoIs(req);
  if (!user) return json({ error: "Not allowed." }, 403);
  const url = new URL(req.url), u = users();
  try {
    if (url.pathname === "/api/me") {
      if (req.method === "GET") {
        let apple = false; // is an Apple ID tied to this stash?
        for (const b of (await u.list({ prefix: "apple/" })).blobs) { const r = await u.get(b.key, { type: "json" }); if (r && r.id === user.id) { apple = true; break; } }
        return json({ id: user.id, name: user.name, owner: user.owner, apple });
      }
      if (req.method === "DELETE") {
        if (user.owner) return json({ error: "The owner's stash can't be deleted from here." }, 400);
        await purge(user.id);
        return json({ ok: true });
      }
      return json({ error: "Method not allowed." }, 405);
    }
    if (!user.owner) return json({ error: "Not allowed." }, 403);
    if (req.method === "GET") {
      const eb = getStore("ebay"), out = [];
      for (const b of (await u.list({ prefix: "user/" })).blobs) {
        const r = await u.get(b.key, { type: "json" }); if (!r) continue;
        const items = (await dbFor({ id: r.id }).list({ prefix: "items/" })).blobs.length;
        const ai = ((await u.get("ai/" + r.id + "/" + month(), { type: "json" })) || {}).n || 0;
        const t = await eb.get("tokens:" + r.id, { type: "json" });
        out.push({ id: r.id, name: r.name, at: r.at, items, ai, ebay: !!(t && t.refresh) });
      }
      out.sort((a, b) => String(a.at).localeCompare(String(b.at)));
      return json({ users: out });
    }
    if (req.method === "POST") {
      const body = await req.json().catch(() => ({}));
      const at = new Date().toISOString(), key = newKey(), origin = url.origin;
      if (body.relink) {
        const r = await u.get("user/" + String(body.id || ""), { type: "json" });
        if (!r) return json({ error: "No such friend." }, 404);
        await u.delete("key/" + r.keyHash);
        await u.setJSON("user/" + r.id, { ...r, keyHash: hashKey(key) });
        await u.setJSON("key/" + hashKey(key), { id: r.id, name: r.name });
        return json({ id: r.id, name: r.name, link: origin + "/?k=" + key });
      }
      let friends = 0; // App Store sign-ups don't count against the invite limit
      for (const b of (await u.list({ prefix: "user/" })).blobs) { const r = await u.get(b.key, { type: "json" }); if (r && !r.public) friends++; }
      if (friends >= MAX_FRIENDS) return json({ error: "That's the limit for now: " + MAX_FRIENDS + " friends." }, 400);
      const id = newId(), name = String(body.name || "").trim().slice(0, 40) || "Friend";
      await u.setJSON("user/" + id, { id, name, keyHash: hashKey(key), at });
      await u.setJSON("key/" + hashKey(key), { id, name });
      await dbFor({ id }).setJSON("config/app", { data: { sites: { ebay: true, fb: true }, updatedAt: at }, v: 1, at });
      return json({ id, name, link: origin + "/?k=" + key });
    }
    if (req.method === "DELETE") {
      const id = url.searchParams.get("id") || "";
      if (!/^[a-f0-9]{12}$/.test(id)) return json({ error: "Bad id." }, 400);
      await purge(id);
      return json({ ok: true });
    }
    return json({ error: "Method not allowed." }, 405);
  } catch (e) {
    return json({ error: e.message }, 500);
  }
});
