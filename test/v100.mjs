// 1.0: the year book choices that made the printed 2026 book: chosen pairs, facing photos,
// chosen double pages. Every photo stays in the book exactly once.
import assert from 'node:assert/strict';
import * as ops from '../public/lib/ops.js';

const at = (min) => new Date(Date.parse('2026-01-01T10:00:00Z') + min * 60e3).toISOString().slice(0, 19);
const P = (key, min, w = 3000, h = 2000) => ({ key, name: key, time: at(min), w, h });
const used = (ed) => ed.pages.flatMap((p) => p.slots.filter(Boolean).map((s) => s.key));

const pr = ops.newProject('T');
const ed = ops.addEdition(pr, { provider: 'wmd', format: 'hc-a4-quer' });
const items = [];
for (let i = 0; i < 40; i++) items.push(P(`p${i}`, i * 30));
const r = ops.autoFill(pr, ed.id, items, {
  style: 'yearbook', replace: true, pad: true,
  pairList: [['p5', 'p6']], facing: [['p12', 'p13']], spreads: ['p20'],
});
assert.deepEqual([...used(ed)].sort(), items.map((x) => x.key).sort(), 'every photo exactly once');
const pageOf = (k) => ed.pages.findIndex((p) => p.slots.some((s) => s?.key === k));
assert.equal(pageOf('p5'), pageOf('p6'), 'chosen pair shares a page');
assert.equal(ed.pages[pageOf('p5')].layout, 'paar');
const a = pageOf('p12'), b = pageOf('p13');
assert.equal(b, a + 1, 'facing photos on neighbouring pages');
assert.equal(a % 2, 1, 'facing photos start on a left page');
assert.equal(ed.pages[pageOf('p20')].layout, 'dps-voll', 'chosen photo gets a double page');
assert.equal(pageOf('p20') % 2, 1, 'double page starts on the left');
assert.equal(r.pairs, 1, 'with a pair list only the chosen pairs');
console.log('v100 ok: chosen pairs, facing photos, double pages');
