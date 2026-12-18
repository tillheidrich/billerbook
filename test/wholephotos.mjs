// Portrait photos in landscape frames are shown whole (and the other way round), also after the
// book changes between landscape and portrait. Choices made by hand stay.
import assert from 'node:assert/strict';
import * as ops from '../public/lib/ops.js';

const aspects = { p: 2 / 3, l: 3 / 2, q: 1 };
const aspectOf = (k) => aspects[k] ?? null;
const pr = ops.newProject('T');
const hc = ops.addEdition(pr, { name: 'HC', provider: 'wmd', format: 'hc-a4-quer' });
assert.equal(hc.wholePhotos, true, 'on for new editions');
ops.insertPages(pr, hc.id, 0, 4, 'voll');
const fit = (e) => ops.fitWholePhotos(pr, e.id, aspectOf);
['p', 'l', 'q', 'p'].forEach((k, i) => ops.placeImage(pr, hc.id, i, 0, k));
fit(hc);
const fits = (e) => e.pages.slice(0, 4).map((x) => x.slots[0].fit || 'fill').join();
assert.equal(fits(hc), 'contain,fill,fill,contain');

// Fill by hand wins and stays.
ops.updateSlot(pr, hc.id, 3, 0, { fit: null }); fit(hc);
assert.equal(fits(hc), 'contain,fill,fill,fill');
// Own crop wins.
ops.updateSlot(pr, hc.id, 0, 0, { zoom: 1.4 }); fit(hc);
assert.equal(hc.pages[0].slots[0].fit, undefined);
ops.updateSlot(pr, hc.id, 0, 0, { zoom: null }); fit(hc);
assert.equal(hc.pages[0].slots[0].fit, 'contain');

// Landscape hardcover -> portrait softcover: now the landscape photo is the one shown whole.
const sc = ops.addEdition(pr, { name: 'SC', provider: 'wmd', format: 'sc-a4-hoch', copyFrom: hc.id }); fit(sc);
assert.equal(fits(sc), 'fill,contain,fill,fill');
assert.equal(fits(hc), 'contain,fill,fill,fill', 'the hardcover keeps its own state');
// And back in place.
ops.updateEdition(pr, sc.id, { format: 'hc-a4-quer' }); fit(sc);
assert.equal(fits(sc), 'contain,fill,fill,fill');

// Switched off: cropped again. Editions from before 0.19 have no setting and keep their look.
ops.updateEdition(pr, sc.id, { wholePhotos: false }); fit(sc);
assert.equal(fits(sc), 'fill,fill,fill,fill');
delete hc.wholePhotos; hc.pages[0].slots[0] = { key: 'p' }; fit(hc);
assert.equal(hc.pages[0].slots[0].fit, undefined);
console.log('ok - portrait photos whole in landscape frames and vice versa, through format changes');

// Own capture dates for film scans
assert.deepEqual(ops.setPhotoDates(pr, { 'lr:A': '2026-03-28', 'lr:B': '2026-03-28T14:30' }), { changed: 2 });
assert.deepEqual(pr.photoDates, { 'lr:A': '2026-03-28T12:00:00', 'lr:B': '2026-03-28T14:30:00' });
ops.setPhotoDates(pr, { 'lr:A': null, 'lr:B': null }); assert.equal(pr.photoDates, undefined);
assert.throws(() => ops.setPhotoDates(pr, { 'lr:A': '28.03.2026' }));
assert.throws(() => ops.setPhotoDates(pr, { __x: '2026-03-28' }));
console.log('ok - own capture dates');
