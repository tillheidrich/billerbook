// Auto layout "yearbook": whole photos in time order, large and framed in turn, two photos of one
// moment together, wide photos across both pages.
import assert from 'node:assert/strict';
import * as ops from '../public/lib/ops.js';
import { buildFrames } from '../public/lib/layouts.js';

const at = (min) => new Date(Date.parse('2026-01-01T10:00:00Z') + min * 60e3).toISOString().slice(0, 19);
const P = (key, min, w = 3000, h = 2000, name = key) => ({ key, name, time: at(min), w, h });
const used = (ed) => ed.pages.flatMap((p) => p.slots.filter(Boolean).map((s) => s.key));

for (const [format, landscape] of [['hc-a4-quer', true], ['sc-a4-hoch', false]]) {
  const pr = ops.newProject('T');
  const ed = ops.addEdition(pr, { provider: 'wmd', format });
  const items = [];
  for (let i = 0; i < 60; i++) items.push(P(`p${i}`, i * 45, ...(i % 4 === 3 ? [2000, 3000] : [3000, 2000])));
  items[20] = P('pano', 20 * 45, 8064, 4536); items[21] = P('pano2', 21 * 45, 8064, 4536);
  items.splice(40, 0, P('a', 1790, 2000, 3000), P('b', 1791, 2000, 3000));
  const r = ops.autoFill(pr, ed.id, items, { style: 'yearbook', replace: true, pad: true });
  const sorted = [...items].sort((a, b) => a.time.localeCompare(b.time)).map((x) => x.key);
  assert.deepEqual([...used(ed)].sort(), [...sorted].sort(), 'every photo exactly once');
  const order = used(ed); // time order, except that one photo may go ahead of a double page
  assert.ok(order.every((k, i) => Math.abs(sorted.indexOf(k) - i) <= 1), 'time order');
  assert.equal(r.panoramas, 1, 'one double page, the second wide photo right after it stays single');
  const d = ed.pages.findIndex((p) => p.layout === 'dps-voll');
  assert.equal(d % 2, 1, 'double pages start on the left');
  assert.equal(r.pairs > 0, landscape, 'pairs on landscape pages only');
  // Spreads: never two framed singles, hardly two large ones.
  let both = 0;
  for (let i = 1; i + 1 < r.pages; i += 2) {
    const [x, y] = [ed.pages[i].layout, ed.pages[i + 1].layout];
    assert.ok(!(x === 'gerahmt' && y === 'gerahmt'), `spread ${i}`);
    if (x === 'gross' && y === 'gross') both++;
  }
  assert.equal(both, 0);
  assert.equal(ed.pages.length % (ed.pageStep || 2), 0, 'filled up to the page step');
}

// Frames: whole photo, inside the page, right proportions, also for pairs.
const ctx = { w: 297, h: 210, margin: 12, gutter: 18, gap: 4 };
const aspects = { l: 1.5, p: 2 / 3 };
for (const size of [ctx, { ...ctx, w: 210, h: 297 }]) for (const [layout, keys] of [['gross', 'l'], ['gross', 'p'], ['gerahmt', 'l'], ['gerahmt', 'p'], ['paar', 'll'], ['paar', 'pp'], ['paar', 'lp']]) {
  const pr = ops.newProject('T'); const ed = ops.addEdition(pr, { provider: 'wmd', format: 'hc-a4-quer' }); Object.assign(ed, size);
  ops.insertPages(pr, ed.id, 0, 2, layout);
  [...keys].forEach((k, i) => ops.placeImage(pr, ed.id, 1, i, k));
  const built = buildFrames(ed, 1, (k) => aspects[k]); const frames = built.frames || built;
  const im = frames.filter((f) => f.kind === 'image');
  assert.equal(im.length, keys.length);
  im.forEach((f, i) => {
    assert.ok(Math.abs(f.w / f.h - aspects[keys[i]]) < 0.01, `${layout} ${keys} keeps the proportions`);
    assert.ok(f.x >= -0.01 && f.y >= -0.01 && f.x + f.w <= ed.w + 0.01 && f.y + f.h <= ed.h + 0.01, `${layout} ${keys} on the page`);
  });
  if (layout === 'gross') assert.ok(im[0].w > ed.w - 0.01 || im[0].h > ed.h - 0.01, 'runs off two edges');
}
console.log('yearbook ok');
