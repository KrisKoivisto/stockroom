// Checks a "Sign in with Apple" token. No packages: Node's own crypto does the signature check.
// The iPhone app asks Apple for a token (the ID card), sends it here, and this proves Apple really signed it.
import { createPublicKey, createVerify, createHash } from "node:crypto";

export const APPLE_ISS = "https://appleid.apple.com";
export const APPLE_AUD = "com.kriskoivisto.garage"; // the app's bundle id: Apple puts it in every token it makes for the app
const KEYS_URL = "https://appleid.apple.com/auth/keys";

let cache = { at: 0, keys: null };
async function appleKeys(force) {
  if (!force && cache.keys && Date.now() - cache.at < 3600 * 1000) return cache.keys;
  const r = await fetch(KEYS_URL);
  if (!r.ok) throw new Error("Couldn't reach Apple to check the sign-in.");
  const { keys } = await r.json();
  cache = { at: Date.now(), keys: Array.isArray(keys) ? keys : [] };
  return cache.keys;
}

const fail = (code, message) => Object.assign(new Error(message), { code });
const part = s => JSON.parse(Buffer.from(s, "base64url").toString("utf8"));
export const sha256hex = s => createHash("sha256").update(String(s)).digest("hex");

// token: the identityToken the app got from Apple. rawNonce: the random string the app made for this one sign-in
// (the app gave Apple its sha256 and Apple wrote that into the token, so an old token can't be replayed).
// opts.keys: tests pass their own key list instead of Apple's.
export async function verifyAppleToken(token, rawNonce, opts = {}) {
  const bits = String(token || "").split(".");
  if (bits.length !== 3) throw fail("bad_token", "That isn't an Apple sign-in.");
  let header, claims;
  try { header = part(bits[0]); claims = part(bits[1]); } catch { throw fail("bad_token", "That isn't an Apple sign-in."); }
  if (header.alg !== "RS256") throw fail("bad_token", "That isn't an Apple sign-in.");
  let jwk = (opts.keys || await appleKeys(false)).find(k => k.kid === header.kid);
  if (!jwk && !opts.keys) jwk = (await appleKeys(true)).find(k => k.kid === header.kid); // Apple rotates keys: look once more
  if (!jwk) throw fail("bad_token", "Apple's signature didn't check out.");
  let good = false;
  try {
    good = createVerify("RSA-SHA256").update(bits[0] + "." + bits[1]).verify(createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(bits[2], "base64url"));
  } catch { good = false; }
  if (!good) throw fail("bad_token", "Apple's signature didn't check out.");
  const now = opts.now || Date.now();
  if (claims.iss !== APPLE_ISS) throw fail("bad_token", "That sign-in didn't come from Apple.");
  if (claims.aud !== APPLE_AUD) throw fail("bad_token", "That sign-in is for a different app.");
  if (!claims.exp || claims.exp * 1000 < now) throw fail("expired", "That sign-in expired. Try again.");
  if (!rawNonce || claims.nonce !== sha256hex(rawNonce)) throw fail("bad_token", "That sign-in doesn't match this try. Try again.");
  if (!claims.sub || typeof claims.sub !== "string") throw fail("bad_token", "That isn't an Apple sign-in.");
  return { sub: claims.sub, email: claims.email || "" };
}
