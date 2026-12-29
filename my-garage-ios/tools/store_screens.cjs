// Real My Garage screens with made-up sample items, for the App Store posters (store_shots.cjs) to crop from.
// Photos are ours, rendered from Poly Haven models (CC0) and Shopify's shoe model (CC BY 4.0): see store/photos/CREDITS.md.
const http = require("http"), fs = require("fs"), path = require("path");
const root = path.resolve(__dirname, "../.."), pics = path.join(root, "my-garage-ios/store/photos");
const day = n => new Date(Date.now() - n * 86400000).toISOString();
const item = (id, k, title, x) => ({ path: "items/" + id, data: { title, category: "", size: "", condition: "Good", brand: "", model: "", color: "", price: 0, cost: 0, floor: 0, status: "ready", photos: [k], description: "Used and in good shape.", ask: [], picks: [], pick: "", facts: [], posts: {}, sold: null, createdAt: day(6), updatedAt: day(1), ...x } });
const post = n => ({ on: true, at: day(n), url: "" });
const live = (q, used, fresh, rows) => ({ q, cat: null, cats: [], picked: {}, labels: {}, asked: [], total: used.n, groups: { used, new: fresh }, counts: { used: used.n, new: fresh.n }, listings: { used: rows.map(([title, total, k]) => ({ title, total, cond: "Pre-owned", ship: 0, img: "https://photos.invalid/" + k, url: "" })) }, at: day(0), auto: {} });
const docs = [
  item("a1", "chair", "Mid Century Lounge Chair, Brown Leather", { category: "Furniture", price: 280, cost: 60, floor: 220, condition: "Good", color: "Brown",
    description: "Mid century style lounge chair with a bent wood shell and brown leather seat. Swivel base turns smoothly. Leather has light creasing from use, no rips. Comfortable and solid. Pickup or shipping.",
    suggest: { price: 295 }, live: live("Mid century lounge chair", { mid: 310, low: 225, high: 420, n: 186 }, { mid: 465, low: 380, high: 610, n: 74 }, [["Mid Century Lounge Chair Brown Leather Swivel", 299, "chair-b"], ["Vintage Leather Lounge Chair Bent Wood", 325, "chair-c"]]) }),
  item("a2", "shoe", "Running Sneakers, Blue, Size 10", { category: "Sneakers", size: "10", price: 65, cost: 20, doneCopy: true, description: "Blue knit running sneakers, size 10. Worn a handful of times. Clean uppers, plenty of tread left, laces like new. Ships next day.", posts: { ebay: post(2) }, msgs: [{ id: "m1", site: "ebay", who: "Buyer", amount: 55, text: "Would you take 55?", state: "open", at: day(1) }] }),
  item("a3", "boombox", "Retro Boombox with Cassette", { category: "Electronics", price: 95, cost: 15, doneCopy: true, posts: { ebay: post(3), fb: post(3) } }),
  item("a4", "camera", "35mm Film Camera with Strap", { category: "Electronics", price: 165, cost: 40, doneCopy: true }),
  item("a5", "lamp", "Orange Desk Lamp, Adjustable Arm", { category: "Home", price: 45, cost: 5, doneCopy: true, posts: { fb: post(1), offerup: post(1) } }),
  item("a6", "uke", "Soprano Ukulele, Solid Wood", { category: "Musical instruments", price: 55, cost: 10 }),
  item("s1", "boombox", "Bluetooth Speaker", { price: 120, cost: 30, status: "sold", sold: { price: 120, site: "ebay", fee: 16, ship: 9, at: day(4) } }),
  item("s2", "chair", "Oak Side Table", { price: 140, cost: 25, status: "sold", sold: { price: 140, site: "fb", fee: 0, ship: 0, at: day(8) } }),
];
function serve() {
  const send = (r, b) => { r.setHeader("content-type", "application/json"); r.end(JSON.stringify(b)); };
  return http.createServer((q, r) => {
    const u = q.url.split("?")[0];
    if (u.startsWith("/_blob/") || u.startsWith("/photo/")) { const f = path.join(pics, path.basename(u) + ".jpg"); if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.setHeader("content-type", "image/jpeg"); return r.end(fs.readFileSync(f)); }
    if (u === "/api/ebay/status") return send(r, { connected: true, owner: false });
    if (u === "/api/me") return send(r, { id: "u1", name: "App Store user", owner: false, apple: true });
    if (u === "/api/data") return send(r, { rev: 1, docs: [{ path: "config/app", data: { sites: { ebay: true, fb: true, offerup: true } } }, ...docs] });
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
