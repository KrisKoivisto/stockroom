# My Garage Autofill: Chrome Web Store listing

Everything to paste into the Chrome Web Store form. Upload `my-garage-autofill-store.zip` (in this folder).

## Store listing
- **Name:** My Garage Autofill
- **Summary (132 max):** Fills in sell forms on Facebook Marketplace, Poshmark, Mercari and more with your My Garage listing: text and photos. You hit Post.
- **Category:** Shopping
- **Language:** English
- **Description:**

  My Garage Autofill works with the My Garage app. Write a listing once in My Garage, tap Post, and the sell form on the site you picked fills itself in: title, description, price, brand, size and your photos.

  You stay in control. Autofill never posts for you. It fills the form, shows a small panel with what it filled, and leaves the Post button to you.

  Works on Facebook Marketplace, eBay, Poshmark, Mercari, Depop, Grailed, Etsy, Vinted, Swappa, OfferUp, StockX and Craigslist.

  You need a My Garage account to use it. My Garage is invite-only right now.

- **Screenshot (1280x800):** `shot-1.png`
- **Small promo tile (440x280):** `promo-440x280.png`
- **Icon:** already inside the zip (128x128)

## Privacy tab
- **Single purpose:** Fill in marketplace sell forms with a listing the user created in the My Garage app.
- **Permission: storage:** Holds the one listing being filled (title, description, price, photo links) for up to an hour so it survives the site's page loads, then it's ignored.
- **Permission: host access to garage-kk.netlify.app and my-garage.kriskoivisto.com:** Downloads the user's own item photos from My Garage so they can be added to the sell form.
- **Host permissions (content scripts on selling sites):** The add-on only runs on the sell pages of the listed marketplaces, to find the title, description, price and photo fields and fill them in.
- **Remote code:** No. All code is in the package.
- **Data usage:** Does not collect or transmit user data. Tick nothing under "data collected". Certify all three disclosures.
- **Privacy policy URL:** https://garage-kk.netlify.app/privacy.html

## Distribution
- **Visibility:** Unlisted (anyone with the link can install; it won't show in search). Switch to Public later.
- **Regions:** United States
