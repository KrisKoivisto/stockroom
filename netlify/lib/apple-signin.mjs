// What happens after Apple's token checks out (netlify/functions/apple.mjs). Kept apart so it can be tested with a pretend store.
// u: the users store (get / setJSON / delete). me: who the request's key belongs to, or null. sub: the Apple ID.
export const claimOpen = (c, now = Date.now()) => !!(c && c.until && Date.parse(c.until) > now);

export async function appleSignIn(u, me, sub, { newKey, hashKey, newId, signUp = false, now = Date.now() }) {
  const link = await u.get("apple/" + sub, { type: "json" });
  const at = new Date(now).toISOString();
  if (me) {
    if (link && link.id !== me.id) return { status: 409, body: { error: "That Apple ID is already tied to another My Garage stash.", code: "taken" } };
    await u.setJSON("apple/" + sub, { id: me.id, name: me.name, owner: !!me.owner, at });
    return { status: 200, body: { linked: true, name: me.name, owner: !!me.owner } };
  }
  let who = link, created = false;
  if (!who) {
    // No stash tied to this Apple ID. Only an open owner claim lets it in, and only once.
    const claim = await u.get("claim/owner", { type: "json" });
    if (claimOpen(claim, now)) {
      await u.delete("claim/owner");
      who = { id: "owner", name: "Kris", owner: true };
    } else if (signUp) {
      // Public sign-up (App Store, Dec 22, 2026): a new Apple ID gets its own empty stash, marked public so its Claude use is capped.
      who = { id: newId(), name: "App Store user", owner: false };
      await u.setJSON("user/" + who.id, { id: who.id, name: who.name, public: true, at });
      created = true;
    } else return { status: 404, body: { error: "No My Garage stash is tied to that Apple ID yet.", code: "no_account" } };
    await u.setJSON("apple/" + sub, { ...who, at });
  }
  const key = newKey();
  await u.setJSON("key/" + hashKey(key), { id: who.id, name: who.name, owner: !!who.owner, apple: sub });
  return { status: 200, body: { key, name: who.name, owner: !!who.owner }, ...(created ? { created: who.id } : {}) };
}
