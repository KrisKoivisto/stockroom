# Garage

Kris's stash for flipping sneakers and electronics. Snap or type an item, Claude writes and prices the listing, and the app tracks where it's posted, how long it's sat, and what sold.

- **The app:** https://claude.ai/artifact/JdjDaiRSDGZEdjmAjGL7LZ (a Claude artifact; source in `app/index.html`)
- **Home screen launcher:** this repo's root `index.html`, still on GitHub Pages at the old address until the repo is renamed `garage`. Autofill, privacy and the preview image now link to [garage-kk](https://garage-kk.netlify.app/), which serves every file in this repo.

## What's where

| Path | What it is |
|---|---|
| `index.html` | Launcher page. Gives iPhone the Garage icon, then opens the app. Shortcuts saved from it carry `?go`, which jumps straight to the app. |
| `apple-touch-icon.png`, `icon-*.png` | App icon |
| `og.png` | Link preview image |
| `app/index.html` | The app itself, published to the Claude artifact above |
| `app/thumb.png` | The app's gallery cover |
| `extension/` | **Garage Autofill**, a Chrome add-on. Garage's Publish button opens a site's sell page with `#garage=<base64url JSON listing>`; the add-on saves it, waits for the form, and fills title, description, price, brand, size, color and model by matching field labels. It never clicks Post. |
| `garage-autofill.zip`, `autofill.html` | Download and install page for the add-on |

Data lives in the artifact's own database (`items`, `trends/current`, `config/app`) and photos in its file storage. Only the owner can read it.

**Statuses:** Needs info and Needs photos are switches (an item can carry one, both or neither: `need: { info, photos }`), then Ready, Posted (green) and Sold. The status sheet lists only the sites ticked in the Sites tab, and has **Remove from stash**. A removed shoe that came from Sole Index is written to `config/removed` (`keys`: model + size, style code + size) so a sync doesn't bring it back; anything else that writes shoes into `items` should skip those keys too.

A Claude session refreshes the Heat tab and item prices every Monday.

## Sole Index

[Sole Index](https://sole-index-app.netlify.app/?view=mine) (code on Kris's Mac in `~/Documents/sneaker-prices`) exports shoes in Garage's item format (`format: "sole-index/stockroom-items"`, `version: 1`). Garage's Add tab has **Import from Sole Index**: paste the export and the shoes land in the Stash. A re-import matches on style code + size and refreshes only the price data (`est`, `comps`, `suggest`, `market`, `soleIndex`). It fills `price`, `floor` and `cost` only when they're empty, so Kris's own numbers stay.

Dec 7, 2026: the Sneakers sync button and the "Bring in your sneakers" links are gone from the screens. CHECK's Add to Stash is the one way in. The import page and its code are still in `app/index.html`, unreachable, in case an old export ever needs bringing in.

The artifact can't call other sites, so the page can't pull from Sole Index itself. A Claude session can: read `https://sole-index-app.netlify.app/api/export?status=own` and write the items with the same matching rules.

## CHECK tab (price check for anything)

CHECK started as Sole Index, a sneaker app, and is now Garage's price check for anything: type it, scan it or snap it, see what it goes for, add it to the stash in one tap. The sneaker tools (per-size prices, PRICE / NET, the Selling / Own / Hunting / Looked lists) are still there and show up when a sneaker is on screen.

| Path | What it is |
|---|---|
| `check/app.js`, `agg.js`, `fees.js`, `crop.js`, `styles.css`, `index.html` | The screens. They came from the `sole-index` repo and have lived here since Dec 5, 2026: edit them here. |
| `check/theme.css`, `check/embed.js`, `check/install.js` | Garage's palette (asphalt / black / red / volt), the login and address handling, and what changed when a sneaker app became one tab: PRICE / NET / OWN only show with a sneaker or the sneaker list on screen. |
| `check/ebay.js` | Search for anything that isn't a shoe: typed, from a photo, or from a barcode. Drops stray matches, then shows eBay's live listings with questions to narrow it down (`/api/prices`). |
| `check/ebay.js` (part 3) | COMPARE 5 SITES: sold prices on eBay and Mercari, asking prices on Depop, OfferUp and Facebook, side by side (`/api/market`). |
| `check/ebay.js` (part 4) | What it is (with the snapped photo) and **ADD TO STASH**. The frame posts the name, the photo and the eBay numbers on screen to Garage (`{ garage: "stash" }`). |
| `netlify/functions/check.mjs` | Carries the screens' requests (`/api/tracked`, `/api/search`, `/api/lookup`, `/api/mine`, `/api/export`, `/api/photo`, `/api/log`) to the price engine in the `sole-index` repo, after checking Garage's key. |
| `app/index.html` | The tab, the frame that holds it, "Open in price check" on a shoe (`openCheck`), and the other end of ADD TO STASH: it runs the normal Add with the photo and name filled in, and the item opens with the same eBay numbers (`liveFrom`). |

- App only, and Kris only for now: the sneaker list behind it is his.
- One lookup everywhere: CHECK and an item's Live prices both ask `/api/prices` the same way (`wide`), so the same words give the same numbers.

**Still to come:** one stash (Sole Index's lists move into Garage's, and the sync and import between them goes away), then the price engine itself moves into this site, then Sole Index's own site is retired and locked.

## Live prices

Type an item ("Oculus VR headset") and Garage shows what it's listed for on eBay right now: used, new, refurb and for-parts, with real listings to tap through. eBay's own item details become tap questions (which model, how much storage), and each answer tightens the numbers and fills in the title, model and specs.

| Path | What it is |
|---|---|
| `netlify/functions/prices.mjs` | `POST /api/prices { q, cat?, picked? }`. Asks eBay where a seller would list it, then searches that category. Answers are reused for 20 minutes. |
| `netlify/lib/prices.mjs` | The number work: grouping by condition, dropping add-ons and junk prices, choosing which questions to ask. |
| `netlify/functions/market.mjs` | `POST /api/market { q }`. One search each on eBay sold, Mercari sold, Depop, OfferUp and Facebook, through [Soldgraph](https://soldgraph.com) (`SOLDGRAPH_KEY`). 5 requests a compare; a compare is kept for a day, so a repeat is free. Owner only. OfferUp and Facebook look around `EBAY_ZIP`. |
| `netlify/lib/market.mjs` | Reads those answers: keeps listings that carry every typed word, drops add-ons and parts, splits used from new, works out low / middle / high. |
| `app/index.html` | The Live prices section on the item screen (`liveLookup`, `drawLive`). App only: inside Claude the page can't reach eBay. |

- Uses the same eBay app login Garage posts with (`EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET`). No extra keys.
- These are asking prices from live Buy It Now listings in the US, shipping included. eBay doesn't share sold prices through this API; the section links to eBay's sold search for that.
- Shoes keep their Sole Index numbers and don't show this section.

## Selling accounts

| How | Sites |
|---|---|
| Official account connection | eBay (needs Kris's eBay developer account), StockX (API by approval), Whatnot (seller API preview) |
| Garage Autofill | Facebook Marketplace, Mercari, Depop, Grailed, Vinted, Swappa, Poshmark, Craigslist |
| Phone app only | GOAT, OfferUp |

Facebook, Mercari, Depop (partner-only API), Grailed and Vinted have no posting API for personal accounts.

Fees in the Accounts tab were checked Nov 29, 2026.

## iPhone + iPad app

`garage-ios/` is a small app shell (Capacitor) that opens garage-kk.netlify.app full screen, so site updates show up in the app on their own. Same shell and same two buttons as Job Packets and What to Watch. The app starts with empty storage: unlock it once: in Claude, Garage, Sites, **Copy link**, then paste it in the app's Unlock box.

- **iPhone + iPad check** (`.github/workflows/ipad-check.yml`): a rented Mac builds it, opens it on an iPhone and an iPad simulator and saves screenshots. Runs by itself when a `claude/` branch changes the shell.
- **Garage iPhone + iPad app to TestFlight** (`.github/workflows/garage-ios.yml`): Run workflow, and the rented Mac builds and uploads it. Needs the App Store Connect app record for `com.kriskoivisto.garage` and the `ASC_KEY_ID`, `ASC_ISSUER_ID` and `ASC_KEY` secrets. The same build installs on Apple silicon Macs through TestFlight. The camera works inside the app (Snap it).

Only run TestFlight for a new icon, name or permission. Everything else ships through Netlify.
