// Lightroom Classic catalog (read-only), Lightroom previews, Lightroom book import,
// and plain image folders. Nothing here ever writes to a catalog.

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

import os from 'node:os';
const DATA_DIR = process.env.BILLERBOOK_DATA || (process.platform === 'darwin'
  ? path.join(os.homedir(), 'Library', 'Application Support', 'Billerbook')
  : process.platform === 'win32' ? path.join(process.env.APPDATA || os.homedir(), 'Billerbook') : path.join(os.homedir(), '.billerbook'));
const CACHE = path.resolve(process.env.BILLERBOOK_CACHE || path.join(DATA_DIR, 'cache'));
fs.mkdirSync(CACHE, { recursive: true });

// ---------- Catalog ----------
const dbs = new Map();

export async function openCatalog(file) {
  const st = await fsp.stat(file);
  // While Lightroom is open, new work sits in the write-ahead log next to the catalog.
  const wal = await fsp.stat(`${file}-wal`).catch(() => null);
  const sig = `${file}|${st.mtimeMs}|${st.size}|${wal ? `${wal.mtimeMs}|${wal.size}` : ''}`;
  const hit = dbs.get(file);
  if (hit && hit.sig === sig) return hit.db;
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    db.prepare('select count(*) n from AgLibraryCollection').get();
  } catch (e) {
    // Lightroom keeps an exclusive lock while it runs: read a private copy instead.
    try { db?.close(); } catch {}
    const copy = path.join(CACHE, `catalog-${hash(sig)}.lrcat`);
    if (!fs.existsSync(copy)) {
      for (const f of fs.readdirSync(CACHE)) if (f.startsWith('catalog-') && /\.lrcat(-wal|-shm)?$/.test(f)) fs.rmSync(path.join(CACHE, f), { force: true });
      await fsp.copyFile(file, copy);
      if (wal) await fsp.copyFile(`${file}-wal`, `${copy}-wal`).catch(() => {});
    }
    db = new DatabaseSync(copy, { readOnly: !wal }); // a private copy: SQLite may merge its log
  }
  // Another request may still hold the old handle for a moment.
  if (hit) setTimeout(() => { try { hit.db.close(); } catch {} }, 10000).unref();
  dbs.set(file, { sig, db });
  return db;
}

export async function listCollections(file) {
  const db = await openCatalog(file);
  const rows = db.prepare(`select c.id_local id, c.name, c.creationId kind, c.parent,
      (select count(*) from AgLibraryCollectionImage ci where ci.collection = c.id_local) n
    from AgLibraryCollection c
    where c.creationId in ('com.adobe.ag.library.collection','com.adobe.ag.layout.book','com.adobe.ag.library.group')`).all();
  const byId = new Map(rows.map((r) => [r.id, r]));
  const pathOf = (r) => { const parts = []; let p = r; while (p) { parts.unshift(p.name); p = byId.get(p.parent); } return parts.join(' / '); };
  return rows.filter((r) => r.kind !== 'com.adobe.ag.library.group').map((r) => ({
    id: r.id, name: r.name, path: pathOf(r), count: r.n, type: r.kind === 'com.adobe.ag.layout.book' ? 'book' : 'collection',
  })).sort((a, b) => a.path.localeCompare(b.path));
}

export async function collectionImages(file, ids) {
  const db = await openCatalog(file);
  const list = ids.map(Number).filter(Number.isFinite);
  if (!list.length) return [];
  const rows = db.prepare(`select distinct i.id_local, i.id_global, i.captureTime, i.fileWidth, i.fileHeight, i.orientation,
      i.rating, i.pick, i.colorLabels, i.copyName, ip.caption, f.baseName, f.extension, fo.pathFromRoot, r.absolutePath,
      ci.collection, ci.positionInCollection, i.touchTime
    from AgLibraryCollectionImage ci
    join Adobe_images i on i.id_local = ci.image
    join AgLibraryFile f on f.id_local = i.rootFile
    join AgLibraryFolder fo on fo.id_local = f.folder
    join AgLibraryRootFolder r on r.id_local = fo.rootFolder
    left join AgLibraryIptc ip on ip.image = i.id_local
    where ci.collection in (${list.map(() => '?').join(',')})
    order by i.captureTime`).all(...list);
  const lrOrder = lightroomOrder(db, list, rows);
  const seen = new Set();
  return rows.filter((r) => !seen.has(r.id_local) && seen.add(r.id_local)).map((r) => {
    const rot = ['BC', 'DA', 'CB', 'AD'].includes(r.orientation); // 90° / 270° variants swap sides
    const w = r.fileWidth, h = r.fileHeight;
    return {
      key: `lr:${r.id_global}`, lrId: r.id_local, name: r.copyName ? `${r.baseName} (${r.copyName})` : r.baseName,
      baseName: r.baseName, ext: r.extension, original: `${r.absolutePath}${r.pathFromRoot}${r.baseName}.${r.extension}`,
      time: r.captureTime, rating: r.rating || 0, pick: r.pick || 0, label: r.colorLabels || '',
      lrW: rot ? h : w, lrH: rot ? w : h, source: 'lightroom', caption: r.caption || '', lrOrder: lrOrder.get(r.id_local),
    };
  });
}

// The order Lightroom shows the collections in: each collection's own sort (custom order, capture
// time, file name, rating …), collections one after the other in the order the project lists them.
function lightroomOrder(db, collections, rows) {
  const sortOf = new Map();
  try {
    for (const c of db.prepare(`select collection, owningModule m, content from AgLibraryCollectionContent
        where owningModule in ('com.adobe.ag.library.sortType', 'com.adobe.ag.library.sortDirection')
        and collection in (${collections.map(() => '?').join(',')})`).all(...collections)) {
      const o = sortOf.get(c.collection) || {};
      if (c.m.endsWith('sortType')) o.type = c.content; else o.desc = c.content === 'descending';
      sortOf.set(c.collection, o);
    }
  } catch {}
  const cmpBy = {
    captureTime: (a, b) => String(a.captureTime || '').localeCompare(String(b.captureTime || '')),
    fileName: (a, b) => `${a.baseName}.${a.extension}`.localeCompare(`${b.baseName}.${b.extension}`, undefined, { numeric: true, sensitivity: 'base' }),
    rating: (a, b) => (a.rating || 0) - (b.rating || 0),
    pick: (a, b) => (a.pick || 0) - (b.pick || 0),
    label: (a, b) => String(a.colorLabels || '').localeCompare(String(b.colorLabels || '')),
    editTime: (a, b) => (a.touchTime || 0) - (b.touchTime || 0),
    fileType: (a, b) => String(a.extension || '').localeCompare(String(b.extension || '')),
    aspectRatio: (a, b) => (a.fileWidth / (a.fileHeight || 1)) - (b.fileWidth / (b.fileHeight || 1)),
  };
  const custom = (a, b) => String(a.positionInCollection || '') < String(b.positionInCollection || '') ? -1 : String(a.positionInCollection || '') > String(b.positionInCollection || '') ? 1 : 0;
  const out = new Map();
  let n = 0;
  for (const id of collections) {
    const own = rows.filter((r) => r.collection === id);
    const s = sortOf.get(id) || {};
    const cmp = cmpBy[s.type] || custom; // "userOrder"/custom and unknown types: Lightroom's stored position
    own.sort((a, b) => { const c = cmp(a, b) || custom(a, b); return s.desc ? -c : c; });
    for (const r of own) if (!out.has(r.id_local)) out.set(r.id_local, n++);
  }
  return out;
}

// ---------- Lightroom previews (Previews.lrdata) ----------
// Two layouts exist. Up to Lightroom Classic 15: one "<uuid>-<digest>.lrprev" per photo with all sizes inside.
// Since Lightroom Classic 16: one plain JPEG per size, "<uuid>-<digest>_<long side>".
// Both store the pixels as the camera recorded them; ImageCacheEntry.orientation says how to turn them.
const ORIENTATION = { // Lightroom's corner codes -> turn clockwise, mirror first
  AB: { rotate: 0 }, BC: { rotate: 90 }, CD: { rotate: 180 }, DA: { rotate: 270 },
  BA: { rotate: 0, flop: true }, CB: { rotate: 90, flop: true }, DC: { rotate: 180, flop: true }, AD: { rotate: 270, flop: true },
};
export const orientationOf = (code) => ORIENTATION[code] || ORIENTATION.AB;

function previewEntry(catalogFile, lrId) {
  const dir = catalogFile.replace(/\.lrcat$/i, ' Previews.lrdata');
  const dbFile = path.join(dir, 'previews.db');
  let db = dbs.get(dbFile)?.db;
  try {
    if (!db) {
      if (!fs.existsSync(dbFile)) return null;
      db = new DatabaseSync(dbFile, { readOnly: true }); dbs.set(dbFile, { sig: '', db });
    }
    const row = db.prepare('select uuid, digest, orientation from ImageCacheEntry where imageId = ?').get(lrId);
    return row?.uuid ? { ...row, folder: path.join(dir, row.uuid[0], row.uuid.slice(0, 4)) } : null;
  } catch { return null; }
}

// Changes whenever Lightroom renders the photo again (edit, crop, rotation).
export function lightroomPreviewVersion(catalogFile, lrId) {
  const e = previewEntry(catalogFile, lrId);
  return e ? `${e.digest}${e.orientation || ''}` : null;
}

// The smallest stored preview with at least `size` pixels on the long side, otherwise the largest one.
// Returns { input, rotate, flop } or null.
export async function lightroomPreview(catalogFile, lrId, size = Infinity) {
  const e = previewEntry(catalogFile, lrId);
  if (!e) return null;
  const base = `${e.uuid}-${e.digest}`;
  const { rotate, flop = false } = orientationOf(e.orientation);
  const names = await fsp.readdir(e.folder).catch(() => []);
  const levels = names.filter((n) => n.startsWith(`${base}_`)).map((n) => ({ n, px: Number(n.slice(base.length + 1)) }))
    .filter((l) => l.px > 0).sort((a, b) => a.px - b.px);
  const order = [...levels.filter((l) => l.px >= size), ...levels.filter((l) => l.px < size).reverse()];
  for (const l of order) {
    const buf = await fsp.readFile(path.join(e.folder, l.n)).catch(() => null);
    if (buf && buf[0] === 0xff && buf[1] === 0xd8) return { input: buf, rotate, flop };
  }
  if (names.includes(`${base}.lrprev`)) {
    const jpeg = largestJpeg(await fsp.readFile(path.join(e.folder, `${base}.lrprev`)).catch(() => Buffer.alloc(0)));
    if (jpeg) return { input: jpeg, rotate, flop };
  }
  return null;
}

// Cropped size as developed in Lightroom (the raw file size ignores crops), as the photo is shown:
// the store keeps the sides unturned, so a portrait photo has them swapped.
export function lightroomCroppedSizes(catalogFile) {
  const dbFile = path.join(catalogFile.replace(/\.lrcat$/i, ' Previews.lrdata'), 'previews.db');
  const out = new Map();
  if (!fs.existsSync(dbFile)) return out;
  try {
    const db = new DatabaseSync(dbFile, { readOnly: true });
    for (const r of db.prepare(`select e.imageId id, e.orientation o, p.croppedWidth w, p.croppedHeight h
        from ImageCacheEntry e join Pyramid p on p.uuid = e.uuid and p.digest = e.digest`).all()) {
      const turned = orientationOf(r.o).rotate % 180 !== 0;
      out.set(r.id, turned ? { w: r.h, h: r.w } : { w: r.w, h: r.h });
    }
    db.close();
  } catch {}
  return out;
}

// .lrprev = several "AgHg" sections, the image levels are plain JPEGs.
export function largestJpeg(buf) {
  let best = null, i = 0;
  while ((i = buf.indexOf(Buffer.from([0xff, 0xd8, 0xff]), i)) !== -1) {
    const next = buf.indexOf('AgHg', i);
    const endLimit = next === -1 ? buf.length : next;
    const eoi = buf.lastIndexOf(Buffer.from([0xff, 0xd9]), endLimit);
    if (eoi > i) { const len = eoi + 2 - i; if (!best || len > best.len) best = { start: i, len }; }
    i = next === -1 ? buf.length : next;
  }
  return best ? buf.subarray(best.start, best.start + best.len) : null;
}

// ---------- Lightroom book import ----------
// Lightroom stores books as a serialized Lua table in AgLibraryCollectionContent.
export function parseLua(src) {
  let i = src.indexOf('{');
  const ws = () => { for (;;) { while (/\s/.test(src[i])) i++; if (src.startsWith('--', i)) { while (i < src.length && src[i] !== '\n') i++; } else break; } };
  const ident = () => { const m = /^[A-Za-z_][\w]*/.exec(src.slice(i, i + 200)); if (!m) return null; i += m[0].length; return m[0]; };
  function str() {
    const q = src[i++]; let out = '';
    while (i < src.length && src[i] !== q) {
      let c = src[i++];
      if (c === '\\') {
        const e = src[i++];
        if (e === 'n') c = '\n'; else if (e === 't') c = '\t'; else if (e === 'r') c = '\r';
        else if (e === '\n') c = '\n';
        else if (/\d/.test(e)) { let d = e; while (d.length < 3 && /\d/.test(src[i])) d += src[i++]; c = String.fromCharCode(Number(d)); }
        else c = e;
      }
      out += c;
    }
    i++;
    return out;
  }
  function value() {
    ws();
    const c = src[i];
    if (c === '{') return table();
    if (c === '"' || c === "'") return str();
    const m = /^-?(?:\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)/i.exec(src.slice(i, i + 40));
    if (m) { i += m[0].length; return Number(m[0]); }
    const id = ident();
    if (id === 'true') return true;
    if (id === 'false') return false;
    if (id === 'nil') return null;
    ws();
    if (src[i] === '(') { i++; const args = []; ws(); while (src[i] !== ')') { args.push(value()); ws(); if (src[i] === ',') i++; ws(); } i++; return { __call: id, args }; }
    return id;
  }
  function table() {
    i++; const obj = {}; const arr = [];
    for (;;) {
      ws();
      if (src[i] === '}') { i++; break; }
      let key = null;
      const save = i;
      if (src[i] === '[') { i++; key = value(); ws(); i++; ws(); i++; }
      else { const id = ident(); ws(); if (id && src[i] === '=' && src[i + 1] !== '=') { key = id; i++; } else i = save; }
      const v = value();
      if (key == null) arr.push(v); else obj[key] = v;
      ws(); if (src[i] === ',' || src[i] === ';') i++;
    }
    if (arr.length && !Object.keys(obj).length) return arr;
    if (arr.length) obj.__array = arr;
    return obj;
  }
  return value();
}

function plainTextFromAte(xml = '') {
  const m = [...xml.matchAll(/<Text[^>]*>([^<]*)<\/Text>/g)].map((x) => x[1]).join(' ').trim();
  return m.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/\r/g, '\n');
}

function collectCells(node, out) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach((n) => collectCells(n, out)); return; }
  if (node.type === 'PDEImage' && node.bounds) out.push(node);
  else if (node.ateXMLTextObject && node.bounds) out.push({ ...node, placeholderType: 'text' });
  if (node.children) collectCells(node.children, out);
  if (node.__array) collectCells(node.__array, out);
}

// Returns { paper, pages: [{ width, height, blank, cover, cells: [...] }] }
export async function readLightroomBook(file, collectionId) {
  const db = await openCatalog(file);
  const row = db.prepare("select content from AgLibraryCollectionContent where collection = ? and owningModule = 'com.adobe.ag.layout.book'").get(Number(collectionId));
  if (!row) throw new Error('book not found');
  const book = parseLua(row.content);
  const pages = (book.pages || []).map((p) => {
    const tree = p.pageTree || {};
    const width = Number(tree.pageWidth) || 0, height = Number(tree.pageHeight) || 0;
    const cells = [];
    collectCells(Array.isArray(tree) ? tree : tree.__array || [], cells);
    return {
      width, height, blank: !!p.isBlankPage, cover: !!p.coverType || String(p.pageKey || '').startsWith('c-'),
      cells: cells.map((c) => ({
        l: c.bounds.l, t: c.bounds.t, r: c.bounds.r, b: c.bounds.b,
        kind: c.placeholderType === 'text' || c.ateXMLTextObject || c.fillText != null ? 'text' : 'image',
        photoId: c.photoId ?? null, panH: c.panningDistanceH, panV: c.panningDistanceV,
        fill: c.isZoomToFill !== false, text: c.ateXMLTextObject ? plainTextFromAte(c.ateXMLTextObject) : (c.fillText || ''),
      })),
    };
  });
  const ids = [...new Set(pages.flatMap((p) => p.cells.map((c) => c.photoId)).filter((x) => x != null))];
  const map = new Map();
  if (ids.length) {
    for (let k = 0; k < ids.length; k += 500) {
      const part = ids.slice(k, k + 500);
      for (const r of db.prepare(`select id_local, id_global from Adobe_images where id_local in (${part.map(() => '?').join(',')})`).all(...part)) map.set(r.id_local, `lr:${r.id_global}`);
    }
  }
  return { paper: book.paperId, pages, keyOf: (id) => map.get(id) };
}

// Convert a parsed Lightroom book into pages with custom frames ("frei" layout).
export function bookToPages(book, newPage) {
  const content = book.pages.filter((p) => !p.cover);
  const widths = content.filter((p) => !p.blank && p.width).map((p) => p.width).sort((a, b) => a - b);
  const single = widths[Math.floor(widths.length / 2)] || 1;
  const pages = [];
  for (const p of content) {
    if (p.blank || !p.width) { pages.push(newPage('leer')); continue; }
    const spread = p.width > single * 1.5;
    const pg = newPage('frei');
    pg.frames = []; pg.slots = []; pg.texts = [];
    for (const c of p.cells) {
      pg.frames.push({ kind: c.kind, role: c.kind === 'text' ? 'body' : undefined, x: c.l / p.width, y: c.t / p.height, w: (c.r - c.l) / p.width, h: (c.b - c.t) / p.height });
      if (c.kind === 'image') {
        const key = c.photoId != null ? book.keyOf(c.photoId) : null;
        pg.slots.push(key ? { key, ox: num01(c.panH), oy: num01(c.panV), ...(c.fill ? {} : { fit: 'contain' }) } : null);
      } else pg.texts.push({ value: c.text || '' });
    }
    if (spread) {
      pg.spread = true;
      if (pages.length % 2 === 0) pages.push(newPage('leer')); // spreads must start on a left page
      pages.push(pg, { ...newPage('leer'), spanned: true });
    } else pages.push(pg);
  }
  return pages;
}
const num01 = (v) => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v * 2 - 1)) : 0);

// ---------- Plain folders ----------
const IMG_EXT = /\.(jpe?g|png|tiff?|webp|avif)$/i;

export async function scanFolder(dir, depth = 3) {
  const out = [];
  async function walk(d, lvl) {
    let ents = [];
    try { ents = await fsp.readdir(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.name.startsWith('.')) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory() && lvl < depth) await walk(p, lvl + 1);
      else if (e.isFile() && IMG_EXT.test(e.name)) out.push(p);
    }
  }
  await walk(dir, 0);
  return out.sort();
}

// Map Lightroom images to exported print files (JPEG/TIFF named after the original).
export function matchExports(lrItems, files) {
  const index = new Map();
  for (const f of files) {
    const b = path.basename(f).replace(/\.[^.]+$/, '').toLowerCase();
    if (!index.has(b)) index.set(b, []);
    index.get(b).push(f);
  }
  const names = [...index.keys()].sort();
  for (const it of lrItems) {
    const base = it.baseName.toLowerCase();
    let hit = index.get(base)?.[0];
    if (!hit) {
      // Exports with suffixes like "_150dpi", "-Bearbeitet", "-2"
      let lo = 0, hi = names.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (names[mid] < base) lo = mid + 1; else hi = mid; }
      const cands = [];
      for (let k = lo; k < names.length && names[k].startsWith(base); k++) if (/^[\s_\-.(]/.test(names[k].slice(base.length))) cands.push(names[k]);
      cands.sort((a, b) => a.length - b.length);
      if (cands.length) hit = index.get(cands[0])[0];
    }
    if (hit) it.file = hit;
  }
  return lrItems;
}

export const hash = (s) => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 16);
export { CACHE };
