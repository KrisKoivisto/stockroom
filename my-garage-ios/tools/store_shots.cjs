// App Store posters: a big headline over real My Garage screens (Kris, Dec 29, 2026: the plain screenshots and the share preview were weak).
// The first iPad poster is also the picture people see when the App Store link is texted, so it has to work small.
// Run: node scripts/build-app.mjs && node my-garage-ios/tools/store_shots.cjs   -> my-garage-ios/store/{iphone,ipad}/*.jpg
const { chromium } = require("playwright"), fs = require("fs"), path = require("path"), X = require("./store_screens.cjs");
const out = path.resolve(__dirname, "../store"), pics = path.join(out, "photos");
const photo = k => "data:image/jpeg;base64," + fs.readFileSync(path.join(pics, k + ".jpg")).toString("base64");
const url = b => "data:image/png;base64," + b.toString("base64");

(async () => {
  const b = await chromium.launch(), srv = X.serve(), base = "http://localhost:" + srv.address().port, S = {};
  // 1. The real screens, up close
  const item = async (name, w = 390) => { const p = await X.open(b, base, "dark", w, 900, 4);
    await p.locator(".card.row", { hasText: name }).locator(".copen").first().click(); await p.waitForTimeout(1200);
    await p.addStyleTag({ content: "#sheet{position:absolute!important;height:auto!important;overflow:visible!important}#sheet>:first-child{position:static!important}main,#shelf,header{visibility:hidden}#sheet{visibility:visible}" }); return p; };
  await Promise.all([
    (async () => { const p = await item("Pink Crossbody", 480); S.sell = url(await p.locator("#it-publish .plist").first().screenshot()); await p.close(); })(),
    (async () => { const p = await item("Lounge Chair", 364); S.price = url(await p.locator("#it-live").screenshot()); await p.close(); })(),
    (async () => { const p = await item("Obsidian"); await p.evaluate(() => { document.querySelector("#it-inspection").open = true; }); await p.waitForTimeout(300);
      await p.locator("#it-inspect .irow", { hasText: "Description" }).first().click(); await p.waitForTimeout(500);
      S.words = url(await p.locator("#it-inspect .fld textarea, #it-inspect textarea").first().screenshot()); S.title = await p.evaluate(() => 1); await p.close(); })(),
    (async () => { const p = await X.open(b, base, "dark", 390, 900, 4); const box = await p.locator(".kpis").first().boundingBox(), last = await p.locator(".card.row").nth(5).boundingBox();
      S.list = url(await p.screenshot({ fullPage: true, clip: { x: 0, y: box.y - 8, width: 390, height: last.y + last.height - box.y + 20 } })); await p.close(); })(),
  ]);
  const src = fs.readFileSync(path.resolve(__dirname, "../../app/index.html"), "utf8"); // the same logos the app shows
  S.logos = ["poshmark", "mercari", "fb", "ebay", "depop", "vinted", "etsy", "offerup", "craigslist", "grailed", "stockx", "whatnot"].map(k => src.match(new RegExp("^  " + k + ': "(data:image/[^"]+)"', "m"))[1]);
  srv.close();
  // 2. The posters
  const slides = [
    ["ink", "One-tap<br><b>selling</b>", "That purse in your closet? $45.", `<div class="hero"><img class="ph only-iphone" src="${photo("purse-tall")}"><img class="ph only-ipad" src="${photo("purse-wide")}"><span class="tag">$45</span></div><img class="ui lift" src="${S.sell}">`],
    ["volt", "AI writes<br>the listing", "One photo in. A finished listing out.", `<div class="hero"><img class="ph only-iphone" src="${photo("jordan1")}"><div class="duo only-ipad"><img src="${photo("jordan1-side")}"><img src="${photo("jordan1")}"></div><span class="tag dk">$115</span></div><div class="ui card"><small>Title</small><h3>Jordan 1 Mid, White and Obsidian, Men's 11</h3><small>Description</small><img src="${S.words}"></div>`],
    ["ink", "Know current<br><b>market value</b>", "See what it goes for. Name your price.", `<div class="hero"><img class="ph" src="${photo("chair-b")}"></div><img class="ui lift2" src="${S.price}">`],
    ["paper", "Post it<br>everywhere", "Poshmark. Mercari. Facebook. 11 more.", `<div class="trio"><img class="only-ipad" src="${photo("rack-tall")}"><img src="${photo("concord")}"><img class="only-ipad" src="${photo("bag")}"><img class="only-iphone" src="${photo("rack-tall")}"><img class="only-iphone" src="${photo("train")}"></div><div class="ui lift logos">${S.logos.map(x => `<img src="${x}">`).join("")}</div>`],
    ["ink", "See what<br><b>you made</b>", "$260 sold. $180 of it is yours.", `<img class="ui flat" src="${S.list}">`],
  ];
  const css = `*{box-sizing:border-box}body{margin:0;width:var(--w);height:var(--h);overflow:hidden;font-family:Manrope;display:flex;flex-direction:column;align-items:center;padding:calc(var(--u)*7.5) calc(var(--u)*6) 0}
  .ink{background:radial-gradient(120% 60% at 50% 30%,#3b3a3a,#1E1D1D 75%);color:#F3F1EC}.ink b{color:#CEFF00}.volt{background:#CEFF00;color:#141313}.paper{background:#F3F1EC;color:#1E1D1D}
  h1{font:400 calc(var(--u)*var(--hs))/.98 Anton;text-transform:uppercase;white-space:nowrap;margin:0;align-self:stretch;letter-spacing:-.005em}h1 b{font-weight:400}
  p{font-weight:700;font-size:calc(var(--u)*var(--ps));line-height:1.25;margin:calc(var(--u)*2.4) 0 calc(var(--u)*5);align-self:stretch;opacity:.86}
  .v{position:relative;width:var(--vw);display:flex;flex-direction:column;align-items:center}
  .hero{position:relative;width:100%}.ph{width:100%;height:var(--ph);object-fit:cover;display:block;border-radius:calc(var(--u)*5)}
  .tag{position:absolute;left:calc(var(--u)*4);top:calc(var(--u)*4);background:#CEFF00;color:#141313;font:400 calc(var(--u)*11)/1 Anton;padding:calc(var(--u)*1.6) calc(var(--u)*3.2) calc(var(--u)*2);border-radius:calc(var(--u)*3)}.tag.dk{left:auto;right:calc(var(--u)*4);background:#141313;color:#CEFF00}
  .ui{width:100%;display:block;border-radius:calc(var(--u)*4)}.lift{margin-top:calc(var(--u)*-9);width:92%;position:relative;background:#141313;padding:calc(var(--u)*2.6);border-radius:calc(var(--u)*5);box-shadow:0 calc(var(--u)*2) calc(var(--u)*7) #0008}
  .card{background:#141313;color:#F3F1EC;margin-top:calc(var(--u)*-9);width:92%;position:relative;padding:calc(var(--u)*4.5);border-radius:calc(var(--u)*5);box-shadow:0 calc(var(--u)*2) calc(var(--u)*7) #0005}.card small{font:700 calc(var(--u)*2.6)/1 "JetBrains Mono";color:#CEFF00;text-transform:uppercase;letter-spacing:.08em}.card h3{font:400 calc(var(--u)*6.4)/1.1 Anton;text-transform:uppercase;margin:calc(var(--u)*1.4) 0 calc(var(--u)*3.6)}.card img{width:100%;display:block;margin-top:calc(var(--u)*1.8)}
  .trio{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1.15fr 1fr;gap:calc(var(--u)*2);width:100%;height:var(--ph)}.trio img{width:100%;height:100%;min-height:0;object-fit:cover;border-radius:calc(var(--u)*4)}.iphone .trio img:nth-child(2){grid-column:1/3}.ipad .trio{grid-template-columns:1fr 1.15fr;grid-template-rows:1fr 1fr}.ipad .trio img:first-child{grid-row:1/3}.ipad .trio img:nth-child(3){object-position:50% 92%}.iphone .s4{--ph:1690px}
  .logos{display:grid;grid-template-columns:repeat(6,1fr);gap:calc(var(--u)*2.6);padding:calc(var(--u)*4)!important}.logos img{width:100%;aspect-ratio:1;border-radius:22%;display:block;background:#fff}.card h3{text-wrap:balance}.duo{display:grid;grid-template-columns:1fr 1fr;gap:calc(var(--u)*2)}.duo img:first-child{object-position:50% 100%}.duo img{width:100%;height:1300px;object-fit:cover;border-radius:calc(var(--u)*5)}.iphone .duo{display:none}.ipad .s2 .tag.dk{right:auto;left:calc(var(--u)*4)}
  .iphone{--w:1320px;--h:2868px;--u:13.2px;--hs:18.4;--ps:4.3;--vw:100%;--ph:1560px}.ipad{--w:2064px;--h:2752px;--u:15.6px;--hs:21;--ps:4.4;--vw:100%;--ph:1360px}.ipad.b{padding-inline:calc(var(--u)*8)}.s3{--vw:100%}.iphone .s3 .ui{border-radius:calc(var(--u)*5)}.s2 .ph{height:calc(var(--ph)*.86)}.s1 .ph{object-position:50% 40%}.lift2{position:relative;box-shadow:0 calc(var(--u)*2) calc(var(--u)*7) #0008}.s3 .ph{height:660px;object-position:50% 22%}.iphone .lift2{margin-top:-170px;width:96%}.ipad .s3 .hero{display:none}.iphone .s2 .ph{height:1290px}.iphone .only-ipad,.ipad .only-iphone{display:none}.ipad .s1 .ph{object-position:50% 78%}.ipad .s2 .ph{height:1300px;object-position:50% 76%}`;
  const only = process.argv[2];
  await Promise.all([["iphone", 1320, 2868], ["ipad", 2064, 2752]].map(async ([d, w, h]) => {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    for (const [i, [tone, head, sub, body]] of slides.entries()) {
      await p.setContent(`<!doctype html><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Anton&family=JetBrains+Mono:wght@700&family=Manrope:wght@700&display=block"><style>${css}</style><body class="${d} b ${tone}"><h1>${head}</h1><p>${sub}</p><div class="v s${i + 1}">${body}</div>`, { waitUntil: "networkidle" });
      await p.evaluate(() => document.fonts.ready);
      if (!(await p.evaluate(() => document.fonts.check("40px Anton") && document.fonts.check("700 40px Manrope")))) throw new Error("fonts didn't load");
      // a long headline shrinks to the picture's width instead of running off the edge
      await p.evaluate(() => { const el = document.querySelector("h1"), r = document.createRange(); r.selectNodeContents(el); const over = r.getBoundingClientRect().width / el.clientWidth; if (over > 1) el.style.fontSize = parseFloat(getComputedStyle(el).fontSize) / over * .995 + "px"; if (el.scrollWidth > el.clientWidth + 1) throw new Error("headline too wide"); });
      await p.screenshot({ path: path.join(out, d, `${i + 1}.jpg`), type: "jpeg", quality: 90 });
    }
  }));
  await b.close(); console.log("ten posters written");
})();
