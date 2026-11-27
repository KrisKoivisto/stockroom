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

Fees in the Sites tab were checked Nov 26, 2026.
