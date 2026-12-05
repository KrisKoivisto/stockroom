// Copies Sole Index's screens into check/ so they can run inside Garage as the CHECK tab.
//   node scripts/sync-check.mjs <path to a checkout of the sole-index repo>
// Until Sole Index's own site is retired, its repo stays the place those screens are edited, and this script
// brings the latest across. Nothing is rewritten by hand: the screen code is copied as it is.
// Garage's own pieces in check/ (embed.js, ebay.js, theme.css, install.js) are never overwritten.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { join } from "node:path";

const from = process.argv[2];
if (!from) throw new Error("Pass the path to the sole-index checkout");
const pub = join(from, "public"), to = new URL("../check/", import.meta.url).pathname;
mkdirSync(to, { recursive: true });

// The screen code, untouched. install.js is left out on purpose: inside Garage there is nothing to install
// (check/install.js is an empty stand-in so the import in app.js still resolves).
for (const f of ["app.js", "agg.js", "fees.js", "crop.js", "styles.css"]) copyFileSync(join(pub, f), join(to, f));

// The page: Sole Index's own, minus what only makes sense as its own app (install file, icons, page title bar),
// plus Garage's two pieces. embed.js has to run before app.js.
let html = readFileSync(join(pub, "index.html"), "utf8");
const swap = (a, b, label) => { if (!html.includes(a)) throw new Error("sync-check: couldn't find " + label); html = html.replace(a, b); };
html = html.replace(/<link rel="manifest"[^>]*>\n/, "").replace(/<link rel="icon"[^>]*>\n/, "").replace(/<link rel="apple-touch-icon"[^>]*>\n/, "")
  .replace(/<meta name="theme-color"[^>]*>\n/, "").replace(/<meta name="apple-mobile-web-app[^>]*>\n/g, "");
swap('<link rel="stylesheet" href="/styles.css">', '<link rel="stylesheet" href="styles.css">\n<link rel="stylesheet" href="theme.css">\n<meta name="color-scheme" content="dark">\n<meta name="darkreader-lock">\n<meta name="robots" content="noindex">', "the stylesheet link");
swap('<script type="module" src="/app.js"></script>', '<script src="embed.js"></script>\n<script src="ebay.js"></script>\n<script type="module" src="app.js"></script>', "the app script");
html = html.replace("<head>", "<head>\n<!-- Copied from the sole-index repo by scripts/sync-check.mjs. Edit there, then run the script. -->");
writeFileSync(join(to, "index.html"), html);

let rev = "";
try { rev = execSync("git -C " + JSON.stringify(from) + " log -1 --format=%h\\ %cs\\ %s", { encoding: "utf8" }).trim(); } catch { /* not a git checkout */ }
writeFileSync(join(to, "SOURCE.txt"), "Copied from the sole-index repo by scripts/sync-check.mjs.\nAt: " + (rev || "unknown") + "\n");
console.log("check/ synced from sole-index" + (rev ? " at " + rev : ""));
