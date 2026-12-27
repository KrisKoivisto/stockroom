// Builds my-garage.html (the standalone My Garage app served at garage-kk.netlify.app)
// from app/index.html (the Claude artifact source) + app/runtime.js.
// Run: node scripts/build-app.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

const src = readFileSync(new URL("../app/index.html", import.meta.url), "utf8");
const runtime = readFileSync(new URL("../app/runtime.js", import.meta.url), "utf8");
const at = src.indexOf("<script>");
if (at < 0) throw new Error("No <script> in app/index.html");

// color-scheme + darkreader-lock: My Garage is already dark. Dark-mode extensions and browser "force dark" settings
// otherwise repaint it anyway: the volt goes mustard, the red goes brown, and the selected tab loses its highlight.
// No manifest link here on purpose: app/runtime.js adds it for every browser but Apple's (see its install block).
const head = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="My Garage">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="theme-color" content="#F3F1EC" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#1E1D1D" media="(prefers-color-scheme: dark)">
<meta name="color-scheme" content="light dark">
<style>html{background:#1E1D1D}@media (prefers-color-scheme:light){html{background:#F3F1EC}}</style>
<meta name="darkreader-lock">
<meta name="robots" content="noindex">
<link rel="apple-touch-icon" sizes="180x180" href="apple-touch-icon.png?v=12">
<link rel="icon" href="favicon.ico?v=12" sizes="48x48">
<link rel="icon" type="image/png" sizes="32x32" href="favicon-32.png?v=12">
<link rel="icon" type="image/png" sizes="192x192" href="icon-192.png?v=12">
`;
const body = src.slice(0, at).replace('<link rel="artifact-thumbnail" href="thumb.png">\n', "").replace('<meta name="claude:viewport-fit-sides" content="cover">\n', "")
  + "<script>\n" + runtime + "\n</script>\n" + src.slice(at);
// The build stamp: the page carries it, version.json carries it, and app/runtime.js reloads the app when they differ.
const build = createHash("sha256").update(head + body).digest("hex").slice(0, 12);
writeFileSync(new URL("../my-garage.html", import.meta.url), head.replace("<head>\n", `<head>\n<!-- Built by scripts/build-app.mjs from app/index.html. Edit that, not this. -->\n<meta name="my-garage-build" content="${build}">\n`) + body + "\n</html>\n");
writeFileSync(new URL("../version.json", import.meta.url), JSON.stringify({ build }) + "\n");
console.log("my-garage.html written, build " + build);
