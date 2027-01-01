// Real My Garage screens with made-up sample items, for the App Store posters (store_shots.cjs) to crop from.
// Photos are ours, rendered by us or free stock we may use in ads: see store/photos/CREDITS.md.
const http = require("http"), fs = require("fs"), path = require("path");
const root = path.resolve(__dirname, "../.."), pics = path.join(root, "my-garage-ios/store/photos");
const day = n => new Date(Date.now() - n * 86400000).toISOString();
const item = (id, k, title, x) => ({ path: "items/" + id, data: { title, category: "", size: "", condition: "Good", brand: "", model: "", color: "", price: 0, cost: 0, floor: 0, status: "ready", photos: [k], description: "Used and in good shape.", ask: [], picks: [], pick: "", facts: [], posts: {}, sold: null, createdAt: day(6), updatedAt: day(1), ...x } });
const post = n => ({ on: true, at: day(n), url: "" });
const live = (q, used, fresh, rows) => ({ q, cat: null, cats: [], picked: {}, labels: {}, asked: [], total: used.n, groups: { used, new: fresh }, counts: { used: used.n, new: fresh.n }, listings: { used: rows.map(([title, total, k]) => ({ title, total, cond: "Pre-owned", ship: 0, img: "https://photos.invalid/" + k, url: "" })) }, at: day(0), auto: {} });
const docs = [
  item("a2", "purse", "Pink Crossbody Purse with Tassel", { category: "Handbags", price: 45, cost: 8, doneCopy: true, color: "Pink" }),
  item("a1", "chair", "Mid Century Lounge Chair, Brown Leather", { category: "Furniture", price: 280, cost: 60, floor: 220, condition: "Good", color: "Brown",
    description: "Mid century style lounge chair with a bent wood shell and brown leather seat. Swivel base turns smoothly. Leather has light creasing from use, no rips. Comfortable and solid. Pickup or shipping.",
    suggest: { price: 295 }, live: live("Mid century lounge chair", { mid: 310, low: 225, high: 420, n: 186 }, { mid: 465, low: 380, high: 610, n: 74 }, [["Mid Century Lounge Chair Brown Leather Swivel", 299, "chair-b"], ["Vintage Leather Lounge Chair Bent Wood", 325, "chair-c"]]) }),
  item("a3", "train", "Wooden Train Set with Track", { category: "Toys", price: 35, cost: 5, doneCopy: true, posts: { fb: post(2), mercari: post(2) },
    description: "Wooden train set with a red engine, two yellow cars and the track pieces shown. Painted wood, sized for small hands. Sold together as one set." }),
  item("a4", "boots", "Brown Lace-Up Boots, Women's 8", { category: "Women's boots", size: "8", price: 55, cost: 12, doneCopy: true, posts: { poshmark: post(3), mercari: post(3) }, msgs: [{ id: "m1", site: "poshmark", who: "Buyer", amount: 48, text: "Would you take 48?", state: "open", at: day(1) }] }),
  item("a5", "bag", "Tan Leather Shoulder Bag", { category: "Handbags", price: 60, cost: 15, doneCopy: true, posts: { poshmark: post(1), ebay: post(1) } }),
  item("a6", "nightstand", "Painted Wood Nightstand, Blue", { category: "Furniture", price: 75, cost: 20 }),
  item("a7", "baby", "Baby Girl Clothes and Shoes Bundle", { category: "Baby clothes", size: "0-3 months", price: 25, cost: 0 }),
  item("s1", "rack", "Summer Dresses, Lot of 6", { category: "Women's dresses", price: 120, cost: 16, status: "sold", sold: { price: 120, site: "poshmark", fee: 24, ship: 0, at: day(4) } }),
  item("s2", "camera", "35mm Film Camera with Strap", { category: "Electronics", price: 140, cost: 10, status: "sold", sold: { price: 140, site: "ebay", fee: 20, ship: 10, at: day(8) } }),
];
function serve() {
  const send = (r, b) => { r.setHeader("content-type", "application/json"); r.end(JSON.stringify(b)); };
  return http.createServer((q, r) => {
    const u = q.url.split("?")[0];
    if (u.startsWith("/_blob/") || u.startsWith("/photo/")) { const f = path.join(pics, path.basename(u) + ".jpg"); if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.setHeader("content-type", "image/jpeg"); return r.end(fs.readFileSync(f)); }
    if (u === "/api/ebay/status") return send(r, { connected: true, owner: false });
    if (u === "/api/me") return send(r, { id: "u1", name: "App Store user", owner: false, apple: true });
    if (u === "/api/data") return send(r, { rev: 1, docs: [{ path: "config/app", data: { sites: { poshmark: true, mercari: true, fb: true, ebay: true } } }, ...docs] });
    if (u === "/api/ai") return send(r, { ready: true });
    if (u.startsWith("/api/")) return send(r, {});
    const f = path.join(root, u === "/" ? "my-garage.html" : u);
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); }
    r.setHeader("content-type", f.endsWith(".html") ? "text/html" : f.endsWith(".js") ? "text/javascript" : f.endsWith(".css") ? "text/css" : "application/octet-stream");
    r.end(fs.readFileSync(f));
  }).listen(0);
}
async function open(b, base, scheme, width, height, dpr) {
  const c = await b.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, hasTouch: true, isMobile: true, colorScheme: scheme });
  await c.addInitScript(() => {
    window.MY_GARAGE_BUNDLED = true;
    window.Capacitor = { isNativePlatform: () => true, Plugins: { AppleSignIn: { authorize: async () => ({}) } }, registerPlugin: () => ({}) };
    localStorage.setItem("my_garage_key", "k".repeat(32));
  });
  await c.route("https://photos.invalid/**", async t => t.fulfill({ contentType: "image/jpeg", body: fs.readFileSync(path.join(pics, path.basename(t.request().url()) + ".jpg")) }));
  const p = await c.newPage(); p.on("pageerror", e => console.log("page error:", e.message));
  await p.goto(base + "/"); await p.locator(".card.row").first().waitFor(); await p.waitForTimeout(1200); return p;
}
module.exports = { serve, open };
