// 0.16 (competitor gaps from BookWright and Saal): flip photos, mirror layouts, arrange free frames,
// snap grid, page numbers from page X, photos dropped on a page (fitting layout / free frames).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-016-'));
process.env.BILLERBOOK_DATA = path.join(tmp, 'data');
process.env.BILLERBOOK_CACHE = path.join(tmp, 'cache');
const img = path.join(tmp, 'img'); fs.mkdirSync(img);
// Left half red, right half blue: a mirrored photo shows blue on the left.
const half = (c) => sharp({ create: { width: 1200, height: 1600, channels: 3, background: c } }).png().toBuffer();
for (let i = 0; i < 6; i++) {
  await sharp({ create: { width: 2400, height: 1600, channels: 3, background: '#000' } })
    .composite([{ input: await half('#d02020'), left: 0, top: 0 }, { input: await half('#2040d0'), left: 1200, top: 0 }]).jpeg().toFile(path.join(img, `p${i}.jpg`));
}
const { createProject, buildPool, saveProject } = await import('../lib/store.mjs');
const ops = await import('../public/lib/ops.js');
const { buildFrames, pageNumberFor, gridLines } = await import('../public/lib/layouts.js');
const { exportInterior } = await import('../lib/pdf.mjs');
const { renderSpread } = await import('../lib/preview.mjs');
const { checkProject } = await import('../public/lib/safe.js');

const p = await createProject({ name: 'v016', folder: img });
const pool = await buildPool(p);
const keys = pool.items.map((x) => x.key);
const aspectOf = (k) => { const it = pool.map.get(k); return it?.w ? it.w / it.h : null; };
const ed = p.editions[0];
ops.insertPages(p, ed.id, 0, 10);

// L1 flip: preview shows the mirrored photo, the PDF draws it with a mirrored matrix.
ops.setLayout(p, ed.id, 0, 'voll');
ops.placeImage(p, ed.id, 0, 0, keys[0]);
ops.updateSlot(p, ed.id, 0, 0, { flipH: true });
const jpg = await renderSpread(p, ed, pool.map, 0, 800, {});
const meta = await sharp(jpg).metadata();
const px = await sharp(jpg).extract({ left: Math.round(meta.width * 0.56), top: Math.round(meta.height / 2), width: 1, height: 1 }).raw().toBuffer();
assert.ok(px[2] > px[0], `left part of the flipped photo is blue (rgb ${[...px]})`);
const file = path.join(tmp, 'flip.pdf');
ed.subset = [0];
await exportInterior({ ed, pool: pool.map, file });
delete ed.subset;
assert.match(fs.readFileSync(file, 'latin1'), /q -\d+\.\d+ 0 0 \d+\.\d+ [\d.]+ [\d.]+ cm \/Im/, 'mirrored image matrix in the PDF');

// L2 mirror layout: margins stay (gutter inside), mirroring twice restores it.
ops.setLayout(p, ed.id, 1, 'zwei-gross-klein');
ops.addImages(p, ed.id, 1, keys.slice(0, 2));
const before = buildFrames(ed, 1, aspectOf);
ops.mirrorLayout(p, ed.id, 1);
const after = buildFrames(ed, 1, aspectOf);
const span = (fr) => [Math.min(...fr.map((f) => f.x)).toFixed(2), Math.max(...fr.map((f) => f.x + f.w)).toFixed(2)];
assert.deepEqual(span(after), span(before), 'outer and inner margins stay');
ops.mirrorLayout(p, ed.id, 1);
assert.deepEqual(buildFrames(ed, 1, aspectOf), before, 'mirroring twice restores the layout');
ops.mirrorLayout(p, ed.id, 1);
ops.setLayout(p, ed.id, 1, 'zwei-a');
assert.equal(ed.pages[1].mirror, undefined, 'a new layout starts unmirrored');

// L3 arrange free frames.
ops.setLayout(p, ed.id, 2, 'drei-oben');
ops.addImages(p, ed.id, 2, keys.slice(0, 3));
ops.toFreeLayout(p, ed.id, 2, aspectOf);
const fr = ed.pages[2].frames;
fr[0].x = 0.1; fr[1].x = 0.3; fr[2].x = 0.5; fr.forEach((f) => { f.w = 0.15; });
ops.alignFreeFrames(p, ed.id, 2, [0, 1, 2], 'top');
assert.equal(new Set(fr.map((f) => f.y.toFixed(4))).size, 1, 'aligned to one top edge');
fr[2].x = 0.7;
ops.distributeFreeFrames(p, ed.id, 2, [0, 1, 2], 'h');
assert.ok(Math.abs((fr[1].x - fr[0].x - fr[0].w) - (fr[2].x - fr[1].x - fr[1].w)) < 1e-9, 'equal gaps');
ops.alignFreeFrames(p, ed.id, 2, [1], 'hcenter');
assert.ok(Math.abs(fr[1].x + fr[1].w / 2 - 0.5) < 1e-9, 'one frame centres on the page');
const k2 = ed.pages[2].slots[2].key;
const r = ops.moveFreeFrame(p, ed.id, 2, 2, 'back');
assert.deepEqual([r.index, r.kind, r.slot], [0, 'image', 0]);
assert.equal(ed.pages[2].slots[0].key, k2, 'the photo moves with its frame');
assert.throws(() => ops.alignFreeFrames(p, ed.id, 1, [0], 'left'), /free layout/);

// Free layout from a page with cell padding: the padding is not applied twice.
ops.setLayout(p, ed.id, 3, 'zwei-a'); ops.addImages(p, ed.id, 3, keys.slice(0, 2));
ops.updateSlot(p, ed.id, 3, 0, { inset: 5 });
const padded = buildFrames(ed, 3, aspectOf)[0].w;
ops.toFreeLayout(p, ed.id, 3, aspectOf);
assert.ok(Math.abs(buildFrames(ed, 3, aspectOf)[0].w - padded) < 1e-6, 'padding once after converting to free frames');

// L4 snap grid.
ed.layoutGrid = { cols: 3, rows: 2 };
const g = gridLines(ed, ed.w, ed.h);
assert.equal(g.xs.length, 6); assert.equal(g.ys.length, 4);
assert.ok(Math.abs(g.xs[0] - (ed.margin ?? 12)) < 1e-9 && Math.abs(g.xs[5] - (ed.w - (ed.margin ?? 12))) < 1e-9, 'grid sits inside the margins');

// L5 page numbers from page 5, starting with 1, up to page 9.
ed.pageNumbers = 'outer'; ed.pageNumberFrom = 5; ed.pageNumberStart = 1; ed.pageNumberTo = 9;
for (const i of [3, 4, 5, 8, 9]) if (!ed.pages[i].slots?.some(Boolean)) ops.setLayout(p, ed.id, i, 'zwei-a');
assert.equal(pageNumberFor(ed, 3), null, 'front matter without number');
assert.equal(pageNumberFor(ed, 4).text, '1');
assert.equal(pageNumberFor(ed, 8).text, '5');
assert.equal(pageNumberFor(ed, 9), null, 'no number after page 9');

// L6 drop: fitting layout, free frames.
const res = ops.addImagesSuggested(p, ed.id, 6, keys.slice(0, 2), aspectOf);
assert.ok(res.layout && res.layout !== 'leer'); assert.equal(ed.pages[6].slots.filter(Boolean).length, 2);
ops.addFreeImages(p, ed.id, 7, [keys[4]], { x: 0.5, y: 0.5 }, aspectOf);
const f7 = buildFrames(ed, 7, aspectOf).filter((f) => f.kind === 'image');
assert.equal(ed.pages[7].layout, 'frei'); assert.equal(ed.pages[7].slots[f7.length - 1].key, keys[4]);
const last = ed.pages[7].frames.at(-1);
assert.ok(Math.abs(last.x + last.w / 2 - 0.5) < 0.01, 'frame centred on the drop point');

// Validation.
assert.equal(checkProject(p).length, 0, 'clean project validates');
const bad = structuredClone(p);
bad.editions[0].pages[0].slots[0].flipH = 'yes';
bad.editions[0].layoutGrid = { cols: 99 };
bad.editions[0].pageNumberFrom = -3;
assert.equal(checkProject(bad).length, 3);
await saveProject(p);

// API: the pool-aware ops.
const { start } = await import('../server.mjs');
const srv = await start({ port: 0 });
const base = `http://127.0.0.1:${srv.address().port}`;
const call = async (op, args) => (await fetch(`${base}/api/project/${p.id}/op`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op, args }) })).json();
let out = await call('addImagesSuggested', { edition: ed.id, page: 5, keys: keys.slice(0, 3) });
assert.equal(out.project.editions[0].pages[5].slots.filter(Boolean).length, 3);
out = await call('mirrorLayout', { edition: ed.id, page: 5 });
assert.equal(out.result.mirrored, true);
out = await call('addFreeImages', { edition: ed.id, page: 99, keys: [keys[0]] });
assert.match(out.error, /no page/);
srv.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('ok 0.16: flip in preview and PDF, mirror layout keeps the gutter, align/distribute/order free frames, grid, page numbers from page X, drop with fitting layout or free frames, validation, API');
process.exit(0);
