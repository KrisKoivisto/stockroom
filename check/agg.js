// Shared by the app (browser) and the server functions.
// Takes the per-platform price lists and works out the per-size averages.

export const sizeKey = (s) => {
  const n = parseFloat(String(s).replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 && n < 20 ? String(n) : null;
};

export const sortSizes = (a, b) => parseFloat(a) - parseFloat(b);

const round = (n) => Math.round(n);

// platforms: [{ id, name, kind: 'live'|'link', condition: 'new'|'used', sizes: { '10': 245 } }]
// Drop joke asks (a $150 shoe listed at $10,000): anything over 4x the shoe's typical price.
export function dropJokes(platforms) {
  const all = platforms.flatMap((p) => Object.values(p.sizes)).filter((v) => v > 0).sort((a, b) => a - b);
  if (all.length < 4) return platforms;
  const median = all[Math.floor(all.length / 2)];
  return platforms.map((p) => ({
    ...p,
    sizes: Object.fromEntries(Object.entries(p.sizes).filter(([, v]) => v <= median * 4)),
  }));
}

export function aggregate(platforms, { includeUsed = false } = {}) {
  const live = dropJokes(platforms.filter((p) => p.kind === 'live' && p.sizes && Object.keys(p.sizes).length))
    .filter((p) => Object.keys(p.sizes).length);
  const counted = live.filter((p) => includeUsed || p.condition !== 'used');
  const all = new Set();
  live.forEach((p) => Object.keys(p.sizes).forEach((s) => all.add(s)));

  const sizes = [...all].sort(sortSizes).map((size) => {
    const prices = {};
    live.forEach((p) => { if (p.sizes[size] != null) prices[p.id] = p.sizes[size]; });
    const vals = counted.map((p) => p.sizes[size]).filter((v) => v != null);
    let low = null, lowId = null, high = null;
    Object.entries(prices).forEach(([id, v]) => {
      const p = live.find((x) => x.id === id);
      if (!includeUsed && p.condition === 'used') return;
      if (low == null || v < low) { low = v; lowId = id; }
      if (high == null || v > high) high = v;
    });
    return {
      size,
      prices,
      mean: vals.length ? round(vals.reduce((a, b) => a + b, 0) / vals.length) : null,
      count: vals.length,
      low, lowId, high,
    };
  });

  const means = sizes.map((s) => s.mean).filter((v) => v != null);
  const summary = live.map((p) => {
    let low = null, lowSize = null;
    Object.entries(p.sizes).forEach(([s, v]) => { if (low == null || v < low) { low = v; lowSize = s; } });
    return { id: p.id, low, lowSize, sizeCount: Object.keys(p.sizes).length };
  });

  return {
    sizes,
    overallMean: means.length ? round(means.reduce((a, b) => a + b, 0) / means.length) : null,
    summary,
  };
}
