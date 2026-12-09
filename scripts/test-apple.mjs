// Checks the Sign in with Apple token check with a pretend Apple (our own key pair). Run: node scripts/test-apple.mjs
import { generateKeyPairSync, createSign } from "node:crypto";
import assert from "node:assert/strict";
import { verifyAppleToken, sha256hex, APPLE_AUD, APPLE_ISS } from "../netlify/lib/apple.mjs";
import { withCors } from "../netlify/lib/my-garage.mjs";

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
console.log("apple + cors: all good");
