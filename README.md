# Stockroom

Kris's stash for flipping sneakers and electronics. Snap or type an item, Claude writes and prices the listing, and the app tracks where it's posted, how long it's sat, and what sold.

- **The app:** https://claude.ai/artifact/JdjDaiRSDGZEdjmAjGL7LZ (a Claude artifact; source in `app/index.html`)
- **Home screen launcher:** https://kriskoivisto.github.io/stockroom/ (this repo's root, on GitHub Pages)

## What's where

| Path | What it is |
|---|---|
| `index.html` | Launcher page. Gives iPhone the Stockroom icon, then opens the app. Shortcuts saved from it carry `?go`, which jumps straight to the app. |
| `apple-touch-icon.png`, `icon-*.png` | App icon |
| `og.png` | Link preview image |
| `app/index.html` | The app itself, published to the Claude artifact above |
| `app/thumb.png` | The app's gallery cover |

Data lives in the artifact's own database (`items`, `trends/current`, `config/app`) and photos in its file storage. Only the owner can read it.

A Claude session refreshes the Heat tab and item prices every Monday.

## Sole Index

[Sole Index](https://sole-index-app.netlify.app/?view=mine) (code on Kris's Mac in `~/Documents/sneaker-prices`) exports shoes in Stockroom's item format (`format: "sole-index/stockroom-items"`, `version: 1`). Stockroom's Add tab has **Import from Sole Index**: paste the export and the shoes land in the Stash. A re-import matches on style code + size and refreshes only the price data (`est`, `comps`, `suggest`, `market`, `soleIndex`). It fills `price`, `floor` and `cost` only when they're empty, so Kris's own numbers stay.

The artifact can't call other sites, so the page can't pull from Sole Index itself. A Claude session can: read `https://sole-index-app.netlify.app/api/export?status=own` and write the items with the same matching rules.

Fees in the Sites tab were checked Nov 26, 2026.
