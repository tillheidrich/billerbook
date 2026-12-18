// Layout library. Every layout is computed from the page format, so the same page
// re-flows when an edition switches from landscape hardcover to portrait softcover.
// Frames: { kind: 'image' | 'text', x, y, w, h, role? } in mm, page origin top-left.

import { coverSpec } from './geometry.js';

const img = (x, y, w, h) => ({ kind: 'image', x, y, w, h });
const txt = (x, y, w, h, role) => ({ kind: 'text', x, y, w, h, role });

function contentBox(c) {
  // Inner margin (gutter side) is wider than the outer margin.
  const left = c.side === 'L' ? c.m : c.mi;
  const right = c.side === 'L' ? c.mi : c.m;
  return { x: left, y: c.m, w: c.W - left - right, h: c.H - 2 * c.m };
}
function grid(b, cols, rows, g) {
  const cw = (b.w - g * (cols - 1)) / cols, rh = (b.h - g * (rows - 1)) / rows;
  const out = [];
  for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) out.push(img(b.x + q * (cw + g), b.y + r * (rh + g), cw, rh));
  return out;
}
function fit(aspect, b, scale = 1) {
  const a = aspect || 1.5;
  let w = b.w * scale, h = w / a;
  if (h > b.h * scale) { h = b.h * scale; w = h * a; }
  return img(b.x + (b.w - w) / 2, b.y + (b.h - h) / 2, w, h);
}
// White frame of the year book pages, in proportion to the page. A photo that stands across the page
// (portrait on landscape pages and the other way round) has enough white already and gets a thinner frame.
function frameBox(c, aspect) {
  const across = ((aspect || 1.5) > 1) !== (c.W > c.H);
  const k = across ? 0.035 : 0.066;
  return { x: c.W * k, y: c.H * k, w: c.W * (1 - 2 * k), h: c.H * (1 - 2 * k) };
}
function pair(aspects, b, g) {
  const a = aspects[0] || 1.5, z = aspects[1] || 1.5;
  let h = Math.min(b.h, (b.w - g) / (a + z));
  let w = Math.min(b.w, (b.h - g) / (1 / a + 1 / z));
  if (h * h * (a + z) >= w * w * (1 / a + 1 / z)) {
    const x = b.x + (b.w - h * (a + z) - g) / 2, y = b.y + (b.h - h) / 2;
    return [img(x, y, h * a, h), img(x + h * a + g, y, h * z, h)];
  }
  const x = b.x + (b.w - w) / 2, y = b.y + (b.h - w / a - w / z - g) / 2;
  return [img(x, y, w, w / a), img(x, y + w / a + g, w, w / z)];
}
const splitCols = (b, fr, g) => {
  const tot = fr.reduce((a, v) => a + v, 0), avail = b.w - g * (fr.length - 1);
  let x = b.x;
  return fr.map((f) => { const w = (avail * f) / tot; const r = { x, y: b.y, w, h: b.h }; x += w + g; return r; });
};
const splitRows = (b, fr, g) => {
  const tot = fr.reduce((a, v) => a + v, 0), avail = b.h - g * (fr.length - 1);
  let y = b.y;
  return fr.map((f) => { const h = (avail * f) / tot; const r = { x: b.x, y, w: b.w, h }; y += h + g; return r; });
};
const asImg = (r) => img(r.x, r.y, r.w, r.h);

// Van de Graaf / Tschichold canon: inner : top : outer : bottom = 1 : 1 : 2 : 2 in ninths of the page.
// The resulting block is the classic place for a plate (single photo) or a text block in a book.
function canonBox(W, H, side) {
  const inner = W / 9, outer = (2 * W) / 9, top = H / 9, bottom = (2 * H) / 9;
  const x = side === 'L' ? outer : inner;
  return { x, y: top, w: W - inner - outer, h: H - top - bottom };
}
// Box for a single plate. The canon's wide margins suit a photo that runs along the canon block;
// a photo that runs across it (portrait on a landscape page, landscape on a portrait page) would
// shrink, so that axis gets narrow margins and the photo takes as much of the page as it can.
function plateBox(c, aspect) {
  const b = canonBox(c.W, c.H, c.side);
  const a = aspect || 1.5;
  if (a < b.w / b.h) { const top = c.H * 0.06, bottom = c.H * 0.09; return { ...b, y: top, h: c.H - top - bottom }; }
  const inner = c.W * 0.07, outer = c.W * 0.1;
  return { ...b, x: c.side === 'L' ? outer : inner, w: c.W - inner - outer };
}
// Photo fitted into a box, sitting on the box's optical centre (a little above the middle).
function plate(aspect, b, scale = 1, lift = 0.04) {
  const f = fit(aspect, b, scale);
  f.y = Math.max(b.y, f.y - b.h * lift);
  return f;
}
const landscape = (c) => c.W >= c.H;

// Justified layout: keeps every photo's aspect ratio, tries all row and column splits.
export function justify(aspects, b, g, variant = 0) {
  const n = aspects.length;
  if (!n) return [];
  const as = aspects.map((a) => a || 1.5);
  const tryDir = (arr, box, transpose) => {
    const all = [];
    const limit = n > 12 ? 0 : 1 << (n - 1);
    const masks = limit ? [...Array(limit).keys()] : [0];
    for (const mask of masks) {
      const rows = [[]];
      arr.forEach((a, i) => { rows[rows.length - 1].push(i); if (i < n - 1 && mask & (1 << i)) rows.push([]); });
      const hs = rows.map((r) => (box.w - g * (r.length - 1)) / r.reduce((s, i) => s + arr[i], 0));
      const sumH = hs.reduce((s, v) => s + v, 0);
      const gapsV = g * (rows.length - 1);
      const k = Math.min(1, (box.h - gapsV) / sumH);
      if (k <= 0) continue;
      const area = rows.reduce((s, r, ri) => s + r.reduce((t, i) => t + (hs[ri] * k) ** 2 * arr[i], 0), 0);
      const minH = Math.min(...hs) * k, maxH = Math.max(...hs) * k;
      const score = area / (box.w * box.h) - 0.08 * (maxH / minH - 1);
      all.push({ score, rows, hs, k });
    }
    return all.map((c) => ({ ...c, transpose, arr, box }));
  };
  const place = (c) => {
    const { rows, hs, k, transpose, arr, box } = c;
    const totalH = hs.reduce((s, v) => s + v * k, 0) + g * (rows.length - 1);
    let y = box.y + (box.h - totalH) / 2;
    const frames = [];
    rows.forEach((r, ri) => {
      const h = hs[ri] * k;
      const rowW = r.reduce((s, i) => s + arr[i] * h, 0) + g * (r.length - 1);
      let x = box.x + (box.w - rowW) / 2;
      r.forEach((i) => { const w = arr[i] * h; frames[i] = img(x, y, w, h); x += w + g; });
      y += h + g;
    });
    if (transpose) for (const f of frames) { [f.x, f.y] = [f.y, f.x]; [f.w, f.h] = [f.h, f.w]; }
    return frames;
  };
  // All row and column splits, best first. `variant` picks an alternative (space bar in the editor).
  const cands = [...tryDir(as, b, false), ...tryDir(as.map((a) => 1 / a), { x: b.y, y: b.x, w: b.h, h: b.w }, true)]
    .filter((c) => c.score > -0.5).sort((x, y) => y.score - x.score);
  if (!cands.length) return [];
  const top = cands.slice(0, Math.min(8, cands.length)).filter((c, i, a) => i === 0 || c.score > a[0].score - 0.35);
  return place(top[((variant % top.length) + top.length) % top.length]);
}
export function justifyVariants(aspects, b, g) {
  let n = 0;
  while (n < 8 && JSON.stringify(justify(aspects, b, g, n + 1)) !== JSON.stringify(justify(aspects, b, g, 0))) n++;
  return n + 1;
}

// group: single | spread | text | auto | custom ; slots: number of image frames ('auto' = variable)
export const LAYOUTS = {
  leer: { group: 'single', slots: 0, build: () => [] },
  voll: { group: 'single', slots: 1, build: (c) => [img(0, 0, c.W, c.H)] },
  passepartout: { group: 'single', slots: 1, build: (c) => [asImg(contentBox(c))] },
  einzeln: { group: 'single', slots: 1, build: (c) => [fit(c.aspects[0], contentBox(c))] },
  // Year book: one whole photo as large as the page allows. It runs off two opposite edges and leaves
  // white strips (landscape photo) or white sides (portrait photo) on the others.
  gross: { group: 'single', slots: 1, build: (c) => [fit(c.aspects[0], { x: 0, y: 0, w: c.W, h: c.H })] },
  // The calm partner of `gross`: the whole photo with an even white frame.
  gerahmt: { group: 'single', slots: 1, build: (c) => [fit(c.aspects[0], frameBox(c, c.aspects[0]))] },
  // Two whole photos of one moment, beside or on top of each other, whichever shows them larger.
  paar: { group: 'single', slots: 2, build: (c) => pair(c.aspects, frameBox(c, c.W / c.H), Math.max(2, Math.min(c.g, 4))) },
  galerie: {
    group: 'single', slots: 1,
    build: (c) => { const b = contentBox(c); return [fit(c.aspects[0], { x: b.x, y: b.y - b.h * 0.04, w: b.w, h: b.h }, 0.62)]; },
  },
  'bild-text': {
    group: 'single', slots: 1,
    build: (c) => { const b = contentBox(c); const [a, t] = splitRows(b, [86, 14], c.g); return [asImg(a), txt(t.x, t.y, t.w, t.h, 'caption')]; },
  },
  'halb-text': {
    group: 'single', slots: 1,
    build: (c) => {
      const lw = landscape(c);
      if (lw) {
        const w = c.W * 0.58;
        const outerX = c.side === 'L' ? 0 : c.W - w;
        const tx = c.side === 'L' ? w + c.g * 2 : c.mi;
        return [img(outerX, 0, w, c.H), txt(tx, c.m, c.W - w - c.g * 2 - c.mi, c.H - 2 * c.m, 'body')];
      }
      const h = c.H * 0.6;
      return [img(0, 0, c.W, h), txt(contentBox(c).x, h + c.g * 2, contentBox(c).w, c.H - h - c.g * 2 - c.m, 'body')];
    },
  },
  'zwei-a': {
    group: 'single', slots: 2,
    build: (c) => { const b = contentBox(c); return (landscape(c) ? splitCols(b, [1, 1], c.g) : splitRows(b, [1, 1], c.g)).map(asImg); },
  },
  'zwei-b': {
    group: 'single', slots: 2,
    build: (c) => { const b = contentBox(c); return (landscape(c) ? splitRows(b, [1, 1], c.g) : splitCols(b, [1, 1], c.g)).map(asImg); },
  },
  'zwei-randlos': {
    group: 'single', slots: 2,
    build: (c) => {
      const b = { x: 0, y: 0, w: c.W, h: c.H };
      return (landscape(c) ? splitCols(b, [1, 1], c.g) : splitRows(b, [1, 1], c.g)).map(asImg);
    },
  },
  'drei-gross': {
    group: 'single', slots: 3,
    build: (c) => {
      const b = contentBox(c);
      if (landscape(c)) { const [l, r] = splitCols(b, [2, 1], c.g); return [asImg(l), ...splitRows(r, [1, 1], c.g).map(asImg)]; }
      const [t, u] = splitRows(b, [3, 2], c.g); return [asImg(t), ...splitCols(u, [1, 1], c.g).map(asImg)];
    },
  },
  'drei-reihe': {
    group: 'single', slots: 3,
    build: (c) => { const b = contentBox(c); return (landscape(c) ? splitCols(b, [1, 1, 1], c.g) : splitRows(b, [1, 1, 1], c.g)).map(asImg); },
  },
  'vier-raster': { group: 'single', slots: 4, build: (c) => grid(contentBox(c), 2, 2, c.g) },
  'vier-eins-drei': {
    group: 'single', slots: 4,
    build: (c) => {
      const b = contentBox(c);
      if (landscape(c)) { const [l, r] = splitCols(b, [2, 1], c.g); return [asImg(l), ...splitRows(r, [1, 1, 1], c.g).map(asImg)]; }
      const [t, u] = splitRows(b, [2, 1], c.g); return [asImg(t), ...splitCols(u, [1, 1, 1], c.g).map(asImg)];
    },
  },
  'sechs-raster': { group: 'single', slots: 6, build: (c) => (landscape(c) ? grid(contentBox(c), 3, 2, c.g) : grid(contentBox(c), 2, 3, c.g)) },
  'neun-kontakt': { group: 'single', slots: 9, build: (c) => grid(contentBox(c), 3, 3, c.g) },
  // Photo-book (monograph) layouts: built from the canon and conventions of printed photo books.
  tafel: {
    group: 'single', family: 'monograph', slots: 1,
    build: (c) => [plate(c.aspects[0], plateBox(c, c.aspects[0]))],
  },
  'tafel-legende': {
    group: 'single', family: 'monograph', slots: 1,
    build: (c) => {
      const b = plateBox(c, c.aspects[0]);
      const f = plate(c.aspects[0], { ...b, h: b.h * 0.9 }, 1, 0);
      return [f, txt(f.x, f.y + f.h + Math.max(3, c.g), Math.max(f.w, 40), Math.max(8, c.H / 18), 'caption')];
    },
  },
  atem: {
    group: 'single', family: 'monograph', slots: 1,
    build: (c) => {
      const w = Math.min(c.W, c.H) * 0.36;
      const a = c.aspects[0] || 1.5;
      const ww = a >= 1 ? w : w * a, hh = ww / a;
      return [img((c.W - ww) / 2, c.H * 0.45 - hh / 2, ww, hh)];
    },
  },
  'atem-ecke': {
    group: 'single', family: 'monograph', slots: 1,
    build: (c) => {
      const b = canonBox(c.W, c.H, c.side);
      const a = c.aspects[0] || 1.5;
      const ww = Math.min(b.w * 0.42, (b.h * 0.42) * a), hh = ww / a;
      const x = c.side === 'L' ? b.x : b.x + b.w - ww;
      return [img(x, b.y + b.h - hh, ww, hh)];
    },
  },
  'text-kanon': {
    group: 'text', family: 'monograph', slots: 0,
    build: (c) => { const b = canonBox(c.W, c.H, c.side); return [txt(b.x, b.y, b.w, b.h * 0.12, 'title'), txt(b.x, b.y + b.h * 0.16, b.w, b.h * 0.84, 'body')]; },
  },
  // Chapter opener: large word (month, place) low on the canon block, a short line under it.
  kapitel: {
    group: 'text', family: 'monograph', slots: 0,
    build: (c) => { const b = canonBox(c.W, c.H, c.side); return [txt(b.x, b.y + b.h * 0.58, b.w, b.h * 0.24, 'chapter'), txt(b.x, b.y + b.h * 0.84, b.w * 0.8, b.h * 0.16, 'caption')]; },
  },
  text: {
    group: 'text', slots: 0,
    build: (c) => { const b = contentBox(c); return [txt(b.x, b.y + b.h * 0.3, b.w, b.h * 0.14, 'title'), txt(b.x, b.y + b.h * 0.46, b.w, b.h * 0.4, 'body')]; },
  },
  auto: { group: 'auto', slots: 'auto', build: (c) => justify(c.aspects, contentBox(c), c.g, c.variant) },
  frei: {
    group: 'custom', slots: 'auto',
    build: (c) => (c.custom || []).map((f) => ({ kind: f.kind || 'image', role: f.role, x: f.x * c.W, y: f.y * c.H, w: f.w * c.W, h: f.h * c.H, ...(Number(f.angle) ? { angle: Number(f.angle) } : {}) })),
  },

  // ---- More single-page layouts (0.14) ----
  'zwei-gross-klein': {
    group: 'single', slots: 2,
    build: (c) => { const b = contentBox(c); return (landscape(c) ? splitCols(b, [2, 1], c.g) : splitRows(b, [2, 1], c.g)).map(asImg); },
  },
  'zwei-versetzt': {
    group: 'single', slots: 2,
    build: (c) => {
      const b = contentBox(c);
      if (landscape(c)) {
        const w1 = b.w * 0.58, h1 = b.h * 0.74, w2 = b.w - w1 - c.g, h2 = b.h * 0.64;
        return [img(b.x, b.y, w1, h1), img(b.x + w1 + c.g, b.y + b.h - h2, w2, h2)];
      }
      const h1 = b.h * 0.58, w1 = b.w * 0.74, h2 = b.h - h1 - c.g, w2 = b.w * 0.64;
      return [img(b.x, b.y, w1, h1), img(b.x + b.w - w2, b.y + h1 + c.g, w2, h2)];
    },
  },
  'drei-oben': {
    group: 'single', slots: 3,
    build: (c) => {
      const b = contentBox(c);
      if (landscape(c)) { const [l, r] = splitCols(b, [1, 2], c.g); return [asImg(r), ...splitRows(l, [1, 1], c.g).map(asImg)]; }
      const [t, u] = splitRows(b, [2, 3], c.g); return [asImg(u), ...splitCols(t, [1, 1], c.g).map(asImg)];
    },
  },
  'vier-reihe': {
    group: 'single', slots: 4,
    build: (c) => { const b = contentBox(c); return (landscape(c) ? splitCols(b, [1, 1, 1, 1], c.g) : splitRows(b, [1, 1, 1, 1], c.g)).map(asImg); },
  },
  'vier-randlos': { group: 'single', slots: 4, build: (c) => grid({ x: 0, y: 0, w: c.W, h: c.H }, 2, 2, c.g) },
  'fuenf-mosaik': {
    group: 'single', slots: 5,
    build: (c) => {
      const b = contentBox(c);
      const [a, rest] = landscape(c) ? splitCols(b, [1, 1], c.g) : splitRows(b, [1, 1], c.g);
      return [asImg(a), ...grid(rest, 2, 2, c.g)];
    },
  },
  'zwoelf-kontakt': { group: 'single', slots: 12, build: (c) => (landscape(c) ? grid(contentBox(c), 4, 3, c.g) : grid(contentBox(c), 3, 4, c.g)) },
  'bild-spalte-text': {
    group: 'single', slots: 1,
    build: (c) => {
      const b = contentBox(c);
      if (landscape(c)) {
        const [p, q] = splitCols(b, c.side === 'L' ? [68, 32] : [32, 68], c.g * 2);
        const [im, tx] = c.side === 'L' ? [p, q] : [q, p];
        return [asImg(im), txt(tx.x, tx.y, tx.w, tx.h, 'body')];
      }
      const [im, tx] = splitRows(b, [70, 30], c.g * 2);
      return [asImg(im), txt(tx.x, tx.y, tx.w, tx.h, 'body')];
    },
  },
  'zwei-legende': {
    group: 'single', slots: 2,
    build: (c) => {
      const b = contentBox(c);
      const [area, cap] = splitRows(b, [88, 12], c.g);
      const parts = landscape(c) ? splitCols(area, [1, 1], c.g) : splitRows(area, [1, 1], c.g);
      return [...parts.map(asImg), txt(cap.x, cap.y, cap.w, cap.h, 'caption')];
    },
  },
  'titel-bild': {
    group: 'single', slots: 1,
    build: (c) => { const b = contentBox(c); const [t, a] = splitRows(b, [14, 86], c.g); return [txt(t.x, t.y, t.w, t.h, 'title'), asImg(a)]; },
  },
  zitat: {
    group: 'text', slots: 0,
    build: (c) => { const b = canonBox(c.W, c.H, c.side); return [txt(b.x, b.y + b.h * 0.3, b.w, b.h * 0.3, 'title'), txt(b.x, b.y + b.h * 0.64, b.w * 0.7, b.h * 0.1, 'caption')]; },
  },
  // ---- More photo-book (monograph) single pages ----
  'tafel-klein': {
    group: 'single', family: 'monograph', slots: 1,
    build: (c) => [plate(c.aspects[0], canonBox(c.W, c.H, c.side), 0.72)],
  },
  'tafel-tief': {
    group: 'single', family: 'monograph', slots: 1,
    build: (c) => {
      const b = canonBox(c.W, c.H, c.side);
      const f = fit(c.aspects[0], b, 0.82);
      f.y = b.y + b.h - f.h;
      return [f];
    },
  },
  'zwei-tafeln': {
    group: 'single', family: 'monograph', slots: 2,
    build: (c) => {
      const b = canonBox(c.W, c.H, c.side);
      const a1 = c.aspects[0] || 1.5, a2 = c.aspects[1] || 1.5;
      if (landscape(c)) {
        const h = Math.min(b.h * 0.72, (b.w - 2 * c.g) / (a1 + a2));
        const w1 = h * a1, w2 = h * a2, x = b.x + (b.w - w1 - w2 - 2 * c.g) / 2, y = b.y + (b.h - h) / 2 - b.h * 0.04;
        return [img(x, y, w1, h), img(x + w1 + 2 * c.g, y, w2, h)];
      }
      const w = Math.min(b.w * 0.86, (b.h - 2 * c.g) / (1 / a1 + 1 / a2));
      const h1 = w / a1, h2 = w / a2, x = b.x + (b.w - w) / 2, y = b.y + (b.h - h1 - h2 - 2 * c.g) / 2;
      return [img(x, y, w, h1), img(x, y + h1 + 2 * c.g, w, h2)];
    },
  },
  triptychon: {
    group: 'single', family: 'monograph', slots: 3,
    build: (c) => {
      const b = canonBox(c.W, c.H, c.side);
      const as = [0, 1, 2].map((i) => c.aspects[i] || 1);
      if (landscape(c)) {
        const h = Math.min(b.h * 0.62, (b.w - 2 * c.g) / (as[0] + as[1] + as[2]));
        let x = b.x + (b.w - h * (as[0] + as[1] + as[2]) - 2 * c.g) / 2;
        const y = b.y + (b.h - h) / 2 - b.h * 0.04;
        return as.map((a) => { const f = img(x, y, h * a, h); x += h * a + c.g; return f; });
      }
      const w = Math.min(b.w * 0.8, (b.h - 2 * c.g) / (1 / as[0] + 1 / as[1] + 1 / as[2]));
      let y = b.y + (b.h - w * (1 / as[0] + 1 / as[1] + 1 / as[2]) - 2 * c.g) / 2;
      const x = b.x + (b.w - w) / 2;
      return as.map((a) => { const f = img(x, y, w, w / a); y += w / a + c.g; return f; });
    },
  },
  'atem-oben': {
    group: 'single', family: 'monograph', slots: 1,
    build: (c) => {
      const b = canonBox(c.W, c.H, c.side);
      const a = c.aspects[0] || 1.5;
      const ww = Math.min(b.w * 0.42, (b.h * 0.42) * a), hh = ww / a;
      return [img(c.side === 'L' ? b.x : b.x + b.w - ww, b.y, ww, hh)];
    },
  },
  quadrat: {
    group: 'single', family: 'monograph', slots: 1,
    build: (c) => { const b = canonBox(c.W, c.H, c.side); const s = Math.min(b.w, b.h) * 0.86; return [img(b.x + (b.w - s) / 2, b.y + (b.h - s) / 2 - b.h * 0.03, s, s)]; },
  },

  // Spreads (only on left pages; the right page is taken over).
  'dps-voll': { group: 'spread', slots: 1, build: (c) => [img(0, 0, c.W, c.H)] },
  'dps-streifen': {
    group: 'spread', slots: 1,
    build: (c) => { const h = c.H * 0.56; return [img(0, (c.H - h) / 2, c.W, h)]; },
  },
  'dps-voll-zwei': {
    group: 'spread', slots: 3,
    build: (c) => {
      const pw = c.W / 2;
      const b = { x: pw + c.mi, y: c.m, w: pw - c.mi - c.m, h: c.H - 2 * c.m };
      const parts = pw >= c.H ? splitCols(b, [1, 1], c.g) : splitRows(b, [1, 1], c.g);
      return [img(0, 0, pw, c.H), ...parts.map(asImg)];
    },
  },
  'dps-voll-raster': {
    group: 'spread', slots: 5,
    build: (c) => {
      const pw = c.W / 2;
      return [img(0, 0, pw, c.H), ...grid({ x: pw + c.mi, y: c.m, w: pw - c.mi - c.m, h: c.H - 2 * c.m }, 2, 2, c.g)];
    },
  },
  // Spread: empty left page with a caption at the foot, plate on the right (the classic monograph spread).
  'dps-tafel-rechts': {
    group: 'spread', family: 'monograph', slots: 1,
    build: (c) => {
      const pw = c.W / 2;
      const b = canonBox(pw, c.H, 'R');
      const f = plate(c.aspects[0], { ...b, x: pw + b.x });
      const lb = canonBox(pw, c.H, 'L');
      return [f, txt(lb.x, lb.y + lb.h - Math.max(10, c.H / 16), lb.w * 0.7, Math.max(10, c.H / 16), 'caption')];
    },
  },
  // Spread: two photos at the same height on a shared line, mirrored margins (diptych).
  'dps-diptychon': {
    group: 'spread', family: 'monograph', slots: 2,
    build: (c) => {
      const pw = c.W / 2;
      const L = canonBox(pw, c.H, 'L'), R = canonBox(pw, c.H, 'R');
      const a1 = c.aspects[0] || 1.5, a2 = c.aspects[1] || 1.5;
      const h = Math.min(L.h * 0.8, L.w / a1, R.w / a2);
      const y = c.H * 0.45 - h / 2;
      const w1 = h * a1, w2 = h * a2;
      return [img(pw - (c.mi + c.g) - w1, y, w1, h), img(pw + c.mi + c.g, y, w2, h)];
    },
  },
  // Spread: left page full bleed, right page white with a caption (pause after a loud image).
  'dps-randlos-weiss': {
    group: 'spread', family: 'monograph', slots: 1,
    build: (c) => {
      const pw = c.W / 2;
      const rb = canonBox(pw, c.H, 'R');
      return [img(0, 0, pw, c.H), txt(pw + rb.x, rb.y + rb.h - Math.max(10, c.H / 16), rb.w * 0.7, Math.max(10, c.H / 16), 'caption')];
    },
  },
  'dps-auto': {
    group: 'spread', slots: 'auto',
    build: (c) => {
      // Justified per half so no photo runs into the gutter.
      const pw = c.W / 2, half = Math.ceil(c.aspects.length / 2);
      const l = justify(c.aspects.slice(0, half), { x: c.m, y: c.m, w: pw - c.m - c.mi, h: c.H - 2 * c.m }, c.g, c.variant);
      const r = justify(c.aspects.slice(half), { x: pw + c.mi, y: c.m, w: pw - c.mi - c.m, h: c.H - 2 * c.m }, c.g, (c.variant || 0) >> 1);
      return [...l, ...r];
    },
  },
  // ---- More spreads (0.14) ----
  'dps-zwei-voll': { group: 'spread', slots: 2, build: (c) => [img(0, 0, c.W / 2, c.H), img(c.W / 2, 0, c.W / 2, c.H)] },
  'dps-panorama-weiss': { group: 'spread', slots: 1, build: (c) => [img(c.m, c.m, c.W - 2 * c.m, c.H - 2 * c.m)] },
  'dps-acht': {
    group: 'spread', slots: 8,
    build: (c) => {
      const pw = c.W / 2;
      return [...grid({ x: c.m, y: c.m, w: pw - c.m - c.mi, h: c.H - 2 * c.m }, 2, 2, c.g), ...grid({ x: pw + c.mi, y: c.m, w: pw - c.mi - c.m, h: c.H - 2 * c.m }, 2, 2, c.g)];
    },
  },
  'dps-voll-text': {
    group: 'spread', slots: 1,
    build: (c) => {
      const pw = c.W / 2;
      const rb = canonBox(pw, c.H, 'R');
      return [img(0, 0, pw, c.H), txt(pw + rb.x, rb.y, rb.w, rb.h * 0.12, 'title'), txt(pw + rb.x, rb.y + rb.h * 0.16, rb.w, rb.h * 0.84, 'body')];
    },
  },
  // Monograph: plate on the left page, caption on the right (mirror of dps-tafel-rechts).
  'dps-tafel-links': {
    group: 'spread', family: 'monograph', slots: 1,
    build: (c) => {
      const pw = c.W / 2;
      const f = plate(c.aspects[0], canonBox(pw, c.H, 'L'));
      const rb = canonBox(pw, c.H, 'R');
      return [f, txt(pw + rb.x, rb.y + rb.h - Math.max(10, c.H / 16), rb.w * 0.7, Math.max(10, c.H / 16), 'caption')];
    },
  },
  // Monograph: one plate on each page, both on the canon.
  'dps-zwei-tafeln': {
    group: 'spread', family: 'monograph', slots: 2,
    build: (c) => {
      const pw = c.W / 2;
      const L = canonBox(pw, c.H, 'L'), R = canonBox(pw, c.H, 'R');
      return [plate(c.aspects[0], L), plate(c.aspects[1], { ...R, x: pw + R.x })];
    },
  },
  // Monograph: left page white, a small photo on the right page.
  'dps-atem': {
    group: 'spread', family: 'monograph', slots: 1,
    build: (c) => {
      const pw = c.W / 2;
      const w = Math.min(pw, c.H) * 0.36;
      const a = c.aspects[0] || 1.5;
      const ww = a >= 1 ? w : w * a, hh = ww / a;
      return [img(pw + (pw - ww) / 2, c.H * 0.45 - hh / 2, ww, hh)];
    },
  },
  // Monograph: plate left, two plates right.
  'dps-tafel-zwei': {
    group: 'spread', family: 'monograph', slots: 3,
    build: (c) => {
      const pw = c.W / 2;
      const L = canonBox(pw, c.H, 'L'), R = canonBox(pw, c.H, 'R');
      const rb = { ...R, x: pw + R.x };
      const parts = pw >= c.H ? splitCols(rb, [1, 1], c.g * 2) : splitRows(rb, [1, 1], c.g * 2);
      return [plate(c.aspects[0], L), ...parts.map((p, i) => fit(c.aspects[i + 1], p))];
    },
  },
};

export const LAYOUT_ORDER = [
  'auto', 'voll', 'gross', 'gerahmt', 'passepartout', 'einzeln', 'galerie', 'bild-text', 'bild-spalte-text', 'titel-bild', 'halb-text',
  'paar', 'zwei-a', 'zwei-b', 'zwei-gross-klein', 'zwei-versetzt', 'zwei-randlos', 'zwei-legende',
  'drei-gross', 'drei-oben', 'drei-reihe', 'vier-raster', 'vier-eins-drei', 'vier-reihe', 'vier-randlos',
  'fuenf-mosaik', 'sechs-raster', 'neun-kontakt', 'zwoelf-kontakt', 'text', 'zitat', 'leer',
  'tafel', 'tafel-legende', 'tafel-klein', 'tafel-tief', 'quadrat', 'atem', 'atem-ecke', 'atem-oben',
  'zwei-tafeln', 'triptychon', 'text-kanon', 'kapitel',
  'dps-voll', 'dps-zwei-voll', 'dps-streifen', 'dps-panorama-weiss', 'dps-voll-zwei', 'dps-voll-raster', 'dps-acht', 'dps-voll-text', 'dps-auto',
  'dps-tafel-rechts', 'dps-tafel-links', 'dps-zwei-tafeln', 'dps-tafel-zwei', 'dps-diptychon', 'dps-randlos-weiss', 'dps-atem',
];

// Layout suggestions for a page: layouts with exactly as many photo frames as the page has photos,
// scored by how little the photos would be cropped (frame vs. photo aspect) and how much of the page
// they fill. Auto-grid variants come as { id: 'auto', variant }. Used by the editor panel and the MCP.
export function suggestLayouts(ed, ownerIndex, aspectsIn, { spreadsOk = ownerIndex % 2 === 1, limit = 10, auto = true } = {}) {
  const aspects = aspectsIn.map((a) => a || 1.5);
  const n = aspects.length;
  if (!n) return [];
  const out = [];
  const score = (frames, W) => {
    const ims = frames.filter((f) => f.kind === 'image');
    if (ims.length !== n) return null;
    let fill = 0, area = 0;
    ims.forEach((f, i) => { const fa = f.w / f.h, a = aspects[i]; fill += Math.min(fa, a) / Math.max(fa, a); area += f.w * f.h; });
    return 0.6 * (fill / n) + 0.4 * Math.min(1, area / (W * ed.h));
  };
  for (const id of LAYOUT_ORDER) {
    const L = LAYOUTS[id];
    const spread = L.group === 'spread';
    if (L.group === 'text' || id === 'leer' || (spread && !spreadsOk)) continue;
    if (L.slots === 'auto') continue;
    if (L.slots !== n) continue;
    const W = spread ? 2 * ed.w : ed.w;
    const s = score(L.build(layoutCtx(ed, ownerIndex, aspects, spread)), W);
    if (s != null) out.push({ id, score: s });
  }
  if (auto) for (const v of autoVariants(ed, ownerIndex, aspects)) out.push({ id: 'auto', variant: v.variant, score: score(v.frames, ed.w) + 0.02 });
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

// Distinct arrangements of the auto grid for these photos (space bar cycles through them).
export function autoVariants(ed, ownerIndex, aspects, max = 6) {
  if (aspects.length < 2) return [];
  const seen = new Set(), out = [];
  for (let v = 0; v < 12 && out.length < max; v++) {
    const ctx = layoutCtx(ed, ownerIndex, aspects.map((a) => a || 1.5), false);
    ctx.variant = v;
    const fr = LAYOUTS.auto.build(ctx);
    const key = JSON.stringify(fr.map((f) => [Math.round(f.x), Math.round(f.y), Math.round(f.w)]));
    if (seen.has(key)) continue;
    seen.add(key); out.push({ variant: v, frames: fr });
  }
  return out;
}

export const isSpreadLayout = (id) => LAYOUTS[id]?.group === 'spread' || (id === 'frei-dps');

// Which page owns the frames shown on page i?
export function pageOwner(ed, i) {
  const p = ed.pages[i];
  if (p?.spanned && i > 0 && isSpreadPage(ed.pages[i - 1])) return { owner: i - 1, spread: true, offsetX: ed.w };
  if (isSpreadPage(p)) return { owner: i, spread: true, offsetX: 0 };
  return { owner: i, spread: false, offsetX: 0 };
}
export function isSpreadPage(p) {
  return !!p && (LAYOUTS[p.layout]?.group === 'spread' || (p.layout === 'frei' && p.spread));
}

export function layoutCtx(ed, ownerIndex, aspects, spread) {
  const p = ed.pages[ownerIndex] || {};
  return {
    W: spread ? 2 * ed.w : ed.w, H: ed.h,
    // Page overrides (Lightroom "cell padding" / page margins): p.margin, p.gap
    m: num(p.margin ?? ed.margin, 12), mi: num(p.margin ?? ed.margin, 12) + num(ed.gutter, 6), g: num(p.gap ?? ed.gap, 4),
    side: ownerIndex % 2 === 1 ? 'L' : 'R',
    aspects, custom: p.frames, variant: p.variant || 0,
  };
}
const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);

// Frames of the page that owns the layout, image frames numbered by slot.
export function buildFrames(ed, ownerIndex, aspectOf = () => null, { cell = true, boxes = true } = {}) {
  const p = ed.pages[ownerIndex];
  if (!p) return [];
  const L = LAYOUTS[p.layout] || LAYOUTS.leer;
  const spread = isSpreadPage(p);
  // A crop chosen for the photo (1:1, 4:5 …) wins over the photo's own aspect.
  const aspects = (p.slots || []).map((s) => (s?.key ? (s.aspect > 0 ? s.aspect : aspectOf(s.key)) : null));
  const ctx = layoutCtx(ed, ownerIndex, aspects, spread);
  // Mirrored layout (0.16): built for the other page side, then flipped, so the gutter stays inside.
  const mirror = !!p.mirror && p.layout !== 'frei';
  if (mirror && !spread) ctx.side = ctx.side === 'L' ? 'R' : 'L';
  const frames = L.build(ctx);
  if (mirror) for (const f of frames) f.x = ctx.W - f.x - f.w;
  let k = 0, t = 0;
  let out = frames.map((f) => (f.kind === 'image' ? { ...f, slot: k++ } : { ...f, text: t++ }));
  if (cell) for (const f of out) if (f.kind === 'image') applyCell(f, p.slots?.[f.slot]);
  out.forEach((f, i) => { f.li = i; });
  if (boxes) {
    // Order = drawing order: master shapes, shapes behind photos, layout, shapes in front, master texts, text boxes.
    const master = masterParts(ed, ownerIndex, spread);
    out = [...master.filter((f) => f.kind === 'shape'), ...appendShapes([], p.shapes, ctx.W, ctx.H, false), ...out,
      ...appendShapes([], p.shapes, ctx.W, ctx.H, true), ...master.filter((f) => f.kind !== 'shape')];
    appendBoxes(out, p.boxes, ctx.W, ctx.H);
  }
  return out;
}

// Per-photo cell settings, like Lightroom's Cell panel: padding inside the cell (mm), a border
// around the photo, and a rounded or round (oval) frame. Shared by editor, previews and PDF.
export function applyCell(f, s) {
  if (!s) return f;
  const inset = Math.max(0, Math.min(Number(s.inset) || 0, f.w / 2 - 2, f.h / 2 - 2));
  if (inset > 0) { f.x += inset; f.y += inset; f.w -= 2 * inset; f.h -= 2 * inset; f.inset = inset; }
  if (s.shape === 'circle') f.shape = 'circle';
  else if (s.shape === 'round') { f.shape = 'round'; f.radius = Math.max(0.5, Math.min(Number(s.radius) || 4, f.w / 2, f.h / 2)); }
  const bw = Number(s.border?.w);
  if (bw > 0) f.border = { w: Math.min(bw, 10, f.w / 4, f.h / 4), color: s.border.color || '#ffffff' };
  return f;
}

export function slotCount(id, ed) {
  const L = LAYOUTS[id];
  if (!L || L.slots === 'auto') return null;
  return L.slots;
}

// ---------- Cover ----------
export const COVER_LAYOUTS = {
  'cover-blank': { slots: 0, build: () => [] },
  'cover-front': {
    slots: 1,
    build: (cs) => {
      const fx = cs.front.x, fw = cs.front.w + cs.bleed;
      return [img(fx, 0, fw, cs.H), txt(cs.spine.x, cs.visible.y + 15, cs.spine.w, cs.visible.h - 30, 'spine'),
        txt(cs.back.x + 15, cs.visible.y + cs.visible.h * 0.7, cs.back.w - 30, cs.visible.h * 0.2, 'back')];
    },
  },
  'cover-wrap': {
    slots: 1,
    build: (cs) => [img(0, 0, cs.W, cs.H), txt(cs.spine.x, cs.visible.y + 15, cs.spine.w, cs.visible.h - 30, 'spine')],
  },
  // Photo around the whole cover with the title on the front, low and to the left (reportage, cinematic).
  'cover-wrap-title': {
    slots: 1,
    build: (cs) => {
      const f = cs.front, v = cs.visible;
      return [img(0, 0, cs.W, cs.H), txt(f.x + 18, v.y + v.h * 0.72, f.w - 36, v.h * 0.16, 'cover'), txt(cs.spine.x, v.y + 15, cs.spine.w, v.h - 30, 'spine')];
    },
  },
  // Photo on the front with a large title on it; plain back with a text (backstage).
  'cover-front-title': {
    slots: 1,
    build: (cs) => {
      const fx = cs.front.x, fw = cs.front.w + cs.bleed, v = cs.visible;
      return [img(fx, 0, fw, cs.H), txt(fx + 16, v.y + v.h * 0.58, cs.front.w - 32, v.h * 0.34, 'cover'), txt(cs.spine.x, v.y + 15, cs.spine.w, v.h - 30, 'spine'),
        txt(cs.back.x + 15, v.y + v.h * 0.7, cs.back.w - 30, v.h * 0.2, 'back')];
    },
  },
  'cover-passepartout': {
    slots: 1,
    build: (cs) => {
      const pad = 22, f = cs.front, v = cs.visible;
      const h = v.h * 0.62;
      return [img(f.x + pad, v.y + pad, f.w - 2 * pad, h), txt(f.x + pad, v.y + pad + h + 10, f.w - 2 * pad, 28, 'title'),
        txt(cs.spine.x, v.y + 15, cs.spine.w, v.h - 30, 'spine')];
    },
  },
  'cover-front-back': {
    slots: 2,
    build: (cs) => [img(cs.front.x, 0, cs.front.w + cs.bleed, cs.H), img(0, 0, cs.back.x + cs.back.w, cs.H),
      txt(cs.spine.x, cs.visible.y + 15, cs.spine.w, cs.visible.h - 30, 'spine')],
  },
};
// Front-panel helpers for the template covers.
const front = (cs) => ({ x: cs.front.x, y: cs.visible.y, w: cs.front.w, h: cs.visible.h });
const spineTxt = (cs) => txt(cs.spine.x, cs.visible.y + 15, cs.spine.w, cs.visible.h - 30, 'spine');
const backTxt = (cs) => txt(cs.back.x + cs.back.w * 0.12, cs.visible.y + cs.visible.h * 0.62, cs.back.w * 0.62, cs.visible.h * 0.2, 'back');
Object.assign(COVER_LAYOUTS, {
  // Photo as a plate in the canon block of the front, title set below its left edge.
  'cover-plate': {
    slots: 1,
    build: (cs) => {
      const f = front(cs);
      const b = { x: f.x + f.w / 9, y: f.y + f.h / 9, w: (f.w * 6) / 9, h: (f.h * 5.2) / 9 };
      return [img(b.x, b.y, b.w, b.h), txt(b.x, b.y + b.h + f.h * 0.045, b.w, f.h * 0.14, 'cover'), spineTxt(cs), backTxt(cs)];
    },
  },
  // Full-bleed front photo, title low on the left over the photo (template sets it white).
  'cover-year': {
    slots: 1,
    build: (cs) => {
      const f = front(cs);
      return [img(cs.front.x, 0, cs.front.w + cs.bleed, cs.H), txt(f.x + f.w * 0.09, f.y + f.h * 0.7, f.w * 0.8, f.h * 0.2, 'cover'), spineTxt(cs), backTxt(cs)];
    },
  },
  // Small photo high on the outer side, title low on the inner side: lots of cover material shows.
  'cover-minimal': {
    slots: 1,
    build: (cs) => {
      const f = front(cs);
      const w = f.w * 0.42;
      return [img(f.x + f.w - f.w / 9 - w, f.y + f.h / 9, w, w * 1.25), txt(f.x + f.w / 9, f.y + f.h * 0.74, f.w * 0.6, f.h * 0.16, 'cover'), spineTxt(cs), backTxt(cs)];
    },
  },
  // Type only on the front; a small plate on the back.
  'cover-typo': {
    slots: 1,
    build: (cs) => {
      const f = front(cs);
      const bk = { x: cs.back.x, y: cs.visible.y, w: cs.back.w, h: cs.visible.h };
      const pw = bk.w * 0.36;
      return [img(bk.x + (bk.w - pw) / 2, bk.y + bk.h * 0.2, pw, pw * 0.8), txt(f.x + f.w / 9, f.y + f.h * 0.16, f.w * 0.74, f.h * 0.4, 'cover'), spineTxt(cs)];
    },
  },
});
export const COVER_ORDER = ['cover-front', 'cover-wrap', 'cover-wrap-title', 'cover-front-title', 'cover-passepartout', 'cover-front-back', 'cover-plate', 'cover-year', 'cover-minimal', 'cover-typo'];

// Inside of a softcover (U2 and U3, printed as the second page of the cover file). The sheet lies
// face down: the inside of the front cover is on the left, the inside of the back cover on the right.
// It holds free text boxes, lines and colour areas; everything that draws a cover can draw insideOf(ed).
export const insideAllowed = (ed) => ed.binding !== 'hardcover' && (ed.cover?.mode || 'spread') !== 'none';
export const insideOf = (ed) => ({ ...ed, coverDesign: { slots: [], texts: [], ...(ed.coverInside || {}), layout: 'cover-blank' } });
export function insideUsed(ed) {
  const c = ed.coverInside;
  return !!c && insideAllowed(ed) && (!!c.boxes?.some((b) => b?.value?.trim()) || !!c.shapes?.length || (!!c.bg && c.bg.toLowerCase() !== '#ffffff'));
}

export function coverFrames(ed, aspectOf = () => null) {
  const cs = coverSpec(ed);
  const L = COVER_LAYOUTS[ed.coverDesign?.layout] || COVER_LAYOUTS['cover-front'];
  let k = 0, t = 0;
  const frames = L.build(cs).map((f) => (f.kind === 'image' ? { ...f, slot: k++ } : { ...f, text: t++ }));
  const sh = ed.coverDesign?.shapes;
  const all = [...appendShapes([], sh, cs.W, cs.H, false), ...frames, ...appendShapes([], sh, cs.W, cs.H, true)];
  appendBoxes(all, ed.coverDesign?.boxes, cs.W, cs.H);
  return { cs, frames: all };
}

// Layouts that hold the same number of photos as the page (for "shuffle").
export function alternativesFor(ed, ownerIndex) {
  const p = ed.pages[ownerIndex];
  const n = (p.slots || []).filter(Boolean).length;
  const spread = isSpreadPage(p);
  const ids = LAYOUT_ORDER.filter((id) => {
    const L = LAYOUTS[id];
    if ((L.group === 'spread') !== spread) return false;
    if (L.slots === 'auto') return n > 0;
    return L.slots === n && n > 0;
  });
  return ids;
}

// Page number position (mm, page coordinates) or null. Hidden on full-bleed and spread pages.
export function pageNumberFor(ed, i) {
  const mode = ed.pageNumbers || 'none';
  if (mode === 'none') return null;
  const p = ed.pages[i];
  const own = pageOwner(ed, i);
  if (own.spread) return null;
  if (p && (p.hideNumber || ['voll', 'zwei-randlos', 'halb-text', 'leer', 'atem', 'kapitel'].includes(p.layout))) return null;
  const side = i % 2 === 1 ? 'L' : 'R';
  const top = mode.startsWith('top');
  const y = top ? Math.max(9, (ed.safety || 5) + 4) : ed.h - Math.max(6, (ed.safety || 5) + 1);
  const m = Math.max(ed.margin ?? 12, (ed.safety || 5) + 2);
  // Numbers from page X (front matter without numbers), up to page Y, starting with any number.
  const from = Math.max(1, Math.round(num(ed.pageNumberFrom, 1))), to = Number(ed.pageNumberTo) > 0 ? Number(ed.pageNumberTo) : Infinity;
  if (i + 1 < from || i + 1 > to) return null;
  const text = String(Math.round(num(ed.pageNumberStart, 1)) + i + 1 - from);
  if (mode === 'center' || mode === 'top-center') return { text, x: ed.w / 2, y, align: 'center' };
  return side === 'L' ? { text, x: m, y, align: 'left' } : { text, x: ed.w - m, y, align: 'right' };
}

// Snap grid for free layouts (0.16): columns and rows inside the margins, gap in mm.
export function gridLines(ed, W, H) {
  const g = ed.layoutGrid;
  if (!g) return { xs: [], ys: [] };
  const cols = Math.min(24, Math.max(1, Math.round(num(g.cols, 1)))), rows = Math.min(24, Math.max(1, Math.round(num(g.rows, 1))));
  const gap = num(g.gap ?? ed.gap, 4), m = num(ed.margin, 12);
  const xs = [], ys = [];
  for (const x0 of W > ed.w * 1.5 ? [0, ed.w] : [0]) {
    const cw = (ed.w - 2 * m - (cols - 1) * gap) / cols;
    for (let c = 0; c < cols; c++) { const a = x0 + m + c * (cw + gap); xs.push(a, a + cw); }
  }
  const rh = (H - 2 * m - (rows - 1) * gap) / rows;
  for (let r = 0; r < rows; r++) { const a = m + r * (rh + gap); ys.push(a, a + rh); }
  return { xs, ys, cols, rows };
}

// Free text boxes (0.17): titles on photos, rotated text. They live above the layout in
// page.boxes / coverDesign.boxes (fractions of the page, spread or cover), so a layout change keeps
// them; each box carries its text and style like an entry of texts.
export function appendBoxes(out, boxes, W, H) {
  (Array.isArray(boxes) ? boxes : []).forEach((b, i) => {
    if (!b) return;
    out.push({ kind: 'text', role: typeof b.role === 'string' ? b.role : 'title', x: num(b.x, 0.3) * W, y: num(b.y, 0.4) * H, w: num(b.w, 0.4) * W, h: num(b.h, 0.12) * H, angle: num(b.angle, 0), box: i });
  });
  return out;
}
export const textOf = (c, f) => (f.box != null ? c?.boxes?.[f.box] : c?.texts?.[f.text]);

// Lines and colour areas (0.18): rect, ellipse or line, behind the photos (default) or in front.
export const SHAPE_TYPES = ['rect', 'ellipse', 'line'];
export function appendShapes(out, shapes, W, H, front = null) {
  (Array.isArray(shapes) ? shapes : []).forEach((s, i) => {
    if (!s || (front != null && !!s.front !== front)) return;
    out.push({ kind: 'shape', type: SHAPE_TYPES.includes(s.type) ? s.type : 'rect', x: num(s.x, 0.1) * W, y: num(s.y, 0.1) * H, w: num(s.w, 0.3) * W, h: num(s.h, 0.2) * H,
      angle: num(s.angle, 0), fill: s.fill || null, stroke: s.stroke || null, sw: num(s.sw, 0), opacity: num(s.opacity, 1), front: !!s.front, shape: i });
  });
  return out;
}

// Master pages (0.18): shapes and text boxes shown on every page that uses the master. Left pages
// mirror the master (outer stays outer) unless master.mirror is false. Placeholders: {page}, {pages}.
export function masterOf(ed, i) {
  const id = ed.pages[i]?.master ?? ed.master;
  return id ? (ed.masters || []).find((m) => m.id === id) || null : null;
}
export function masterText(ed, i, v) {
  const from = Math.max(1, Math.round(num(ed.pageNumberFrom, 1)));
  const nr = i + 1 >= from ? String(Math.round(num(ed.pageNumberStart, 1)) + i + 1 - from) : '';
  return String(v || '').replace(/\{page\}/g, nr).replace(/\{pages\}/g, String(ed.pages.length));
}
function masterParts(ed, ownerIndex, spread) {
  const out = [];
  let mi = 0;
  for (const [i, x0] of spread ? [[ownerIndex, 0], [ownerIndex + 1, ed.w]] : [[ownerIndex, 0]]) {
    if (i >= ed.pages.length) continue;
    const m = masterOf(ed, i);
    if (!m) continue;
    const flip = i % 2 === 1 && m.mirror !== false;
    const place = (f) => { if (flip) { f.x = ed.w - f.x - f.w; if (f.angle) f.angle = -f.angle; } f.x += x0; return f; };
    for (const s of appendShapes([], m.shapes, ed.w, ed.h)) out.push(place({ ...s, master: true }));
    for (const b of appendBoxes([], m.boxes, ed.w, ed.h)) {
      const src = m.boxes[b.box];
      const align = flip && src.align === 'left' ? 'right' : flip && src.align === 'right' ? 'left' : src.align;
      out.push(place({ ...b, box: undefined, master: true, mi: mi++, page: i, tx: { ...src, ...(align ? { align } : {}), value: masterText(ed, i, src.value) } }));
    }
  }
  return out;
}
