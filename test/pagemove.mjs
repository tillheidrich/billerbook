// Moving single pages and spreads keeps every photo and every spread (0.14).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-move-'));
process.env.BILLERBOOK_DATA = path.join(tmp, 'data');
fs.mkdirSync(path.join(tmp, 'img'));
const { createProject } = await import('../lib/store.mjs');
const ops = await import('../public/lib/ops.js');
const { isSpreadPage } = await import('../public/lib/layouts.js');

const fresh = async () => {
  const p = await createProject({ name: 'Move', folder: path.join(tmp, 'img') });
  const ed = p.editions[0];
  ed.pages = [
    { layout: 'voll', slots: [{ key: 'a' }], texts: [] },
    { layout: 'dps-voll', slots: [{ key: 'b' }], texts: [] },
    { layout: 'leer', slots: [], texts: [], spanned: true },
    { layout: 'voll', slots: [{ key: 'c' }], texts: [] },
    { layout: 'voll', slots: [{ key: 'd' }], texts: [] },
    { layout: 'zwei-a', slots: [{ key: 'e' }, { key: 'f' }], texts: [] },
  ];
  ops.normalize(ed);
  return { p, ed };
};
const keys = (ed) => ed.pages.flatMap((pg) => pg.slots.filter(Boolean).map((s) => s.key)).sort().join('');
const spreadsOk = (ed) => ed.pages.every((pg, i) => !isSpreadPage(pg) || (i % 2 === 1 && ed.pages[i + 1]?.spanned));

// Single page in front of the spread: the spread keeps its photo and gets a blank page in front.
let { p, ed } = await fresh();
let r = ops.movePages(p, ed.id, 3, 1, 0);
assert.equal(keys(ed), 'abcdef', 'no photo lost');
assert.ok(spreadsOk(ed), 'spread still starts on a left page');
assert.equal(r.added, 1);
assert.equal(ed.pages.find((pg) => pg.layout === 'dps-voll').slots[0].key, 'b');

// Dropping between the halves of a spread lands after it.
({ p, ed } = await fresh());
ops.movePages(p, ed.id, 4, 1, 2);
assert.equal(keys(ed), 'abcdef');
assert.ok(spreadsOk(ed));
assert.equal(ed.pages[3].slots[0].key, 'd', 'page landed right after the spread');

// Moving the right half of a spread moves the whole spread; parity is kept.
({ p, ed } = await fresh());
ops.movePages(p, ed.id, 2, 1, 6);
assert.equal(keys(ed), 'abcdef');
assert.ok(spreadsOk(ed));

// Two single pages swap without adding pages.
({ p, ed } = await fresh());
r = ops.movePages(p, ed.id, 4, 1, 3);
assert.equal(r.added, 0);
assert.equal(ed.pages[3].slots[0].key, 'd');
assert.equal(ed.pages[4].slots[0].key, 'c');
fs.rmSync(tmp, { recursive: true, force: true });
console.log('ok page move: single pages and spreads move without losing photos or breaking spreads');
