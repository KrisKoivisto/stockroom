// My Garage's eBay connector. Each My Garage user connects their own eBay account; tokens are kept per user.
// Env: EBAY_CLIENT_ID, EBAY_CLIENT_SECRET, EBAY_RUNAME, GARAGE_KEY, EBAY_ZIP (Kris's ship-from), EBAY_SHIP (flat USD, 0 = free)
import { getStore } from "@netlify/blobs";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { whoIs } from "../lib/my-garage.mjs";
import { withCors } from "../lib/my-garage.mjs";

export const config = { path: "/api/ebay/:action" };

const API = "https://api.ebay.com";
const MEDIA = "https://apim.ebay.com/commerce/media/v1_beta";
const MKT = "EBAY_US";
const SCOPES = [
  "https://api.ebay.com/oauth/api_scope",
  "https://api.ebay.com/oauth/api_scope/sell.inventory",
  "https://api.ebay.com/oauth/api_scope/sell.account",
  "https://api.ebay.com/oauth/api_scope/sell.fulfillment",
].join(" ");
const COND = { 1000: "NEW", 1500: "NEW_OTHER", 1750: "NEW_WITH_DEFECTS", 2000: "CERTIFIED_REFURBISHED", 2010: "EXCELLENT_REFURBISHED",
  2020: "VERY_GOOD_REFURBISHED", 2030: "GOOD_REFURBISHED", 2500: "SELLER_REFURBISHED", 2750: "LIKE_NEW", 2990: "PRE_OWNED_EXCELLENT",
  3000: "USED_EXCELLENT", 3010: "PRE_OWNED_FAIR", 4000: "USED_VERY_GOOD", 5000: "USED_GOOD", 6000: "USED_ACCEPTABLE", 7000: "FOR_PARTS_OR_NOT_WORKING" };

const env = k => (process.env[k] || "").trim();
const store = () => getStore("ebay");
// Who this request is for. Kris's records keep their original names ("tokens", "setup"); a friend's are "tokens:<id>".
const who = new AsyncLocalStorage();
const tk = name => { const u = who.getStore(); return !u || u.owner ? name : name + ":" + u.id; };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const page = (title, body, status = 200) => new Response(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{margin:0;background:#1E1D1D;color:#F3F1EC;font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;padding:24px}main{max-width:460px;display:flex;flex-direction:column;gap:16px}h1{margin:0;font-size:1.6rem;text-transform:uppercase;letter-spacing:.01em}a{display:inline-flex;justify-content:center;padding:14px 18px;background:#CEFF00;color:#141313;font-weight:800;text-decoration:none}.m{color:#AEACAE}</style><main>${body}</main>`, { status, headers: { "content-type": "text/html; charset=utf-8" } });
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const basic = () => "Basic " + Buffer.from(env("EBAY_CLIENT_ID") + ":" + env("EBAY_CLIENT_SECRET")).toString("base64");

async function tokenReq(params) {
  const r = await fetch(API + "/identity/v1/oauth2/token", { method: "POST", headers: { authorization: basic(), "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(params) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("eBay sign-in failed: " + (d.error_description || d.error || r.status));
  return d;
}
async function userToken() {
  const s = store(); const t = await s.get(tk("tokens"), { type: "json" });
  if (!t || !t.refresh) throw Object.assign(new Error("eBay isn't connected yet."), { code: 401 });
  if (t.access && t.exp > Date.now() + 60000) return t.access;
  const d = await tokenReq({ grant_type: "refresh_token", refresh_token: t.refresh, scope: SCOPES });
  const next = { ...t, access: d.access_token, exp: Date.now() + d.expires_in * 1000 };
  await s.setJSON(tk("tokens"), next);
  return next.access;
}
async function appToken() {
  const s = store(); const t = await s.get("app", { type: "json" });
  if (t && t.exp > Date.now() + 60000) return t.access;
  const d = await tokenReq({ grant_type: "client_credentials", scope: "https://api.ebay.com/oauth/api_scope" });
  await s.setJSON("app", { access: d.access_token, exp: Date.now() + d.expires_in * 1000 });
  return d.access_token;
}
async function call(method, url, body, { token, ok404 = false, lang = true } = {}) {
  const headers = { authorization: "Bearer " + (token || await userToken()), accept: "application/json" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (lang) { headers["content-language"] = "en-US"; headers["accept-language"] = "en-US"; }
  const r = await fetch(url.startsWith("http") ? url : API + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let d = null; try { d = text ? JSON.parse(text) : null; } catch { d = { raw: text }; }
  if (!r.ok && !(ok404 && r.status === 404)) {
    const e = new Error(((d && d.errors && d.errors[0]) ? d.errors.map(x => x.longMessage || x.message).join(" ") : "eBay error " + r.status));
    e.status = r.status; e.ebay = d; throw e;
  }
  return { status: r.status, data: d, headers: r.headers };
}

/* first connect: business policies, a ship-from location, and default shipping/payment/returns */
async function ensureSetup() {
  const s = store();
  try { await call("POST", "/sell/account/v1/program/opt_in", { programType: "SELLING_POLICY_MANAGEMENT" }); } catch (e) { /* already opted in */ }
  const me = who.getStore(), saved = (await s.get(tk("tokens"), { type: "json" })) || {};
  const zip = /^\d{5}$/.test(String(saved.zip || "")) ? saved.zip : me && !me.owner ? "" : env("EBAY_ZIP") || "97201";
  if (!zip) throw Object.assign(new Error("Add your ship-from ZIP in My Garage, then connect eBay again."), { code: 400 });
  // The ship-from address on eBay. "garage-home" is the key from before the My Garage rename: an account that
  // already has it keeps using it, so nobody ends up with two.
  let loc = "my-garage-home";
  const have = await call("GET", "/sell/inventory/v1/location/" + loc, undefined, { ok404: true });
  if (have.status === 404 && (await call("GET", "/sell/inventory/v1/location/garage-home", undefined, { ok404: true })).status !== 404) loc = "garage-home";
  else if (have.status === 404) await call("POST", "/sell/inventory/v1/location/" + loc, {
    location: { address: { postalCode: zip, country: "US" } }, locationTypes: ["WAREHOUSE"], merchantLocationStatus: "ENABLED", name: "Home" });
  const pick = async (kind, listKey) => {
    const r = await call("GET", `/sell/account/v1/${kind}?marketplace_id=${MKT}`);
    const list = (r.data && r.data[listKey]) || [];
    // "Garage shipping" (made before the rename) or "My Garage shipping": either one is ours.
    return (list.find(p => /garage/i.test(p.name)) || list[0] || {})[kind.replace("_policy", "PolicyId").replace(/_(\w)/g, (_, c) => c.toUpperCase())] || null;
  };
  let fulfillment = await pick("fulfillment_policy", "fulfillmentPolicies");
  let payment = await pick("payment_policy", "paymentPolicies");
  let ret = await pick("return_policy", "returnPolicies");
  const cats = [{ name: "ALL_EXCLUDING_MOTORS_VEHICLES" }];
  if (!fulfillment) {
    const cost = Number(env("EBAY_SHIP") || "0");
    const r = await call("POST", "/sell/account/v1/fulfillment_policy", { name: "My Garage shipping", marketplaceId: MKT, categoryTypes: cats, handlingTime: { value: 2, unit: "DAY" },
      shippingOptions: [{ optionType: "DOMESTIC", costType: "FLAT_RATE", shippingServices: [{ sortOrder: 1, shippingCarrierCode: "USPS", shippingServiceCode: "USPSPriority",
        freeShipping: cost === 0, shippingCost: { value: cost.toFixed(2), currency: "USD" } }] }] });
    fulfillment = r.data.fulfillmentPolicyId;
  }
  if (!payment) payment = (await call("POST", "/sell/account/v1/payment_policy", { name: "My Garage payment", marketplaceId: MKT, categoryTypes: cats, immediatePay: true })).data.paymentPolicyId;
  if (!ret) ret = (await call("POST", "/sell/account/v1/return_policy", { name: "My Garage returns", marketplaceId: MKT, categoryTypes: cats, returnsAccepted: true,
    returnPeriod: { value: 30, unit: "DAY" }, returnShippingCostPayer: "BUYER", refundMethod: "MONEY_BACK" })).data.returnPolicyId;
  const setup = { location: loc, fulfillment, payment, ret, at: new Date().toISOString() };
  await s.setJSON(tk("setup"), setup);
  return setup;
}

async function uploadImage(req) {
  const type = req.headers.get("content-type") || "image/jpeg";
  const buf = await req.arrayBuffer();
  if (!buf.byteLength || buf.byteLength > 12e6) throw Object.assign(new Error("Photo is empty or over 12 MB."), { code: 400 });
  const fd = new FormData(); fd.append("image", new Blob([buf], { type }), "photo." + (type.split("/")[1] || "jpg"));
  const token = await userToken();
  const r = await fetch(MEDIA + "/image/create_image_from_file", { method: "POST", headers: { authorization: "Bearer " + token }, body: fd });
  const text = await r.text(); let d = null; try { d = JSON.parse(text); } catch { d = null; }
  if (!r.ok) throw new Error("Photo upload failed: " + ((d && d.errors && d.errors[0] && (d.errors[0].longMessage || d.errors[0].message)) || r.status));
  if (d && d.imageUrl) return d.imageUrl;
  const loc = r.headers.get("location");
  if (!loc) throw new Error("eBay didn't return the photo link.");
  const g = await fetch(loc.startsWith("http") ? loc : MEDIA + loc, { headers: { authorization: "Bearer " + token } });
  const gd = await g.json().catch(() => ({}));
  if (!gd.imageUrl) throw new Error("eBay didn't return the photo link.");
  return gd.imageUrl;
}

async function publish(b) {
  const setup = (await store().get(tk("setup"), { type: "json" })) || await ensureSetup();
  const sku = String(b.sku || ("GR-" + Date.now())).replace(/[^A-Za-z0-9-_]/g, "").slice(0, 50);
  const price = Number(b.price);
  if (!b.title || !(price > 0) || !b.categoryId || !(b.imageUrls || []).length) throw Object.assign(new Error("Need a title, price, category and at least one photo."), { code: 400 });
  const condition = COND[b.conditionId] || b.condition || "USED_EXCELLENT";
  const aspects = {};
  for (const [k, v] of Object.entries(b.aspects || {})) { const vals = (Array.isArray(v) ? v : [v]).map(x => String(x).trim()).filter(Boolean); if (vals.length) aspects[k] = vals.slice(0, 30); }
  await call("PUT", "/sell/inventory/v1/inventory_item/" + encodeURIComponent(sku), {
    availability: { shipToLocationAvailability: { quantity: 1 } }, condition,
    conditionDescription: b.conditionNote ? String(b.conditionNote).slice(0, 1000) : undefined,
    product: { title: String(b.title).slice(0, 80), description: String(b.description || b.title).slice(0, 4000), aspects, imageUrls: b.imageUrls.slice(0, 24) } });
  const offerBody = { sku, marketplaceId: MKT, format: "FIXED_PRICE", availableQuantity: 1, categoryId: String(b.categoryId),
    listingDescription: String(b.description || b.title).replace(/\n/g, "<br>").slice(0, 500000),
    listingPolicies: { fulfillmentPolicyId: setup.fulfillment, paymentPolicyId: setup.payment, returnPolicyId: setup.ret },
    pricingSummary: { price: { value: price.toFixed(2), currency: "USD" } }, merchantLocationKey: setup.location };
  let offerId;
  const existing = await call("GET", "/sell/inventory/v1/offer?sku=" + encodeURIComponent(sku), undefined, { ok404: true });
  const prev = existing.data && existing.data.offers && existing.data.offers[0];
  if (prev) { offerId = prev.offerId; await call("PUT", "/sell/inventory/v1/offer/" + offerId, offerBody); }
  else offerId = (await call("POST", "/sell/inventory/v1/offer", offerBody)).data.offerId;
  const pub = await call("POST", "/sell/inventory/v1/offer/" + offerId + "/publish", {});
  const listingId = pub.data && pub.data.listingId;
  return { sku, offerId, listingId, url: listingId ? "https://www.ebay.com/itm/" + listingId : "" };
}

/* eBay's "marketplace account deletion" notices. eBay requires this of any app that keeps its users' data:
   it checks the address with a challenge, then posts here when someone closes their eBay account.
   Kept ready for when My Garage opens to the public. */
const verifyToken = () => createHmac("sha256", env("GARAGE_KEY")).update("ebay-account-deletion").digest("hex");
async function deletion(req, url) {
  if (req.method === "GET") {
    const c = url.searchParams.get("challenge_code");
    if (!c) return json({ error: "Missing challenge_code." }, 400);
    return json({ challengeResponse: createHash("sha256").update(c).update(verifyToken()).update(url.origin + url.pathname).digest("hex") });
  }
  if (req.method === "POST") {
    await req.text().catch(() => "");
    // My Garage keeps no eBay usernames or account ids, so there is nothing of that person's to find and erase here.
    // Their login token stops working the moment eBay closes the account.
    return json({ ok: true });
  }
  return json({ error: "Method not allowed." }, 405);
}

export default withCors(async (req, context) => {
  const action = context.params.action;
  const url = new URL(req.url);
  try {
    if (action === "deletion") return await deletion(req, url);
    if (action === "callback") {
      const nonce = url.searchParams.get("state") || "";
      const rec = /^[a-f0-9]{32}$/.test(nonce) ? await store().get("oauth/" + nonce, { type: "json" }) : null;
      if (!rec || Date.now() - rec.at > 20 * 60 * 1000) return page("My Garage", "<h1>Link expired</h1><p class=m>Start again from Connect eBay in My Garage.</p>", 403);
      await store().delete("oauth/" + nonce);
      const code = url.searchParams.get("code");
      if (!code) return page("My Garage", "<h1>Not connected</h1><p class=m>eBay didn't send a sign-in code. Try Connect eBay again.</p>", 400);
      const u0 = { id: rec.uid, owner: rec.uid === "owner" };
      return await who.run(u0, async () => {
        let d;
        try { d = await tokenReq({ grant_type: "authorization_code", code, redirect_uri: env("EBAY_RUNAME") }); }
        catch (e) { await logFail(u0, "callback", e); throw e; }
        await store().setJSON(tk("tokens"), { access: d.access_token, exp: Date.now() + d.expires_in * 1000, refresh: d.refresh_token, refreshExp: Date.now() + (d.refresh_token_expires_in || 0) * 1000,
          zip: rec.zip || "", at: new Date().toISOString() });
        let note = "";
        try { await ensureSetup(); } catch (e) { note = "<p class=m>Heads up: " + esc(e.message) + "</p>"; await logFail(u0, "setup", e); }
        return page("eBay connected", "<h1>eBay connected ✓</h1><p>My Garage can post to your eBay account now.</p>" + (rec.post
          ? "<p class=m>Your listing is waiting.</p><a href=\"/ebay.html\">Finish posting</a>"
          : "<p class=m>Go back to My Garage. If this opened on top of it, tap Done or close this tab.</p><a href=\"/\">Back to My Garage</a>") + note);
      });
    }
    const user = await whoIs(req);
    if (action === "connect") {
      if (!user) return page("My Garage", "<h1>Wrong link</h1><p class=m>Open Connect eBay from My Garage.</p>", 403);
      const zip = (url.searchParams.get("zip") || "").trim();
      if (!user.owner && !/^\d{5}$/.test(zip)) return page("My Garage", "<h1>ZIP needed</h1><p class=m>Go back to My Garage, type the ZIP you ship from, then tap Connect eBay.</p>", 400);
      const nonce = randomBytes(16).toString("hex");
      await store().setJSON("oauth/" + nonce, { uid: user.id, zip: /^\d{5}$/.test(zip) ? zip : "", post: url.searchParams.get("then") === "post", at: Date.now() });
      const u = new URL("https://auth.ebay.com/oauth2/authorize");
      u.search = new URLSearchParams({ client_id: env("EBAY_CLIENT_ID"), response_type: "code", redirect_uri: env("EBAY_RUNAME"), scope: SCOPES, state: nonce, prompt: "login" }).toString();
      return Response.redirect(u.toString(), 302);
    }
    if (!user) return json({ error: "Not allowed." }, 403);
    try { return await who.run(user, () => route(action, req, url, user)); }
    catch (e) { await logFail(user, action, e); throw e; }
  } catch (e) {
    return json({ error: e.message, details: e.ebay || null }, e.code || (e.status >= 400 && e.status < 500 ? 400 : 500));
  }
});

// When eBay says no, keep what it said (last 20 per person) so a "it didn't work" can be traced later.
// Only the step, the time and eBay's own error text and ids: no tokens, no listing contents.
async function logFail(user, action, e) {
  try {
    const k = "log:" + (user.owner ? "owner" : user.id), s = store();
    const prev = (await s.get(k, { type: "json" })) || [];
    const errs = ((e.ebay && e.ebay.errors) || []).slice(0, 5).map(x => ({ id: x.errorId, msg: String(x.longMessage || x.message || "").slice(0, 300) }));
    await s.setJSON(k, [...prev, { at: new Date().toISOString(), action, status: e.status || e.code || 500, msg: String(e.message || "").slice(0, 300), errs }].slice(-20));
  } catch { /* logging never gets in the way */ }
}

async function route(action, req, url, user) {
    if (action === "status") {
      const s = store(), t = await s.get(tk("tokens"), { type: "json" });
      if (t && t.ebay) { const { ebay, ...rest } = t; await s.setJSON(tk("tokens"), rest); } // drop eBay account details kept by older versions
      return json({ connected: !!(t && t.refresh), since: t && t.at, owner: !!user.owner, setup: await s.get(tk("setup"), { type: "json" }) });
    }
    if (action === "compliance") {
      if (!user.owner) return json({ error: "Not allowed." }, 403);
      return json({ endpoint: url.origin + "/api/ebay/deletion", token: verifyToken() });
    }
    if (action === "disconnect" && req.method === "POST") { await store().delete(tk("tokens")); await store().delete(tk("setup")); return json({ ok: true }); }
    if (action === "orders") {
      // The last 30 days of this person's eBay orders, trimmed to what the dashboard shows. Only the fields eBay documents
      // for the Fulfillment API are required; the rest are read if present.
      let t; try { t = await userToken(); } catch (e) { return json({ connected: false }); }
      const from = new Date(Date.now() - 30 * 864e5).toISOString().replace(/\.\d+Z$/, ".000Z");
      let r;
      try { r = await call("GET", "/sell/fulfillment/v1/order?limit=100&filter=" + encodeURIComponent("creationdate:[" + from + "..]"), undefined, { token: t }); }
      catch (e) { return json({ connected: true, error: e.status === 403 || e.status === 401 ? "reconnect" : "ebay", message: String(e.message || "") }); }
      const orders = ((r.data && r.data.orders) || [])
        .filter(o => !o.cancelStatus || !o.cancelStatus.cancelState || o.cancelStatus.cancelState === "NONE_REQUESTED")
        .map(o => {
          const li = (o.lineItems || [])[0] || {};
          const to = (((o.fulfillmentStartInstructions || [])[0] || {}).shippingStep || {}).shipTo || {};
          const ad = to.contactAddress || {};
          return {
            id: o.orderId, at: o.creationDate, status: o.orderFulfillmentStatus || "",
            paid: !o.orderPaymentStatus || o.orderPaymentStatus === "PAID",
            title: li.title || "", n: (o.lineItems || []).length,
            shipBy: (li.lineItemFulfillmentInstructions || {}).shipByDate || "",
            total: Number(o.pricingSummary && o.pricingSummary.total && o.pricingSummary.total.value) || 0,
            to: [ad.city, ad.stateOrProvince].filter(Boolean).join(", "),
          };
        });
      return json({ connected: true, orders, at: new Date().toISOString() });
    }
    if (action === "suggest") {
      const tok = await appToken();
      const r = await call("GET", "/commerce/taxonomy/v1/category_tree/0/get_category_suggestions?q=" + encodeURIComponent(url.searchParams.get("q") || ""), undefined, { token: tok, lang: false });
      return json({ categories: ((r.data && r.data.categorySuggestions) || []).slice(0, 6).map(c => ({ id: c.category.categoryId, name: c.category.categoryName,
        path: (c.categoryTreeNodeAncestors || []).map(a => a.categoryName).reverse().join(" › ") })) });
    }
    if (action === "details") {
      const cat = url.searchParams.get("cat") || "";
      const tok = await appToken();
      const a = await call("GET", "/commerce/taxonomy/v1/category_tree/0/get_item_aspects_for_category?category_id=" + encodeURIComponent(cat), undefined, { token: tok, lang: false });
      const aspects = ((a.data && a.data.aspects) || []).filter(x => x.aspectConstraint && (x.aspectConstraint.aspectRequired || x.aspectConstraint.aspectUsage === "RECOMMENDED"))
        .slice(0, 14).map(x => ({ name: x.localizedAspectName, required: !!x.aspectConstraint.aspectRequired, mode: x.aspectConstraint.aspectMode,
          values: (x.aspectValues || []).slice(0, 60).map(v => v.localizedValue) }));
      let conditions = [];
      try {
        const c = await call("GET", "/sell/metadata/v1/marketplace/" + MKT + "/get_item_condition_policies?filter=" + encodeURIComponent("categoryIds:{" + cat + "}"), undefined, { lang: false });
        const p = c.data && c.data.itemConditionPolicies && c.data.itemConditionPolicies[0];
        conditions = ((p && p.itemConditions) || []).map(x => ({ id: Number(x.conditionId), name: x.conditionDescription })).filter(x => COND[x.id]);
      } catch (e) { conditions = []; }
      return json({ aspects, conditions });
    }
    if (action === "image" && req.method === "POST") return json({ imageUrl: await uploadImage(req) });
    if (action === "publish" && req.method === "POST") return json(await publish(await req.json()));
    if (action === "setup" && req.method === "POST") return json(await ensureSetup());
    return json({ error: "Unknown action." }, 404);
}
