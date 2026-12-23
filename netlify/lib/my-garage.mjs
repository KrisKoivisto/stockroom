// Shared bits for My Garage's own backend (the app at garage-kk.netlify.app).
// Who's asking: every request carries a key. Kris's key is GARAGE_KEY (the owner). Friends each get their own
// key from an invite link; only its hash is kept, in the "my-garage-users" store.
import { getStore } from "@netlify/blobs";
import { createHash, randomBytes } from "node:crypto";

export const env = k => (process.env[k] || "").trim();
// The owner key keeps its old name. Netlify never hands a secret back once it's saved, so it can't be copied over
// to a new name without Kris pasting it again, and the eBay account-deletion check is built from it.
export const ownerKey = () => env("GARAGE_KEY");
export const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
export const users = () => getStore({ name: "my-garage-users", consistency: "strong" });
export const hashKey = k => createHash("sha256").update(String(k)).digest("hex");
export const newKey = () => randomBytes(24).toString("base64url");
export const newId = () => randomBytes(6).toString("hex");

export async function whoIs(req) {
  // x-garage-key was the header before the My Garage rename (Dec 7, 2026). Still read, so a page that was open
  // during the switch keeps working. Safe to drop after Dec 14, 2026.
  const key = req.headers.get("x-my-garage-key") || req.headers.get("x-garage-key") || new URL(req.url).searchParams.get("key") || "";
  return userForKey(key);
}
export async function userForKey(key) {
  if (!key) return null;
  if (ownerKey() && key === ownerKey()) return { id: "owner", owner: true, name: "Kris" };
  if (key.length < 24) return null;
  const u = await users().get("key/" + hashKey(key), { type: "json" });
  // A key made by Sign in with Apple (netlify/functions/apple.mjs) can belong to the owner too.
  return u && u.id ? { id: u.id, owner: !!u.owner, name: u.name || "" } : null;
}
// Each person's stash is its own store. Kris's is the original one.
export const dbFor = user => getStore({ name: user.owner ? "my-garage-db" : "my-garage-u-" + user.id, consistency: "strong" });
export const month = () => new Date().toISOString().slice(0, 7);

// The iPhone app opens from its own address (capacitor://localhost), so every /api and /_blob answer has to say
// "any page may read this". Safe: nothing here uses cookies, a request still needs a key to get anywhere.
export const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "x-my-garage-key, x-garage-key, content-type",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-max-age": "86400",
};
export const withCors = handler => async (req, context) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const res = await handler(req, context);
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
};
