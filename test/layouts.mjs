// Every layout, on landscape and portrait formats, left and right pages, with landscape and portrait
// photos: frames stay on the page, photo frames do not overlap, the number of photo frames matches
// the layout's slot count, and suggestions/auto variants work (0.14 layout panel).
import assert from 'node:assert/strict';
import { LAYOUTS, LAYOUT_ORDER, layoutCtx, suggestLayouts, autoVariants } from '../public/lib/layouts.js';

const formats = [{ w: 297, h: 210 }, { w: 210, h: 297 }, { w: 210, h: 210 }, { w: 170, h: 240 }];
const photoSets = [[1.5, 1.5, 1.5], [0.667, 0.667, 0.667], [1.5, 0.667, 1.33]];
let checked = 0;
const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

for (const fmt of formats) {
  const ed = { ...fmt, margin: 12, gutter: 6, gap: 4, pages: [{ layout: 'auto', slots: [] }, { layout: 'auto', slots: [] }, { layout: 'auto', slots: [] }] };
  for (const id of LAYOUT_ORDER) {
    const L = LAYOUTS[id];
    const spread = L.group === 'spread';
    for (const owner of spread ? [1] : [1, 2]) {
      for (const base of photoSets) {
        const n = L.slots === 'auto' ? 3 : L.slots;
        const aspects = Array.from({ length: n }, (_, i) => base[i % base.length]);
        const c = layoutCtx(ed, owner, aspects, spread);
        const frames = L.build(c);
        const ims = frames.filter((f) => f.kind === 'image');
        const where = `${id} ${fmt.w}x${fmt.h} page ${owner} photos ${base}`;
        if (typeof L.slots === 'number') assert.equal(ims.length, L.slots, `${where}: ${ims.length} photo frames`);
        for (const f of frames) {
          for (const k of ['x', 'y', 'w', 'h']) assert.ok(Number.isFinite(f[k]), `${where}: ${k} not finite`);
          assert.ok(f.w > 3 && f.h > 3, `${where}: frame too small ${f.w.toFixed(1)}×${f.h.toFixed(1)}`);
          assert.ok(f.x >= -0.01 && f.y >= -0.01 && f.x + f.w <= c.W + 0.01 && f.y + f.h <= c.H + 0.01, `${where}: frame off the page`);
        }
        for (let i = 0; i < ims.length; i++) for (let j = i + 1; j < ims.length; j++) assert.ok(overlap(ims[i], ims[j]) < 1, `${where}: frames ${i} and ${j} overlap`);
        checked++;
      }
    }
  }
  // Suggestions: right count, sorted, auto variants distinct; no spreads on right pages.
  for (const n of [1, 2, 3, 4, 5]) {
    const aspects = Array.from({ length: n }, (_, i) => (i % 2 ? 0.667 : 1.5));
    const sug = suggestLayouts(ed, 2, aspects);
    assert.ok(sug.length > 0, `${fmt.w}x${fmt.h}: suggestions for ${n} photos`);
    for (const s of sug) {
      assert.ok(LAYOUTS[s.id].group !== 'spread', 'no spreads on a right page');
      if (s.id !== 'auto') assert.equal(LAYOUTS[s.id].slots, n);
    }
    for (let i = 1; i < sug.length; i++) assert.ok(sug[i - 1].score >= sug[i].score);
    const left = suggestLayouts(ed, 1, aspects, { limit: 40 });
    if (n <= 2) assert.ok(left.some((s) => LAYOUTS[s.id].group === 'spread'), `${fmt.w}x${fmt.h}: spreads suggested on a left page for ${n}`);
  }
  const v = autoVariants(ed, 2, [1.5, 0.667, 1.5, 1.5]);
  assert.ok(v.length >= 2, 'several auto variants for four photos');
  assert.equal(new Set(v.map((x) => JSON.stringify(x.frames))).size, v.length, 'variants are distinct');
}
// A portrait photo on a portrait-friendly single layout should beat a full-bleed landscape crop.
const edL = { w: 297, h: 210, margin: 12, gutter: 6, gap: 4, pages: [{}, {}, {}] };
const top = suggestLayouts(edL, 2, [0.667])[0];
assert.notEqual(top.id, 'voll', 'portrait photo on a landscape page: not cropped to full bleed first');
console.log(`ok layouts: ${LAYOUT_ORDER.length} layouts × formats × pages × photo sets (${checked} builds) on the page, no overlaps; suggestions and auto variants`);
