// 0.20: work folder, print-file requests for Lightroom, log, save guard, new photos in a folder.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bb-020-')));
process.env.BILLERBOOK_DATA = path.join(tmp, 'data');
process.env.BILLERBOOK_PORT = '4871';
const photos = path.join(tmp, 'photos'); fs.mkdirSync(photos);
const jpg = (f, w = 300, h = 200) => sharp({ create: { width: w, height: h, channels: 3, background: '#a53' } }).jpeg().toFile(f);
await jpg(path.join(photos, 'a.jpg'));
const { start } = await import('../server.mjs');
const server = await start({ port: 4871 });
const B = 'http://127.0.0.1:4871';
const api = async (u, body, method) => { const r = await fetch(B + u, body !== undefined ? { method: method || 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : { method: method || 'GET' }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };

const p = await api('/api/projects', { name: 'Book', folder: photos });
assert.equal(p.status, 200);

// A save without a project must never wipe the book.
for (const bad of [{}, { project: {} }, { project: { editions: [] } }, p]) assert.equal((await api(`/api/project/${p.id}`, bad, 'PUT')).status, 400);
assert.equal((await api(`/api/project/${p.id}`)).editions.length, p.editions.length);

// A photo added to the folder shows up without a restart.
assert.equal((await api(`/api/project/${p.id}/pool`)).items.length, 1);
await jpg(path.join(photos, 'b.jpg')); fs.utimesSync(photos, new Date(), new Date(Date.now() + 2000));
assert.equal((await api(`/api/project/${p.id}/pool`)).items.length, 2);

// Work folder: projects move along with uploads, the old ones stay, exports go there.
const up = path.join(tmp, 'data', 'uploads', p.id, 'up.jpg'); fs.mkdirSync(path.dirname(up), { recursive: true }); await jpg(up);
const cur = await api(`/api/project/${p.id}`); delete cur.status;
cur.editions[0].coverDesign.slots = [{ key: `f:${up}` }];
assert.equal((await api(`/api/project/${p.id}`, { project: cur }, 'PUT')).status, 200);
const work = path.join(tmp, 'ssd', 'Billerbook');
assert.equal((await api('/api/work-folder', { path: work })).status, 400, 'parent folder must exist');
fs.mkdirSync(path.dirname(work));
const moved = await api('/api/work-folder', { path: work });
assert.equal(moved.copied, 1);
const there = await api(`/api/project/${p.id}`);
assert.equal(there.editions[0].coverDesign.slots[0].key, `f:${path.join(work, 'uploads', p.id, 'up.jpg')}`);
assert.ok(fs.existsSync(path.join(work, 'uploads', p.id, 'up.jpg')));
assert.ok(fs.existsSync(path.join(tmp, 'data', 'projects', `${p.id}.json`)), 'the old copy is kept');
assert.equal((await api('/api/system')).exports, path.join(work, 'exports'));
assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'settings.json'), 'utf8')).workFolder, work);

// Print files and exports with a folder of their own.
let loc = await api('/api/locations');
assert.equal(loc.exports.path, path.join(work, 'exports')); assert.equal(loc.exports.own, false); assert.ok(loc.projects.free > 0);
assert.equal((await api('/api/locations', { which: 'exports', path: path.join(tmp, 'nope', 'x') })).status, 400);
assert.equal((await api('/api/locations', { which: 'other', path: tmp })).status, 400);
loc = await api('/api/locations', { which: 'exports', path: path.join(tmp, 'pdfs') });
assert.equal(loc.exports.own, true); assert.equal((await api('/api/system')).exports, path.join(tmp, 'pdfs'));
fs.rmSync(path.join(tmp, 'pdfs'), { recursive: true });
assert.equal((await api('/api/system')).exports, null, 'gone, and not silently created again');
assert.equal((await api('/api/locations', { which: 'exports', path: null })).exports.path, path.join(work, 'exports'));
assert.equal((await api('/api/locations', { which: 'print', path: path.join(tmp, 'print') })).print.path, path.join(tmp, 'print'));
await api('/api/locations', { which: 'print', path: null });

// Drive gone: a clear error and no empty folder; back again: everything is there.
fs.renameSync(path.join(tmp, 'ssd'), path.join(tmp, 'ssd-away'));
assert.equal((await api('/api/projects')).status, 503);
assert.equal((await api('/api/system')).workMissing, true);
assert.ok(!fs.existsSync(path.join(tmp, 'ssd')));
fs.renameSync(path.join(tmp, 'ssd-away'), path.join(tmp, 'ssd'));
assert.equal((await api(`/api/project/${p.id}`)).name, 'Book');

// Print files from Lightroom: request, what the plug-in reads, progress, result.
assert.equal((await api(`/api/project/${p.id}/lightroom-export`, {})).status, 400, 'no catalog');
const text = async () => (await fetch(`${B}/api/lightroom/requests.txt`)).text();
assert.equal((await text()).trim(), '', 'nothing to do');
assert.equal((await api('/api/lightroom/request-status', { id: 'nope', state: 'done' })).status, 404);

// Log: errors of the editor land in the file, the home folder is shortened.
await api('/api/log', { message: `boom in ${os.homedir()}/x.js` });
const log = await api('/api/log?lines=50');
assert.ok(log.lines.some((l) => /ERROR editor: boom in ~\/x\.js/.test(l)), log.lines.join('\n'));

// Back to the standard folders: changes made on the drive come back.
const b2 = await api(`/api/project/${p.id}`); delete b2.status; b2.name = 'Renamed';
await api(`/api/project/${p.id}`, { project: b2 }, 'PUT');
await api('/api/work-folder', { path: null });
assert.equal((await api(`/api/project/${p.id}`)).name, 'Renamed');
assert.equal((await api('/api/system')).workFolder, null);
console.log('v0.20 ok');
(server?.close ? server : server?.server)?.close?.();
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
