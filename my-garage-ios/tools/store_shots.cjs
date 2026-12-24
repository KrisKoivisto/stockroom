// App Store screenshots from the real screens with made-up sample items (drawn here, nobody's real photos).
// Run: node scripts/build-app.mjs && node my-garage-ios/tools/store_shots.cjs   -> my-garage-ios/store/{iphone,ipad}/*.jpg
const { chromium } = require("playwright"), http = require("http"), fs = require("fs"), path = require("path");
const root = path.resolve(__dirname, "../.."), out = path.join(root, "my-garage-ios/store");

const art = {
  sneaker: `<path d="M70 470c0-70 20-150 62-190l74 34c34 16 70 12 96-16l40 34 62 44c30 20 66 34 112 40 74 10 122 34 128 86l-6 30H84z" fill="#f4f2ec"/><path d="M78 502h562l-10 34c-6 18-22 26-44 26H130c-32 0-52-20-52-60z" fill="#c9312f"/><path d="M132 280c40 60 112 92 190 76l20 24c-90 40-196 30-272-10 8-38 28-68 62-90z" fill="#1e1d1d"/><path d="M290 340l60 64M326 318l60 66M366 344l54 56" stroke="#1e1d1d" stroke-width="16" stroke-linecap="round"/><path d="M400 456c60-6 120-26 160-60" stroke="#c9312f" stroke-width="26" fill="none" stroke-linecap="round"/>`,
  headset: `<path d="M150 260c10-110 390-110 400 0" fill="none" stroke="#d9d6cf" stroke-width="34" stroke-linecap="round"/><rect x="100" y="260" width="500" height="250" rx="90" fill="#f4f2ec"/><rect x="134" y="296" width="432" height="176" rx="66" fill="#26272b"/><circle cx="236" cy="384" r="34" fill="#4c5058"/><circle cx="464" cy="384" r="34" fill="#4c5058"/><path d="M322 472c10-42 46-42 56 0" fill="#f4f2ec"/>`,
  controller: `<path d="M190 250h320c90 0 140 130 140 250 0 70-62 92-106 44l-66-72H222l-66 72c-44 48-106 26-106-44 0-120 50-250 140-250z" fill="#2c2d33"/><path d="M190 326h36v-36h42v36h36v42h-36v36h-42v-36h-36z" fill="#f4f2ec"/><circle cx="486" cy="312" r="24" fill="#ceff00"/><circle cx="534" cy="356" r="24" fill="#ff4d55"/><circle cx="438" cy="356" r="24" fill="#4da3ff"/><circle cx="486" cy="400" r="24" fill="#f4f2ec"/><circle cx="290" cy="440" r="38" fill="#55575f"/><circle cx="412" cy="440" r="38" fill="#55575f"/>`,
  mixer: `<path d="M170 560h380v-44c0-30-24-46-60-46H240c-44 0-70 18-70 46z" fill="#b53530"/><path d="M430 470V300h80c20 70 20 120 0 170z" fill="#c9403a"/><path d="M160 210c0-60 60-90 190-90 150 0 220 40 220 110 0 60-44 90-120 90H200c-30 0-40-40-40-110z" fill="#d8473f"/><path d="M250 320h50l8 40h-66z" fill="#c8c6c0"/><path d="M190 380h220c0 70-42 110-110 110s-110-40-110-110z" fill="#e8e6e0"/>`,
  scooter: `<path d="M168 130h120" stroke="#1e1d1d" stroke-width="30" stroke-linecap="round"/><path d="M228 130l96 370" stroke="#3a8bd8" stroke-width="30" stroke-linecap="round"/><path d="M310 500h210l54 24" stroke="#3a8bd8" stroke-width="34" stroke-linecap="round" fill="none"/><circle cx="330" cy="546" r="54" fill="#1e1d1d"/><circle cx="330" cy="546" r="20" fill="#ceff00"/><circle cx="584" cy="546" r="54" fill="#1e1d1d"/><circle cx="584" cy="546" r="20" fill="#ceff00"/>`,
  camera: `<rect x="90" y="230" width="520" height="300" rx="34" fill="#2c2d33"/><rect x="90" y="300" width="520" height="150" fill="#8a6a45"/><path d="M250 230l26-60h150l26 60z" fill="#2c2d33"/><circle cx="360" cy="380" r="128" fill="#c8c6c0"/><circle cx="360" cy="380" r="96" fill="#1e1d1d"/><circle cx="360" cy="380" r="52" fill="#2d4f7a"/><circle cx="338" cy="358" r="16" fill="#fff" opacity=".7"/><rect x="130" y="196" width="78" height="34" rx="8" fill="#c8c6c0"/>`,
};
const bg = { sneaker: ["#dfe3e8", "#b9c0c9"], headset: ["#cfd9ff", "#94a3d8"], controller: ["#f0e3cf", "#d4bf9c"], mixer: ["#e9ede4", "#c2cbb6"], scooter: ["#ffe2c4", "#f0b98a"], camera: ["#d9e6e2", "#a9c2bb"] };
const svg = k => `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="700" viewBox="0 0 700 700"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${bg[k][0]}"/><stop offset="1" stop-color="${bg[k][1]}"/></linearGradient></defs><rect width="700" height="700" fill="url(#g)"/><ellipse cx="350" cy="592" rx="270" ry="30" fill="#000" opacity=".16"/>${art[k]}</svg>`;

const day = n => new Date(Date.now() - n * 86400000).toISOString();
const item = (id, k, title, x) => ({ path: "items/" + id, data: { title, category: "", size: "", condition: "Good", brand: "", model: "", color: "", price: 0, cost: 0, floor: 0, status: "ready", photos: [k], description: "Used and in good shape. Works as it should, with light wear from normal use. From a smoke free home.", ask: [], picks: [], pick: "", facts: [], posts: {}, sold: null, createdAt: day(6), updatedAt: day(1), ...x } });
const docs = [
  item("a1", "sneaker", "Retro High Top Sneakers, Red and White, Size 10", { category: "Sneakers", size: "10", price: 140, cost: 85, floor: 115, brand: "Court", color: "White" }),
  item("a2", "headset", "VR Headset 128GB with Box", { category: "Electronics", price: 180, cost: 120, posts: { ebay: { on: true, at: day(3), url: "" } }, msgs: [{ id: "m1", site: "ebay", who: "Buyer", amount: 160, text: "Would you take 160?", state: "open", at: day(1) }] }),
  item("a3", "controller", "Wireless Game Controller, Black", { category: "Video games", price: 38, cost: 15, posts: { fb: { on: true, at: day(40), url: "" } }, createdAt: day(45) }),
  item("a4", "mixer", "Stand Mixer, Red, 5 Quart", { category: "Kitchen", price: 150, cost: 60 }),
  item("a5", "scooter", "Kids Kick Scooter, Blue", { category: "Toys", price: 25, cost: 0, description: "" }),
  item("a6", "camera", "35mm Film Camera with Lens", { category: "Electronics", price: 95, cost: 40 }),
];

(async () => {
  const b = await chromium.launch(), photos = {};
  { const p = await b.newPage({ viewport: { width: 700, height: 700 } });
    for (const k of Object.keys(art)) { await p.setContent(`<body style="margin:0">${svg(k)}</body>`); photos[k] = await p.screenshot({ type: "jpeg", quality: 90 }); }
    await p.close(); }
  const send = (r, body) => { r.setHeader("content-type", "application/json"); r.end(JSON.stringify(body)); };
  const srv = http.createServer((q, r) => {
    const u = q.url.split("?")[0];
    if (u.startsWith("/_blob/")) { r.setHeader("content-type", "image/jpeg"); return r.end(photos[u.split("/").pop()]); }
    if (u === "/api/ebay/status") return send(r, { connected: true, owner: false });
    if (u === "/api/ebay/suggest") return send(r, { categories: [{ id: "1", name: "Stand Mixers", path: "Home & Garden > Kitchen" }] });
    if (u === "/api/ebay/details") return send(r, { aspects: [{ name: "Brand", required: true, values: [] }, { name: "Type", required: true, mode: "SELECTION_ONLY", values: ["Stand Mixer", "Hand Mixer"] }, { name: "Color", required: false, values: [] }], conditions: [{ id: 3000, name: "Used" }] });
    if (u === "/api/ebay/image") return send(r, { imageUrl: "https://i.ebayimg.com/x.jpg" });
    if (u === "/api/me") return send(r, { id: "u1", name: "App Store user", owner: false, apple: true });
    if (u === "/api/data") return send(r, { rev: 1, docs: [{ path: "config/app", data: { sites: { ebay: true, fb: true, offerup: true } } }, ...docs] });
    if (u === "/api/ai") return send(r, { ready: true });
    if (u.startsWith("/api/")) return send(r, {});
    let f = path.join(root, u === "/" ? "my-garage.html" : u);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); }
    r.setHeader("content-type", f.endsWith(".html") ? "text/html" : f.endsWith(".js") ? "text/javascript" : f.endsWith(".css") ? "text/css" : "application/octet-stream");
    r.end(fs.readFileSync(f));
  }).listen(0);
  const base = "http://localhost:" + srv.address().port;

  const sizes = { iphone: { viewport: { width: 440, height: 956 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true }, ipad: { viewport: { width: 1032, height: 1376 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } };
  for (const [name, size] of Object.entries(sizes)) {
    fs.mkdirSync(path.join(out, name), { recursive: true });
    const open = async (scheme, key = true) => {
      const c = await b.newContext({ ...size, colorScheme: scheme });
      await c.addInitScript(k => {
        window.MY_GARAGE_BUNDLED = true;
        window.Capacitor = { isNativePlatform: () => true, Plugins: { AppleSignIn: { authorize: async () => ({}) } }, registerPlugin: () => ({}) };
        if (k) localStorage.setItem("my_garage_key", "k".repeat(32));
      }, key);
      const p = await c.newPage(); p.on("pageerror", e => console.log("page error:", e.message));
      await p.goto(base + "/"); await p.waitForTimeout(2500); return p;
    };
    const shot = async (p, file) => { await p.screenshot({ path: path.join(out, name, file.replace(".png", ".jpg")), type: "jpeg", quality: 90 }); console.log(name, file); };
    let p = await open("dark"); await shot(p, "1-stash.png");
    await p.locator("#add-hand").click(); await p.waitForTimeout(900); await p.getByPlaceholder("Name, model number or a link").fill("Stand mixer, red, 5 quart"); await p.evaluate(() => document.activeElement.blur()); await shot(p, "2-add.png");
    await p.goto(base + "/"); await p.waitForTimeout(2000);
    await p.locator(".card.row", { hasText: "Stand Mixer" }).locator(".copen").first().click(); await p.waitForTimeout(1500); await shot(p, "3-item.png");
    await p.evaluate(() => document.querySelector("#it-publish").scrollIntoView({ block: "start" })); await p.evaluate(() => { const s = document.querySelector("#it-publish"); let n = s; while (n && n.scrollHeight <= n.clientHeight) n = n.parentElement; (n || document.scrollingElement).scrollBy(0, -90); }); await p.waitForTimeout(500); await shot(p, "4-post.png");
    await p.close();
    p = await open("light"); await shot(p, "5-light.png"); await p.close();
    if (process.env.LOCKED) { p = await open("dark", false); await shot(p, "0-locked.png"); await p.close(); }
  }
  await b.close(); srv.close();
})();
