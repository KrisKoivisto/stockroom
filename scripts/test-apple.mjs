// Checks the Sign in with Apple token check with a pretend Apple (our own key pair). Run: node scripts/test-apple.mjs
import { generateKeyPairSync, createSign } from "node:crypto";
import assert from "node:assert/strict";
import { verifyAppleToken, sha256hex, APPLE_AUD, APPLE_ISS } from "../netlify/lib/apple.mjs";
import { withCors } from "../netlify/lib/my-garage.mjs";
import { appleSignIn, claimOpen } from "../netlify/lib/apple-signin.mjs";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "K1", use: "sig", alg: "RS256" };
const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
const sign = (claims, key = privateKey, kid = "K1") => {
  const h = b64({ alg: "RS256", kid }), p = b64(claims), s = createSign("RSA-SHA256").update(h + "." + p).sign(key).toString("base64url");
  return h + "." + p + "." + s;
};
const now = Math.floor(Date.now() / 1000);
const claims = (x = {}) => ({ iss: APPLE_ISS, aud: APPLE_AUD, exp: now + 600, sub: "001234.abc", nonce: sha256hex("raw-1"), email: "a@b.c", ...x });
const keys = [jwk];
const bad = async (t, n, code) => { try { await verifyAppleToken(t, n, { keys }); } catch (e) { assert.equal(e.code, code); return; } assert.fail("should have failed: " + code); };

const ok = await verifyAppleToken(sign(claims()), "raw-1", { keys });
assert.equal(ok.sub, "001234.abc");
await bad(sign(claims({ aud: "com.other.app" })), "raw-1", "bad_token");
await bad(sign(claims({ iss: "https://evil.example" })), "raw-1", "bad_token");
await bad(sign(claims({ exp: now - 5 })), "raw-1", "expired");
await bad(sign(claims()), "raw-2", "bad_token");            // wrong nonce
await bad(sign(claims()), "", "bad_token");                  // no nonce
await bad(sign(claims(), other.privateKey), "raw-1", "bad_token"); // not Apple's signature
await bad(sign(claims(), privateKey, "NOPE"), "raw-1", "bad_token"); // unknown key id
await bad("a.b", "raw-1", "bad_token");
await bad("", "raw-1", "bad_token");

// CORS wrapper: the app's preflight gets a 204, real answers get the headers, redirects survive
const h = withCors(async req => req.url.endsWith("/r") ? Response.redirect("https://example.com/", 302) : new Response("hi", { status: 201, headers: { "x-a": "1" } }));
const pre = await h(new Request("https://x.test/api/data", { method: "OPTIONS" }));
assert.equal(pre.status, 204); assert.match(pre.headers.get("access-control-allow-headers"), /x-my-garage-key/);
const r1 = await h(new Request("https://x.test/api/data"));
assert.equal(r1.status, 201); assert.equal(r1.headers.get("access-control-allow-origin"), "*"); assert.equal(r1.headers.get("x-a"), "1"); assert.equal(await r1.text(), "hi");
const r2 = await h(new Request("https://x.test/r"));
assert.equal(r2.status, 302); assert.equal(r2.headers.get("location"), "https://example.com/"); assert.equal(r2.headers.get("access-control-allow-origin"), "*");

// Sign-in flow with a pretend store: no stash -> 404; owner claim lets the first Apple ID in once; friends and wrong ids unaffected
const mem = new Map(), store = { get: async k => mem.get(k) ?? null, setJSON: async (k, v) => { mem.set(k, v); }, delete: async k => { mem.delete(k); } };
let n = 0; const fns = { newKey: () => "key" + (++n).toString().padStart(30, "0"), hashKey: k => "h:" + k };
const T = Date.parse("2026-12-10T00:00:00Z");
let r = await appleSignIn(store, null, "kris-apple", { ...fns, now: T });
assert.equal(r.status, 404); assert.equal(r.body.code, "no_account");                    // nothing open: invite-only
mem.set("claim/owner", { until: "2026-12-10T01:00:00Z" });
r = await appleSignIn(store, null, "stranger", { ...fns, now: T + 2 * 3600 * 1000 });
assert.equal(r.status, 404);                                                              // claim expired
r = await appleSignIn(store, null, "kris-apple", { ...fns, now: T });
assert.equal(r.status, 200); assert.equal(r.body.owner, true); assert.ok(r.body.key);
assert.equal(mem.has("claim/owner"), false);                                              // one use: closed now
assert.deepEqual({ id: mem.get("apple/kris-apple").id, owner: mem.get("apple/kris-apple").owner }, { id: "owner", owner: true });
assert.equal(mem.get("key/" + "h:" + r.body.key).owner, true);                            // the key it made is an owner key
r = await appleSignIn(store, null, "stranger", { ...fns, now: T });
assert.equal(r.status, 404);                                                              // claim is gone: a second Apple ID can't use it
r = await appleSignIn(store, null, "kris-apple", { ...fns, now: T });
assert.equal(r.status, 200); assert.equal(r.body.owner, true);                            // Kris on another phone: found by his Apple ID, no claim needed
r = await appleSignIn(store, { id: "abc123", name: "Sam", owner: false }, "kris-apple", { ...fns, now: T });
assert.equal(r.status, 409);                                                              // a friend can't take Kris's Apple ID
assert.equal(claimOpen(null), false); assert.equal(claimOpen({ until: "2000-01-01T00:00:00Z" }), false);
// Public sign-up (App Store): an unknown Apple ID gets its own new stash, the same one next time, and never the owner's
const signUp = { ...fns, now: T, signUp: true, newId: () => "aaaaaaaaaaaa" };
r = await appleSignIn(store, null, "new-person", signUp);
assert.equal(r.status, 200); assert.equal(r.body.owner, false); assert.equal(r.created, "aaaaaaaaaaaa");
assert.equal(mem.get("user/aaaaaaaaaaaa").public, true);
r = await appleSignIn(store, null, "new-person", signUp);
assert.equal(r.status, 200); assert.equal(r.created, undefined);
r = await appleSignIn(store, null, "kris-apple", signUp);
assert.equal(r.body.owner, true);
console.log("apple + cors + sign-in flow: all good");
