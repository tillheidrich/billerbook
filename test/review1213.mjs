// Findings of the independent review on 13 Dec 2026 (wiki: "Fable-Feedback zu Billerbook").
// F1 colour profile, F2 version on save, F3 unknown page maximum, F7 layout names, F8 path checks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-review-'));
process.env.BILLERBOOK_DATA = path.join(tmp, 'data');
process.env.BILLERBOOK_CACHE = path.join(tmp, 'cache');
const imgDir = path.join(tmp, 'img');
fs.mkdirSync(imgDir);
for (let i = 0; i < 3; i++) await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#7a6' } }).jpeg().toFile(path.join(imgDir, `p${i}.jpg`));

const { createProject, loadProject } = await import('../lib/store.mjs');
const ops = await import('../public/lib/ops.js');
const { exportOptions } = await import('../lib/pdf.mjs');
const { extraChecks } = await import('../lib/checks.mjs');
const { effectiveIcc, defaultPrintProfile } = await import('../lib/icc.mjs');
const { STRINGS } = await import('../public/lib/i18n.js');
const { LAYOUT_ORDER } = await import('../public/lib/layouts.js');

const p = await createProject({ name: 'Review', folder: imgDir });
const ed = p.editions[0];

// F1: a CMYK edition without its own profile uses the default print profile, and the preflight says so.
ed.colorMode = 'cmyk'; ed.icc = null;
const def = defaultPrintProfile();
assert.equal(exportOptions(ed).icc, def, 'export uses the default print profile');
const codes = extraChecks(p, ed, new Map()).map((w) => w.code);
assert.ok(codes.includes(def ? 'icc-auto' : 'icc-none'), `preflight names the profile situation (${codes})`);
ed.icc = '/nowhere/Missing.icc';
assert.deepEqual({ ...effectiveIcc(ed), file: undefined }, { file: undefined, auto: true, missing: true });
assert.ok(extraChecks(p, ed, new Map()).some((w) => w.code === 'icc-file-missing'));
ed.icc = null;
ed.colorMode = 'rgb';
assert.ok(!extraChecks(p, ed, new Map()).some((w) => w.code.startsWith('icc-')), 'no profile notice for RGB');
assert.equal(exportOptions({ ...ed, quality: 'compact' }).quality, 85);
assert.equal(exportOptions(ed).quality, 92);

// F3: thick book without a known maximum gets a hint.
ed.pageMax = null;
ed.pages = Array.from({ length: 130 }, () => ({ layout: 'leer', slots: [], texts: [] }));
assert.ok(extraChecks(p, ed, new Map()).some((w) => w.code === 'page-max-unknown'));
ed.pages = [];

// F7: every layout has a name in both languages; new preflight codes have texts.
for (const lang of ['de', 'en']) {
  for (const id of LAYOUT_ORDER) assert.ok(STRINGS[lang].layouts[id], `${lang}: layout name for ${id}`);
  for (const k of ['pf.icc-auto', 'pf.icc-none', 'pf.icc-file-missing', 'pf.page-max-unknown', 'iccAuto', 'qCompact']) assert.ok(STRINGS[lang][k], `${lang}: ${k}`);
}

// F2: saving from the editor counts the version on; a stale base version is a conflict.
const { start } = await import('../server.mjs');
const srv = await start({ port: 0 });
const base = `http://127.0.0.1:${srv.address().port}`;
const call = (m, url, b) => fetch(base + url, { method: m, headers: { 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
let r = await call('POST', `/api/project/${p.id}/op`, { op: 'updateEdition', args: { edition: ed.id, patch: { name: 'Hardcover A' } }, returnProject: false });
assert.equal(r.status, 200, 'op accepted');
const v1 = (await r.json()).version;
const cur = await loadProject(p.id);
r = await call('PUT', `/api/project/${p.id}`, { project: cur, baseVersion: v1 });
assert.equal(r.status, 200);
const v2 = (await r.json()).version;
assert.equal(v2, v1 + 1, `PUT counts on from ${v1} (got ${v2})`);
r = await call('PUT', `/api/project/${p.id}`, { project: cur, baseVersion: v1 });
assert.equal(r.status, 409, 'stale base version is rejected');

// F8: lookalike paths next to the font and public folders are not served.
for (const u of ['/fonts/..%2Fpackage.json', '/fonts/%2E%2E/server.mjs', '/..%2Fpackage.json']) {
  r = await fetch(base + u);
  assert.ok([403, 404].includes(r.status), `${u} → ${r.status}`);
}
srv.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('ok review 13 Dec: default print profile + preflight, version kept on save, page-max hint, layout names, path checks');
process.exit(0);
