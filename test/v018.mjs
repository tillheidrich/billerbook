// 0.18: lines and colour areas, turned photos, master pages (and multi-frame moves in the UI test).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-018-'));
process.env.BILLERBOOK_DATA = path.join(tmp, 'data');
process.env.BILLERBOOK_CACHE = path.join(tmp, 'cache');
const img = path.join(tmp, 'img'); fs.mkdirSync(img);
for (let i = 0; i < 3; i++) await sharp({ create: { width: 2400, height: 1600, channels: 3, background: '#303030' } }).jpeg().toFile(path.join(img, `p${i}.jpg`));
const { createProject, buildPool, saveProject } = await import('../lib/store.mjs');
const ops = await import('../public/lib/ops.js');
const { buildFrames } = await import('../public/lib/layouts.js');
const { exportInterior } = await import('../lib/pdf.mjs');
const { renderPage } = await import('../lib/preview.mjs');
const { exportIdml } = await import('../lib/idml.mjs');
const { checkProject } = await import('../public/lib/safe.js');
const count = async (jpg, test) => { const { data, info } = await sharp(jpg).raw().toBuffer({ resolveWithObject: true }); let n = 0; for (let i = 0; i < data.length; i += info.channels) if (test(data[i], data[i + 1], data[i + 2])) n++; return n; };

const p = await createProject({ name: 'v018', folder: img });
const pool = await buildPool(p);
const keys = pool.items.map((x) => x.key);
const ed = p.editions[0];
ed.colorMode = 'rgb';
ops.insertPages(p, ed.id, 0, 6);

// Shapes: behind the photo, in front, drawing order.
ops.setLayout(p, ed.id, 0, 'voll'); ops.placeImage(p, ed.id, 0, 0, keys[0]);
ops.addShape(p, ed.id, { page: 0 }, { type: 'rect', fill: '#00ff00', x: 0, y: 0, w: 1, h: 1 });
ops.addShape(p, ed.id, { page: 0 }, { type: 'ellipse', fill: '#ff0000', front: true, x: 0.3, y: 0.3, w: 0.4, h: 0.4 });
ops.addShape(p, ed.id, { page: 0 }, { type: 'line', stroke: '#0000ff', sw: 2, front: true, angle: 20 });
const fr = buildFrames(ed, 0);
const kinds = fr.map((f) => (f.kind === 'shape' ? (f.front ? 'S+' : 'S-') : f.kind));
assert.deepEqual(kinds, ['S-', 'image', 'S+', 'S+'], 'back shape, photo, front shapes');
let jpg = await renderPage(p, ed, pool.map, 0, 600, {});
assert.ok(await count(jpg, (r, g, b) => r > 200 && g < 60 && b < 60) > 500, 'red ellipse in front of the photo');
assert.equal(await count(jpg, (r, g, b) => g > 200 && r < 60 && b < 60), 0, 'green area hidden behind the full-bleed photo');
ops.setLayout(p, ed.id, 2, 'leer');
ops.addShape(p, ed.id, { page: 2 }, { type: 'rect', fill: '#00ff00', x: 0.1, y: 0.1, w: 0.5, h: 0.5, opacity: 0.8 });
jpg = await renderPage(p, ed, pool.map, 2, 600, {});
assert.ok(await count(jpg, (r, g, b) => g > 150 && r < 120 && b < 120) > 1000, 'colour area on an empty page');

// Turned photo in a free layout.
ops.setLayout(p, ed.id, 4, 'voll'); ops.placeImage(p, ed.id, 4, 0, keys[1]);
ops.toFreeLayout(p, ed.id, 4);
ops.updateFreeFrame(p, ed.id, 4, 0, { x: 0.25, y: 0.25, w: 0.5, h: 0.5, angle: 30 });
assert.equal(buildFrames(ed, 4).find((f) => f.kind === 'image').angle, 30);
await renderPage(p, ed, pool.map, 4, 600, {});

// PDF: shapes as vectors, the turned photo in a turned coordinate system.
const file = path.join(tmp, 'v018.pdf');
ed.subset = [0, 2, 4];
await exportInterior({ ed, pool: pool.map, file });
delete ed.subset;
const pdf = fs.readFileSync(file, 'latin1');
assert.match(pdf, /0(\.0+)? 1(\.0+)? 0(\.0+)? rg/, 'green area filled');
assert.match(pdf, /0(\.0+)? 0(\.0+)? 1(\.0+)? RG [\d.]+ w 0 J/, 'blue line stroked');
assert.match(pdf, /0\.866025 -0\.500000 0\.500000 0\.866025 [\d.]+ [\d.]+ cm/, 'photo turned by 30°');

// Master page: running head with {page}, mirrored on left pages, a line.
const mid = ops.addMaster(p, ed.id, 'Text');
ops.addTextBox(p, ed.id, { master: mid }, { x: 0.7, y: 0.03, w: 0.25, h: 0.05, value: 'Seite {page} von {pages}' });
ops.setTextProps(p, ed.id, { master: mid, box: true }, 0, { align: 'left', size: 9 });
ops.addShape(p, ed.id, { master: mid }, { type: 'line', x: 0.05, y: 0.08, w: 0.9, h: 0.01, stroke: '#888888' });
ops.setPageMaster(p, ed.id, { id: mid, scope: 'default' });
ops.setPageMaster(p, ed.id, { page: 5, id: 'none' });
const right = buildFrames(ed, 2).filter((f) => f.master), left = buildFrames(ed, 3).filter((f) => f.master);
const rt = right.find((f) => f.kind === 'text'), lt = left.find((f) => f.kind === 'text');
assert.equal(rt.tx.value, `Seite 3 von ${ed.pages.length}`);
assert.ok(Math.abs(lt.x - (ed.w - rt.x - rt.w)) < 1e-9 && lt.tx.align === 'right', 'mirrored on the left page, alignment flipped');
assert.equal(buildFrames(ed, 5).filter((f) => f.master).length, 0, '"none" switches the master off');
assert.ok(buildFrames(ed, 2).findIndex((f) => f.master && f.kind === 'shape') < buildFrames(ed, 2).findIndex((f) => f.kind !== 'shape'), 'master shapes underneath');

// IDML: oval, line, turned photo frame.
await saveProject(p);
const r = await exportIdml({ project: p, ed, pool: pool.map, dir: tmp, base: 'b' });
const xml = execFileSync('unzip', ['-Z1', r.file]).toString().split('\n').filter((f) => /Spread_/.test(f)).map((f) => execFileSync('unzip', ['-p', r.file, f]).toString()).join('');
assert.match(xml, /<Oval /); assert.match(xml, /<GraphicLine /); assert.match(xml, /ItemTransform="0\.866\d* 0\.5\d* -0\.5\d* 0\.866/);

// Validation, API text for master frames, removing a master.
assert.equal(checkProject(p).length, 0);
const bad = structuredClone(p);
bad.editions[0].pages[0].shapes[0].type = 'star'; bad.editions[0].masters[0].id = '../x'; bad.editions[0].pages[4].frames[0].angle = 'x';
assert.equal(checkProject(bad).length, 3);
const { start } = await import('../server.mjs');
const srv = await start({ port: 0 });
const res = await fetch(`http://127.0.0.1:${srv.address().port}/api/project/${p.id}/text.svg?edition=${ed.id}&page=2&frame=0&mf=1`);
assert.equal(res.status, 200); assert.match(await res.text(), /<path d="M/);
srv.close();
ops.removeMaster(p, ed.id, mid);
assert.equal(ed.master, undefined); assert.equal(buildFrames(ed, 2).filter((f) => f.master).length, 0);
fs.rmSync(tmp, { recursive: true, force: true });
console.log('ok 0.18: shapes behind/in front of photos (preview, PDF, IDML), turned photos, master pages with {page}, mirroring, none, validation, API');
process.exit(0);
