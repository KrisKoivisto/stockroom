// What each platform takes when YOU sell a new pair (US, brand-new seller level).
// Checked 2026-11-23 on each platform's own fee/help page (see `src`). Fees change: re-check every few months.
// Every calc gets the sale price and returns the cuts; payout = price - cuts.

export const FEES_CHECKED = 'Nov 23, 2026';
export const TAX = 0.075; // avg US sales tax. eBay, Facebook and Depop charge their % on price + tax.

const r2 = (n) => Math.round(n * 100) / 100;

export const NET = [
  {
    id: 'stockx', name: 'StockX', priceFrom: 'stockx', sellUrl: 'https://stockx.com/sell',
    note: 'Level 1 seller. $5 is StockX’s shipping charge; they send the label.',
    src: 'https://stockx.com/help/articles/What-are-StockXs-fees-for-sellers',
    calc: (p) => [['9% fee', Math.max(p * 0.09, 5)], ['3% processing', p * 0.03], ['shipping', 5]],
  },
  {
    id: 'goat', name: 'GOAT / Alias', short: 'GOAT', priceFrom: 'goat', sellUrl: 'https://alias.org',
    note: 'Sold through Alias (GOAT’s seller app). Starting rating 90 = 9.5%. $5 covers the label ($0 if you drop off). 2.9% cash-out to bank; skip it by taking store credit.',
    src: 'https://www.goat.com/fees',
    calc: (p) => [['9.5% fee', p * 0.095], ['seller fee + label', 5], ['2.9% cash-out', p * 0.029]],
  },
  {
    id: 'ebay', name: 'eBay', priceFrom: 'ebay', sellUrl: 'https://www.ebay.com/sl/sell',
    note: '$75+: free Authenticity Guarantee + free FedEx label. Fee is charged on price + sales tax. No eBay Store assumed.',
    src: 'https://www.ebay.com/help/selling/fees-credits-invoices/selling-fees?id=4822',
    calc: (p) => {
      const base = p * (1 + TAX);
      if (p >= 150) return [['8% fee (on price + tax)', base * 0.08]];
      const out = [['13.6% fee (on price + tax)', base * 0.136], ['per-order fee', 0.4]];
      if (p < 75) out.push(['shipping (your label)', 12]);
      return out;
    },
  },
  {
    id: 'grailed', name: 'Grailed', priceFrom: 'grailed', sellUrl: 'https://www.grailed.com/sell',
    note: 'Buyer pays the Grailed Label. 9% at $120+, 6% under. Processing assumes you’re set up with Stripe.',
    src: 'https://support.grailed.com/hc/en-us/articles/30282580172045-What-are-the-fees',
    calc: (p) => [[p >= 120 ? '9% fee' : '6% fee', p >= 120 ? p * 0.09 : Math.max(p * 0.06, 1.99)], ['processing', p * 0.0349 + 0.49]],
  },
  {
    id: 'fbm_local', name: 'Facebook · local cash', short: 'FB local', priceFrom: null, noBest: true, sellUrl: 'https://www.facebook.com/marketplace/create/item',
    note: 'Meet up, cash or Venmo: no Meta fee. Local buyers haggle, so this price is a ceiling.',
    src: 'https://www.facebook.com/legal/merchant_policies',
    calc: () => [],
  },
  {
    id: 'fbm_ship', name: 'Facebook · shipped', short: 'FB ship', priceFrom: null, sellUrl: 'https://www.facebook.com/marketplace/create/item',
    note: '10% (min $0.80) on price + tax. Shipping is an estimate for a 4–5 lb box on Meta’s label. $500 max list price.',
    src: 'https://www.facebook.com/legal/merchant_policies',
    calc: (p) => [['10% fee (on price + tax)', Math.max(p * (1 + TAX) * 0.1, 0.8)], ['shipping (est.)', 15]],
  },
  {
    id: 'mercari', name: 'Mercari', priceFrom: null, sellUrl: 'https://www.mercari.com/sell/',
    note: 'No processing fee. Shipping = cheapest 5-lb label ($9.39) if you pay it; let the buyer pay and keep it.',
    src: 'https://www.mercari.com/us/help_center/article/169/',
    calc: (p) => [['10% fee', p * 0.1], ['shipping (5-lb label)', 9.39]],
  },
  {
    id: 'poshmark', name: 'Poshmark', priceFrom: null, sellUrl: 'https://poshmark.com/sell',
    note: 'Buyer pays the $6.49 label (up to 5 lb). Over 5 lb, you pay the upgrade.',
    src: 'https://support.poshmark.com/s/article/297755057',
    calc: (p) => [[p >= 15 ? '20% fee' : 'flat fee', p >= 15 ? p * 0.2 : 2.95]],
  },
  {
    id: 'depop', name: 'Depop', priceFrom: null, sellUrl: 'https://www.depop.com/sell/',
    note: 'No selling fee in the US, just processing (on price + tax). Assumes buyer pays shipping. Boosted listings cost 12% more.',
    src: 'https://depophelp.zendesk.com/hc/en-us/articles/360001791127',
    calc: (p) => [['processing (on price + tax)', p * (1 + TAX) * 0.033 + 0.45]],
  },
  {
    id: 'stadiumgoods', name: 'Stadium Goods', short: 'Stadium', priceFrom: null, sellUrl: 'https://www.stadiumgoods.com/en-us/sell',
    note: 'Consignment. 20% (flat $25 at $125 or less) + 1% payout fee. Shipping pairs in is an estimate. $1/month storage after 180 days.',
    src: 'https://sellersupport.stadiumgoods.com/',
    calc: (p) => {
      const fee = p <= 125 ? 25 : p * 0.2;
      return [[p <= 125 ? 'flat fee' : '20% fee', fee], ['1% payout', (p - fee) * 0.01], ['ship in (est.)', 15]];
    },
  },
];
// Flight Club isn't here: it stopped taking new sellers (sends them to Alias). KicksCrew doesn't take individual sellers at all.

export function netFor(cfg, price) {
  const lines = cfg.calc(price).map(([label, amt]) => ({ label, amt: r2(amt) })).filter((l) => l.amt > 0);
  const payout = r2(price - lines.reduce((a, l) => a + l.amt, 0));
  return { lines, payout, fees: r2(price - payout) };
}
