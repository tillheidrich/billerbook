// 0.17: free text boxes on pages and the cover (above photos, rotated, kept on layout changes).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-017-'));
process.env.BILLERBOOK_DATA = path.join(tmp, 'data');
process.env.BILLERBOOK_CACHE = path.join(tmp, 'cache');
const img = path.join(tmp, 'img'); fs.mkdirSync(img);
for (let i = 0; i < 3; i++) await sharp({ create: { width: 2400, height: 1600, channels: 3, background: '#405060' } }).jpeg().toFile(path.join(img, `p${i}.jpg`));
const { createProject, buildPool, saveProject } = await import('../lib/store.mjs');
const ops = await import('../public/lib/ops.js');
const { buildFrames, coverFrames } = await import('../public/lib/layouts.js');
const { textFrameCommands } = await import('../lib/fonts.mjs');
const { resolveStyle } = await import('../public/lib/text.js');
const { exportInterior } = await import('../lib/pdf.mjs');
const { renderCover } = await import('../lib/preview.mjs');
const { exportIdml } = await import('../lib/idml.mjs');
const { checkProject } = await import('../public/lib/safe.js');

const p = await createProject({ name: 'v017', folder: img });
const pool = await buildPool(p);
const keys = pool.items.map((x) => x.key);
const ed = p.editions[0];
ed.colorMode = 'rgb';
ops.insertPages(p, ed.id, 0, 4);

// A title box on a full-bleed photo, turned 90°.
ops.setLayout(p, ed.id, 0, 'voll'); ops.placeImage(p, ed.id, 0, 0, keys[0]);
const i0 = ops.addTextBox(p, ed.id, { page: 0 }, { x: 0.1, y: 0.4, w: 0.8, h: 0.15, value: 'Glasshouses', angle: 90 });
ops.setTextProps(p, ed.id, { page: 0, box: true }, i0, { color: '#ff0000', size: 40 });
let fr = buildFrames(ed, 0).filter((f) => f.box != null);
assert.equal(fr.length, 1); assert.equal(fr[0].angle, 90); assert.equal(fr[0].kind, 'text');
// The box sits after (above) the photo frame.
const all = buildFrames(ed, 0);
assert.ok(all.findIndex((f) => f.box != null) > all.findIndex((f) => f.kind === 'image'), 'text box drawn above the photo');
// A layout change keeps the box; converting to free frames does not swallow it.
ops.setLayout(p, ed.id, 0, 'zwei-a');
assert.equal(ed.pages[0].boxes.length, 1);
ops.toFreeLayout(p, ed.id, 0);
assert.ok(ed.pages[0].frames.every((f) => f.kind !== 'text' || !('box' in f)) && ed.pages[0].frames.length === 2, 'free frames without the box');
ops.setLayout(p, ed.id, 0, 'voll');

// Rotation turns the outlines around the frame centre: a 90° line becomes tall.
const st = resolveStyle(ed, 'title', { size: 30 });
const box = { x: 0, y: 0, w: 120, h: 20 };
const bbox = (cmds) => { const xs = cmds.flatMap((c) => [c.x, c.x1, c.x2]).filter(Number.isFinite), ys = cmds.flatMap((c) => [c.y, c.y1, c.y2]).filter(Number.isFinite); return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)]; };
const [w0, h0] = bbox(textFrameCommands(p, st, 'Glasshouses', box).cmds);
const [w9, h9] = bbox(textFrameCommands(p, st, 'Glasshouses', box, { angle: 90 }).cmds);
assert.ok(w0 > h0 && h9 > w9 && Math.abs(w0 - h9) < 0.5, `rotated outlines (${w0.toFixed(1)}×${h0.toFixed(1)} → ${w9.toFixed(1)}×${h9.toFixed(1)})`);

// Print PDF: the red box text is in the page content.
const file = path.join(tmp, 'boxes.pdf');
ed.subset = [0];
await exportInterior({ ed, pool: pool.map, file });
delete ed.subset;
assert.match(fs.readFileSync(file, 'latin1'), /1(\.0+)? 0(\.0+)? 0(\.0+)? rg/, 'red box text in the PDF');

// Cover: a box across the front, rendered in the preview.
const c0 = ops.addTextBox(p, ed.id, { cover: true }, { x: 0.55, y: 0.3, w: 0.4, h: 0.2, value: 'BOTANICAL', angle: -8 });
ops.setTextProps(p, ed.id, { cover: true, box: true }, c0, { color: '#ff0000', size: 60, weight: 700 });
assert.equal(coverFrames(ed).frames.filter((f) => f.box != null).length, 1);
const jpg = await renderCover(p, ed, pool.map, 900, { guides: false });
const { data, info } = await sharp(jpg).raw().toBuffer({ resolveWithObject: true });
let red = 0; for (let i = 0; i < data.length; i += info.channels) if (data[i] > 190 && data[i + 1] < 70 && data[i + 2] < 70) red++;
assert.ok(red > 200, `cover preview shows the box text (${red} red pixels)`);

// IDML: rotated text frame.
await saveProject(p);
const r = await exportIdml({ project: p, ed, pool: pool.map, dir: tmp, base: 'b' });
const spreads = execFileSync('unzip', ['-Z1', r.file]).toString().split('\n').filter((f) => /Spread_/.test(f));
const xml = spreads.map((f) => execFileSync('unzip', ['-p', r.file, f]).toString()).join('');
assert.match(xml, /ItemTransform="0 1 -1 0 /, 'IDML text frame turned 90°');

// Update, validation, remove.
ops.updateTextBox(p, ed.id, { page: 0 }, i0, { angle: 370, x: 9 });
assert.equal(ed.pages[0].boxes[0].angle, 10); assert.equal(ed.pages[0].boxes[0].x, 1.5);
assert.throws(() => ops.updateTextBox(p, ed.id, { page: 0 }, 5, {}), /no text box/);
assert.equal(checkProject(p).length, 0);
const bad = structuredClone(p); bad.editions[0].pages[0].boxes[0].x = 'a'; bad.editions[0].pages[0].boxes[0].role = '<x>';
assert.equal(checkProject(bad).length, 2);

// API: text.svg for a box.
const { start } = await import('../server.mjs');
const srv = await start({ port: 0 });
const base = `http://127.0.0.1:${srv.address().port}`;
const res = await fetch(`${base}/api/project/${p.id}/text.svg?edition=${ed.id}&page=0&frame=0&box=1`);
assert.equal(res.status, 200); assert.match(await res.text(), /<path d="M/);
ops.removeTextBox(p, ed.id, { page: 0 }, 0); assert.equal(ed.pages[0].boxes.length, 0);
srv.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('ok 0.17: text boxes above photos on pages and cover, rotation in outlines, PDF, preview and IDML, kept on layout change, validation, API');
process.exit(0);
