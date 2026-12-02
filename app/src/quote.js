// Turns a typed request ("logo, brand name selection, 3 labels + 2 variants, 10% discount") into quotation lines.
// Prices come from the price_list table; this file only understands the words.

const ALIASES = [
  ['brand_identity', ['brand identity', 'identity package', 'branding package', 'brand package', 'complete brand', 'full branding', 'brand identity package']],
  ['brand_name', ['brand name', 'name selection', 'business name', 'name suggestion', 'naming']],
  ['tagline', ['tag line', 'tagline', 'slogan']],
  ['business_card', ['business card', 'visiting card', 'visitingcard']],
  ['tshirt', ['t-shirt', 't shirt', 'tshirt', 'tee shirt']],
  ['brochure', ['brochure', 'catalogue', 'catalog']],
  ['packaging', ['packaging', 'pouch', 'carton', 'box design']],
  ['label', ['label', 'sticker']],
  ['logo', ['logo']]
];
const VARIANT_WORDS = /\b(variants?|variations?|flavou?rs?|repeats?|repeated|extra versions?)\b/;
const NUM = '(\\d[\\d,]*(?:\\.\\d+)?)';
const toNum = s => Number(String(s).replace(/,/g, ''));
const WORDNUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const words2digits = t => t.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g, m => String(WORDNUM[m]));

export function parseRequest(raw, prices) {
  const price = new Map(prices.map(p => [p.key, p]));
  let t = words2digits(' ' + String(raw || '').toLowerCase().replace(/[₹]/g, ' rs ').replace(/\n/g, ' , ') + ' ');
  const out = { items: [], discount: 0, discountPct: 0, phone: '', warnings: [] };

  // phone number (10 digits, optional +91)
  const ph = t.match(/(?:\+?91[\s-]?)?([6-9]\d{4}[\s-]?\d{5})\b/);
  if (ph) { out.phone = ph[1].replace(/\D/g, ''); t = t.replace(ph[0], ' '); }

  // discount: "10% discount", "10 % off", "discount 500", "discount of rs 500", "discount 10%"
  let m = t.match(/(\d+(?:\.\d+)?)\s*%\s*(?:discount|off)/) || t.match(/discount\s*(?:of)?\s*(\d+(?:\.\d+)?)\s*%/);
  if (m) { out.discountPct = Number(m[1]); t = t.replace(m[0], ' '); }
  else {
    m = t.match(/discount\s*(?:of|:)?\s*(?:rs\.?|inr)?\s*(\d[\d,]*)/) || t.match(/(?:rs\.?|inr)?\s*(\d[\d,]*)\s*(?:rs\.?)?\s*(?:discount|off)\b/);
    if (m) { out.discount = toNum(m[1]); t = t.replace(m[0], ' '); }
  }

  // find every service word, longest phrases first, never matching the same characters twice
  const taken = new Array(t.length).fill(false), hits = [];
  const cands = [];
  ALIASES.forEach(([key, list]) => list.forEach(a => cands.push([key, a])));
  cands.sort((a, b) => b[1].length - a[1].length);
  cands.forEach(([key, a]) => {
    const re = new RegExp(a.replace(/[-\s]/g, '[-\\s]?') + '(?:s|es)?\\b', 'g'); let r;
    while ((r = re.exec(t))) {
      const s = r.index, e = s + r[0].length;
      if (taken.slice(s, e).some(Boolean)) continue;
      for (let i = s; i < e; i++) taken[i] = true;
      hits.push({ key, s, e });
    }
  });
  hits.sort((a, b) => a.s - b.s);

  const lines = [], vcons = [];
  hits.forEach((h, i) => {
    const before = t.slice(Math.max(0, i ? hits[i - 1].e : 0, h.s - 14), h.s), after = t.slice(h.e, Math.min(t.length, i + 1 < hits.length ? hits[i + 1].s : t.length, h.e + 40));
    const seg = after.split(/,|\band\b|\+|&|\bwith\b/)[0];
    let qty = 1, key = h.key;
    const qb = before.match(/(\d+)\s*(?:x|nos?\.?|no's|pcs?|numbers?|pages?|pgs?)?\s*(?:main\s+|different\s+|new\s+)?$/);
    const qa = after.match(/^\s*(?:[:x*-]|for)?\s*(\d+)\s*(?:pages?|pgs?|nos?|designs?|variants?)?\b(?!\s*%)/);
    if (qb) qty = Number(qb[1]); else if (qa && !/^\s*(?:for|@|at)?\s*(?:rs|inr)/.test(after) && Number(qa[1]) < 200 && !/^\s*(?:\d{4,})/.test(after.trim())) qty = Number(qa[1]);
    // custom price: "logo for 6000", "logo @ 6000", "logo rs 6000", "logo 6000"
    let rate = null; const pm = after.match(new RegExp('^\\s*(?:for|@|at|:|-)?\\s*(?:rs\\.?|inr)?\\s*' + NUM + '(?!\\s*(?:%|pages?|variants?))'));
    if (pm && toNum(pm[1]) >= 100) { rate = toNum(pm[1]); if (qa && toNum(qa[1]) === rate) qty = qb ? qty : 1; }
    const near = (before + after).slice(0, 60);
    if (key === 'label' || key === 'packaging') {
      const isVar = VARIANT_WORDS.test(before) || VARIANT_WORDS.test(seg);
      if (VARIANT_WORDS.test(seg)) vcons.push([h.e, h.e + seg.length]);
      if (VARIANT_WORDS.test(before)) vcons.push([h.s - before.length, h.s]);
      key += isVar && !/main/.test(before + seg) ? '_variant' : '_main';
    }
    lines.push({ key, qty: Math.max(1, qty), rate, s: h.s });
  });
  // standalone "N variants" (no product word next to it) -> attach to the nearest earlier label/packaging
  const vre = /(\d+)?\s*(variants?|variations?|flavou?rs?|repeats?|repeated)\b/g; let v; const vars = [];
  while ((v = vre.exec(t))) { if (!taken.slice(v.index, v.index + v[0].length).some(Boolean) && !vcons.some(([a, b]) => v.index >= a - 1 && v.index < b)) vars.push({ s: v.index, e: v.index + v[0].length, n: v[1] ? Number(v[1]) : 1 }); }
  vars.forEach(v => {
    const prev = [...lines].reverse().find(l => l.s < v.s && /^(label|packaging)_/.test(l.key)) || [...lines].find(l => /^(label|packaging)_/.test(l.key));
    if (!prev) { lines.push({ key: 'label_variant', qty: v.n, rate: null, s: v.s }); out.warnings.push('Variants: I assumed label variants.'); return; }
    const vk = prev.key.split('_')[0] + '_variant', ex = lines.find(l => l.key === vk);
    if (ex) ex.qty += v.n; else lines.push({ key: vk, qty: v.n, rate: null, s: v.s });
  });
  // merge same service typed twice
  const merged = new Map();
  lines.forEach(l => { const ex = merged.get(l.key); if (ex && ex.rate === l.rate) ex.qty += l.qty; else merged.set(l.key + (ex ? '#' + l.s : ''), l); });
  [...merged.values()].sort((a, b) => a.s - b.s).forEach(l => {
    const p = price.get(l.key);
    if (!p) { out.warnings.push('No price found for ' + l.key.replace('_', ' ')); return; }
    out.items.push({ key: l.key, desc: p.name, detail: p.detail, qty: l.qty, rate: l.rate != null ? l.rate : Number(p.price), listRate: Number(p.price) });
  });
  if (!out.items.length) out.warnings.push('I could not find a service in that text. Add items by hand below.');
  return out;
}

export const quoteTotals = (items, discount) => {
  const sub = items.reduce((a, i) => a + (Number(i.qty) || 0) * (Number(i.rate) || 0), 0);
  const d = Math.min(Math.max(Number(discount) || 0, 0), sub);
  return { sub, discount: d, total: sub - d };
};
export const fmtMoney = n => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtDateDMY = ymd => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || '')); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
