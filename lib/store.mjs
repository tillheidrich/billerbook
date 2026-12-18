// Projects on disk, the image pool and thumbnails.

import { checkProject } from '../public/lib/safe.js';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import sharp from 'sharp';
import exifr from 'exifr';
import { collectionImages, scanFolder, matchExports, lightroomPreview, lightroomPreviewVersion, lightroomCroppedSizes, hash, CACHE } from './catalog.mjs';
import { newProject, addEdition } from '../public/lib/ops.js';
import { captureOneItems, PRINTABLE } from './captureone.mjs';

// macOS: ~/Library/Application Support/Billerbook (shared by the app, the CLI server and the MCP server).
export const DATA = path.resolve(process.env.BILLERBOOK_DATA || (process.platform === 'darwin'
  ? path.join(os.homedir(), 'Library', 'Application Support', 'Billerbook')
  : process.platform === 'win32' ? path.join(process.env.APPDATA || os.homedir(), 'Billerbook') : path.join(os.homedir(), '.billerbook')));
const THUMBS = path.join(CACHE, 'thumbs');
for (const d of [DATA, THUMBS]) fs.mkdirSync(d, { recursive: true });

// Work folder: projects, uploads, fonts, imports, print files from Lightroom and exports can live in a
// folder of the user's choice (an external drive). Settings, cache and log stay on this computer.
const SETTINGS = path.join(DATA, 'settings.json');
const CONTENT = ['projects', 'uploads', 'fonts', 'imports'];
let work = null;
// Finished PDFs and print files from Lightroom may have a place of their own; null = inside the work folder.
const places = { exportFolder: null, printFolder: null };
try {
  const s = JSON.parse(fs.readFileSync(SETTINGS, 'utf8')), abs = (v) => (typeof v === 'string' && path.isAbsolute(v) ? v : null);
  work = abs(s.workFolder); for (const k of Object.keys(places)) places[k] = abs(s[k]);
} catch {}
async function saveSettings(patch) {
  let cur = {}; try { cur = JSON.parse(await fsp.readFile(SETTINGS, 'utf8')); } catch {}
  for (const [k, v] of Object.entries(patch)) if (v) cur[k] = v; else delete cur[k];
  await fsp.writeFile(`${SETTINGS}.tmp`, JSON.stringify(cur, null, 2)); await fsp.rename(`${SETTINGS}.tmp`, SETTINGS);
}
async function usableFolder(dir) {
  const bad = (m, status = 400) => Object.assign(new Error(m), { status });
  if (!path.isAbsolute(String(dir))) throw bad('absolute folder path needed');
  const d = path.resolve(String(dir));
  if (!fs.existsSync(path.dirname(d))) throw bad(`folder not found: ${path.dirname(d)}`);
  const probe = path.join(d, `.billerbook-${process.pid}`);
  try { await fsp.mkdir(d, { recursive: true }); await fsp.writeFile(probe, 'ok'); await fsp.rm(probe); } catch { throw bad(`cannot write to ${d}`); }
  return d;
}
// Where everything is, with free space, for the storage window.
export async function locations() {
  const info = async (dir, own) => {
    let at = dir; while (at !== path.dirname(at) && !fs.existsSync(at)) at = path.dirname(at);
    const st = await fsp.statfs(at).catch(() => null);
    return { path: dir, own: !!own, available: own ? fs.existsSync(own) : !workMissing(), free: st ? st.bavail * st.bsize : null };
  };
  return {
    projects: await info(path.join(rootOf(work), 'projects'), work),
    print: await info(places.printFolder || (work ? path.join(work, 'print-files') : path.join(os.homedir(), 'Pictures', 'Billerbook')), places.printFolder),
    exports: await info(places.exportFolder || (work ? path.join(work, 'exports') : path.join(os.homedir(), 'Desktop', 'Billerbook-Export')), places.exportFolder),
    workFolder: work,
  };
}
// New place for exports or print files. Files that are already there stay where they are.
export async function setPlace(which, dir) {
  const key = { exports: 'exportFolder', print: 'printFolder' }[which];
  if (!key) throw Object.assign(new Error('which: exports or print'), { status: 400 });
  const d = dir ? await usableFolder(dir) : null;
  await saveSettings({ [key]: d }); places[key] = d; pools.clear();
  return locations();
}
const needPlace = (d) => { if (!fs.existsSync(d)) throw Object.assign(new Error(`The folder is not available: ${d}. Connect the drive and try again.`), { status: 503 }); return d; };
export const workFolder = () => work;
export const workMissing = () => !!work && !fs.existsSync(work);
const rootOf = (w) => w || DATA;
export function contentDir(...parts) {
  // A drive that is not connected must not turn into an empty folder under /Volumes.
  if (workMissing()) throw Object.assign(new Error(`The work folder is not available: ${work}. Connect the drive and try again.`), { status: 503, code: 'work-missing' });
  const d = path.join(rootOf(work), ...parts);
  fs.mkdirSync(d, { recursive: true });
  return d;
}
export const exportRoot = () => (places.exportFolder ? needPlace(places.exportFolder) : work ? contentDir('exports') : path.join(os.homedir(), 'Desktop', 'Billerbook-Export'));

// Copies everything into the new folder and works there from now on. Nothing is deleted in the old one.
// A project that is already in the new folder stays unless the copy here is newer.
export async function setWorkFolder(target) {
  if (workMissing()) throw Object.assign(new Error(`The current work folder is not available: ${work}. Connect the drive first.`), { status: 409 });
  const next = target ? path.resolve(String(target)) : null;
  if (target && !path.isAbsolute(String(target))) throw Object.assign(new Error('absolute folder path needed'), { status: 400 });
  const from = rootOf(work), to = rootOf(next);
  if (from === to) return { workFolder: work, copied: 0 };
  if (next && (to.startsWith(from + path.sep) && from !== DATA)) throw Object.assign(new Error('the new folder lies inside the old one'), { status: 400 });
  if (next && !fs.existsSync(path.dirname(to))) throw Object.assign(new Error(`folder not found: ${path.dirname(to)}`), { status: 400 });
  await usableFolder(to);
  const esc = (p) => JSON.stringify(p).slice(1, -1);
  let copied = 0;
  for (const sub of CONTENT) {
    const a = path.join(from, sub), b = path.join(to, sub);
    await fsp.mkdir(b, { recursive: true });
    if (!fs.existsSync(a)) continue;
    if (sub !== 'projects') { await fsp.cp(a, b, { recursive: true, force: false, errorOnExist: false }); continue; }
    for (const f of await fsp.readdir(a)) {
      if (!f.endsWith('.json')) continue;
      let text = await fsp.readFile(path.join(a, f), 'utf8');
      const stamp = (t) => { try { return String(JSON.parse(t).updatedAt || ''); } catch { return ''; } };
      const there = await fsp.readFile(path.join(b, f), 'utf8').catch(() => null);
      if (there != null && stamp(there) >= stamp(text)) continue;
      // Uploaded photos and own fonts are stored with their full path.
      for (const s of ['uploads', 'fonts', 'imports']) text = text.split(esc(path.join(from, s) + path.sep)).join(esc(path.join(to, s) + path.sep));
      const tmp = path.join(b, `${f}.tmp`);
      await fsp.writeFile(tmp, text); await fsp.rename(tmp, path.join(b, f));
      copied++;
    }
  }
  await saveSettings({ workFolder: next });
  work = next; pools.clear();
  return { workFolder: work, copied, previous: from };
}

sharp.cache({ memory: 256, files: 0 });

// ---------- Projects ----------
const pfile = (id) => path.join(contentDir('projects'), `${id.replace(/[^\w-]/g, '')}.json`);

export async function listProjects() {
  const out = [];
  for (const f of await fsp.readdir(contentDir('projects'))) {
    if (!f.endsWith('.json')) continue;
    try {
      const p = JSON.parse(await fsp.readFile(path.join(contentDir('projects'), f), 'utf8'));
      out.push({ id: p.id, name: p.name, editions: p.editions.map((e) => ({ id: e.id, name: e.name, pages: e.pages.length })), updatedAt: p.updatedAt });
    } catch {}
  }
  return out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export async function loadProject(id) {
  return JSON.parse(await fsp.readFile(pfile(id), 'utf8'));
}

export async function saveProject(p) {
  // Colours and font names end up in SVG/CSS strings: refuse markup before it is stored.
  const bad = checkProject(p);
  if (bad.length) throw Object.assign(new Error(`invalid value at ${bad[0].path}`), { status: 400 });
  p.version = (p.version || 0) + 1;
  p.updatedAt = new Date().toISOString();
  const f = pfile(p.id);
  if (fs.existsSync(f)) await fsp.copyFile(f, `${f}.bak`);
  const tmp = `${f}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(p));
  await fsp.rename(tmp, f);
  return p.version;
}

export async function createProject({ name, folder, catalog, collections, editions } = {}) {
  const p = newProject(name || 'Photo book');
  if (folder) p.sources.folders.push(folder);
  if (catalog) p.sources.lightroom = { catalog, collections: (collections || []).map(Number), exportFolder: null };
  for (const e of editions || [{ name: 'Hardcover', provider: 'wmd', format: 'hc-a4-quer' }, { name: 'Softcover', provider: 'wmd', format: 'sc-a4-hoch' }]) addEdition(p, e);
  await saveProject(p);
  return p;
}

export const uploadDir = (id) => contentDir('uploads', id);

// ---------- Metadata ----------
const META_FILE = path.join(CACHE, 'meta.json');
let meta = {};
try { meta = JSON.parse(fs.readFileSync(META_FILE, 'utf8')); } catch {}
let metaTimer = null;
const persistMeta = () => { clearTimeout(metaTimer); metaTimer = setTimeout(() => fs.writeFile(META_FILE, JSON.stringify(meta), () => {}), 1500); };

export async function fileMeta(file) {
  let st;
  try { st = await fsp.stat(file); } catch { return null; }
  const sig = `${st.mtimeMs}|${st.size}`;
  const hit = meta[file];
  if (hit && hit.sig === sig) return hit;
  let w = 0, h = 0, time = null, rating = 0, caption = '';
  try {
    const m = await sharp(file, { failOn: 'none' }).metadata();
    const rot = (m.orientation || 1) >= 5;
    w = rot ? m.height : m.width; h = rot ? m.width : m.height;
  } catch { return null; }
  try {
    const ex = await exifr.parse(file, { tiff: true, exif: true, xmp: true, iptc: true, icc: false });
    const txt = (v) => (v == null ? '' : typeof v === 'string' ? v : v.value ?? (Array.isArray(v) ? txt(v[0]) : ''));
    caption = String(txt(ex?.description) || txt(ex?.Caption) || txt(ex?.['Caption-Abstract']) || txt(ex?.ImageDescription) || txt(ex?.title) || '').trim();
    const d = ex?.DateTimeOriginal || ex?.CreateDate || ex?.DateTimeDigitized;
    if (d instanceof Date && !isNaN(d)) time = d.toISOString();
    rating = Number(ex?.Rating ?? ex?.xmp?.Rating ?? 0) || 0;
  } catch {}
  if (!time) time = new Date(st.mtimeMs).toISOString();
  meta[file] = { sig, w, h, time, rating, caption };
  persistMeta();
  return meta[file];
}

async function pMap(list, fn, n = 8) {
  const out = new Array(list.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => {
    while (i < list.length) { const k = i++; out[k] = await fn(list[k], k); }
  }));
  return out;
}

// ---------- Pool ----------
const pools = new Map();

// Where the Lightroom plug-in writes full-resolution exports when the project names no folder.
export function defaultExportFolder(project) {
  const name = String(project.name || 'Photo book').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').trim().slice(0, 80) || 'Photo book';
  const folder = `${name} (${String(project.id).replace(/[^\w-]/g, '')})`;
  const local = path.join(os.homedir(), 'Pictures', 'Billerbook', folder);
  if (!work && !places.printFolder) return local;
  const there = path.join(places.printFolder || path.join(work, 'print-files'), folder);
  // Files rendered before the work folder was chosen keep counting.
  return !fs.existsSync(there) && fs.existsSync(local) ? local : there;
}
export function lrExportFolder(project) {
  const lr = project.sources?.lightroom;
  return lr?.exportFolder || defaultExportFolder(project);
}

function poolSig(p) {
  // New files from the Lightroom plug-in change the folder's mtime, so the pool notices them.
  let mt = 0;
  if (p.sources?.lightroom?.catalog) { try { mt = fs.statSync(lrExportFolder(p)).mtimeMs; } catch {} }
  // The same for image folders: a photo added to or replaced in the folder shows up without a restart.
  for (const d of p.sources?.folders || []) { try { mt += `,${fs.statSync(d).mtimeMs}`; } catch {} }
  return JSON.stringify(p.sources || {}) + '|' + mt + '|' + JSON.stringify(p.photoDates || {});
}

export async function buildPool(project, { refresh = false } = {}) {
  const sig = poolSig(project);
  const hit = pools.get(project.id);
  if (!refresh && hit && hit.sig === sig) return hit;
  const items = [];
  const lr = project.sources?.lightroom;
  if (lr?.catalog && lr.collections?.length) {
    const lrItems = await collectionImages(lr.catalog, lr.collections);
    const exportDir = lrExportFolder(project);
    if (fs.existsSync(exportDir)) matchExports(lrItems, await scanFolder(exportDir, 4));
    const cropped = lightroomCroppedSizes(lr.catalog);
    await pMap(lrItems, async (it) => {
      if (it.file) {
        const m = await fileMeta(it.file);
        if (m) { it.w = m.w; it.h = m.h; if (!it.caption && m.caption) it.caption = m.caption; } else delete it.file;
      }
      if (!it.w) {
        const c = cropped.get(it.lrId);
        // Previews are downscaled: keep the crop's aspect, scale to the raw long side.
        if (c?.w && c?.h) { const k = Math.max(it.lrW, it.lrH) / Math.max(c.w, c.h); it.w = Math.round(c.w * k); it.h = Math.round(c.h * k); }
        else { it.w = it.lrW; it.h = it.lrH; }
        it.estimated = true;
        it.rev = hash(lightroomPreviewVersion(lr.catalog, it.lrId) || '').slice(0, 8);
      }
    });
    items.push(...lrItems);
  }
  const c1 = project.sources?.captureone;
  if (c1?.snapshot?.length) {
    const c1Items = captureOneItems(c1.snapshot);
    if (c1.exportFolder) matchExports(c1Items, await scanFolder(c1.exportFolder, 4));
    for (const it of c1Items) if (!it.file && it.original && PRINTABLE.test(it.original) && fs.existsSync(it.original)) it.file = it.original;
    await pMap(c1Items, async (it) => {
      if (!it.file) return;
      const m = await fileMeta(it.file);
      if (m) { it.w = m.w; it.h = m.h; it.time = m.time; if (!it.caption && m.caption) it.caption = m.caption; } else delete it.file;
    });
    // A RAW variant without a processed file has nothing Billerbook can show or print yet.
    items.push(...c1Items.filter((it) => it.file));
  }
  const folders = [...(project.sources?.folders || []), uploadDir(project.id)];
  for (const dir of folders) {
    const files = await scanFolder(dir, 3);
    const metas = await pMap(files, fileMeta);
    files.forEach((f, k) => {
      const m = metas[k];
      if (!m) return;
      items.push({ key: `f:${f}`, name: path.basename(f), file: f, w: m.w, h: m.h, time: m.time, rating: m.rating, caption: m.caption || '', label: '', source: 'folder', folder: dir });
    });
  }
  for (const f of project.sources?.files || []) {
    const m = await fileMeta(f);
    if (m) items.push({ key: `f:${f}`, name: path.basename(f), file: f, w: m.w, h: m.h, time: m.time, rating: m.rating, caption: m.caption || '', label: '', source: 'file' });
  }
  const seen = new Set();
  const unique = items.filter((it) => (seen.has(it.key) ? false : (seen.add(it.key), true)));
  for (const it of unique) { const d = project.photoDates?.[it.key]; if (d) { it.fileTime = it.time; it.time = d; } }
  unique.sort((a, b) => String(a.time).localeCompare(String(b.time)));
  const res = { sig, items: unique, map: new Map(unique.map((i) => [i.key, i])), builtAt: Date.now() };
  for (const it of unique) { const f = focals[focalKey(project, it)]; if (f) it.focal = f; }
  pools.set(project.id, res);
  computeFocals(project, unique);
  return res;
}

// ---------- Smart crop: focal point per photo ----------
// Saliency ("attention") of libvips on a 400 px thumbnail, once per photo, cached.
const FOCAL_FILE = path.join(CACHE, 'focal.json');
let focals = {};
try { focals = JSON.parse(fs.readFileSync(FOCAL_FILE, 'utf8')); } catch {}
let focalTimer = null;
const focalKey = (project, it) => (it.file ? `f|${it.file}` : `lr|${project.sources?.lightroom?.catalog}|${it.lrId}`);
const focalRunning = new Set();
export async function focalPoint(file) {
  const img = sharp(file, { failOn: 'none' });
  const { width: w, height: h } = await img.metadata();
  const cw = Math.max(1, Math.round(w * 0.45)), ch = Math.max(1, Math.round(h * 0.45));
  const a = await sharp(file).resize(cw, h, { fit: 'cover', position: sharp.strategy.attention }).toBuffer({ resolveWithObject: true });
  const b = await sharp(file).resize(w, ch, { fit: 'cover', position: sharp.strategy.attention }).toBuffer({ resolveWithObject: true });
  const left = -(a.info.cropOffsetLeft ?? 0), top = -(b.info.cropOffsetTop ?? 0);
  return { x: +((Math.abs(left) + cw / 2) / w).toFixed(3), y: +((Math.abs(top) + ch / 2) / h).toFixed(3) };
}
async function computeFocals(project, items) {
  if (focalRunning.has(project.id)) return;
  const todo = items.filter((it) => !it.focal);
  if (!todo.length) return;
  focalRunning.add(project.id);
  try {
    await pMap(todo, async (it) => {
      try {
        const t = await thumbnail(project, it, 400, { background: true });
        if (!t) return;
        const f = await focalPoint(t);
        it.focal = f;
        focals[focalKey(project, it)] = f;
      } catch {}
    }, 4);
    clearTimeout(focalTimer);
    focalTimer = setTimeout(() => fs.writeFile(FOCAL_FILE, JSON.stringify(focals), () => {}), 500);
  } finally { focalRunning.delete(project.id); }
}
export const focalProgress = (items) => ({ done: items.filter((i) => i.focal).length, total: items.length });

export function dropPool(id) { pools.delete(id); }

// ---------- Thumbnails ----------
// Same photo, same size, asked twice at once: made once.
const thumbJobs = new Map();
export async function thumbnail(project, item, size, { background = false } = {}) {
  const s = Math.max(64, Math.min(2400, Number(size) || 400));
  const catalog = project.sources?.lightroom?.catalog;
  let srcSig;
  if (item.file) {
    const st = await fsp.stat(item.file).catch(() => null);
    srcSig = st ? `${item.file}|${st.mtimeMs}|${st.size}` : null;
  }
  // The preview version is part of the key: a photo edited in Lightroom gets a new thumbnail.
  if (!srcSig && item.lrId) srcSig = `lr2|${catalog}|${item.lrId}|${lightroomPreviewVersion(catalog, item.lrId) || 'raw'}`;
  if (!srcSig) return null;
  const f = path.join(THUMBS, `${hash(srcSig)}-${s}.jpg`);
  if (fs.existsSync(f)) return f;
  if (!thumbJobs.has(f)) thumbJobs.set(f, makeThumbnail({ item, catalog, srcSig, s, f, background }).finally(() => thumbJobs.delete(f)));
  return thumbJobs.get(f);
}

async function makeThumbnail({ item, catalog, srcSig, s, f, background }) {
  let img = null;
  if (item.file && fs.existsSync(item.file)) img = sharp(item.file, { failOn: 'none' }).rotate();
  if (!img && item.lrId) {
    const p = await lightroomPreview(catalog, item.lrId, s);
    if (p) {
      img = sharp(p.input, { failOn: 'none' });
      // sharp mirrors before it turns only when the steps are separate.
      if (p.flop) img = sharp(await img.flop().keepIccProfile().toBuffer());
      if (p.rotate) img = img.rotate(p.rotate);
    }
  }
  // No Lightroom preview: on a Mac, macOS itself decodes RAW/DNG/HEIC originals (without Lightroom edits).
  if (!img && item.original) {
    const p = await systemPreview(item.original, path.join(THUMBS, `${hash(srcSig)}-ql.jpg`), s, background);
    if (p) img = sharp(p, { failOn: 'none' }).rotate();
  }
  if (!img) return missingPlaceholder(item, s);
  // Write under a temporary name: a parallel request must never read a half-written thumbnail.
  const tmp = `${f}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  await img.resize(s, s, { fit: 'inside', withoutEnlargement: true })
    .toColourspace('srgb').jpeg({ quality: 82 }).toFile(tmp);
  await fsp.rename(tmp, f);
  return f;
}

// Quick Look is slow (about a second per RAW): every original is decoded once at QL_SIZE, all
// thumbnail sizes come from that file. At most four processes run at once. Large images (the page
// on screen) go first, then small ones, the focal point analysis last.
const QL_SIZE = 1600;
let qlRunning = 0;
const qlWaiters = [];
const qlJobs = new Map();
async function systemPreview(original, cacheFile, size, background) {
  if (process.platform !== 'darwin') return null;
  if (fs.existsSync(cacheFile)) return cacheFile;
  const prio = background ? 0 : size >= 800 ? 2 : 1;
  let job = qlJobs.get(cacheFile);
  if (job) { job.prio = Math.max(job.prio, prio); return job.done; }
  if (!fs.existsSync(original)) return null;
  job = { prio };
  job.done = (async () => {
    if (qlRunning >= 4) await new Promise((go) => { job.go = go; qlWaiters.push(job); });
    else qlRunning++;
    try {
      const png = await quickLook(original, QL_SIZE);
      if (!png) return null;
      const tmp = `${cacheFile}.${process.pid}.tmp`;
      await sharp(png, { failOn: 'none' }).rotate().toColourspace('srgb').jpeg({ quality: 88 }).toFile(tmp);
      await fsp.rename(tmp, cacheFile);
      return cacheFile;
    } catch { return null; } finally {
      qlJobs.delete(cacheFile);
      // The slot passes straight on to the most urgent waiting photo.
      let k = -1;
      qlWaiters.forEach((w, i) => { if (k < 0 || w.prio > qlWaiters[k].prio) k = i; });
      if (k >= 0) qlWaiters.splice(k, 1)[0].go(); else qlRunning--;
    }
  })();
  qlJobs.set(cacheFile, job);
  return job.done;
}
async function quickLook(original, size) {
  // Quick Look uses the preview embedded in RAW/DNG files: about a second instead of a full RAW decode.
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'billerbook-ql-'));
  try {
    await new Promise((resolve, reject) => execFile('/usr/bin/qlmanage', ['-t', '-s', String(size), '-o', dir, original],
      { timeout: 30000 }, (e) => (e ? reject(e) : resolve())));
    const out = path.join(dir, `${path.basename(original)}.png`);
    const buf = await fsp.readFile(out).catch(() => null);
    return buf?.length ? buf : null;
  } catch { return null; } finally { fsp.rm(dir, { recursive: true, force: true }).catch(() => {}); }
}

// Grey frame with the file name, so a photo without preview or file is visible as missing instead of blank.
// Not cached: once the file or preview exists, the real thumbnail takes over.
async function missingPlaceholder(item, s) {
  const w = item.w && item.h ? item.w : 3, h = item.w && item.h ? item.h : 2;
  const W = w >= h ? s : Math.round((s * w) / h), H = w >= h ? Math.round((s * h) / w) : s;
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u001f]/g, '');
  const name = esc(String(item.baseName || item.name || '').slice(-30));
  const fs1 = Math.max(10, Math.round(Math.min(W / 22, H / 12)));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#d9d6d0"/>
<path d="M${W / 2 - fs1 * 1.4} ${H / 2 - fs1 * 1.6} l${fs1 * 2.8} 0 l0 ${fs1 * 2} l${-fs1 * 2.8} 0 z" fill="none" stroke="#8a857c" stroke-width="${Math.max(1, fs1 / 6)}"/>
<text x="50%" y="${H / 2 + fs1 * 1.6}" font-family="Helvetica, Arial, sans-serif" font-size="${fs1}" fill="#5f5a52" text-anchor="middle">${name}</text></svg>`;
  const out = path.join(THUMBS, `missing-${process.pid}-${hash(name + W + 'x' + H)}.jpg`);
  await sharp(Buffer.from(svg)).jpeg({ quality: 80 }).toFile(out);
  return out;
}
