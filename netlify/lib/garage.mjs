// Shared bits for Garage's own backend (the app at garage-kk.netlify.app).
// Who's asking: every request carries a key. Kris's key is GARAGE_KEY (the owner). Friends each get their own
// key from an invite link; only its hash is kept, in the "garage-users" store.
import { getStore } from "@netlify/blobs";
import { createHash, randomBytes } from "node:crypto";

export const env = k => (process.env[k] || "").trim();
export const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
export const users = () => getStore({ name: "garage-users", consistency: "strong" });
export const hashKey = k => createHash("sha256").update(String(k)).digest("hex");
export const newKey = () => randomBytes(24).toString("base64url");
export const newId = () => randomBytes(6).toString("hex");

export async function whoIs(req) {
  const key = req.headers.get("x-garage-key") || new URL(req.url).searchParams.get("key") || "";
  return userForKey(key);
}
export async function userForKey(key) {
  if (!key) return null;
  if (env("GARAGE_KEY") && key === env("GARAGE_KEY")) return { id: "owner", owner: true, name: "Kris" };
  if (key.length < 24) return null;
  const u = await users().get("key/" + hashKey(key), { type: "json" });
  return u && u.id ? { id: u.id, owner: false, name: u.name || "" } : null;
}
// Each person's stash is its own store. Kris's is the original one.
export const dbFor = user => getStore({ name: user.owner ? "garage-db" : "garage-u-" + user.id, consistency: "strong" });
export const month = () => new Date().toISOString().slice(0, 7);
