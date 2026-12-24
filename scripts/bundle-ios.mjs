// Puts My Garage's screens inside the iPhone app (the real-app job, Leftovers #10).
// Builds the page, then copies it and the CHECK tab into my-garage-ios/ios/App/App/public, which Xcode packs into the app.
// The app opens those files from its own address (capacitor://localhost) and talks to the server at SITE.
// Run: node scripts/bundle-ios.mjs        (the two iOS workflows run it before they build)
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const SITE = "https://my-garage.kriskoivisto.com"; // his own domain, never the netlify.app one (Kris)
const root = new URL("../", import.meta.url);
const at = p => new URL(p, root).pathname;
const out = at("my-garage-ios/ios/App/App/public");

execFileSync(process.execPath, [at("scripts/build-app.mjs")], { stdio: "inherit" });

// What the bundled pages need before anything else runs: where the server is, and that they are inside the app.
const shim = `<script>window.MY_GARAGE_BASE=${JSON.stringify(SITE)};window.MY_GARAGE_BUNDLED=true;</script>`;
const withShim = html => {
  const i = html.indexOf("<head>");
  if (i < 0) throw new Error("No <head> to put the app setup in");
  return html.slice(0, i + 6) + "\n" + shim + html.slice(i + 6);
};

// Start clean, but keep the two files Capacitor itself puts there.
mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) if (!["cordova.js", "cordova_plugins.js"].includes(f)) rmSync(`${out}/${f}`, { recursive: true, force: true });

writeFileSync(`${out}/index.html`, withShim(readFileSync(at("my-garage.html"), "utf8")));
for (const f of ["apple-touch-icon.png", "favicon-32.png", "favicon.ico", "icon-192.png", "icon-512.png"]) cpSync(at(f), `${out}/${f}`);
cpSync(at("check"), `${out}/check`, { recursive: true, filter: p => !p.endsWith("SOURCE.txt") });
writeFileSync(`${out}/check/index.html`, withShim(readFileSync(at("check/index.html"), "utf8")));

console.log("bundled into " + out + ": " + readdirSync(out).join(", "));
