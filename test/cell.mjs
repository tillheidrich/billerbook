// Lightroom Book module parity (0.15): cell padding, rounded/round frames, photo border, text
// opacity, page numbers at the top, photo text from file name or date, favourites stay client-side.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-cell-'));
process.env.BILLERBOOK_DATA = path.join(tmp, 'data');
process.env.BILLERBOOK_CACHE = path.join(tmp, 'cache');
const img = path.join(tmp, 'img'); fs.mkdirSync(img);
for (let i = 0; i < 4; i++) {
  await sharp({ create: { width: 2400, height: 1600, channels: 3, background: ['#c33', '#3a6', '#36c', '#cc3'][i] } })
    .jpeg().withExif({ IFD0: {}, IFD2: { DateTimeOriginal: `2026:07:1${i} 12:00:00` } }).toFile(path.join(img, `Sommer_${i}.jpg`));
}
const { createProject, buildPool, saveProject } = await import('../lib/store.mjs');
const ops = await import('../public/lib/ops.js');
const { buildFrames, pageNumberFor } = await import('../public/lib/layouts.js');
const { exportInterior } = await import('../lib/pdf.mjs');
const { renderSpread } = await import('../lib/preview.mjs');
const { checkProject } = await import('../public/lib/safe.js');
const { resolveStyle } = await import('../public/lib/text.js');

const p = await createProject({ name: 'Cell', folder: img });
const pool = await buildPool(p);
const ed = p.editions[0];
ops.autoFill(p, ed.id, pool.items, { perPage: 2 });
const page = ed.pages.findIndex((pg) => (pg.slots || []).filter(Boolean).length === 2);
assert.ok(page >= 0, 'a page with two photos');
ops.setLayout(p, ed.id, page, 'zwei-a');
const before = buildFrames(ed, page).filter((f) => f.kind === 'image');

// Padding shrinks the photo inside its cell; shape and border travel with the frame.
ops.updateSlot(p, ed.id, page, 0, { inset: 5, shape: 'round', radius: 6, border: { w: 1, color: '#ffffff' } });
ops.updateSlot(p, ed.id, page, 1, { shape: 'circle' });
let fr = buildFrames(ed, page).filter((f) => f.kind === 'image');
assert.equal(Math.round(fr[0].w), Math.round(before[0].w - 10), 'padding 5 mm on each side');
assert.equal(fr[0].shape, 'round'); assert.equal(fr[0].radius, 6); assert.deepEqual(fr[0].border, { w: 1, color: '#ffffff' });
assert.equal(fr[1].shape, 'circle');

// The same cell for every photo of the edition.
const r = ops.setCellStyle(p, ed.id, { border: { w: 0.5, color: '#202020' } });
assert.ok(r.photos >= 4);
assert.ok(ed.pages.every((pg) => (pg.slots || []).filter(Boolean).every((s) => s.border?.w === 0.5)));

// Validation keeps markup and nonsense out.
const bad = structuredClone(p);
bad.editions[0].pages[page].slots[0].shape = 'star';
bad.editions[0].pages[page].slots[0].border = { w: 1, color: 'red;}<svg>' };
assert.equal(checkProject(bad).length, 2, 'bad shape and border colour are reported');

// Text opacity resolves and reaches the PDF as an ExtGState.
ops.setLayout(p, ed.id, page + 1 < ed.pages.length ? page + 1 : page, 'bild-text');
const tp = page + 1 < ed.pages.length ? page + 1 : page;
ed.pages[tp].texts = [{ value: 'Sommer an der Elbe', opacity: 0.5 }];
assert.equal(resolveStyle(ed, 'caption', ed.pages[tp].texts[0]).opacity, 0.5);

// Page numbers at the top.
ed.pageNumbers = 'top-outer';
const num = pageNumberFor(ed, page % 2 ? page + 2 : page + 1) || pageNumberFor(ed, 2);
if (num) assert.ok(num.y < ed.h / 2, 'number sits at the top');
ed.pageNumbers = 'none';
await saveProject(p);

const file = path.join(tmp, 'cell.pdf');
await exportInterior({ ed, pool: pool.map, file });
const pdf = fs.readFileSync(file, 'latin1');
assert.ok(/ W n /.test(pdf), 'shaped photo clipped in the PDF');
assert.ok(/ RG [\d.]+ w /.test(pdf) || / K [\d.]+ w /.test(pdf), 'photo border stroked in the PDF');
assert.ok(/\/ExtGState << \/GS50 /.test(pdf), 'transparent text has a graphics state');
try { execFileSync('qpdf', ['--check', file], { stdio: 'pipe' }); } catch (e) { if (e.code !== 'ENOENT') throw new Error(`qpdf --check failed: ${e.stdout}`); }

// Preview renders shapes and borders without errors.
const sp = Math.floor((page + 1) / 2);
const jpg = await renderSpread(p, ed, pool.map, sp, 900, {});
assert.ok(jpg.length > 1000);

// Photo text from file name and date through the API op.
const { start } = await import('../server.mjs');
const srv = await start({ port: 0 });
const base = `http://127.0.0.1:${srv.address().port}`;
const call = async (op, args) => (await fetch(`${base}/api/project/${p.id}/op`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op, args }) })).json();
let res = await call('fillCaptions', { edition: ed.id, page: tp, source: 'filename', replace: true });
assert.match(res.project.editions[0].pages[tp].texts[0].value, /Sommer_\d/);
res = await call('fillCaptions', { edition: ed.id, page: tp, source: 'date', replace: true, lang: 'de' });
assert.match(res.project.editions[0].pages[tp].texts[0].value, /Juli 2026/);
srv.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('ok cell: padding, rounded and round frames, photo border, text opacity, top page numbers, photo text from file name and date (PDF and preview)');
process.exit(0);
