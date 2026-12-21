import { placement, flipFocal, spreadsOf, coverSpec, clamp, luminance, estimateSpine, spineOf } from './lib/geometry.js';
import { appendShapes, appendBoxes, LAYOUTS, LAYOUT_ORDER, COVER_ORDER, COVER_LAYOUTS, buildFrames, pageOwner, isSpreadPage, layoutCtx, coverFrames, insideOf, insideAllowed, pageNumberFor, suggestLayouts, autoVariants, gridLines } from './lib/layouts.js';
import { findProvider, allProviders, registerProfiles, papersOf, editionSpecFrom, profileFromEdition, validateProfile } from './lib/providers.js';
import * as ops from './lib/ops.js';
import { t, tl, getLang, setLang, STRINGS } from './lib/i18n.js';
import { resolveStyle, cssFamily, ROLES, customStyles, STYLE_KEYS, PT_TO_MM } from './lib/text.js';
import { GRAPHICS, graphicSvg, pageGraphic } from './lib/graphics.js';
import { TEMPLATES } from './lib/templates.js';
import { TONES } from './lib/tones.js';
import { parseIsbn, parseAddon, barcodeBars, isbnLabel, defaultBarcodeBox, KDP_BOX } from './lib/barcode.js';
import { safeColor } from './lib/safe.js';

// ---------- state ----------
const CLIENT = ops.rid();
const S = {
  zoom: 1,
  sys: null, project: null, pool: [], poolMap: new Map(), usage: new Map(),
  ed: 0, spread: 0, page: null, sel: null, view: 'pages', filter: 'all', search: '', poolSel: new Set(),
  hist: [], fut: [], saveTimer: null, saving: false, pendingSave: false, preflight: null,
  proof: false, gamut: false, catalog: null, textSel: null,
};
const $ = (s, el = document) => el.querySelector(s);
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    // ARIA states need the words "true"/"false" (the styles for selected tabs and pressed buttons match on them).
    if (k.startsWith('aria-') && typeof v === 'boolean') { el.setAttribute(k, String(v)); continue; }
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) el.append(k.nodeType ? k : document.createTextNode(k));
  return el;
};
const ed = () => S.project.editions[S.ed];
const thumb = (key, s = 400) => {
  const rev = S.poolMap.get(key)?.rev; // changes when the photo was edited in Lightroom
  return `/api/thumb?p=${S.project.id}&k=${encodeURIComponent(key)}&s=${s}${rev ? `&v=${rev}` : ''}`;
};
// Photos on the page: the small version (the page strip has it already) until the large one is loaded.
const loadedLarge = new Set();
function pageImg(slot, size) {
  const large = thumbOf(slot, size);
  if (loadedLarge.has(large)) return h('img', { src: large, alt: '', draggable: 'false' });
  const img = h('img', { src: thumbOf(slot, 200), alt: '', draggable: 'false', fetchpriority: 'high', class: 'loading' });
  const pre = new Image();
  pre.fetchPriority = 'high';
  pre.onload = () => { loadedLarge.add(large); img.src = large; img.classList.remove('loading'); };
  pre.onerror = () => img.classList.remove('loading');
  pre.src = large;
  return img;
}
// Thumbnail as it will print: with the photo's tone and, in soft-proof mode, through the printer profile.
const thumbOf = (slot, s = 400) => {
  let u = thumb(slot.key, s);
  if (slot.tone) u += `&tone=${slot.tone}&ts=${slot.toneStrength ?? 0.6}`;
  if (S.proof) u += `&proof=${ed().id}${S.gamut ? '&gamut=1' : ''}`;
  return u;
};
const nameOf = (o) => (o?.name ? o.name[getLang()] || o.name.en : '');
// Background graphic as inline SVG behind the page content.
function graphicEl(gfx, W, H, k, bg, inset) {
  const el = h('div', { class: 'gfx', html: graphicSvg(gfx.id, W, H, { color: gfx.color, bg, inset, opacity: gfx.opacity ?? 1, seed: 7 }) });
  const svg = el.firstChild;
  if (svg) { svg.setAttribute('width', `${W * k}`); svg.setAttribute('height', `${H * k}`); }
  return el;
}
// Crop ratios like Lightroom's crop tool: '' keeps the photo's own aspect.
const CROP_ASPECTS = [['', ''], ['1', '1 : 1'], ['0.8', '4 : 5'], ['0.6667', '2 : 3'], ['1.5', '3 : 2'], ['1.3333', '4 : 3'], ['1.7778', '16 : 9'], ['2', '2 : 1'], ['3', '3 : 1']];
const aspectOf = (k) => { const it = S.poolMap.get(k); return it?.w ? it.w / it.h : null; };

// Errors of the editor go into the log on this computer (Help > Log), never over the network.
const reportError = (e) => { try { fetch('/api/log', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: String(e?.stack || e?.message || e) }) }).catch(() => {}); } catch {} };
window.addEventListener('error', (ev) => ev.error && reportError(ev.error));
window.addEventListener('unhandledrejection', (ev) => reportError(ev.reason));
async function api(path, { method, body, raw } = {}) {
  const r = await fetch(path, {
    method: method || (body !== undefined ? 'POST' : 'GET'),
    headers: raw ? { 'x-client': CLIENT } : { 'content-type': 'application/json', 'x-client': CLIENT },
    body: raw ? body : body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) { const e = await r.json().catch(() => ({ error: r.statusText })); throw Object.assign(new Error(e.error), { status: r.status }); }
  return r.json();
}
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2600);
}

// ---------- persistence ----------
function snapshot() { return JSON.stringify(S.project); }
function mutate(fn, { skipRender = false } = {}) {
  const before = snapshot();
  let res;
  try { res = fn(S.project); } catch (e) { toast(e.message); return; }
  if (snapshot() === before) return res;
  S.hist.push(before); if (S.hist.length > 80) S.hist.shift();
  S.fut = [];
  changed(skipRender);
  if (res?.removed?.length) toast(t('removed', { n: res.removed.length }));
  return res;
}
const mbText = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`);
function changed(skipRender) {
  for (const e of S.project.editions) ops.fitWholePhotos(S.project, e.id, aspectOf);
  S.usage = ops.usage(S.project);
  scheduleSave();
  if (!skipRender) renderAll();
}
// Undo and redo restore the content, not the version number: the server's version stays current,
// otherwise the next save would be rejected as a conflict.
function restore(snap) { const v = S.project.version; S.project = JSON.parse(snap); S.project.version = v; fixIndexes(); changed(); }
function undo() { if (!S.hist.length) return; S.fut.push(snapshot()); restore(S.hist.pop()); }
function redo() { if (!S.fut.length) return; S.hist.push(snapshot()); restore(S.fut.pop()); }
function fixIndexes() {
  S.ed = Math.min(S.ed, S.project.editions.length - 1);
  S.spread = Math.min(S.spread, spreadsOf(ed().pages.length).length - 1);
}
function scheduleSave() {
  setStatus(t('saving'));
  clearTimeout(S.saveTimer);
  S.pendingSave = true;
  S.saveTimer = setTimeout(save, 350);
}
async function save() {
  if (S.saving) { scheduleSave(); return; }
  S.saving = true;
  try {
    const r = await api(`/api/project/${S.project.id}`, { method: 'PUT', body: { project: S.project, baseVersion: S.project.version } });
    S.project.version = r.version;
    S.pendingSave = false;
    // Text outlines come from the server: load them again now that it has the new text and style.
    document.querySelectorAll('img.text-svg').forEach((im) => { im.src = im.src.replace(/([?&]v=)\d+-/, `$1${r.version}-`); });
    setStatus(t('saved'));
    loadPreflight();
  } catch (e) {
    if (e.status === 409) { await reloadProject(); toast(t('reloadedExternal')); }
    else setStatus(t('offline'));
  } finally { S.saving = false; }
}
function setStatus(s) { $('#status').textContent = s; }
async function reloadProject({ pool = false } = {}) {
  S.project = await api(`/api/project/${S.project.id}`);
  fixIndexes();
  if (pool) await loadPool();
  S.usage = ops.usage(S.project);
  renderAll();
  loadPreflight();
}
async function loadPool(refresh = false) {
  const r = await api(`/api/project/${S.project.id}/pool${refresh ? '?refresh=1' : ''}`);
  S.pool = r.items; S.poolMap = new Map(r.items.map((i) => [i.key, i]));
  // Smart crop runs in the background; pick up focal points as they arrive.
  clearTimeout(S.focalT);
  if (r.focal && r.focal.done < r.focal.total) S.focalT = setTimeout(async () => { await loadPool(); renderStage(); renderStrip(); }, 5000);
}
let pfTimer;
function loadPreflight() {
  clearTimeout(pfTimer);
  pfTimer = setTimeout(async () => {
    try { S.preflight = await api(`/api/project/${S.project.id}/preflight?edition=${ed().id}`); renderInspector(); } catch {}
  }, 300);
}
function connectEvents() {
  const es = new EventSource('/api/events');
  es.onmessage = (m) => {
    const ev = JSON.parse(m.data);
    if (ev.type === 'pool' && S.project && ev.id === S.project.id) { loadPool(true).then(() => { renderAll(); loadPreflight(); }); return; }
    if (ev.type === 'project' && S.project && ev.id === S.project.id && ev.by !== CLIENT && ev.version > S.project.version && !S.pendingSave) {
      const srcBefore = JSON.stringify(S.project.sources);
      reloadProject().then(() => { if (JSON.stringify(S.project.sources) !== srcBefore) loadPool().then(renderAll); });
    }
  };
}

// ---------- theme ----------
// system (default) follows macOS light/dark; light and dark are fixed choices.
const themeQuery = window.matchMedia('(prefers-color-scheme: light)');
function getTheme() { try { return localStorage.getItem('billerbook-theme') || 'system'; } catch { return 'system'; } }
function applyTheme() {
  const pref = getTheme();
  document.documentElement.dataset.theme = pref === 'system' ? (themeQuery.matches ? 'light' : 'dark') : pref;
}
function setTheme(v) { try { localStorage.setItem('billerbook-theme', v); } catch {} applyTheme(); }
themeQuery.addEventListener?.('change', applyTheme);
applyTheme();

// ---------- boot ----------
async function boot() {
  document.documentElement.lang = getLang();
  S.sys = await api('/api/system');
  registerProfiles((S.sys.providers || []).filter((p) => p.user));
  const list = await api('/api/projects');
  let id = location.hash.slice(1);
  try { id ||= localStorage.getItem('billerbook-last'); } catch {}
  if (id && list.some((p) => p.id === id)) await openProject(id);
  else if (list.length) await openProject(list[0].id);
  document.body.classList.toggle('no-project', !S.project);
  bindGlobal();
  if (!(id && list.some((p) => p.id === id)) && !list.length) projectsModal(true);
  connectEvents();
  window.addEventListener('resize', () => S.project && renderStage());
}
async function openProject(id) {
  S.project = await api(`/api/project/${id}`);
  location.hash = id;
  try { localStorage.setItem('billerbook-last', id); } catch {}
  S.ed = 0; S.spread = 0; S.sel = null; S.page = null; S.hist = []; S.fut = []; S.poolSel.clear(); S.textSel = null;
  $('#fontcss').href = `/api/fonts.css?p=${id}`;
  api(`/api/design-catalog?p=${id}`).then((c) => { S.catalog = c; }).catch(() => {});
  S.usage = ops.usage(S.project);
  renderAll();
  setStatus('…');
  await loadPool();
  setStatus('');
  renderAll();
  loadPreflight();
}

// ---------- rendering ----------
function renderAll() {
  if (!S.project) return;
  renderTop(); renderPool(); renderStage(); renderInspector(); renderStrip();
}

function renderTop() {
  $('#projName').textContent = S.project.name;
  const tabs = $('#editions'); tabs.innerHTML = '';
  S.project.editions.forEach((e, i) => {
    tabs.append(h('button', {
      class: 'ed-tab', role: 'tab', 'aria-selected': i === S.ed, style: { '--c': e.color },
      onclick: () => { S.ed = i; S.spread = Math.min(S.spread, spreadsOf(e.pages.length).length - 1); S.sel = null; S.textSel = null; S.shapeSel = null; renderAll(); loadPreflight(); },
      ondblclick: () => editionModal(e),
    }, h('span', { class: 'dot' }), e.name, h('span', { class: 'meta num' }, t('pagesShort', { n: e.pages.length }))));
  });
  tabs.append(h('button', { class: 'ed-tab add', onclick: () => editionModal(null), title: t('newEdition') }, '+'));
  tabs.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const views = $('#views'); views.innerHTML = '';
  for (const v of ['pages', 'cover', 'masters', 'overview']) views.append(h('button', { role: 'tab', 'aria-selected': S.view === v, onclick: () => { S.view = v; S.sel = null; S.textSel = null; S.shapeSel = null; renderAll(); } }, t(v)));
  $('#autoBtn').textContent = t('autoFill');
  $('#exportBtn').textContent = t('export');
  $('#aiBtn').textContent = t('connectAi');
  $('#tplBtn').textContent = t('templates');
  const pb = $('#proofBtn');
  pb.textContent = S.gamut ? t('proofGamut') : t('proof');
  pb.setAttribute('aria-pressed', String(S.proof));
  $('#stage').classList.toggle('proofing', S.proof);
  $('#stage').style.setProperty('--proof-label', JSON.stringify(S.gamut ? t('proofGamut') : t('proof')));
}

// Pool
function filteredPool() {
  const e = ed();
  const q = S.search.trim().toLowerCase();
  return S.pool.filter((it) => {
    const u = S.usage.get(it.key);
    if (S.filter === 'unplaced' && u?.get(e.id)) return false;
    if (S.filter === 'placed' && !u?.get(e.id)) return false;
    if (S.filter === 'nowhere' && u) return false;
    if (S.filter === 'nofile' && it.hasFile) return false;
    if (q && !it.name.toLowerCase().includes(q)) return false;
    return true;
  });
}
function renderPool() {
  const el = $('#pool'); const e = ed();
  const keep = $('.pool-grid', el)?.scrollTop || 0;
  el.innerHTML = '';
  const total = S.pool.length;
  const placed = S.pool.filter((it) => S.usage.get(it.key)?.get(e.id)).length;
  const nowhere = S.pool.filter((it) => !S.usage.get(it.key)).length;
  const nofile = S.pool.filter((it) => !it.hasFile).length;
  const chip = (id, label, n) => h('button', { class: 'chip', 'aria-pressed': S.filter === id, onclick: () => { S.filter = id; renderPool(); } }, label, n != null ? h('span', { class: 'count' }, n) : null);
  const search = h('input', { class: 'input', type: 'search', placeholder: t('search'), value: S.search, oninput: (ev) => { S.search = ev.target.value; renderPoolGrid(grid); } });
  el.append(h('div', { class: 'pool-head' },
    h('div', { class: 'pool-title' }, h('h2', {}, t('pool')), h('div', { class: 'row' },
      h('button', { class: 'btn ghost small', onclick: () => sourcesModal() }, t('sources')),
      h('button', { class: 'btn ghost small', onclick: () => importModal() }, t('import')),
      h('button', { class: 'btn ghost small', title: t('refresh'), onclick: async () => { setStatus('…'); await loadPool(true); setStatus(''); renderAll(); } }, '↻'))),
    h('div', { class: 'coverage', title: t('placedOf', { a: placed, b: total }) }, h('i', { style: { width: `${total ? (placed / total) * 100 : 0}%` } })),
    h('div', { class: 'pool-stats' }, h('span', { class: 'num' }, t('placedOf', { a: placed, b: total })), nofile ? h('span', { class: 'num' }, t('missingFiles', { n: nofile })) : null),
    h('div', { class: 'chips' }, chip('all', t('fAll'), total), chip('unplaced', t('fUnplaced'), total - placed), chip('nowhere', t('fNowhere'), nowhere), chip('placed', t('fPlaced'), placed), nofile ? chip('nofile', t('fNoFile'), nofile) : null),
    search));
  const grid = h('div', { class: 'pool-grid' });
  el.append(grid);
  renderPoolGrid(grid);
  grid.scrollTop = keep;
  // Files from Finder
  grid.addEventListener('dragover', (ev) => { if (ev.dataTransfer.types.includes('Files')) { ev.preventDefault(); grid.classList.add('drop'); } else if (ev.dataTransfer.types.includes('text/fbs-slot')) ev.preventDefault(); });
  grid.addEventListener('dragleave', () => grid.classList.remove('drop'));
  grid.addEventListener('drop', async (ev) => {
    ev.preventDefault(); grid.classList.remove('drop');
    if (ev.dataTransfer.files.length) { await uploadFiles(ev.dataTransfer.files); return; }
    const slot = ev.dataTransfer.getData('text/fbs-slot');
    if (slot) { const s = JSON.parse(slot); removeFromTarget(s); }
  });
}
function renderPoolGrid(grid) {
  grid.innerHTML = '';
  const items = filteredPool();
  if (!items.length) { grid.append(h('div', { class: 'empty' }, S.pool.length ? '—' : t('emptyPool'))); return; }
  const e = ed();
  let day = '';
  const frag = document.createDocumentFragment();
  for (const it of items) {
    const d = (it.time || '').slice(0, 10);
    if (d !== day) { day = d; frag.append(h('div', { class: 'day' }, d ? new Date(d).toLocaleDateString(getLang(), { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }) : '—')); }
    const u = S.usage.get(it.key);
    const el = h('div', {
      class: `ph${S.poolSel.has(it.key) ? ' sel' : ''}${u?.get(e.id) ? ' used-here' : ''}`, draggable: 'true', title: `${it.name}${it.rating ? ` · ${'★'.repeat(it.rating)}` : ''}`,
      'data-k': it.key,
    }, h('img', { src: thumb(it.key, 240), loading: 'lazy', fetchpriority: 'low', alt: '' }),
      h('div', { class: 'ribbon' }, S.project.editions.map((x) => h('i', { class: u?.get(x.id) ? '' : 'off', style: { '--c': x.color }, title: x.name }))),
      it.rating ? h('div', { class: 'stars' }, '★'.repeat(it.rating)) : null,
      !it.hasFile ? h('div', { class: 'nofile', title: t('fNoFile') }, 'RAW') : null);
    el.addEventListener('click', (ev) => {
      if (ev.metaKey || ev.ctrlKey) { S.poolSel.has(it.key) ? S.poolSel.delete(it.key) : S.poolSel.add(it.key); }
      else if (ev.shiftKey && S.poolSel.size) {
        const keys = items.map((x) => x.key); const last = keys.indexOf([...S.poolSel].pop()); const cur = keys.indexOf(it.key);
        keys.slice(Math.min(last, cur), Math.max(last, cur) + 1).forEach((k) => S.poolSel.add(k));
      } else { S.poolSel.clear(); S.poolSel.add(it.key); }
      grid.querySelectorAll('.ph').forEach((n) => n.classList.toggle('sel', S.poolSel.has(n.dataset.k)));
    });
    el.addEventListener('dblclick', () => addToCurrentPage(S.poolSel.size > 1 && S.poolSel.has(it.key) ? [...S.poolSel] : [it.key]));
    el.addEventListener('dragstart', (ev) => {
      const keys = S.poolSel.has(it.key) ? [...S.poolSel] : [it.key];
      ev.dataTransfer.setData('text/fbs-keys', JSON.stringify(keys));
      ev.dataTransfer.effectAllowed = 'copy';
    });
    frag.append(el);
  }
  grid.append(frag);
}
async function uploadFiles(files, target) {
  // Mac app: use the real paths (no copy). Browser: upload a copy.
  if (window.billerbook?.pathFor) {
    const paths = [...files].map((f) => window.billerbook.pathFor(f)).filter(Boolean);
    if (paths.length) {
      const r = await api(`/api/project/${S.project.id}/op`, { body: { op: 'addPaths', args: { paths }, returnProject: false } });
      S.project.sources = (await api(`/api/project/${S.project.id}`)).sources;
      await loadPool(true);
      if (target != null && r.result.keys.length) mutate((p) => ops.addImages(p, ed().id, target, r.result.keys)); else renderAll();
      return r.result.keys;
    }
  }
  const keys = [];
  for (const f of files) {
    if (!/image\//.test(f.type)) continue;
    setStatus(`↑ ${f.name}`);
    const r = await api(`/api/project/${S.project.id}/upload?name=${encodeURIComponent(f.name)}`, { method: 'PUT', body: f, raw: true });
    keys.push(r.key);
  }
  await loadPool(true);
  setStatus('');
  if (target != null && keys.length) mutate((p) => ops.addImages(p, ed().id, target, keys)); else renderAll();
  return keys;
}
function currentPage() {
  if (S.page != null && S.page < ed().pages.length) return S.page;
  const sp = spreadsOf(ed().pages.length)[S.spread] || [];
  return sp[1] ?? sp[0] ?? null;
}
function addToCurrentPage(keys) {
  if (!ed().pages.length) mutate((p) => ops.insertPages(p, ed().id, 0, 1));
  const pg = currentPage() ?? 0;
  mutate((p) => ops.addImages(p, ed().id, pg, keys));
}

// Stage
function renderStage() {
  const st = $('#stage'); st.innerHTML = '';
  if (S.view === 'cover') return renderCoverStage(st);
  if (S.view === 'overview') return renderOverview(st);
  if (S.view === 'masters') return renderMasterStage(st);
  const e = ed();
  const spreads = spreadsOf(e.pages.length);
  if (!e.pages.length) {
    st.append(h('div', { class: 'empty' }, h('p', {}, t('dropHere')),
      h('button', { class: 'btn primary', onclick: () => mutate((p) => ops.insertPages(p, e.id, 0, 1)) }, `+ ${t('page')}`), ' ',
      h('button', { class: 'btn', onclick: () => autoModal() }, t('autoFill'))));
    return;
  }
  S.spread = clamp(S.spread, 0, spreads.length - 1);
  const [li, ri] = spreads[S.spread];
  const avW = st.clientWidth - 110, avH = st.clientHeight - 70;
  const fitK = Math.max(0.5, Math.min(avW / (2 * e.w), avH / e.h));
  S.fitK = fitK;
  const k = fitK * S.zoom;
  const wrap = h('div', { class: 'spread', style: { width: `${2 * e.w * k}px`, height: `${e.h * k}px`, boxShadow: 'none' } });
  const lbl = li != null && ri != null ? t('pagesN', { a: li + 1, b: ri + 1 }) : t('pageN', { n: (li ?? ri) + 1 });
  st.append(h('div', { class: 'stage-label num' }, `${lbl} · ${e.w} × ${e.h} mm`));
  const leftOwner = li != null ? pageOwner(e, li) : null;
  if (leftOwner?.spread) {
    wrap.append(pageEl(li, 0, k, true));
  } else {
    wrap.append(li != null ? pageEl(li, 0, k) : h('div', { class: 'page none', style: { left: 0, width: `${e.w * k}px`, height: '100%' } }));
    if (ri != null) wrap.append(pageEl(ri, e.w * k, k));
  }
  wrap.append(h('div', { class: 'fold', style: { left: `${e.w * k}px` } }));
  mountStage(st, wrap);
  if (S.spread > 0) st.append(h('button', { class: 'stage-nav prev', onclick: () => go(-1), 'aria-label': 'prev' }, '‹'));
  if (S.spread < spreads.length - 1) st.append(h('button', { class: 'stage-nav next', onclick: () => go(1), 'aria-label': 'next' }, '›'));
  st.append(zoomBar(k));
}
function go(d) {
  const n = spreadsOf(ed().pages.length).length;
  S.spread = clamp(S.spread + d, 0, n - 1); S.sel = null; S.page = null; S.textSel = null; S.msel = null; S.shapeSel = null;
  renderStage(); renderInspector(); highlightStrip();
}

function pageEl(i, left, k, spread = false) {
  const e = ed();
  const p = e.pages[i];
  const W = spread ? 2 * e.w : e.w;
  const bg = p.bg || e.bg || '#ffffff';
  const el = h('div', { class: 'page', style: { left: `${left}px`, width: `${W * k}px`, height: `${e.h * k}px`, background: bg }, 'data-page': i });
  el.addEventListener('mousedown', (ev) => { if (ev.target === el) { S.page = i; S.sel = null; S.textSel = null; renderInspector(); el.closest('.spread')?.querySelectorAll('.frame.sel').forEach((f) => f.classList.remove('sel')); } });
  const frames = buildFrames(e, i, aspectOf);
  const target = { kind: 'page', page: i };
  const gfx = pageGraphic(e, p);
  if (gfx) el.append(graphicEl(gfx, W, e.h, k, bg, e.safety ?? 8));
  if (p.bgPhoto?.key) el.append(h('img', { class: 'bgphoto', src: thumbOf({ key: p.bgPhoto.key, tone: p.bgPhoto.tone }, 1200), alt: '', draggable: 'false', style: { opacity: p.bgPhoto.opacity ?? 0.35 } }));
  frames.forEach((f, i0) => {
    if (f.kind === 'shape') { el.append(shapeEl(f, target, k)); return; }
    if (f.master) { el.append(masterTextEl(f, target, k)); return; }
    const idx = f.li ?? i0;
    const fe = frameEl({ ...f, idx }, target, k, p, { textColor: luminance(bg) < 0.45 ? '#fff' : '#1a1a1a' });
    if (p.layout === 'frei' && f.box == null) addResize(fe, target, { ...f, idx }, k, W, e.h);
    el.append(fe);
  });
  const pn = !spread && pageNumberFor(e, i);
  if (pn) el.append(h('div', { class: 'pnum', style: { [pn.align === 'right' ? 'right' : 'left']: pn.align === 'right' ? `${(e.w - pn.x) * k}px` : pn.align === 'center' ? `${pn.x * k - 10}px` : `${pn.x * k}px`, top: `${(pn.y - 3) * k}px`, fontSize: `${Math.max(7, 2.8 * k)}px`, color: luminance(bg) < 0.45 ? '#fff' : '#333' } }, pn.text));
  if (!frames.some((f) => f.kind === 'image') && LAYOUTS[p.layout]?.group !== 'text' && p.layout !== 'leer') el.append(h('div', { class: 'hint-drop' }, t('dropHere')));
  // guides
  const sf = e.safety || 5;
  el.append(h('div', { class: 'guide', style: { left: `${sf * k}px`, top: `${sf * k}px`, width: `${(W - 2 * sf) * k}px`, height: `${(e.h - 2 * sf) * k}px` } }));
  if (p.layout === 'frei' && e.layoutGrid) {
    const gl = gridLines(e, W, e.h);
    for (const x of gl.xs) el.append(h('div', { class: 'gridline v', style: { left: `${x * k}px` } }));
    for (const y of gl.ys) el.append(h('div', { class: 'gridline h', style: { top: `${y * k}px` } }));
  }
  const n = e.pages.length;
  if (e.glue && (i === 0 || i === n - 1 || (spread && i + 1 === n - 1))) {
    if (i === 0) el.append(h('div', { class: 'glue', style: { left: 0, width: `${e.glue * k}px` }, title: t('glue') }));
    else el.append(h('div', { class: 'glue', style: { right: 0, width: `${e.glue * k}px` }, title: t('glue') }));
  }
  // drop on page = add images
  el.addEventListener('dragover', (ev) => { if (ev.target === el || ev.target.classList.contains('hint-drop')) { ev.preventDefault(); el.classList.add('drop'); } });
  el.addEventListener('dragleave', () => el.classList.remove('drop'));
  el.addEventListener('drop', async (ev) => {
    el.classList.remove('drop');
    if (ev.target !== el && !ev.target.classList.contains('hint-drop')) return;
    ev.preventDefault();
    if (ev.dataTransfer.files.length) return uploadFiles(ev.dataTransfer.files, i);
    const keys = ev.dataTransfer.getData('text/fbs-keys');
    if (keys) { const r = el.getBoundingClientRect(); dropMenu(ev, i, JSON.parse(keys), { x: (ev.clientX - r.left) / r.width, y: (ev.clientY - r.top) / r.height }); }
    const slot = ev.dataTransfer.getData('text/fbs-slot');
    if (slot) { const s = JSON.parse(slot); if (s.kind === 'page') mutate((pr) => ops.swapSlots(pr, e.id, { page: s.page, slot: s.slot }, { page: i, slot: null })); }
  });
  return el;
}

function getSlots(target) {
  const e = ed();
  if (target.kind === 'inside') return [];
  return target.kind === 'cover' ? (e.coverDesign.slots ||= []) : e.pages[target.page].slots;
}
function layerHolder(target) {
  const e = ed();
  if (target.kind === 'master') return (e.masters || []).find((m) => m.id === target.master) || {};
  if (target.kind === 'inside') return (e.coverInside ||= {});
  return target.kind === 'cover' ? e.coverDesign : e.pages[target.page];
}
function getBoxes(target) { return (layerHolder(target).boxes ||= []); }
function getShapes(target) { return (layerHolder(target).shapes ||= []); }
function getLayer(target, key) { return key === 'shapes' ? getShapes(target) : getBoxes(target); }
function layerTarget(target) { return target.kind === 'inside' ? { inside: true } : target.kind === 'cover' ? { cover: true } : target.kind === 'master' ? { master: target.master } : { page: target.page }; }
function getTexts(target) {
  const e = ed();
  if (target.kind === 'inside') return [];
  return target.kind === 'cover' ? (e.coverDesign.texts ||= []) : e.pages[target.page].texts;
}
function removeFromTarget(s) {
  if (s.kind === 'cover') mutate(() => { ed().coverDesign.slots[s.slot] = null; });
  else mutate((p) => ops.removeImage(p, ed().id, s.page, s.slot));
}
const isSel = (target, slot) => S.sel && S.sel.kind === target.kind && S.sel.page === target.page && S.sel.slot === slot;

function frameEl(f, target, k, owner, { textColor = '#1a1a1a' } = {}) {
  const style = { left: `${f.x * k}px`, top: `${f.y * k}px`, width: `${f.w * k}px`, height: `${f.h * k}px` };
  if (f.kind === 'text') {
    const isBox = f.box != null, ix = isBox ? f.box : f.text;
    const texts = isBox ? getBoxes(target) : getTexts(target);
    const role = f.role || 'body';
    const tx = texts[ix] || {};
    const st = resolveStyle(ed(), role, tx);
    const sizePx = st.size * PT_TO_MM * k;
    // While editing, the browser sets the text with the same font files and values. Otherwise the
    // frame shows the server's outlines, so line breaks are exactly those of the PDF.
    const edit = h('div', {
      class: `text-edit${role === 'spine' ? ' spine' : ''}`, contenteditable: 'plaintext-only', spellcheck: 'true', lang: getLang(),
      'data-placeholder': `${STRINGS[getLang()].roles[role] || ''} – ${t('typeHere')}`,
      style: {
        fontFamily: cssFamily(st), fontWeight: st.weight, fontStyle: st.italic ? 'italic' : 'normal', fontSize: `${sizePx}px`,
        lineHeight: String(st.leading), letterSpacing: `${st.tracking / 1000}em`, textTransform: st.caps ? 'uppercase' : 'none',
        textAlign: role === 'spine' ? 'center' : st.align, color: st.color || textColor,
      },
    });
    edit.textContent = tx.value || '';
    const el = h('div', { class: `text-frame${role === 'spine' ? ' spine' : ''}${S.textSel && S.textSel.kind === target.kind && S.textSel.page === target.page && S.textSel.index === ix && !!S.textSel.box === isBox ? ' tsel' : ''}${isBox ? ' box' : ''}`, style }, edit);
    if (isBox) {
      el.dataset.box = String(ix); if (f.angle) el.style.transform = `rotate(${f.angle}deg)`;
      if (target.kind === 'page') {
        if (inMsel(target.page, `b${ix}`)) el.classList.add('msel');
        el.addEventListener('pointerdown', (ev) => { if (ev.shiftKey && ev.button === 0) { ev.preventDefault(); ev.stopPropagation(); toggleMsel(target.page, `b${ix}`); } }, true);
      }
    }
    else { if (f.angle) el.style.transform = `rotate(${f.angle}deg)`; if (target.kind === 'page') el.dataset.fi = String(f.idx); }
    if (tx.value?.trim() && S.project.version != null) {
      const q = target.kind === 'inside' ? 'inside=1' : target.kind === 'cover' ? 'cover=1' : target.kind === 'master' ? `master=${target.master}` : `page=${target.page}`;
      const img = h('img', { class: 'text-svg', alt: '', draggable: 'false', src: `/api/project/${S.project.id}/text.svg?edition=${ed().id}&${q}&frame=${ix}${isBox ? '&box=1' : ''}&v=${S.project.version}-${encodeURIComponent(JSON.stringify(st)).length}-${(tx.value || '').length}` });
      el.append(img);
      el.classList.add('outlined');
    }
    edit.addEventListener('focus', () => {
      el.classList.add('editing');
      S.textSel = { kind: target.kind, page: target.page, master: target.master, index: ix, role, box: isBox }; S.shapeSel = null;
      document.querySelectorAll('.text-frame.tsel').forEach((n) => n.classList.remove('tsel'));
      el.classList.add('tsel');
      renderInspector();
    });
    edit.addEventListener('blur', () => {
      el.classList.remove('editing');
      const v = edit.innerText.replace(/\n$/, '');
      if ((texts[ix]?.value || '') === v) return;
      mutate(() => { const arr = isBox ? getBoxes(target) : getTexts(target); arr[ix] = { ...(arr[ix] || {}), value: v }; }, { skipRender: true });
      renderStrip();
      // New outlines once the save has gone through.
      setTimeout(() => S.view !== 'overview' && !document.activeElement?.isContentEditable && renderStage(), 700);
    });
    edit.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Escape') edit.blur(); });
    if (isBox) {
      const mv = h('div', { class: 'handle move', title: t('moveFrame') }, '✥');
      mv.addEventListener('pointerdown', (ev) => startBoxMove(ev, el, target, ix, k));
      el.append(mv);
      addBoxHandles(el, target, ix, k);
      return el;
    }
    if (target.kind === 'page' && ed().pages[target.page]?.layout === 'frei') {
      if (inMsel(target.page, f.idx)) el.classList.add('msel');
      el.addEventListener('pointerdown', (ev) => { if (ev.shiftKey) { ev.preventDefault(); return toggleMsel(target.page, f.idx); } if (ev.altKey) startFrameMove(ev, el, target, f, k); });
      const mv = h('div', { class: 'handle move', title: t('moveFrame') }, '✥');
      mv.addEventListener('pointerdown', (ev) => startFrameMove(ev, el, target, f, k));
      el.append(mv);
    }
    return el;
  }
  const slots = getSlots(target);
  const slot = slots[f.slot];
  const it = slot && S.poolMap.get(slot.key);
  if (f.shape === 'circle') style.borderRadius = '50%'; else if (f.shape === 'round') style.borderRadius = `${f.radius * k}px`;
  const el = h('div', { class: `frame${it ? ' has' : ' img-empty'}${slot?.fit === 'contain' ? ' contain' : ''}${isSel(target, f.slot) ? ' sel' : ''}`, style });
  if (target.kind === 'page' && inMsel(target.page, f.idx)) el.classList.add('msel');
  if (f.angle) el.style.transform = `rotate(${f.angle}deg)`;
  if (target.kind === 'page') el.dataset.fi = String(f.idx);
  if (f.border) el.append(h('div', { class: 'frame-border', style: { borderWidth: `${Math.max(1, f.border.w * k)}px`, borderColor: f.border.color, borderRadius: style.borderRadius || null } }));
  if (!slot) el.append('+');
  if (slot && !it) { el.classList.add('img-empty'); el.append('?'); }
  let img, pl;
  const layoutImg = () => {
    const s = slots[f.slot];
    pl = placement(f.w, f.h, it.w, it.h, s, flipFocal(it.focal, s));
    Object.assign(img.style, {
      width: `${it.w * pl.s * k}px`, height: `${it.h * pl.s * k}px`,
      left: `${(pl.dx - pl.sx * pl.s) * k}px`, top: `${(pl.dy - pl.sy * pl.s) * k}px`,
      transform: s?.flipH || s?.flipV ? `scale(${s.flipH ? -1 : 1}, ${s.flipV ? -1 : 1})` : '',
    });
  };
  if (it) {
    img = pageImg(slot, f.w * k > 420 ? 1600 : 800);
    el.append(img);
    layoutImg();
    const ppi = Math.round(pl.ppi);
    if (!it.hasFile) el.append(h('span', { class: 'badge err', title: t('fNoFile') }, 'RAW'));
    else if (ppi < 150) el.append(h('span', { class: 'badge err' }, `${ppi} ppi`));
    else if (ppi < Math.min(240, (ed().ppi || 300) * 0.8)) el.append(h('span', { class: 'badge warn' }, `${ppi} ppi`));
    if (target.kind === 'page' && ed().pages[target.page]?.layout === 'frei') {
      const mv = h('div', { class: 'handle move', title: t('moveFrame') }, '✥');
      mv.addEventListener('pointerdown', (ev) => startFrameMove(ev, el, target, f, k));
      el.append(mv);
    }
    const handle = h('div', { class: 'handle', draggable: 'true', title: '⇄' }, '⇄');
    handle.addEventListener('dragstart', (ev) => { ev.stopPropagation(); ev.dataTransfer.setData('text/fbs-slot', JSON.stringify({ ...target, slot: f.slot })); ev.dataTransfer.effectAllowed = 'move'; });
    el.append(handle);
    // pan
    el.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || ev.target === handle || ev.target.classList.contains('rz')) return;
      if (ev.shiftKey && target.kind === 'page' && ed().pages[target.page]?.layout === 'frei') return toggleMsel(target.page, f.idx);
      if (ev.altKey && target.kind === 'page' && ed().pages[target.page]?.layout === 'frei') return startFrameMove(ev, el, target, f, k);
      select(target, f.slot, f.idx);
      const s = slots[f.slot];
      if (s.fit === 'contain' || !pl.crop) return;
      const before = snapshot();
      const start = { x: ev.clientX, y: ev.clientY, ox: s.ox ?? pl.ox ?? 0, oy: s.oy ?? pl.oy ?? 0 };
      try { el.setPointerCapture(ev.pointerId); } catch {} el.classList.add('panning');
      const move = (m) => {
        const dx = (m.clientX - start.x) / k, dy = (m.clientY - start.y) / k;
        const c = pl.crop;
        if (c.ex > 0.01) s.ox = clamp(start.ox - (2 * dx) / c.ex, -1, 1);
        if (c.ey > 0.01) s.oy = clamp(start.oy - (2 * dy) / c.ey, -1, 1);
        layoutImg();
      };
      const up = () => {
        el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.classList.remove('panning');
        if (snapshot() !== before) { S.hist.push(before); S.fut = []; changed(true); renderStrip(); }
      };
      el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
    });
    el.addEventListener('wheel', (ev) => {
      if (!isSel(target, f.slot)) return;
      ev.preventDefault();
      const s = slots[f.slot];
      if (!S.wheelSnap) { S.wheelSnap = snapshot(); }
      s.zoom = clamp((s.zoom || 1) * (1 - ev.deltaY * 0.0025), 1, 6);
      layoutImg();
      clearTimeout(S.wheelT);
      S.wheelT = setTimeout(() => { S.hist.push(S.wheelSnap); S.wheelSnap = null; S.fut = []; changed(true); renderInspector(); renderStrip(); }, 400);
    }, { passive: false });
  } else {
    el.addEventListener('click', (ev) => { if (ev.shiftKey && target.kind === 'page' && ed().pages[target.page]?.layout === 'frei') return toggleMsel(target.page, f.idx); if (!ev.altKey) select(target, f.slot, f.idx); });
    el.addEventListener('pointerdown', (ev) => { if (ev.altKey && target.kind === 'page' && ed().pages[target.page]?.layout === 'frei') startFrameMove(ev, el, target, f, k); });
  }
  el.addEventListener('dragover', (ev) => { ev.preventDefault(); ev.stopPropagation(); el.classList.add('drop'); });
  el.addEventListener('dragleave', () => el.classList.remove('drop'));
  el.addEventListener('drop', async (ev) => {
    ev.preventDefault(); ev.stopPropagation(); el.classList.remove('drop');
    const e = ed();
    if (ev.dataTransfer.files.length) {
      const added = (await uploadFiles(ev.dataTransfer.files)) || [];
      if (added[0]) dropKeys([added[0]]);
      return;
    }
    const keys = ev.dataTransfer.getData('text/fbs-keys');
    if (keys) return dropKeys(JSON.parse(keys));
    const src = ev.dataTransfer.getData('text/fbs-slot');
    if (src) {
      const s = JSON.parse(src);
      if (s.kind === 'page' && target.kind === 'page') mutate((p) => ops.swapSlots(p, e.id, { page: s.page, slot: s.slot }, { page: target.page, slot: f.slot }));
      else mutate(() => {
        const a = getSlots(s), b = getSlots(target);
        const tmp = a[s.slot]; a[s.slot] = b[f.slot] ? { key: b[f.slot].key } : null; b[f.slot] = tmp ? { key: tmp.key } : null;
        ops.normalize(e);
      });
    }
    function dropKeys(list) {
      mutate((p) => {
        if (target.kind === 'cover') { getSlots(target)[f.slot] = { key: list[0] }; return; }
        ops.placeImage(p, e.id, target.page, f.slot, list[0]);
        if (list.length > 1) ops.addImages(p, e.id, target.page, list.slice(1));
      });
      select(target, f.slot);
    }
  });
  return el;
}
function select(target, slot, idx) {
  S.sel = { ...target, slot, idx };
  S.textSel = null; S.msel = null; S.shapeSel = null;
  if (target.kind === 'page') S.page = target.page;
  document.querySelectorAll('.frame.sel').forEach((n) => n.classList.remove('sel'));
  renderStage(); renderInspector();
}

// ---------- free frames: Alt+drag moves, corner handle resizes, snapping to margins and edges ----------
// Snap targets: page edges, margins, centre, thirds and the canon block (inner/top 1/9, outer/bottom 2/9).
function snapLines(W, H, side = 'R') {
  const e = ed(), m = e.margin ?? 12;
  const xs = [0, m, W / 2, W - m, W], ys = [0, m, H / 2, H - m, H, H / 3, (2 * H) / 3, H / 9, (7 * H) / 9];
  const pages = W > e.w * 1.5 ? [[0, 'L'], [e.w, 'R']] : [[0, side]];
  for (const [x0, sd] of pages) {
    const pw = e.w;
    xs.push(x0 + pw / 3, x0 + (2 * pw) / 3, x0 + (sd === 'L' ? (2 * pw) / 9 : pw / 9), x0 + (sd === 'L' ? (8 * pw) / 9 : (7 * pw) / 9));
  }
  if (W > e.w * 1.5) xs.push(e.w, e.w - m, e.w + m);
  // Grid lines first: they win when a margin line is just as close.
  if (e.layoutGrid) { const g = gridLines(e, W, H); return { xs: [...g.xs, ...xs], ys: [...g.ys, ...ys] }; }
  return { xs, ys };
}
const snap = (v, lines, tol) => { for (const l of lines) if (Math.abs(v - l) < tol) return l; return v; };
function startFrameMove(ev, el, target, f, k) {
  ev.preventDefault(); ev.stopPropagation();
  const e = ed(); const p = e.pages[target.page];
  const W = p.spread ? 2 * e.w : e.w, H = e.h;
  const before = snapshot();
  const fr = p.frames[f.idx];
  const start = { x: ev.clientX, y: ev.clientY, fx: fr.x, fy: fr.y };
  // Several frames selected (Shift-click): they move together.
  const group = inMsel(target.page, f.idx) && S.msel.set.length > 1 ? S.msel.set.filter((i) => i !== f.idx && p.frames[i]).map((i) => ({ fr: p.frames[i], x: p.frames[i].x, y: p.frames[i].y, el: el.parentElement?.querySelector(`[data-fi="${i}"]`) })) : [];
  const { xs, ys } = snapLines(W, H, target.page % 2 === 1 ? 'L' : 'R');
  const move = (m) => {
    let nx = start.fx * W + (m.clientX - start.x) / k, ny = start.fy * H + (m.clientY - start.y) / k;
    const w = fr.w * W, h = fr.h * H;
    nx = snap(nx, xs, 2); nx = snap(nx + w, xs, 2) - w; ny = snap(ny, ys, 2); ny = snap(ny + h, ys, 2) - h;
    fr.x = nx / W; fr.y = ny / H;
    el.style.left = `${nx * k}px`; el.style.top = `${ny * k}px`;
    for (const g of group) { g.fr.x = g.x + fr.x - start.fx; g.fr.y = g.y + fr.y - start.fy; if (g.el) { g.el.style.left = `${g.fr.x * W * k}px`; g.el.style.top = `${g.fr.y * H * k}px`; } }
  };
  const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); if (snapshot() !== before) { S.hist.push(before); S.fut = []; changed(); } };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
}
function addResize(el, target, f, k, W, H) {
  const hd = h('div', { class: 'rz', title: '↘' });
  hd.addEventListener('pointerdown', (ev) => {
    ev.preventDefault(); ev.stopPropagation();
    const p = ed().pages[target.page]; const fr = p.frames[f.idx];
    const before = snapshot();
    const start = { x: ev.clientX, y: ev.clientY, w: fr.w * W, h: fr.h * H };
    const { xs, ys } = snapLines(W, H);
    const move = (m) => {
      let w = Math.max(8, start.w + (m.clientX - start.x) / k), hh = Math.max(8, start.h + (m.clientY - start.y) / k);
      if (m.shiftKey) { const it = p.slots[f.slot] && S.poolMap.get(p.slots[f.slot].key); if (it) hh = w * it.h / it.w; } // Shift keeps the photo's aspect
      w = snap(fr.x * W + w, xs, 2) - fr.x * W; hh = snap(fr.y * H + hh, ys, 2) - fr.y * H;
      fr.w = w / W; fr.h = hh / H;
      el.style.width = `${w * k}px`; el.style.height = `${hh * k}px`;
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); if (snapshot() !== before) { S.hist.push(before); S.fut = []; changed(); } };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  });
  el.append(hd);
}

// Cover
function renderCoverStage(st) {
  const inside = S.coverInside && insideAllowed(ed());
  const e = inside ? insideOf(ed()) : ed();
  const { cs, frames } = coverFrames(e, aspectOf);
  const avW = st.clientWidth - 60, avH = st.clientHeight - 60;
  const fitK = Math.min(avW / cs.W, avH / cs.H);
  S.fitK = fitK;
  const k = fitK * S.zoom;
  const bg = e.coverDesign.bg || '#ffffff';
  const wrap = h('div', { class: 'cover-wrap', style: { width: `${cs.W * k}px`, height: `${cs.H * k}px`, background: bg } });
  const target = { kind: inside ? 'inside' : 'cover' };
  if (e.coverDesign.bgGraphic?.id) wrap.append(graphicEl(e.coverDesign.bgGraphic, cs.W, cs.H, k, bg, cs.bleed + (e.safety ?? 6)));
  for (const f of frames) wrap.append(f.kind === 'shape' ? shapeEl(f, target, k) : frameEl(f, target, k, null, { textColor: luminance(bg) < 0.45 ? '#fff' : '#1a1a1a' }));
  const bcEl = barcodeEl(e, cs, k);
  if (bcEl) wrap.append(bcEl);
  const v = cs.visible;
  wrap.append(h('div', { class: 'cover-trim', style: { left: `${v.x * k}px`, top: `${v.y * k}px`, width: `${v.w * k}px`, height: `${v.h * k}px` } }));
  for (const x of [cs.spine.x, cs.spine.x + cs.spine.w]) wrap.append(h('div', { class: 'cover-line', style: { left: `${x * k}px` } }));
  if (cs.hinge) {
    wrap.append(h('div', { class: 'cover-hinge', style: { left: `${(cs.spine.x - cs.hinge) * k}px`, width: `${cs.hinge * k}px` } }));
    wrap.append(h('div', { class: 'cover-hinge', style: { left: `${(cs.spine.x + cs.spine.w) * k}px`, width: `${cs.hinge * k}px` } }));
  }
  st.append(h('div', { class: 'stage-label num' }, `${inside ? t('coverInside') : t('cover')} · ${cs.W.toFixed(1)} × ${cs.H.toFixed(1)} mm · ${t('spine').replace(' (mm)', '')} ${spineOf(e).mm.toFixed(1)} mm${spineOf(e).exact ? '' : ` (${t('spEstimate')})`}`));
  mountStage(st, wrap);
  st.append(zoomBar(k));
}

// Overview + strip
// A book has hundreds of miniatures. Each one asks for its photo only when it comes near the screen,
// otherwise the visible ones wait behind all the others. Photos seen before are set at once.
const seenThumbs = new Set();
const lazyThumbs = new IntersectionObserver((list) => {
  for (const x of list) if (x.isIntersecting) { const u = x.target.dataset.bg; x.target.style.backgroundImage = `url("${u}")`; seenThumbs.add(u); lazyThumbs.unobserve(x.target); }
}, { rootMargin: '400px 1200px' });
function lazyBg(el, url) {
  if (seenThumbs.has(url)) el.style.backgroundImage = `url("${url}")`;
  else { el.dataset.bg = url; lazyThumbs.observe(el); }
  return el;
}
function miniSpread(idx, height) {
  const e = ed();
  const [li, ri] = spreadsOf(e.pages.length)[idx];
  const k = height / e.h;
  const box = h('div', { class: 'mini', style: { width: `${2 * e.w * k}px`, height: `${height}px` } });
  const drawPage = (i, left, spread) => {
    const p = e.pages[i];
    const W = spread ? 2 * e.w : e.w;
    const pg0 = pageGraphic(e, p);
    const gfxBase = pg0 && ['paper-warm', 'paper-cool', 'kraft', 'linen'].includes(pg0.id) ? (pg0.color || GRAPHICS.find((g) => g.id === pg0.id)?.color) : null;
    const pg = h('div', { class: 'mp', style: { left: `${left}px`, width: `${W * k}px`, background: gfxBase || p.bg || e.bg || '#fff' } });
    // Single pages can be dragged on their own; spreads move as a whole with the spread tile.
    if (!spread) {
      pg.draggable = true;
      pg.title = t('dragPage');
      pg.addEventListener('dragstart', (ev) => { ev.stopPropagation(); ev.dataTransfer.setData('text/fbs-page', String(i)); });
    }
    pg.addEventListener('dragover', (ev) => { if (ev.dataTransfer.types.includes('text/fbs-page')) { ev.preventDefault(); ev.stopPropagation(); pg.classList.add('drop'); } });
    pg.addEventListener('dragleave', () => pg.classList.remove('drop'));
    pg.addEventListener('drop', (ev) => {
      const from = ev.dataTransfer.getData('text/fbs-page');
      if (from === '' || from == null) return;
      ev.preventDefault(); ev.stopPropagation(); pg.classList.remove('drop');
      const f = Number(from);
      if (f === i) return;
      const res = mutate((pr) => ops.movePages(pr, e.id, f, 1, i));
      if (res?.added) toast(t('blankAdded', { n: res.added }));
      S.page = null;
    });
    for (const f of buildFrames(e, i, aspectOf)) {
      const st = { left: `${f.x * k}px`, top: `${f.y * k}px`, width: `${f.w * k}px`, height: `${f.h * k}px` };
      if (f.kind === 'shape') { pg.append(h('div', { class: 'mf', style: { ...st, background: f.fill || f.stroke || 'transparent', borderRadius: f.type === 'ellipse' ? '50%' : null, transform: f.angle ? `rotate(${f.angle}deg)` : null } })); continue; }
      if (f.kind === 'text') { pg.append(h('div', { class: 'mt', style: { ...st, height: `${Math.min(f.h, 4) * k}px` } })); continue; }
      const s = p.slots[f.slot];
      const it = s && S.poolMap.get(s.key);
      let url = null;
      if (it) {
        const pl = placement(f.w, f.h, it.w, it.h, s, flipFocal(it.focal, s));
        // A mirrored photo: the same pixels of the file, then the miniature is flipped.
        const sxo = s.flipH ? it.w - pl.sx - pl.sw : pl.sx, syo = s.flipV ? it.h - pl.sy - pl.sh : pl.sy;
        url = thumbOf({ key: s.key, tone: s.tone, toneStrength: s.toneStrength }, 200);
        st.backgroundSize = `${it.w * pl.s * k}px ${it.h * pl.s * k}px`;
        st.backgroundPosition = `${(pl.dx - sxo * pl.s) * k}px ${(pl.dy - syo * pl.s) * k}px`;
        if (s.flipH || s.flipV) st.transform = `scale(${s.flipH ? -1 : 1}, ${s.flipV ? -1 : 1})`;
        st.backgroundColor = 'transparent';
      }
      const mf = h('div', { class: 'mf', style: st });
      pg.append(url ? lazyBg(mf, url) : mf);
    }
    box.append(pg);
  };
  if (li != null && pageOwner(e, li).spread) drawPage(li, 0, true);
  else { if (li != null) drawPage(li, 0); if (ri != null) drawPage(ri, e.w * k); }
  const label = li != null && ri != null ? `${li + 1}–${ri + 1}` : `${(li ?? ri) + 1}`;
  const w = h('div', { class: `mini-wrap${idx === S.spread ? ' cur' : ''}`, 'data-spread': idx, draggable: idx > 0 ? 'true' : null }, box, h('div', { class: 'mini-label num' }, label));
  w.addEventListener('click', () => { S.spread = idx; S.sel = null; S.page = null; if (S.view !== 'pages') S.view = 'pages'; renderAll(); });
  w.addEventListener('dragstart', (ev) => ev.dataTransfer.setData('text/fbs-spread', String(idx)));
  w.addEventListener('dragover', (ev) => { const ty = ev.dataTransfer.types; if (ty.includes('text/fbs-spread') || ty.includes('text/fbs-keys') || ty.includes('text/fbs-slot')) { ev.preventDefault(); w.classList.add('drop'); } });
  w.addEventListener('dragleave', () => w.classList.remove('drop'));
  w.addEventListener('drop', (ev) => {
    ev.preventDefault(); w.classList.remove('drop');
    const from = ev.dataTransfer.getData('text/fbs-spread');
    if (from !== '' && from != null && from !== String(idx)) {
      const f = Number(from);
      mutate((p) => ops.movePages(p, e.id, 2 * f - 1, Math.min(2, e.pages.length - (2 * f - 1)), Math.max(1, 2 * idx - 1)));
      S.spread = idx;
      return;
    }
    const keys = ev.dataTransfer.getData('text/fbs-keys');
    if (keys) { const target = ri ?? li; mutate((p) => ops.addImages(p, e.id, target, JSON.parse(keys))); return; }
    // A photo dragged by its handle from a frame: move it to this spread (right page, or left if there is none).
    const slot = ev.dataTransfer.getData('text/fbs-slot');
    if (slot) {
      const s = JSON.parse(slot);
      if (s.kind !== 'page') return;
      mutate((p) => ops.moveImage(p, e.id, { page: s.page, slot: s.slot }, ri ?? li));
      toast(t('moveToSpread'));
    }
  });
  return w;
}
function renderStrip() {
  const el = $('#strip');
  if (!S.project) return;
  const keep = el.scrollLeft;
  el.innerHTML = '';
  const n = spreadsOf(ed().pages.length).length;
  if (ed().pages.length) for (let i = 0; i < n; i++) el.append(miniSpread(i, 70));
  el.append(h('button', { class: 'add-spread', title: t('insertSpread'), onclick: () => { mutate((p) => ops.insertPages(p, ed().id, null, ed().pages.length % 2 ? 2 : 1)); S.spread = spreadsOf(ed().pages.length).length - 1; renderAll(); } }, '+'));
  el.scrollLeft = keep;
  highlightStrip();
}
function highlightStrip() {
  document.querySelectorAll('.strip .mini-wrap').forEach((w) => w.classList.toggle('cur', Number(w.dataset.spread) === S.spread));
  const cur = $(`.strip .mini-wrap[data-spread="${S.spread}"]`);
  cur?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function renderOverview(st) {
  const o = h('div', { class: 'overview' });
  const n = spreadsOf(ed().pages.length).length;
  if (ed().cover?.mode !== 'none') {
    const e = ed();
    const img = h('img', { src: `/api/project/${S.project.id}/spread.jpg?edition=${e.id}&cover=1&guides=0&w=600&v=${S.project.version || 0}`, alt: t('cover'), loading: 'lazy', style: { height: '120px', width: 'auto', display: 'block' } });
    const w = h('div', { class: 'mini-wrap cover-tile' }, h('div', { class: 'mini', style: { height: '120px' } }, img), h('div', { class: 'mini-label' }, t('cover')));
    w.addEventListener('click', () => { S.view = 'cover'; S.sel = null; renderAll(); });
    o.append(w);
  }
  for (let i = 0; i < n; i++) o.append(miniSpread(i, 120));
  st.append(o);
}

// ---------- inspector ----------
function layoutIcon(id, e, pageIdx) {
  const L = LAYOUTS[id];
  const spread = L.group === 'spread';
  const W = spread ? 2 * e.w : e.w;
  const owner = e.pages[pageIdx];
  const n = L.slots === 'auto' ? Math.max(3, owner?.slots?.length || 0) : L.slots;
  const aspects = (owner?.slots || []).map((s) => (s?.key ? aspectOf(s.key) : null));
  while (aspects.length < n) aspects.push(aspects.length % 2 ? 0.75 : 1.5);
  const c = layoutCtx(e, pageIdx, aspects.slice(0, n), spread);
  const frames = L.build(c);
  const svg = `<svg viewBox="0 0 ${W} ${e.h}"><rect class="pg" width="${W}" height="${e.h}"/>${frames.map((f) => `<rect class="${f.kind === 'image' ? 'im' : 'tx'}" x="${f.x}" y="${f.y}" width="${f.w}" height="${f.kind === 'image' ? f.h : Math.min(f.h, e.h * 0.05)}"/>`).join('')}${spread ? `<line x1="${e.w}" y1="0" x2="${e.w}" y2="${e.h}" stroke="#222" stroke-width="${e.w / 60}"/>` : ''}</svg>`;
  return svg;
}
function renderInspector() {
  const el = $('#inspector'); el.innerHTML = '';
  if (!S.project) return;
  const e = ed();
  if (S.shapeSel) renderShapeSection(el);
  if (S.view === 'masters') return renderMasterInspector(el);
  if (S.view === 'cover') return renderCoverInspector(el);
  // What is selected comes first: the frame or text you just clicked.
  if (S.sel && S.sel.kind === 'page') renderFrameSection(el);
  if (S.textSel && S.textSel.kind === 'page') renderTextSection(el);
  const pg = currentPage();
  if (pg != null && e.pages[pg]) {
    const own = pageOwner(e, pg);
    const p = e.pages[own.owner];
    const title = own.spread ? t('pagesN', { a: own.owner + 1, b: own.owner + 2 }) : t('pageN', { n: own.owner + 1 });
    const lays = h('div', { class: 'layouts' });
    const spreadsOk = own.owner % 2 === 1;
    // On a right page, spread layouts go to the left page of the same opening (the first page has none).
    const spreadTarget = spreadsOk ? own.owner : own.owner >= 2 ? own.owner - 1 : null;
    const photoAspects = (p.slots || []).filter(Boolean).map((s) => aspectOf(s.key) || 1.5);
    const nPhotos = photoAspects.length;
    const variants = nPhotos >= 2 && !own.spread ? autoVariants(e, own.owner, photoAspects) : [];
    const framesSvg = (frames, W) => `<svg viewBox="0 0 ${W} ${e.h}"><rect class="pg" width="${W}" height="${e.h}"/>${frames.map((f) => `<rect class="${f.kind === 'image' ? 'im' : 'tx'}" x="${f.x}" y="${f.y}" width="${f.w}" height="${f.kind === 'image' ? f.h : Math.min(f.h, e.h * 0.05)}"/>`).join('')}${W > e.w ? `<line x1="${e.w}" y1="0" x2="${e.w}" y2="${e.h}" stroke="#222" stroke-width="${e.w / 60}"/>` : ''}</svg>`;
    const groupLabel = (text) => h('div', { class: 'lay-group', style: { gridColumn: '1 / -1' } }, text);
    // Favourite layouts (like Lightroom's favourites), kept per computer.
    let favs = [];
    try { favs = JSON.parse(localStorage.getItem('billerbook-fav-layouts') || '[]').filter((id) => LAYOUTS[id]); } catch {}
    const toggleFav = (id) => {
      const on = !favs.includes(id);
      favs = on ? [...favs, id] : favs.filter((x) => x !== id);
      try { localStorage.setItem('billerbook-fav-layouts', JSON.stringify(favs)); } catch {}
      toast(t(on ? 'favAdded' : 'favRemoved'));
      renderInspector();
    };
    const layButton = (id, variant = null) => {
      const L0 = LAYOUTS[id];
      const isSp = L0.group === 'spread';
      const target = isSp ? spreadTarget : own.owner;
      const name = variant != null ? `${tl(id)} · ${t('variantN', { n: variant + 1 })}` : tl(id);
      const title = isSp && !spreadsOk ? `${name} – ${spreadTarget == null ? t('spreadNoFirst') : t('spreadFromLeft')}` : name;
      const active = p.layout === id && (variant == null || (p.variant || 0) === variant);
      const v = variant != null ? variants.find((x) => x.variant === variant) : null;
      const b = h('button', {
        class: `lay${isSp && !spreadsOk ? ' far' : ''}${variant == null && favs.includes(id) ? ' fav' : ''}`, title: variant == null ? `${title}\n${t('favHint')}` : title, 'aria-label': title, 'aria-pressed': active, disabled: target == null,
        html: v ? framesSvg(v.frames, e.w) : layoutIcon(id, e, target ?? own.owner), style: isSp ? { gridColumn: 'span 2' } : null,
      });
      b.addEventListener('click', () => {
        if (id === 'frei' || target == null) return;
        if (variant != null) return mutate((pr) => ops.setVariant(pr, e.id, own.owner, variant));
        mutate((pr) => ops.setLayout(pr, e.id, target, id));
        if (target !== own.owner) S.page = target;
      });
      if (variant == null) b.addEventListener('contextmenu', (ev) => { ev.preventDefault(); toggleFav(id); });
      return b;
    };
    // 1. What fits the photos on this page, best first (fewest cropped photos, most of the page used).
    const sug = nPhotos ? suggestLayouts(e, own.owner, photoAspects, { limit: 8, spreadsOk, auto: false }) : [];
    if (sug.length) {
      lays.append(groupLabel(t('laySuggest', { n: nPhotos })));
      for (const s of sug) lays.append(layButton(s.id, s.id === 'auto' ? s.variant : null));
    }
    if (favs.length) {
      lays.append(groupLabel(t('favorites')));
      for (const id of favs) lays.append(layButton(id));
    }
    // 2. Every arrangement of the auto grid for these photos (the space bar cycles through the same list).
    if (variants.length > 1) {
      lays.append(groupLabel(t('layVariants')));
      for (const v of variants) lays.append(layButton('auto', v.variant));
    }
    // 3. Everything, filterable by photo count.
    const F = S.layFilter || 'all';
    const filters = [['all', t('layAll')], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4+'], ['text', t('layText')], ['spread', t('laySpreads')]];
    lays.append(h('div', { class: 'lay-filter', style: { gridColumn: '1 / -1' } }, ...filters.map(([k, l]) => h('button', { class: 'chip', 'aria-pressed': F === k, onclick: () => { S.layFilter = k; renderInspector(); } }, l))));
    const fits = (id) => {
      const L = LAYOUTS[id];
      if (F === 'all') return true;
      if (F === 'text') return L.group === 'text';
      if (F === 'spread') return L.group === 'spread';
      if (L.group === 'text' || id === 'leer') return false;
      if (L.slots === 'auto') return true;
      return F === '4' ? L.slots >= 4 : L.slots === Number(F);
    };
    const list = LAYOUT_ORDER.filter(fits);
    if (p.layout === 'frei') list.unshift('frei');
    let lastGroup = null;
    // Plain layouts first, then the photo-book (monograph) family, single pages before spreads.
    list.sort((a, b) => rank(a) - rank(b));
    function rank(id) { const L = LAYOUTS[id]; return (L.group === 'spread' ? 2 : 0) + (L.family === 'monograph' ? 1 : 0) + (id === 'frei' ? -1 : 0); }
    lays.append(groupLabel(t('layAllTitle', { n: list.length })));
    lastGroup = 'single';
    for (const id of list) {
      const L0 = LAYOUTS[id];
      const g = `${L0.group === 'spread' ? 'spread' : 'single'}${L0.family === 'monograph' ? '-mono' : ''}`;
      if (g !== lastGroup && g !== 'single') {
        const label = g === 'single-mono' ? t('layoutsMono') : g === 'spread' ? t('layoutsSpread') : t('layoutsMonoSpread');
        lays.append(groupLabel(g.startsWith('spread') && !spreadsOk ? `${label} · ${spreadTarget == null ? t('spreadNoFirst') : t('spreadFromLeft')}` : label));
      }
      lastGroup = g;
      lays.append(layButton(id));
    }
    const mine = (S.project.customLayouts || []).filter((L) => !L.spread || spreadsOk);
    if (mine.length) {
      lays.append(h('div', { class: 'lay-group', style: { gridColumn: '1 / -1' } }, t('myLayouts')));
      for (const L of mine) {
        const W = L.spread ? 2 * e.w : e.w, H = e.h;
        const svg = `<svg viewBox="0 0 ${W} ${H}"><rect class="pg" width="${W}" height="${H}"/>${L.frames.map((f) => `<rect class="${f.kind === 'text' ? 'tx' : 'im'}" x="${f.x * W}" y="${f.y * H}" width="${f.w * W}" height="${f.h * H}"/>`).join('')}</svg>`;
        const b = h('button', { class: 'lay mine', title: L.name, html: svg, style: L.spread ? { gridColumn: 'span 2' } : null });
        b.addEventListener('click', () => mutate((pr) => ops.applyCustomLayout(pr, e.id, own.owner, L.id)));
        b.addEventListener('contextmenu', (ev) => { ev.preventDefault(); if (confirm(`${t('delete')}: ${L.name}?`)) mutate((pr) => ops.deleteCustomLayout(pr, L.id)); });
        lays.append(b);
      }
    }
    const copyTo = (mode) => {
      let targets = [];
      const n = (p.slots || []).filter(Boolean).length;
      if (mode === 'next') targets = [own.owner + (own.spread ? 2 : 1)];
      else if (mode === 'all') targets = e.pages.map((x, i) => i).filter((i) => pageOwner(e, i).owner === i && i !== own.owner && (e.pages[i].slots || []).filter(Boolean).length === n);
      else if (mode === 'range') {
        const r = prompt(t('clRangePrompt'));
        if (!r) return;
        for (const part of r.split(',')) {
          const [a, b] = part.split('-').map((x) => parseInt(x, 10));
          if (Number.isFinite(a)) for (let i = a; i <= (Number.isFinite(b) ? b : a); i++) targets.push(i - 1);
        }
      }
      let res;
      mutate((pr) => { res = ops.copyLayout(pr, e.id, own.owner, targets); });
      toast(t('layoutCopied', { n: res?.changed ?? 0 }));
    };
    const selKey = [...S.poolSel][0] || (S.sel?.kind === 'page' ? e.pages[pageOwner(e, S.sel.page).owner]?.slots?.[S.sel.slot]?.key : null);
    el.append(h('div', { class: 'sec' },
      h('h3', {}, t('layout'), h('span', {}, `${title} · ${tl(p.layout)}`)), lays,
      h('div', { class: 'row between' }, h('span', { class: 'muted' }, t('background')),
        h('input', { class: 'input', type: 'color', value: p.bg || e.bg || '#ffffff', style: { width: '60px' }, onchange: (ev) => mutate((pr) => ops.setPageProps(pr, e.id, own.owner, { bg: ev.target.value })) })),
      h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => stylesModal() }, t('fontsAndStyles'))),
      h('div', { class: 'row' },
        h('button', { class: 'btn small', title: 'Space', onclick: () => mutate((pr) => ops.shuffleLayout(pr, e.id, own.owner)) }, `⟳ ${t('shuffle')}`),
        h('button', { class: 'btn small', 'aria-pressed': !!p.mirror, onclick: () => mutate((pr) => ops.mirrorLayout(pr, e.id, own.owner)) }, `⇋ ${t('mirrorLayout')}`),
        h('button', { class: 'btn small', onclick: () => addBox({ kind: 'page', page: own.owner }) }, `+ ${t('textBox')}`),
        h('button', { class: 'btn small', onclick: () => addShapeUi({ kind: 'page', page: own.owner }, 'rect') }, `+ ${t('shArea')}`),
        h('button', { class: 'btn small', onclick: () => addShapeUi({ kind: 'page', page: own.owner }, 'line') }, `+ ${t('shLine')}`),
        p.layout !== 'frei' ? h('button', { class: 'btn small', onclick: () => mutate((pr) => ops.toFreeLayout(pr, e.id, own.owner, aspectOf)) }, t('freeEdit')) : null,
        p.layout === 'frei' ? h('button', { class: 'btn small', onclick: () => mutate((pr) => ops.addFreeFrame(pr, e.id, own.owner, 'image')) }, `+ ${t('imageFrame')}`) : null,
        p.layout === 'frei' ? h('button', { class: 'btn small', onclick: () => mutate((pr) => ops.addFreeFrame(pr, e.id, own.owner, 'text')) }, `+ ${t('textFrame')}`) : null,
        p.layout === 'frei' && S.sel?.idx != null && S.sel.page === own.owner ? h('button', { class: 'btn small danger', onclick: () => { mutate((pr) => ops.removeFreeFrame(pr, e.id, own.owner, S.sel.idx)); S.sel = null; renderAll(); } }, t('removeFrame')) : null,
        buildFrames(e, own.owner, aspectOf).some((f) => f.kind === 'text') ? h('button', { class: 'btn small', onclick: () => captions(own.owner) }, t('captionsFromMeta')) : null,
        buildFrames(e, own.owner, aspectOf).some((f) => f.kind === 'text') ? sel([['caption', t('capCaption')], ['filename', t('capFilename')], ['date', t('capDate')]], S.capSource || 'caption', (v) => { S.capSource = v; }) : null),
      p.layout === 'frei' ? h('small', { class: 'muted' }, t('freeHint')) : null,
      p.layout === 'frei' || S.msel?.page === own.owner ? arrangeFields(e, own.owner) : null,
      h('div', { class: 'row' },
        h('button', { class: 'btn small', onclick: () => mutate((pr) => ops.insertPages(pr, e.id, own.owner, 1)) }, `+ ${t('insertBefore')}`),
        h('button', { class: 'btn small', onclick: () => { mutate((pr) => ops.insertPages(pr, e.id, own.owner + (own.spread ? 2 : 1), 1)); } }, `+ ${t('insertAfter')}`),
        h('button', { class: 'btn small danger', onclick: () => { mutate((pr) => ops.deletePages(pr, e.id, own.owner, own.spread ? 2 : 1)); S.page = null; S.sel = null; fixIndexes(); renderAll(); } }, own.spread ? t('deleteSpread') : t('deletePage'))),
      h('div', { class: 'row' },
        h('button', { class: 'btn small', title: '⌘D', onclick: () => mutate((pr) => ops.duplicatePages(pr, e.id, own.owner, own.spread ? 2 : 1)) }, t('duplicatePage')),
        h('button', { class: 'btn small', onclick: () => { const name = prompt(t('layoutName'), tl(p.layout)); if (name != null) mutate((pr) => ops.saveCustomLayout(pr, e.id, own.owner, name)); } }, t('saveLayout'))),
      h('label', { class: 'field' }, h('span', {}, t('copyLayoutTo')),
        sel([['', '…'], ['next', t('clNext')], ['all', t('clAll')], ['range', t('clRange')]], '', (v) => { if (v) copyTo(v); })),
      (e.masters || []).length ? h('label', { class: 'field' }, h('span', {}, t('masterPage')), sel([['', `${t('masterDefault')}${e.master ? `: ${e.masters.find((m) => m.id === e.master)?.name || ''}` : ''}`], ['none', t('masterNone')], ...e.masters.map((m) => [m.id, m.name])], p.master || '', (v) => mutate((pr) => ops.setPageMaster(pr, e.id, { page: own.owner, id: v || null })))) : null),
    h('details', { class: 'sec page-more', open: S.pageMoreOpen || null, ontoggle: (ev) => { S.pageMoreOpen = ev.target.open; } }, h('summary', {}, t('bgGraphic'), ' · ', t('bgPhoto'), ' · ', t('pageMargin')),
      graphicPicker(pageGraphic(e, p), own.spread ? 2 * e.w : e.w, e.h, p.bg || e.bg || '#ffffff', (g) => mutate((pr) => ops.setPageProps(pr, e.id, own.owner, { bgGraphic: g || (e.bgGraphic ? { id: 'none' } : null) }))),
      h('div', { class: 'row between' }, h('span', { class: 'muted' }, t('bgPhoto')),
        p.bgPhoto ? h('img', { class: 'bgthumb', src: thumb(p.bgPhoto.key, 120), alt: '' }) : h('span', { class: 'muted' }, t('bgPhotoNone'))),
      h('div', { class: 'row' },
        h('button', { class: 'btn small', disabled: selKey ? null : true, onclick: () => mutate((pr) => ops.setPageProps(pr, e.id, own.owner, { bgPhoto: { key: selKey, opacity: p.bgPhoto?.opacity ?? 0.35 } })) }, t('bgPhotoSet')),
        p.bgPhoto ? h('button', { class: 'btn small danger', onclick: () => mutate((pr) => ops.setPageProps(pr, e.id, own.owner, { bgPhoto: null })) }, t('remove')) : null),
      p.bgPhoto ? h('label', { class: 'field' }, h('span', {}, `${t('opacity')} ${Math.round((p.bgPhoto.opacity ?? 0.35) * 100)} %`),
        h('input', { type: 'range', min: 0.05, max: 1, step: 0.05, value: p.bgPhoto.opacity ?? 0.35, onchange: (ev) => mutate((pr) => ops.setPageProps(pr, e.id, own.owner, { bgPhoto: { ...p.bgPhoto, opacity: Number(ev.target.value) } })) })) : null,
      h('div', { class: 'grid2' },
        h('label', { class: 'field' }, h('span', {}, `${t('pageMargin')} (mm)`), h('input', { class: 'input num', type: 'number', step: 1, min: 0, value: p.margin ?? '', placeholder: String(e.margin ?? 12), onchange: (ev) => mutate((pr) => ops.setPageProps(pr, e.id, own.owner, { margin: ev.target.value === '' ? null : Number(ev.target.value) })) })),
        h('label', { class: 'field' }, h('span', {}, `${t('pageGap')} (mm)`), h('input', { class: 'input num', type: 'number', step: 0.5, min: 0, value: p.gap ?? '', placeholder: String(e.gap ?? 4), onchange: (ev) => mutate((pr) => ops.setPageProps(pr, e.id, own.owner, { gap: ev.target.value === '' ? null : Number(ev.target.value) })) }))),
      e.pageNumbers && e.pageNumbers !== 'none' ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!p.hideNumber, onchange: (ev) => mutate((pr) => ops.setPageProps(pr, e.id, own.owner, { hideNumber: ev.target.checked || null })) }), ' ', t('hideNumber')) : null));
  }
  // edition + preflight
  const pf = S.preflight;
  const sec = h('div', { class: 'sec' }, h('h3', {}, t('preflight'), h('span', { class: 'num' }, pf ? `${pf.warnings.filter((w) => w.level === 'error').length} / ${pf.warnings.length}` : '')));
  if (pf) {
    if (!pf.warnings.length) sec.append(h('div', { class: 'okline' }, `✓ ${t('allGood')}`));
    const list = h('div', { class: 'pf' });
    for (const w of pf.warnings.slice(0, 80)) {
      list.append(h('button', {
        onclick: () => { if (w.page != null) { S.spread = Math.floor((w.page + 1) / 2); S.page = w.page; S.view = 'pages'; S.sel = w.slot != null ? { kind: 'page', page: w.page, slot: w.slot } : null; renderAll(); } else if (['no-spine', 'icc-auto', 'icc-none', 'icc-file-missing', 'page-max-unknown'].includes(w.code)) editionModal(e); },
      }, h('span', { class: `lv ${w.level}` }), h('span', {}, `${w.page != null ? `${t('pageShort')} ${w.page + 1}: ` : ''}${t(`pf.${w.code}`, w.params || {})}`)));
    }
    sec.append(list);
  }
  sec.append(h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => editionModal(e) }, t('editionSettings'))));
  el.append(sec);
}
async function captions(page) {
  if (S.pendingSave) await save();
  const r = await api(`/api/project/${S.project.id}/op`, { body: { op: 'fillCaptions', args: { edition: ed().id, page, source: S.capSource || 'caption', lang: getLang() } } });
  S.hist.push(snapshot()); S.project = r.project; changed();
  toast(t('captionsFilled', { n: r.result.filled }));
}
function renderFrameSection(el) {
  const e = ed();
  const { page, slot } = S.sel;
  const p = e.pages[pageOwner(e, page).owner];
  const s = p?.slots[slot];
  if (!s) return;
  const it = S.poolMap.get(s.key);
  const frames = buildFrames(e, pageOwner(e, page).owner, aspectOf);
  const f = frames.find((x) => x.kind === 'image' && x.slot === slot);
  const ppi = it && f ? Math.round(placement(f.w, f.h, it.w, it.h, s, it.focal).ppi) : null;
  const upd = (patch) => mutate((pr) => ops.updateSlot(pr, e.id, page, slot, patch));
  el.append(h('div', { class: 'sec' },
    h('h3', {}, t('frame'), h('span', { class: 'num' }, ppi ? `${ppi} ppi` : '')),
    it ? h('div', { class: 'sel-thumb' }, h('img', { src: thumb(s.key, 200), alt: '' }), h('div', {}, h('div', { class: 'name' }, it.name), h('div', { class: 'muted num' }, `${it.w} × ${it.h} px${it.estimated ? ' (LR)' : ''}`))) : null,
    h('div', { class: 'seg' },
      h('button', { 'aria-selected': s.fit !== 'contain', onclick: () => upd({ fit: undefined }) }, t('fill')),
      h('button', { 'aria-selected': s.fit === 'contain', onclick: () => upd({ fit: 'contain', zoom: 1, ox: 0, oy: 0 }) }, t('contain'))),
    h('label', { class: 'field' }, h('span', {}, `${t('zoom')} ${Math.round((s.zoom || 1) * 100)} %`),
      h('input', { type: 'range', min: 1, max: 4, step: 0.01, value: s.zoom || 1, disabled: s.fit === 'contain', onchange: (ev) => upd({ zoom: Number(ev.target.value) }) })),
    h('label', { class: 'field' }, h('span', {}, t('cropAspect')), sel(CROP_ASPECTS.map(([v, l]) => [v, l || t('cropOriginal')]),
      String(s.aspect || ''), (v) => upd({ aspect: v ? Number(v) : undefined, zoom: 1, ox: 0, oy: 0 }))),
    h('div', { class: 'seg' },
      h('button', { 'aria-selected': !!s.flipH, onclick: () => upd({ flipH: s.flipH ? null : true, ...(s.ox != null ? { ox: -s.ox } : {}) }) }, `⇋ ${t('flipH')}`),
      h('button', { 'aria-selected': !!s.flipV, onclick: () => upd({ flipV: s.flipV ? null : true, ...(s.oy != null ? { oy: -s.oy } : {}) }) }, `⇵ ${t('flipV')}`)),
    p.layout === 'frei' && f ? freeFrameFields(e, pageOwner(e, page).owner, f, f.li ?? frames.indexOf(f)) : null,
    toneRow(s, (tone, strength) => mutate((pr) => ops.setTone(pr, e.id, { page }, slot, tone, strength))),
    cellFields(e, page, s, upd),
    h('div', { class: 'row' },
      h('button', { class: 'btn small', onclick: () => mutate((pr) => ops.makeFullBleed(pr, e.id, page, slot)) }, t('fullBleed')),
      h('button', { class: 'btn small', onclick: () => upd({ zoom: 1, ox: 0, oy: 0 }) }, t('resetCrop')),
      h('button', { class: 'btn small danger', onclick: () => { mutate((pr) => ops.removeImage(pr, e.id, page, slot)); S.sel = null; renderInspector(); } }, t('remove')))));
}
// Cell settings like Lightroom's Cell panel: padding, shape and border of the photo.
function cellFields(e, page, s, upd) {
  const shape = s.shape || 'rect';
  const bw = Number(s.border?.w) || 0;
  const cell = { inset: s.inset ?? null, shape: s.shape ?? null, radius: s.radius ?? null, border: s.border ?? null };
  return h('div', { class: 'cell-fields' },
    h('div', { class: 'lay-group' }, t('cell')),
    h('label', { class: 'field' }, h('span', {}, `${t('cellPadding')} ${(Number(s.inset) || 0).toFixed(1)} mm`),
      h('input', { type: 'range', min: 0, max: 20, step: 0.5, value: Number(s.inset) || 0, onchange: (ev) => upd({ inset: Number(ev.target.value) || null }) })),
    h('div', { class: 'seg' }, ...[['rect', t('shapeRect')], ['round', t('shapeRound')], ['circle', t('shapeCircle')]].map(([v, l]) =>
      h('button', { 'aria-selected': shape === v, onclick: () => upd({ shape: v === 'rect' ? null : v, radius: v === 'round' ? (s.radius || 4) : null }) }, l))),
    shape === 'round' ? h('label', { class: 'field' }, h('span', {}, `${t('cornerRadius')} ${Number(s.radius) || 4} mm`),
      h('input', { type: 'range', min: 1, max: 40, step: 0.5, value: Number(s.radius) || 4, onchange: (ev) => upd({ radius: Number(ev.target.value) }) })) : null,
    h('div', { class: 'row' },
      h('label', { class: 'field grow' }, h('span', {}, `${t('photoBorder')} ${bw.toFixed(1)} mm`),
        h('input', { type: 'range', min: 0, max: 6, step: 0.1, value: bw, onchange: (ev) => { const w = Number(ev.target.value); upd({ border: w > 0 ? { w, color: s.border?.color || '#ffffff' } : null }); } })),
      h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(s.border?.color || '') ? s.border.color : '#ffffff', title: t('borderColor'), onchange: (ev) => upd({ border: { w: bw || 0.5, color: ev.target.value } }) })),
    h('div', { class: 'row' },
      h('button', { class: 'btn small', onclick: () => { mutate((pr) => ops.setCellStyle(pr, e.id, cell, { page })); toast(t('cellApplied')); } }, t('cellToPage')),
      h('button', { class: 'btn small', onclick: () => { mutate((pr) => ops.setCellStyle(pr, e.id, cell)); toast(t('cellApplied')); } }, t('cellToBook'))));
}
function barcodeEl(e, cs, k) {
  const bc = e.coverDesign.barcode;
  if (!bc?.mode || bc.mode === 'none') return null;
  let box, inner = '';
  if (bc.mode === 'placeholder') {
    box = { ...KDP_BOX, ...(bc.x != null ? { x: bc.x, y: bc.y } : defaultBarcodeBox(cs, KDP_BOX, 6.35)) };
    inner = `<text x="${box.width / 2}" y="${box.height / 2}" font-size="3" text-anchor="middle" fill="#999" font-family="system-ui">${t('bcPlaceholder')}</text>`;
  } else {
    const p = parseIsbn(bc.isbn);
    if (!p.ok) return null;
    const g = barcodeBars(p.isbn13, { scale: bc.scale || 1, addon: parseAddon(bc.addon), label: isbnLabel(bc.isbn, p.isbn13) });
    box = { width: g.width, height: g.height, ...(bc.x != null ? { x: bc.x, y: bc.y } : defaultBarcodeBox(cs, g, e.safety ?? 6)) };
    inner = g.bars.map((b) => `<rect x="${b.x.toFixed(3)}" y="${b.y.toFixed(3)}" width="${b.w.toFixed(3)}" height="${b.h.toFixed(3)}"/>`).join('')
      + g.texts.map((x) => `<text x="${x.x}" y="${x.y + x.size}" font-size="${x.size / 0.72}" text-anchor="${x.align === 'center' ? 'middle' : 'start'}" font-family="'bb-work-sans', sans-serif">${String(x.text).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]))}</text>`).join('');
  }
  return h('div', { class: 'barcode', style: { left: `${box.x * k}px`, top: `${box.y * k}px`, width: `${box.width * k}px`, height: `${box.height * k}px` },
    html: `<svg viewBox="0 0 ${box.width} ${box.height}" width="100%" height="100%"><rect width="${box.width}" height="${box.height}" fill="#fff"/><g fill="#000">${inner}</g></svg>` });
}

// ISBN barcode or the print shop's placeholder on the back cover.
function barcodeSection(e) {
  const cd = e.coverDesign;
  const bc = cd.barcode || {};
  const prov = findProvider(e.provider);
  const set = (patch) => mutate((p) => ops.setCover(p, e.id, { barcode: patch }));
  const isbn = bc.isbn ? parseIsbn(bc.isbn) : null;
  const hint = prov.barcode === 'required' ? t('bcRequired', { shop: prov.name }) : prov.barcode === 'placeholder' ? t('bcPlaceholderHint', { shop: prov.name }) : t('bcOptional');
  return h('details', { class: 'sec', open: bc.mode || prov.barcode ? true : null }, h('summary', {}, t('barcode')),
    h('small', { class: 'muted' }, hint),
    h('div', { class: 'seg' },
      h('button', { 'aria-selected': !bc.mode || bc.mode === 'none', onclick: () => set({ mode: 'none' }) }, t('bcNone')),
      h('button', { 'aria-selected': bc.mode === 'isbn', onclick: () => set({ mode: 'isbn' }) }, 'ISBN'),
      h('button', { 'aria-selected': bc.mode === 'placeholder', onclick: () => set({ mode: 'placeholder' }) }, t('bcPlaceholder'))),
    bc.mode === 'isbn' ? h('div', {},
      h('label', { class: 'field' }, h('span', {}, 'ISBN'), h('input', { class: 'input num', value: bc.isbn || '', placeholder: '978-3-…', onchange: (ev) => set({ isbn: ev.target.value.trim() }) }),
        isbn ? h('small', { style: { color: isbn.ok ? 'var(--ok)' : 'var(--error)' } }, isbn.ok ? `✓ ${isbn.isbn13}${isbn.converted ? ` (${t('bcConverted')})` : ''}` : t(`bcErr.${isbn.error}`)) : null),
      h('div', { class: 'grid2' },
        h('label', { class: 'field' }, h('span', {}, t('bcAddon')), h('input', { class: 'input num', value: bc.addon || '', placeholder: '90000', maxlength: 5, onchange: (ev) => set({ addon: ev.target.value.trim() }) })),
        h('label', { class: 'field' }, h('span', {}, `${t('bcScale')} %`), h('input', { class: 'input num', type: 'number', min: 80, max: 200, step: 5, value: Math.round((bc.scale || 1) * 100), onchange: (ev) => set({ scale: Number(ev.target.value) / 100 }) })))) : null);
}

// ---------- text, graphics, tone ----------
function renderTextSection(el) {
  const e = ed();
  const ts = S.textSel;
  const target = ts.kind === 'inside' ? { inside: true, box: true } : ts.kind === 'cover' ? { cover: true, box: !!ts.box } : ts.kind === 'master' ? { master: ts.master, box: true } : { page: ts.page, box: !!ts.box };
  const tkey = ts.box ? 'boxes' : 'texts';
  const arr = ts.kind === 'inside' ? e.coverInside?.boxes || [] : ts.kind === 'cover' ? e.coverDesign[tkey] || [] : ts.kind === 'master' ? (e.masters || []).find((m) => m.id === ts.master)?.boxes || [] : e.pages[pageOwner(e, ts.page).owner]?.[tkey] || [];
  const tx = arr[ts.index];
  if (ts.kind === 'page' && !e.pages[pageOwner(e, ts.page).owner]) return;
  const st = resolveStyle(e, ts.role, tx || {});
  const set = (patch) => mutate((pr) => ops.setTextProps(pr, e.id, target, ts.index, patch));
  const styles = [['', `${t('styleOfRole')}: ${STRINGS[getLang()].roles[ts.role] || ts.role}`], ...customStyles(e).map((x) => [x.id, x.name || x.id])];
  const fams = (S.catalog?.families || []).map((f) => [f.id, f.name]);
  const own = (k) => tx && tx[k] != null;
  el.append(h('div', { class: 'sec' },
    h('h3', {}, t('textSec'), h('span', {}, STRINGS[getLang()].roles[ts.role] || ts.role)),
    h('label', { class: 'field' }, h('span', {}, t('textStyle')), sel(styles, tx?.style || '', (v) => set({ style: v || null }))),
    h('div', { class: 'grid2' },
      h('label', { class: 'field' }, h('span', {}, t('fontLbl')), sel([['', `– ${S.catalog?.families?.find((f) => f.id === st.family)?.name || st.family}`], ...fams], own('family') ? tx.family : '', (v) => set({ family: v || null }))),
      h('label', { class: 'field' }, h('span', {}, `${t('size')} (pt)`), h('input', { class: 'input num', type: 'number', step: 0.5, min: 4, value: own('size') ? tx.size : '', placeholder: String(st.size), onchange: (ev) => set({ size: ev.target.value === '' ? null : Number(ev.target.value) }) }))),
    h('div', { class: 'seg' },
      ...['left', 'center', 'right'].map((a) => h('button', { 'aria-selected': st.align === a, onclick: () => set({ align: a }) }, { left: '⇤', center: '↔', right: '⇥' }[a])),
      h('button', { 'aria-selected': st.weight >= 600, onclick: () => set({ weight: st.weight >= 600 ? 400 : 700 }), style: { fontWeight: 700 } }, 'B'),
      h('button', { 'aria-selected': !!st.italic, onclick: () => set({ italic: !st.italic }), style: { fontStyle: 'italic' } }, 'I'),
      h('button', { 'aria-selected': !!st.caps, onclick: () => set({ caps: !st.caps }) }, 'AA')),
    h('div', { class: 'grid2' },
      h('label', { class: 'field' }, h('span', {}, t('tracking')), h('input', { class: 'input num', type: 'number', step: 10, value: own('tracking') ? tx.tracking : '', placeholder: String(st.tracking), onchange: (ev) => set({ tracking: ev.target.value === '' ? null : Number(ev.target.value) }) })),
      h('label', { class: 'field' }, h('span', {}, `${t('opacity')} %`), h('input', { class: 'input num', type: 'number', min: 5, max: 100, step: 5, value: own('opacity') ? Math.round(tx.opacity * 100) : '', placeholder: String(Math.round((st.opacity ?? 1) * 100)), onchange: (ev) => set({ opacity: ev.target.value === '' ? null : Math.max(0.05, Math.min(1, Number(ev.target.value) / 100)) }) })),
      h('label', { class: 'field' }, h('span', {}, t('leading')), h('input', { class: 'input num', type: 'number', step: 0.05, min: 0.8, value: own('leading') ? tx.leading : '', placeholder: String(st.leading), onchange: (ev) => set({ leading: ev.target.value === '' ? null : Number(ev.target.value) }) }))),
    h('div', { class: 'row between' }, h('span', { class: 'muted' }, t('textColor')),
      h('div', { class: 'row' }, h('input', { class: 'input', type: 'color', value: st.color || '#1a1a1a', style: { width: '60px' }, onchange: (ev) => set({ color: ev.target.value }) }),
        own('color') ? h('button', { class: 'btn small', onclick: () => set({ color: null }) }, t('autoColor')) : null)),
    h('div', { class: 'row' },
      h('button', { class: 'btn small', onclick: () => {
        const name = prompt(t('styleName'), '');
        if (!name) return;
        const id = name.toLowerCase().replace(/[^a-z0-9äöüß]+/g, '-').replace(/^-|-$/g, '') || `s${Date.now()}`;
        const patch = { name };
        for (const k of STYLE_KEYS) if (st[k] != null) patch[k] = st[k];
        mutate((pr) => { ops.setTextStyle(pr, e.id, id, patch); ops.setTextProps(pr, e.id, target, ts.index, { style: id, ...Object.fromEntries(STYLE_KEYS.map((k) => [k, null])) }); });
      } }, t('saveAsStyle')),
      h('button', { class: 'btn small', onclick: () => stylesModal() }, t('fontsAndStyles')),
      STYLE_KEYS.some((k) => own(k)) ? h('button', { class: 'btn small', onclick: () => set(Object.fromEntries(STYLE_KEYS.map((k) => [k, null]))) }, t('clearFormatting')) : null)));
  if (ts.box && tx) el.append(boxFields(e, target, ts.index, tx));
}

// Position and size of a free frame in mm (numbers instead of dragging).
function freeFrameFields(e, owner, f, idx) {
  const p = e.pages[owner];
  const W = p.spread ? 2 * e.w : e.w, H = e.h;
  const fr = p.frames?.[idx];
  if (!fr) return null;
  const field = (key, label, total) => h('label', { class: 'field' }, h('span', {}, `${label} (mm)`),
    h('input', { class: 'input num', type: 'number', step: 0.5, value: Math.round(fr[key] * total * 10) / 10, onchange: (ev) => mutate((pr) => ops.updateFreeFrame(pr, e.id, owner, idx, { [key]: Number(ev.target.value) / total })) }));
  const turn = (v) => mutate((pr) => ops.updateFreeFrame(pr, e.id, owner, idx, { angle: v }));
  return h('div', {}, h('div', { class: 'grid4' }, field('x', 'X', W), field('y', 'Y', H), field('w', t('width'), W), field('h', t('height'), H)),
    h('div', { class: 'row' }, h('label', { class: 'field' }, h('span', {}, `${t('rotate')} (°)`), h('input', { class: 'input num', type: 'number', step: 1, min: -180, max: 180, value: Number(fr.angle) || 0, onchange: (ev) => turn(Number(ev.target.value) || 0) })),
      ...[-90, 0, 90].map((v) => h('button', { class: 'btn small', 'aria-pressed': (Number(fr.angle) || 0) === v, onclick: () => turn(v) }, `${v}°`))));
}

function graphicPicker(current, W, H, bg, onPick) {
  const grid = h('div', { class: 'gfx-grid' });
  grid.append(h('button', { 'aria-pressed': !current, title: t('none'), onclick: () => onPick(null), html: `<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="${safeColor(bg)}"/><path d="M1 9L9 1" stroke="#c33" stroke-width="0.4"/></svg>` }));
  for (const g of GRAPHICS) {
    const svg = graphicSvg(g.id, 60, 60, { bg, inset: 8, seed: 7 }).replace(/width="[^"]+mm" height="[^"]+mm"/, '');
    grid.append(h('button', { 'aria-pressed': current?.id === g.id, title: nameOf(g), html: svg, onclick: () => onPick({ id: g.id, color: current?.id === g.id ? current.color : undefined, opacity: current?.opacity }) }));
  }
  return h('div', {}, h('div', { class: 'row between' }, h('span', { class: 'muted' }, t('bgGraphic')),
    current ? h('input', { class: 'input', type: 'color', title: t('graphicColor'), value: current.color || GRAPHICS.find((g) => g.id === current.id)?.color || '#888888', style: { width: '46px' }, onchange: (ev) => onPick({ ...current, color: ev.target.value }) }) : null),
  grid,
  current ? h('label', { class: 'field' }, h('span', {}, `${t('opacity')} ${Math.round((current.opacity ?? 1) * 100)} %`), h('input', { type: 'range', min: 0.1, max: 1, step: 0.05, value: current.opacity ?? 1, onchange: (ev) => onPick({ ...current, opacity: Number(ev.target.value) }) })) : null);
}

function toneRow(slot, onPick) {
  const row = h('div', { class: 'tone-row' });
  const opts = [{ id: null, name: { en: 'Original', de: 'Original' } }, ...TONES];
  for (const o of opts) {
    const st = { backgroundImage: `url("${thumbOf({ key: slot.key, tone: o.id, toneStrength: slot.toneStrength }, 120)}")` };
    row.append(h('button', { 'aria-pressed': (slot.tone || null) === o.id, title: nameOf(o), style: st, onclick: () => onPick(o.id, slot.toneStrength) }));
  }
  return h('div', {}, h('div', { class: 'row between' }, h('span', { class: 'muted' }, t('tone')), h('span', { class: 'muted' }, slot.tone ? nameOf(TONES.find((x) => x.id === slot.tone)) : '')),
    row,
    slot.tone && slot.tone !== 'bw' ? h('label', { class: 'field' }, h('span', {}, `${t('toneStrength')} ${Math.round((slot.toneStrength ?? 0.6) * 100)} %`), h('input', { type: 'range', min: 0.1, max: 1, step: 0.05, value: slot.toneStrength ?? 0.6, onchange: (ev) => onPick(slot.tone, Number(ev.target.value)) })) : null);
}

// Fonts and text styles of the edition: presets, role styles, own styles, own font files.
function stylesModal() {
  const e = ed();
  modal((close) => {
    const body = h('div', {});
    const draw = () => {
      body.innerHTML = '';
      const e2 = ed();
      const fams = (S.catalog?.families || []).map((f) => [f.id, f.name]);
      const presets = h('div', { class: 'row' }, ...(S.catalog?.presets || []).map((pr) => h('button', { class: 'btn small', style: { fontFamily: cssFamily({ family: pr.family }) }, onclick: () => { mutate((p) => ops.applyStylePreset(p, e2.id, pr.id)); draw(); } }, nameOf(pr))));
      const rows = [...ROLES.map((r) => ({ id: r, label: STRINGS[getLang()].roles[r] || r, role: r })), ...customStyles(e2).map((x) => ({ id: x.id, label: x.name || x.id, role: 'body' }))];
      const list = h('div', { class: 'list' });
      for (const r of rows) {
        const st = resolveStyle(e2, r.role, ROLES.includes(r.id) ? {} : { style: r.id });
        const set = (patch) => { mutate((p) => ops.setTextStyle(p, e2.id, r.id, patch)); draw(); };
        list.append(h('div', { class: 'li', style: { display: 'block' } },
          h('div', { class: 'row between' }, h('strong', {}, r.label),
            !ROLES.includes(r.id) ? h('button', { class: 'btn small danger', onclick: () => set(null) }, t('delete')) : (e2.textStyles?.[r.id] ? h('button', { class: 'btn small', onclick: () => set(null) }, t('reset')) : null)),
          h('div', { class: 'style-preview', style: { fontFamily: cssFamily(st), fontWeight: st.weight, fontStyle: st.italic ? 'italic' : 'normal', fontSize: `${Math.min(28, st.size * 1.4)}px`, letterSpacing: `${st.tracking / 1000}em`, textTransform: st.caps ? 'uppercase' : 'none' } }, t('stylePreviewText')),
          h('div', { class: 'grid2' },
            h('label', { class: 'field' }, h('span', {}, t('fontLbl')), sel(fams, st.family, (v) => set({ family: v }))),
            h('label', { class: 'field' }, h('span', {}, `${t('size')} (pt)`), h('input', { class: 'input num', type: 'number', step: 0.5, value: st.size, onchange: (ev) => set({ size: Number(ev.target.value) }) }))),
          h('div', { class: 'grid2' },
            h('label', { class: 'field' }, h('span', {}, t('weight')), sel([[300, 'Light'], [400, 'Regular'], [500, 'Medium'], [700, 'Bold']], st.weight, (v) => set({ weight: Number(v) }))),
            h('label', { class: 'field' }, h('span', {}, t('tracking')), h('input', { class: 'input num', type: 'number', step: 10, value: st.tracking, onchange: (ev) => set({ tracking: Number(ev.target.value) }) })),
            h('label', { class: 'field' }, h('span', {}, `${t('opacity')} %`), h('input', { class: 'input num', type: 'number', min: 5, max: 100, step: 5, value: Math.round((st.opacity ?? 1) * 100), onchange: (ev) => set({ opacity: Math.max(0.05, Math.min(1, Number(ev.target.value) / 100)) }) }))),
          h('div', { class: 'row' },
            h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!st.italic, onchange: (ev) => set({ italic: ev.target.checked }) }), ' ', t('italic')),
            h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!st.caps, onchange: (ev) => set({ caps: ev.target.checked }) }), ' ', t('caps')),
            h('label', { class: 'field', style: { flex: 1 } }, h('span', {}, t('leading')), h('input', { class: 'input num', type: 'number', step: 0.05, value: st.leading, onchange: (ev) => set({ leading: Number(ev.target.value) }) })))));
      }
      body.append(
        h('label', { class: 'field' }, h('span', {}, t('bookFont')), sel(fams, e2.font && !['sans', 'serif'].includes(e2.font) ? e2.font : resolveStyle(e2, 'body').family, (v) => { mutate((p) => ops.updateEdition(p, e2.id, { font: v })); draw(); })),
        h('h3', { class: 'small-h' }, t('stylePresets')), presets,
        h('h3', { class: 'small-h' }, t('textStyles')), list,
        h('div', { class: 'row' },
          h('button', { class: 'btn small', onclick: () => { const name = prompt(t('styleName')); if (name) { mutate((p) => ops.setTextStyle(p, e2.id, name.toLowerCase().replace(/[^a-z0-9äöüß]+/g, '-'), { name })); draw(); } } }, `+ ${t('newStyle')}`),
          h('button', { class: 'btn small', onclick: async () => {
            try {
              const pth = await pickPath('file', t('addFont'));
              if (!pth) return;
              if (S.pendingSave) await save();
              const r = await api(`/api/project/${S.project.id}/op`, { body: { op: 'addFont', args: { path: pth } } });
              S.project = r.project; S.catalog = await api(`/api/design-catalog?p=${S.project.id}`);
              $('#fontcss').href = `/api/fonts.css?p=${S.project.id}&v=${Date.now()}`;
              toast(t('fontAdded', { name: r.result.added[0]?.name || '' })); draw(); renderAll();
            } catch (err) { toast(err.message); }
          } }, `+ ${t('addFont')}`),
          h('button', { class: 'btn small', onclick: () => systemFontsModal(async (paths) => {
            if (S.pendingSave) await save();
            const r = await api(`/api/project/${S.project.id}/op`, { body: { op: 'addFont', args: { paths } } });
            S.project = r.project; S.catalog = await api(`/api/design-catalog?p=${S.project.id}`);
            $('#fontcss').href = `/api/fonts.css?p=${S.project.id}&v=${Date.now()}`;
            toast(t('fontAdded', { name: r.result.added[0]?.name || '' })); draw(); renderAll();
          }) }, `+ ${t('macFonts')}`)),
        h('small', { class: 'muted' }, t('fontNote')));
    };
    draw();
    return [h('h2', {}, `${t('fontsStylesTitle')} · ${e.name}`), body, h('div', { class: 'foot' }, h('button', { class: 'btn primary', onclick: close }, t('close')))];
  }, { wide: true });
}

function renderCoverInspector(el) {
  const e = ed();
  if (insideAllowed(e)) {
    const face = (v) => { S.coverInside = v; S.sel = null; S.textSel = null; S.shapeSel = null; renderStage(); renderInspector(); };
    el.append(h('div', { class: 'sec' }, h('div', { class: 'seg' }, h('button', { 'aria-selected': !S.coverInside, onclick: () => face(false) }, t('coverOutside')), h('button', { 'aria-selected': !!S.coverInside, onclick: () => face(true) }, t('coverInside')))));
  }
  if (S.textSel?.kind === 'cover' || S.textSel?.kind === 'inside') renderTextSection(el);
  if (S.coverInside && insideAllowed(e)) {
    el.append(h('div', { class: 'sec' }, h('small', { class: 'muted' }, t('coverInsideHint')),
      h('div', { class: 'row between' }, h('span', { class: 'muted' }, t('background')), h('input', { class: 'input', type: 'color', value: e.coverInside?.bg || '#ffffff', style: { width: '60px' }, onchange: (ev) => mutate((p) => ops.setCover(p, e.id, { insideBg: ev.target.value })) })),
      h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => addBox({ kind: 'inside' }) }, `+ ${t('textBox')}`), h('button', { class: 'btn small', onclick: () => addShapeUi({ kind: 'inside' }, 'rect') }, `+ ${t('shArea')}`), h('button', { class: 'btn small', onclick: () => addShapeUi({ kind: 'inside' }, 'line') }, `+ ${t('shLine')}`))));
    return;
  }
  const cd = e.coverDesign;
  const lays = h('div', { class: 'layouts', style: { gridTemplateColumns: '1fr 1fr' } });
  const cs = coverSpec(e);
  for (const id of COVER_ORDER) {
    const frames = COVER_LAYOUTS[id].build(cs);
    const svg = `<svg viewBox="0 0 ${cs.W} ${cs.H}"><rect class="pg" width="${cs.W}" height="${cs.H}"/>${frames.map((f) => `<rect class="${f.kind === 'image' ? 'im' : 'tx'}" x="${f.x}" y="${f.y}" width="${f.w}" height="${f.kind === 'image' ? f.h : Math.min(f.h, 12)}"/>`).join('')}</svg>`;
    const b = h('button', { class: 'lay', title: tl(id), 'aria-pressed': (cd.layout || 'cover-front') === id, html: svg });
    b.addEventListener('click', () => mutate(() => { ops.setCoverLayout(e, id); }));
    lays.append(b);
  }
  const spineIn = h('input', { class: 'input num', type: 'number', step: '0.1', min: 0, value: e.spine ?? '', placeholder: spineOf({ ...e, spine: null }).mm.toFixed(1), onchange: (ev) => mutate((p) => ops.updateEdition(p, e.id, { spine: ev.target.value === '' ? null : Number(ev.target.value) })) });
  el.append(h('div', { class: 'sec' }, h('h3', {}, t('layout')), lays,
    h('label', { class: 'field' }, h('span', {}, t('spine')), spineIn, h('small', {}, t('spineHint', { n: e.pages.length, e: spineOf({ ...e, spine: null }).mm.toFixed(1) }))),
    h('div', { class: 'row between' }, h('span', { class: 'muted' }, t('background')), h('input', { class: 'input', type: 'color', value: cd.bg || '#ffffff', style: { width: '60px' }, onchange: (ev) => mutate(() => { cd.bg = ev.target.value; }) })),
    graphicPicker(cd.bgGraphic, cs.W, cs.H, cd.bg || '#ffffff', (g) => mutate((p) => ops.setCover(p, e.id, { bgGraphic: g }))), h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => addBox({ kind: 'cover' }) }, `+ ${t('textBox')}`), h('button', { class: 'btn small', onclick: () => addShapeUi({ kind: 'cover' }, 'rect') }, `+ ${t('shArea')}`), h('button', { class: 'btn small', onclick: () => addShapeUi({ kind: 'cover' }, 'line') }, `+ ${t('shLine')}`))));
  el.append(barcodeSection(e));
  if (S.sel?.kind === 'cover') {
    const s = cd.slots[S.sel.slot];
    if (s) el.append(h('div', { class: 'sec' }, h('h3', {}, t('frame')),
      h('div', { class: 'seg' },
        h('button', { 'aria-selected': s.fit !== 'contain', onclick: () => mutate(() => { delete s.fit; }) }, t('fill')),
        h('button', { 'aria-selected': s.fit === 'contain', onclick: () => mutate(() => { s.fit = 'contain'; }) }, t('contain'))),
      h('label', { class: 'field' }, h('span', {}, t('zoom')), h('input', { type: 'range', min: 1, max: 4, step: 0.01, value: s.zoom || 1, onchange: (ev) => mutate(() => { s.zoom = Number(ev.target.value); }) })),
      toneRow(s, (tone, strength) => mutate((p) => ops.setTone(p, e.id, { cover: true }, S.sel.slot, tone, strength))),
      h('button', { class: 'btn small danger', onclick: () => mutate(() => { cd.slots[S.sel.slot] = null; }) }, t('remove'))));
  }
}

// ---------- modals ----------
function modal(content, { wide = false } = {}) {
  const root = $('#modal-root');
  const back = h('div', { class: 'backdrop' });
  const box = h('div', { class: `modal${wide ? ' wide' : ''}`, role: 'dialog', 'aria-modal': 'true' });
  const close = () => { back.remove(); document.removeEventListener('keydown', esc); };
  const esc = (ev) => { if (ev.key === 'Escape') close(); };
  document.addEventListener('keydown', esc);
  back.addEventListener('mousedown', (ev) => { if (ev.target === back) close(); });
  box.append(...[].concat(content(close)).filter((x) => x != null && x !== false));
  back.append(box); root.append(back);
  box.querySelector('input,select,button')?.focus();
  return close;
}
async function pickPath(kind, prompt) {
  if (window.billerbook?.pick) return window.billerbook.pick(kind, prompt);
  const r = await api('/api/pick', { body: { kind, prompt } });
  return r.path;
}
function pathField(label, value, { kind = 'folder', hint, onChange } = {}) {
  const input = h('input', { class: 'input', value: value || '', placeholder: t('pathPlaceholder'), onchange: (ev) => onChange?.(ev.target.value.trim()) });
  const btn = h('button', { class: 'btn', type: 'button', onclick: async () => {
    try { const pth = await pickPath(kind, label); if (pth) { input.value = pth; onChange?.(pth); } } catch (e) { toast(e.message); }
  } }, t('choose'));
  return h('label', { class: 'field' }, h('span', {}, label), h('div', { class: 'row', style: { flexWrap: 'nowrap' } }, input, btn), hint ? h('small', {}, hint) : null);
}
function sel(options, value, onChange) {
  const s = h('select', { class: 'input', onchange: (ev) => onChange(ev.target.value) });
  for (const [v, l] of options) s.append(h('option', { value: v, selected: String(v) === String(value) }, l));
  return s;
}

// Where projects, print files and finished PDFs are kept, each with its own folder if wanted.
function storageModal(force = false) {
  modal((close) => {
    const box = h('div', { class: 'storage' }, '…');
    const gb = (n) => (n == null ? '' : t('storageFree', { n: (n / 1e9).toFixed(n > 1e11 ? 0 : 1) }));
    const row = (key, title, hint, l, change) => h('div', { class: 'storage-row' },
      h('div', { class: 'row between' }, h('b', {}, title), h('span', { class: 'muted num' }, l.available ? gb(l.free) : h('span', { style: { color: 'var(--error)' } }, t('storageAway')))),
      h('code', { title: l.path }, l.path),
      h('div', { class: 'row' },
        h('button', { class: 'btn small', onclick: async () => { try { const d = await pickPath('folder', title); if (d) await change(d); } catch (e) { toast(e.message); } } }, t('storageChange')),
        h('button', { class: 'btn small', onclick: () => (window.billerbook?.reveal ? window.billerbook.reveal(l.path) : api('/api/reveal', { body: { path: l.path } })) }, t('reveal')),
        l.own ? h('button', { class: 'btn small', onclick: () => change(null) }, t('storageStandard')) : null),
      h('small', { class: 'muted' }, hint));
    const draw = async () => {
      const l = await api('/api/locations');
      const place = (which) => async (d) => { try { await api('/api/locations', { body: { which, path: d } }); toast(t('storageSaved')); await draw(); } catch (e) { toast(e.message); } };
      const work = async (d) => {
        try {
          if (S.pendingSave) await save();
          const r = await api('/api/work-folder', { body: { path: d } });
          if (S.sys) S.sys.workFolder = r.workFolder;
          toast(t('workFolderDone', { n: r.copied }));
          if (S.project) await openProject(S.project.id);
          await draw();
        } catch (e) { toast(e.message); }
      };
      box.innerHTML = '';
      box.append(row('projects', t('storageProjects'), t('storageProjectsHint'), l.projects, work),
        row('print', t('storagePrint'), t('storagePrintHint'), l.print, place('print')),
        row('exports', t('storageExports'), t('storageExportsHint'), l.exports, place('exports')));
    };
    draw().catch((e) => { box.textContent = e.message; });
    return [h('h2', {}, t('storage')), box, h('div', { class: 'foot' }, h('button', { class: 'btn primary', onclick: () => { close(); if (force) projectsModal(force); } }, t('close')))];
  }, { wide: true });
}

function projectsModal(force = false) {
  modal((close) => {
    const list = h('div', { class: 'list' }, '…');
    api('/api/projects').catch((e) => { list.innerHTML = ''; list.append(h('div', { class: 'li', style: { color: 'var(--error)' } }, e.status === 503 ? t('workMissing') : e.message), h('button', { class: 'btn small', onclick: () => { close(); projectsModal(force); } }, t('retry'))); return null; }).then((ps) => {
      if (!ps) return;
      list.innerHTML = '';
      if (!ps.length) list.append(h('div', { class: 'li muted' }, '—'));
      for (const p of ps) list.append(h('div', { class: 'li' }, h('span', { class: 'grow' }, p.name), h('span', { class: 'muted' }, p.editions.map((e) => `${e.name} ${e.pages}`).join(' · ')),
        h('button', { class: 'btn small', onclick: () => { close(); openProject(p.id); } }, t('open')),
        h('button', { class: 'btn small danger', title: t('deleteProjectQ', { name: p.name }), onclick: async () => {
          if (!confirm(t('deleteProjectQ', { name: p.name }))) return;
          try { await api(`/api/project/${p.id}`, { method: 'DELETE' }); } catch (err) { alert(err.message); return; }
          if (S.project?.id === p.id) { S.project = null; try { localStorage.removeItem('billerbook-last'); } catch {} history.replaceState(null, '', location.pathname); }
          close(); toast(t('projectDeleted'));
          if (!S.project) { const rest = await api('/api/projects'); if (rest.length) await openProject(rest[0].id); else { document.body.classList.add('no-project'); projectsModal(true); return; } }
          projectsModal(force);
        } }, t('deleteProject'))));
    });
    const st = { name: '', folder: '' };
    return [
      !S.project ? h('div', { class: 'welcome' }, h('img', { src: 'icon.png', alt: '' }), h('div', {}, h('h2', {}, t('welcomeTitle')), h('p', { class: 'muted' }, t('welcomeText')))) : null,
      h('h2', {}, t('projects')), list,
      h('h2', { style: { fontSize: '14px' } }, t('newProject')),
      h('label', { class: 'field' }, h('span', {}, t('projectName')), h('input', { class: 'input', placeholder: t('projectPlaceholder'), oninput: (ev) => { st.name = ev.target.value; } })),
      pathField(t('folders'), '', { onChange: (v) => { st.folder = v; } }),
      h('small', { class: 'muted' }, `${t('lightroom')}: ${t('sources')} →`),
      h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => { close(); storageModal(force); } }, `${t('storage')}…`)),
      h('div', { class: 'foot' }, !force ? h('button', { class: 'btn', onclick: close }, t('cancel')) : null,
        h('button', { class: 'btn primary', onclick: async () => {
          const p = await api('/api/projects', { body: { name: st.name || 'Photo book', folder: st.folder || undefined } });
          close(); await openProject(p.id); document.body.classList.remove('no-project');
          if (!st.folder) sourcesModal();
        } }, t('create'))),
    ];
  });
}

function sourcesModal() {
  const pr = S.project;
  const src = structuredClone(pr.sources || { folders: [] });
  src.folders ||= [];
  modal((close) => {
    const folderList = h('div', { class: 'list' });
    const drawFolders = () => {
      folderList.innerHTML = '';
      if (!src.folders.length) folderList.append(h('div', { class: 'li muted' }, '—'));
      src.folders.forEach((f, i) => folderList.append(h('div', { class: 'li' }, h('span', { class: 'grow', title: f }, f), h('button', { class: 'btn small', onclick: () => { src.folders.splice(i, 1); drawFolders(); } }, '×'))));
    };
    drawFolders();
    const lr = (src.lightroom ||= { catalog: '', collections: [], exportFolder: '' });
    lr.collections ||= [];
    const colList = h('div', { class: 'list' }, h('div', { class: 'li muted' }, '—'));
    const fmt = { provider: 'wmd', format: 'hc-a4-quer' };
    const loadCols = async () => {
      if (!lr.catalog) return;
      colList.innerHTML = '<div class="li muted">…</div>';
      try {
        const cols = await api('/api/lightroom/collections', { body: { catalog: lr.catalog } });
        colList.innerHTML = '';
        for (const c of cols) {
          const cb = h('input', { type: 'checkbox', checked: lr.collections.includes(c.id), onchange: (ev) => { if (ev.target.checked) lr.collections.push(c.id); else lr.collections = lr.collections.filter((x) => x !== c.id); } });
          colList.append(h('label', { class: 'li' }, cb, h('span', { class: 'grow', title: c.path }, c.path), h('span', { class: `tag${c.type === 'book' ? ' book' : ''}` }, c.type === 'book' ? t('books') : t('collection')), h('span', { class: 'muted num' }, c.count),
            c.type === 'book' ? h('button', { class: 'btn small', type: 'button', title: t('importBookHint'), onclick: async (ev) => {
              ev.preventDefault();
              await saveSources();
              const r = await api(`/api/project/${pr.id}/lightroom-book`, { body: { collectionId: c.id, name: c.name, ...fmt } });
              toast(t('imported', { n: r.pages }));
              close(); await reloadProject({ pool: true }); S.ed = S.project.editions.length - 1; S.spread = 0; renderAll();
            } }, t('importBook')) : null));
        }
      } catch (e) { colList.innerHTML = ''; colList.append(h('div', { class: 'li', style: { color: 'var(--error)' } }, e.message)); }
    };
    loadCols();
    const c1 = { collections: [...(src.captureone?.collections || [])], exportFolder: src.captureone?.exportFolder || '', changed: false };
    const c1List = h('div', { class: 'list' }, h('div', { class: 'li muted' }, src.captureone ? `${src.captureone.document || 'Capture One'}: ${src.captureone.snapshot?.length || 0} ${t('photos')}` : '—'));
    const loadC1 = async () => {
      c1List.innerHTML = '<div class="li muted">…</div>';
      try {
        const r = await api('/api/captureone/collections', { body: {} });
        c1List.innerHTML = '';
        if (!r.collections.length) c1List.append(h('div', { class: 'li muted' }, '—'));
        for (const c of r.collections) {
          const cb = h('input', { type: 'checkbox', checked: c1.collections.includes(c.id), onchange: (ev) => { c1.changed = true; c1.collections = ev.target.checked ? [...c1.collections, c.id] : c1.collections.filter((x) => x !== c.id); } });
          c1List.append(h('label', { class: 'li' }, cb, h('span', { class: 'grow', title: c.path.join(' › ') }, c.path.join(' › ')), h('span', { class: 'tag' }, c.kind), h('span', { class: 'muted num' }, c.count ?? '')));
        }
      } catch (e) { c1List.innerHTML = ''; c1List.append(h('div', { class: 'li', style: { color: 'var(--error)' } }, e.message)); }
    };
    const saveC1 = async () => {
      if (!c1.changed) return;
      const r = await api(`/api/project/${pr.id}/captureone`, { body: { collections: c1.collections, exportFolder: c1.exportFolder || null } });
      if (r.variants) toast(t('c1Result', { n: r.usable, m: r.needExport }));
    };
    const prov = findProvider(fmt.provider);
    const saveSources = async () => {
      const clean = { ...src, lightroom: lr.catalog ? lr : undefined };
      await api(`/api/project/${pr.id}/op`, { body: { op: 'setSources', args: { sources: clean }, returnProject: false } });
    };
    return [
      h('h2', {}, t('sources')),
      h('div', { class: 'field' }, h('span', {}, t('folders')), folderList),
      h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: async () => {
        try { const pth = await pickPath('folder', t('addFolder')); if (pth) { src.folders.push(pth); drawFolders(); } }
        catch { const p = prompt(t('pathPlaceholder')); if (p) { src.folders.push(p); drawFolders(); } }
      } }, `+ ${t('addFolder')}`)),
      h('h2', { style: { fontSize: '14px' } }, t('lightroom')),
      pathField(t('catalog'), lr.catalog, { kind: 'file', onChange: (v) => { lr.catalog = v; loadCols(); } }),
      h('div', { class: 'field' }, h('span', {}, t('collections')), colList),
      h('div', { class: 'row muted small' }, t('lrPluginHint'), ' ',
        h('button', { class: 'btn small', onclick: async () => { try { const r = await api('/api/lightroom/install-plugin', { method: 'POST', body: {} }); toast(t('lrPluginInstalled')); console.log(r); } catch (err) { alert(err.message); } } }, t('lrPlugin'))),
      h('div', { class: 'row muted' }, `${t('importBook')} → `, sel(prov.formats.map((f) => [f.id, f.label[getLang()] || f.label.en]), fmt.format, (v) => { fmt.format = v; })),
      pathField(t('exportFolder'), lr.exportFolder, { hint: t('exportFolderHint'), onChange: (v) => { lr.exportFolder = v; } }),
      h('h2', { style: { fontSize: '14px' } }, 'Capture One'),
      h('div', { class: 'row muted small' }, t('c1Hint'), ' ', h('button', { class: 'btn small', type: 'button', onclick: loadC1 }, t('c1Load'))),
      h('div', { class: 'field' }, h('span', {}, t('collections')), c1List),
      pathField(t('c1ExportFolder'), c1.exportFolder, { hint: t('c1ExportHint'), onChange: (v) => { c1.exportFolder = v; c1.changed = true; } }),
      h('div', { class: 'foot' }, h('button', { class: 'btn', onclick: close }, t('cancel')),
        h('button', { class: 'btn primary', onclick: async () => { await saveSources(); try { await saveC1(); } catch (err) { alert(err.message); return; } close(); setStatus('…'); await reloadProject({ pool: true }); setStatus(''); } }, t('apply'))),
    ];
  }, { wide: true });
}

const lab = (o) => (o && typeof o === 'object' ? o[getLang()] || o.en : o || '');
const SPEC_KEYS = ['provider', 'format', 'binding', 'w', 'h', 'paper', 'bleed', 'safety', 'glue', 'interior', 'blankEnds', 'pageMin', 'pageMax', 'pageStep',
  'colourWanted', 'spineTextMin', 'cover', 'spineRule', 'profileStatus'];
const EDIT_KEYS = ['name', 'wholePhotos', ...SPEC_KEYS.filter((k) => !['provider', 'format'].includes(k)), 'spine', 'margin', 'gutter', 'gap', 'ppi', 'colorMode', 'icc', 'font', 'bg', 'pageNumbers', 'pageNumberFrom', 'pageNumberTo', 'pageNumberStart', 'sharpen', 'quality', 'printBoost'];

async function refreshProviders() {
  const list = await api('/api/profiles');
  registerProfiles(list.filter((p) => p.user));
  S.sys.providers = list;
}

function downloadJson(name, data) {
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })), download: name });
  document.body.append(a); a.click(); a.remove();
}

function pickFile(accept) {
  return new Promise((resolve) => {
    const inp = h('input', { type: 'file', accept, style: { display: 'none' }, onchange: () => { resolve(inp.files[0] || null); inp.remove(); } });
    document.body.append(inp); inp.click();
  });
}

function editionModal(existing) {
  const isNew = !existing;
  const e = existing ? structuredClone(existing) : { name: '', provider: 'wmd', format: 'sc-a4-hoch', copyFrom: '' };
  if (isNew) Object.assign(e, ops.addEdition({ editions: [] }, { provider: 'wmd', format: 'sc-a4-hoch' }), { name: '' });
  const L = getLang();
  modal((close) => {
    const body = h('div', { style: { display: 'grid', gap: '14px' } });
    const draw = () => {
      body.innerHTML = '';
      const prov = findProvider(e.provider);
      const f = prov.formats.find((x) => x.id === e.format) || prov.formats[0];
      const papers = papersOf(prov, e.binding);
      const applyFormat = (provider, format, paper) => {
        const spec = editionSpecFrom(provider, format, paper);
        for (const k of SPEC_KEYS) e[k] = structuredClone(spec[k]);
        e.colorMode = spec.colourWanted === 'srgb' ? 'rgb' : 'cmyk';
        delete e.coverTemplate; e.spine = null;
        draw();
      };
      const num = (key, label, step = 0.5) => h('label', { class: 'field' }, h('span', {}, label), h('input', { class: 'input num', type: 'number', step, value: e[key] ?? '', onchange: (ev) => { e[key] = ev.target.value === '' ? null : Number(ev.target.value); draw(); } }));
      const cnum = (key, label) => h('label', { class: 'field' }, h('span', {}, label), h('input', { class: 'input num', type: 'number', step: 0.1, value: e.cover?.[key] ?? 0, onchange: (ev) => { e.cover = { ...e.cover, [key]: Number(ev.target.value) || 0 }; draw(); } }));
      const iccOpts = [['', S.sys.iccDefault ? t('iccAuto', { name: S.sys.iccDefault.split('/').pop().replace(/\.ic[cm]$/i, '') }) : t('noIcc')], ...S.sys.icc.map((p) => [p, p.split('/').pop()])];
      if (e.icc && !S.sys.icc.includes(e.icc)) iccOpts.push([e.icc, e.icc.split('/').pop()]);
      iccOpts.push(['__pick', t('iccPick')]);
      const preview = { ...e, pages: existing?.pages || [] };
      const sp = spineOf(preview), cs = coverSpec(preview);
      const status = e.profileStatus || 'manual';
      const srcLabel = { formula: t('spFormula'), table: t('spTable'), estimate: t('spEstimate'), template: t('spTemplate'), manual: t('spManual') }[sp.source] || sp.source;
      const ruleUrl = e.spineRule?.url;
      const pagesRule = [e.pageMin ? `${t('min')} ${e.pageMin}` : null, e.pageMax ? `${t('max')} ${e.pageMax}` : null, e.pageStep ? `${t('step')} ${e.pageStep}` : null].filter(Boolean).join(' · ');
      body.append(...[
        h('label', { class: 'field' }, h('span', {}, 'Name'), h('input', { class: 'input', value: e.name, placeholder: isNew ? t('editionPlaceholder') : '', oninput: (ev) => { e.name = ev.target.value; } })),
        h('div', { class: 'grid2' },
          h('label', { class: 'field' }, h('span', {}, t('provider')), sel(allProviders().map((p) => [p.id, `${p.user ? '★ ' : ''}${p.name}${p.region ? ` · ${p.region}` : ''}`]), e.provider, (v) => applyFormat(v, findProvider(v).formats[0].id))),
          h('label', { class: 'field' }, h('span', {}, t('format')), sel(prov.formats.map((x) => [x.id, `${lab(x.label)} · ${x.w} × ${x.h} mm`]), e.format, (v) => applyFormat(e.provider, v)))),
        h('div', { class: `profile-note st-${status}` },
          h('b', {}, t(`st.${status}`)), ' ', prov.notes ? lab(prov.notes) : '',
          prov.sources?.length ? h('div', { class: 'srcs' }, `${t('sources')}: `, ...prov.sources.map((u, i) => h('a', { href: u, target: '_blank', rel: 'noopener' }, `[${i + 1}]`)), prov.checked ? ` · ${t('checked')} ${prov.checked}` : '') : null),
        f.custom ? h('div', { class: 'grid3' }, num('w', `${t('width')} (mm)`, 1), num('h', `${t('height')} (mm)`, 1),
          h('label', { class: 'field' }, h('span', {}, t('binding')), sel(Object.keys(prov.bindings).map((b) => [b, t(b)]), e.binding, (v) => { const fm = prov.formats.find((x) => x.binding === v) || f; applyFormat(e.provider, fm.id); e.binding = v; }))) : null,
        papers.length ? h('label', { class: 'field' }, h('span', {}, t('paper')), sel(papers.map((x) => [x.id, lab(x.label)]), e.paper, (v) => applyFormat(e.provider, e.format, v))) : null,
        h('fieldset', { class: 'box' }, h('legend', {}, t('spineAndCover')),
          h('div', { class: 'spine-line' },
            h('span', { class: 'big' }, `${sp.mm.toFixed(1)} mm`), ' ', h('span', { class: `tag ${sp.exact ? 'ok' : 'warn'}` }, srcLabel),
            ' ', t('forPages', { n: preview.pages.length }),
            ruleUrl && !sp.exact ? h('a', { href: ruleUrl, target: '_blank', rel: 'noopener', class: 'calc-link' }, t('printerCalc')) : null),
          h('div', { class: 'muted small' }, t('coverSize', { w: cs.W.toFixed(1), h: cs.H.toFixed(1) })),
          h('div', { class: 'grid2' },
            h('label', { class: 'field' }, h('span', {}, t('spineManual')), h('input', { class: 'input num', type: 'number', step: 0.1, min: 0, value: e.spine ?? '', placeholder: sp.source !== 'manual' ? sp.mm.toFixed(1) : '', onchange: (ev) => { e.spine = ev.target.value === '' ? null : Number(ev.target.value); draw(); } })),
            h('div', { class: 'field' }, h('span', {}, t('coverTemplate')),
              e.coverTemplate ? h('div', { class: 'row' }, `${e.coverTemplate.W} × ${e.coverTemplate.H} mm `, h('button', { class: 'btn small', onclick: () => { delete e.coverTemplate; draw(); } }, t('remove')))
                : h('button', { class: 'btn small', onclick: async () => {
                  const file = await pickFile('application/pdf');
                  if (!file) return;
                  try {
                    const r = await fetch('/api/cover-template/read', { method: 'POST', headers: { 'content-type': 'application/pdf', 'x-client': CLIENT }, body: file });
                    const j = await r.json();
                    if (!r.ok) throw new Error(j.error || r.statusText);
                    e.coverTemplate = { W: j.W, H: j.H, source: 'pdf' }; toast(t('templateRead', { w: j.W, h: j.H })); draw();
                  } catch (err) { alert(err.message); }
                } }, t('importTemplate')))),
          h('details', {}, h('summary', {}, t('coverDetails')),
            h('div', { class: 'grid3' }, cnum('wrap', `${t('wrap')} (mm)`), cnum('overW', `${t('overW')} (mm)`), cnum('overH', `${t('overH')} (mm)`)),
            h('div', { class: 'grid3' }, cnum('joint', `${t('joint')} (mm)`), cnum('hinge', `${t('hingeZone')} (mm)`),
              h('label', { class: 'field' }, h('span', {}, t('coverMode')), sel([['spread', t('cmSpread')], ['pages', t('cmPages')], ['none', t('cmNone')]], e.cover?.mode || 'spread', (v) => { e.cover = { ...e.cover, mode: v }; }))))),
        h('fieldset', { class: 'box' }, h('legend', {}, t('interiorFile')),
          h('div', { class: 'grid2' },
            h('label', { class: 'field' }, h('span', {}, t('interiorLayout')), sel([['single', t('ilSingle')], ['spreads', t('ilSpreads')]], e.interior || 'single', (v) => { e.interior = v; draw(); })),
            h('label', { class: 'field' }, h('span', {}, t('colourWanted')), h('div', { class: 'muted', style: { paddingTop: '8px' } }, e.colourWanted === 'srgb' ? 'sRGB' : 'CMYK'))),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!e.blankEnds, onchange: (ev) => { e.blankEnds = ev.target.checked; } }), ' ', t('blankEnds')),
          h('label', { class: 'check', title: t('wholePhotosHint') }, h('input', { type: 'checkbox', checked: !!e.wholePhotos, onchange: (ev) => { e.wholePhotos = ev.target.checked; } }), ' ', t('wholePhotos')),
          h('div', { class: 'muted small' }, `${t('pageRules')}: ${pagesRule || '–'}`),
          h('div', { class: 'grid3' }, num('bleed', `${t('bleed')} (mm)`), num('safety', `${t('safety')} (mm)`), num('glue', `${t('glue')} (mm)`))),
        h('div', { class: 'grid3' }, num('margin', `${t('margin')} (mm)`), num('gutter', `${t('gutter')} (mm)`), num('gap', `${t('gap')} (mm)`)),
        h('div', { class: 'grid3' },
          h('label', { class: 'field' }, h('span', {}, t('colorMode')), sel([['cmyk', t('cmyk')], ['rgb', t('rgb')]], e.colorMode, (v) => { e.colorMode = v; })),
          h('label', { class: 'field' }, h('span', {}, t('icc')), sel(iccOpts, e.icc || '', async (v) => {
            if (v !== '__pick') { e.icc = v || null; return; }
            const p = await pickPath('file', t('iccPick'));
            if (p && /\.ic[cm]$/i.test(p)) e.icc = p; else if (p) alert(t('iccNotProfile'));
            draw();
          })),
          num('ppi', t('resolution'), 10)),
        e.colorMode === 'cmyk' ? h('label', { class: 'field', title: t('printBoostHint') }, h('span', {}, t('printBoost')),
          sel([['', t('pbOff')], ['1.03', '+3 %'], ['1.05', '+5 %'], ['1.08', '+8 %'], ['1.12', '+12 %']], e.printBoost ? String(e.printBoost) : '', (v) => { e.printBoost = v ? Number(v) : null; })) : null,
        h('div', { class: 'grid2' },
          h('label', { class: 'field' }, h('span', {}, t('pageNumbers')), sel([['none', t('pnNone')], ['outer', t('pnOuter')], ['center', t('pnCenter')], ['top-outer', t('pnTopOuter')], ['top-center', t('pnTopCenter')]], e.pageNumbers || 'none', (v) => { e.pageNumbers = v; })),
          h('label', { class: 'field' }, h('span', {}, t('sharpen')), sel([['none', t('none')], ['low', t('shLow')], ['standard', t('shStandard')], ['high', t('shHigh')]], e.sharpen || 'standard', (v) => { e.sharpen = v; })),
          h('label', { class: 'field' }, h('span', {}, t('quality')), sel([['standard', t('qStandard')], ['compact', t('qCompact')], ['light', t('qLight')]], e.quality || 'standard', (v) => { e.quality = v; }))),
        h('div', { class: 'grid2' }, pnNum(e, 'pageNumberFrom', t('pnFrom'), 1), pnNum(e, 'pageNumberStart', t('pnStart'), 1), pnNum(e, 'pageNumberTo', t('pnTo'), null)),
        h('div', { class: 'grid2' },
          h('label', { class: 'field' }, h('span', {}, t('fontLbl')), sel((S.catalog?.families || []).map((f) => [f.id, f.name]), resolveStyle(e, 'body').family, (v) => { e.font = v; })),
          h('label', { class: 'field' }, h('span', {}, t('pageBg')), h('input', { class: 'input', type: 'color', value: e.bg || '#ffffff', onchange: (ev) => { e.bg = ev.target.value; } }))),
        isNew ? h('label', { class: 'field' }, h('span', {}, t('copyFrom')), sel([['', t('emptyEdition')], ...S.project.editions.map((x) => [x.id, x.name])], e.copyFrom, (v) => { e.copyFrom = v; })) : null,
        h('div', { class: 'row' },
          h('button', { class: 'btn small', onclick: () => { const pr = profileFromEdition({ ...e, pages: [] }, prompt(t('profileName'), `${prov.name} (${lab(f.label)})`) || undefined); downloadJson(`${pr.id}.billerbook-profile.json`, pr); } }, t('exportProfile')),
          h('button', { class: 'btn small', onclick: async () => {
            const file = await pickFile('application/json,.json');
            if (!file) return;
            try {
              const pr = JSON.parse(await file.text());
              const errs = validateProfile(pr);
              if (errs.length) throw new Error(`${t('invalidProfile')}: ${errs.join(', ')}`);
              pr.user = true;
              await api('/api/profiles', { method: 'POST', body: pr });
              await refreshProviders();
              applyFormat(pr.id, pr.formats[0].id);
            } catch (err) { alert(err.message); }
          } }, t('importProfile'))),
      ].filter(Boolean));
    };
    draw();
    return [
      h('h2', {}, isNew ? t('newEdition') : t('editionSettings')), body,
      h('div', { class: 'foot' },
        !isNew && S.project.editions.length > 1 ? h('button', { class: 'btn danger left', onclick: () => { if (confirm(`${t('delete')}: ${existing.name}?`)) { mutate((p) => { p.editions = p.editions.filter((x) => x.id !== existing.id); }); S.ed = 0; fixIndexes(); renderAll(); close(); } } }, t('delete')) : null,
        h('button', { class: 'btn', onclick: close }, t('cancel')),
        h('button', { class: 'btn primary', onclick: () => {
          const patch = {};
          for (const k of EDIT_KEYS) patch[k] = structuredClone(e[k]);
          const tpl = e.coverTemplate ? structuredClone(e.coverTemplate) : null;
          if (isNew) {
            mutate((p) => {
              const ne = ops.addEdition(p, { name: e.name || t('edition'), provider: e.provider, format: e.format, paper: e.paper, copyFrom: e.copyFrom || undefined });
              const { name, ...rest } = patch;
              Object.assign(ne, rest, { provider: e.provider, format: e.format });
              if (tpl) ne.coverTemplate = tpl;
              ops.normalize(ne);
            });
            S.ed = S.project.editions.length - 1; S.spread = 0;
          } else mutate((p) => { const x = ops.getEdition(p, existing.id); Object.assign(x, patch, { provider: e.provider, format: e.format }); if (tpl) x.coverTemplate = tpl; else delete x.coverTemplate; ops.normalize(x); });
          renderAll(); loadPreflight(); close();
        } }, isNew ? t('create') : t('save'))),
    ];
  }, { wide: true });
}

// A selection is laid out in the chosen order, not in the order the photos were clicked.
function orderedSelection(order) {
  return ops.orderItems(S.pool.filter((it) => S.poolSel.has(it.key)), order).map((it) => it.key);
}

// Fonts installed on this computer: search, pick a family, all its styles are added to the project.
function systemFontsModal(onPick) {
  modal((close) => {
    const list = h('div', { class: 'list sysfonts' }, h('small', { class: 'muted' }, t('loading')));
    const search = h('input', { class: 'input', type: 'search', placeholder: t('search'), autofocus: true });
    let all = [];
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      list.innerHTML = '';
      const hits = all.filter((f) => !q || f.family.toLowerCase().includes(q)).slice(0, 200);
      if (!hits.length) list.append(h('small', { class: 'muted' }, t('noFonts')));
      for (const f of hits) {
        const styles = f.styles.map((x) => `${x.weight}${x.italic ? 'i' : ''}`).join(' · ');
        list.append(h('div', { class: 'row between' }, h('div', {}, h('b', {}, f.family), h('div', { class: 'muted small' }, styles)),
          h('button', { class: 'btn small', onclick: async (ev) => {
            ev.target.disabled = true;
            try { await onPick(f.styles.map((x) => x.path)); close(); } catch (err) { toast(err.message); ev.target.disabled = false; }
          } }, t('add'))));
      }
    };
    search.addEventListener('input', draw);
    api('/api/system-fonts').then((r) => { all = r; draw(); }).catch((err) => { list.innerHTML = ''; list.append(h('small', { class: 'muted' }, err.message)); });
    return [h('h2', {}, t('macFonts')), h('p', { class: 'muted' }, t('macFontsNote')), search, list,
      h('div', { class: 'foot' }, h('button', { class: 'btn', onclick: close }, t('close')))];
  }, { wide: true });
}

function autoModal() {
  const o = { perPage: 3, highlightRating: 5, filter: 'unplaced', minRating: 0, breakHours: 36, replace: false, style: 'grid', rightHand: false, order: S.project.sources?.lightroom?.catalog ? 'lightroom' : 'time' };
  modal((close) => [
    h('h2', {}, t('autoTitle')),
    h('label', { class: 'field' }, h('span', {}, t('autoStyle')), sel([['grid', t('autoGrid')], ['yearbook', t('autoYear')], ['monograph', t('autoMono')]], o.style, (v) => { o.style = v; })),
    h('label', { class: 'row' }, h('input', { type: 'checkbox', onchange: (ev) => { o.rightHand = ev.target.checked; } }), t('autoRightHand')),
    h('label', { class: 'field' }, h('span', {}, t('autoOrder')), sel([
      ...(S.project.sources?.lightroom?.catalog ? [['lightroom', t('orderLightroom')]] : []),
      ['time', t('orderTime')], ['name', t('orderName')], ['rating', t('orderRating')]], o.order, (v) => { o.order = v; })),
    h('div', { class: 'grid2' },
      h('label', { class: 'field' }, h('span', {}, t('perPage')), h('input', { class: 'input num', type: 'number', min: 1, max: 12, value: o.perPage, onchange: (ev) => { o.perPage = Number(ev.target.value); } })),
      h('label', { class: 'field' }, h('span', {}, t('highlight')), sel([[0, t('none')], [3, '★★★'], [4, '★★★★'], [5, '★★★★★']], o.highlightRating, (v) => { o.highlightRating = Number(v); }))),
    h('div', { class: 'grid2' },
      h('label', { class: 'field' }, h('span', {}, t('which')), sel([['unplaced', t('onlyUnplaced')], ['nowhere', t('onlyNowhere')], ['all', t('allImages')]], o.filter, (v) => { o.filter = v; })),
      h('label', { class: 'field' }, h('span', {}, t('minStars')), sel([[0, '–'], [1, '★'], [2, '★★'], [3, '★★★'], [4, '★★★★'], [5, '★★★★★']], o.minRating, (v) => { o.minRating = Number(v); }))),
    h('label', { class: 'field' }, h('span', {}, t('breakGaps')), h('input', { class: 'input num', type: 'number', min: 0, value: o.breakHours, onchange: (ev) => { o.breakHours = Number(ev.target.value); } })),
    S.poolSel.size > 1 ? h('small', { class: 'muted' }, t('onlySelected', { n: S.poolSel.size })) : null,
    h('label', { class: 'row' }, h('input', { type: 'checkbox', onchange: (ev) => { o.replace = ev.target.checked; } }), t('replacePages')),
    h('div', { class: 'foot' }, h('button', { class: 'btn', onclick: close }, t('cancel')),
      h('button', { class: 'btn primary', onclick: async () => {
        const args = { edition: ed().id, ...o, pad: true, keys: S.poolSel.size > 1 ? orderedSelection(o.order) : undefined };
        if (S.pendingSave) await save();
        const r = await api(`/api/project/${S.project.id}/op`, { body: { op: 'autoFill', args } });
        S.hist.push(snapshot()); S.project = r.project; changed();
        toast(t('pagesCreated', { n: r.result.pages }));
        close();
      } }, t('start'))),
  ]);
}

// Everything that makes files lives here, grouped by what the file is for. The preflight state
// sits at the top, so checking comes before printing without a separate wizard.
function exportModal() {
  const e = ed();
  const o = { parts: new Set(['interior', 'cover']), outDir: '', pages: '', images: { mode: 'spreads', format: 'jpeg', width: 3000 } };
  modal((close) => {
    const prog = h('div', { class: 'progress', style: { display: 'none' } }, h('i'));
    const info = h('div', { class: 'muted' });
    const results = h('div', { class: 'list', style: { display: 'none' } });
    const label = (part, f) => {
      if (part === 'interior' || part === 'cover') return `${t(part)} · ${f.size} · ${f.colorMode}${f.bytes ? ` · ${mbText(f.bytes)}` : ''}${f.bytes > 500e6 ? ` · ${t('bigFile')}` : ''}`;
      if (part === 'filelist') return `${t('xFilelist')} · ${f.photos} ${t('photos')}${f.withoutFile ? ` · ${f.withoutFile} ${t('withoutFile')}` : ''}`;
      if (part === 'package') return `${t('xPackage')} · ${f.photos} ${t('photos')}`;
      if (part === 'html') return `${t('xHtml')} · ${f.spreads} ${t('spreads')}`;
      if (part === 'originals') return `${t('xOriginals')} · ${f.copied}${f.skipped?.length ? ` · ${f.skipped.length} ${t('withoutFile')}` : ''}`;
      return `${t(`x${part[0].toUpperCase()}${part.slice(1)}`)}${f.files ? ` · ${f.files} ${t('files')}` : ''}`;
    };
    const startBtn = h('button', { class: 'btn primary', onclick: async () => {
      if (!o.parts.size) return;
      startBtn.disabled = true; prog.style.display = ''; results.innerHTML = ''; results.style.display = 'none';
      if (S.pendingSave) await save();
      const job = await api(`/api/project/${S.project.id}/export`, { body: { edition: e.id, parts: [...o.parts], outDir: o.outDir || undefined, images: o.images, lang: getLang(), pages: o.pages || undefined } });
      const poll = async () => {
        const j = await api(`/api/jobs/${job.id}`);
        $('i', prog).style.width = `${j.total ? (j.done / j.total) * 100 : 5}%`;
        info.textContent = `${j.step ? `${t(`x${j.step[0].toUpperCase()}${j.step.slice(1)}`)} · ` : ''}${t('exporting', { a: j.done, b: j.total })}`;
        if (j.state === 'running') return setTimeout(poll, 700);
        startBtn.disabled = false;
        if (j.state === 'error') { info.textContent = j.error; return; }
        info.textContent = j.missingFiles ? `${t('exportDone')} ${t('exportMissing', { n: j.missingFiles })}` : t('exportDone');
        info.style.color = j.missingFiles ? 'var(--error)' : '';
        results.style.display = '';
        for (const f of j.files) {
          const target = f.file || f.dir || f.csv;
          results.append(h('div', { class: 'li' }, h('span', { class: 'grow', title: target }, label(f.part, f)),
            target ? h('button', { class: 'btn small', onclick: () => (window.billerbook?.reveal ? window.billerbook.reveal(target) : api('/api/reveal', { body: { path: target } })) }, t('reveal')) : null));
        }
      };
      poll();
    } }, t('start'));
    const pf = S.preflight?.warnings || [];
    const opt = (part, title, hint, extra = null) => h('label', { class: 'export-opt' },
      h('input', { type: 'checkbox', checked: o.parts.has(part), onchange: (ev) => { ev.target.checked ? o.parts.add(part) : o.parts.delete(part); } }),
      h('span', {}, title), hint ? h('small', {}, hint) : null, extra);
    const group = (title, ...kids) => h('div', { class: 'export-group' }, h('h3', {}, title), ...kids);
    const errs = pf.filter((w) => w.level === 'error').length;
    // Print files straight from Lightroom, without the detour through its menu.
    const noFile = pf.filter((w) => w.code === 'no-file').length;
    const lrInfo = h('small', { class: 'muted' }, t('lrPrintHint'));
    const lrBtn = h('button', { class: 'btn', onclick: async () => {
      lrBtn.disabled = true;
      try {
        if (S.pendingSave) await save();
        const r = await api(`/api/project/${S.project.id}/lightroom-export`, { body: { edition: e.id, pages: o.pages || undefined } });
        const t0 = Date.now();
        for (;;) {
          const s = await api(`/api/lightroom/request/${r.id}`);
          if (s.state === 'waiting') lrInfo.textContent = Date.now() - t0 > 30e3 && !s.plugin ? t('lrNoAnswer') : t('lrWaiting');
          else if (s.state === 'running') lrInfo.textContent = t('lrRunning', { a: s.done, b: s.total });
          else { lrInfo.textContent = s.state === 'done' && !s.failed ? t('lrDone', { n: s.total }) : `${t('lrFailed', { n: s.failed || s.total })} ${s.message}`; loadPreflight(); break; }
          if (!lrBtn.isConnected) break;
          await new Promise((x) => setTimeout(x, 1500));
        }
      } catch (err) { lrInfo.textContent = err.message; }
      lrBtn.disabled = false;
    } }, t('lrPrintFiles'));
    return [
      h('h2', {}, `${t('exportTitle')} · ${e.name}`),
      h('div', { class: 'muted num' }, `${e.pages.length} ${t('pages')} · ${e.w} × ${e.h} mm + ${e.bleed} mm ${t('bleed')} · ${e.colorMode === 'cmyk' ? `CMYK${e.icc ? ` (${e.icc.split('/').pop()})` : ''}` : 'RGB'} · ${e.ppi} ppi · ${findProvider(e.provider).name}`),
      pf.length ? h('div', { style: { color: errs ? 'var(--error)' : 'var(--warn)' } }, `${t('preflight')}: ${errs} ${t('errors')}, ${pf.length - errs} ${t('warnings')} – ${t('proofHint')}`) : h('div', { class: 'okline' }, `✓ ${t('allGood')}`),
      S.project.sources?.lightroom?.catalog ? h('div', { class: 'row' }, lrBtn, noFile ? h('span', { style: { color: 'var(--error)' } }, t('lrMissing', { n: noFile })) : null, lrInfo) : null,
      h('div', { class: 'export-cols' }, h('div', {}, group(t('xgPrint'),
        opt('interior', t('interior'), t(e.interior === 'spreads' ? 'xInteriorSpreads' : 'xInteriorSingle')),
        e.cover?.mode !== 'none' ? opt('cover', t('cover'), t('xCoverHint')) : null),
      group(t('xgCheck'),
        opt('proof', t('xProof'), t('xProofHint')),
        opt('overview', t('xOverview'), t('xOverviewHint')),
        h('small', { class: 'muted' }, t('xSoftproofHint')))),
      h('div', {}, group(t('xgShare'),
        opt('screen', t('xScreen'), t('xScreenHint')),
        opt('images', t('xImages'), t('xImagesHint'), h('div', { class: 'row compact', style: { gridColumn: 2 } },
          sel([['spreads', t('spreads')], ['pages', t('pages')]], o.images.mode, (v) => { o.images.mode = v; }),
          sel([['jpeg', 'JPEG'], ['png', 'PNG']], o.images.format, (v) => { o.images.format = v; }),
          sel([[2000, '2000 px'], [3000, '3000 px'], [5000, '5000 px']], o.images.width, (v) => { o.images.width = Number(v); }))),
        opt('carousel', t('xCarousel'), t('xCarouselHint')),
        opt('html', t('xHtml'), t('xHtmlHint')),
        opt('epub', t('xEpub'), t('xEpubHint')),
        opt('cbz', t('xCbz'), t('xCbzHint')),
        opt('idml', t('xIdml'), t('xIdmlHint'))),
      group(t('xgFiles'),
        opt('filelist', t('xFilelist'), t('xFilelistHint')),
        opt('originals', t('xOriginals'), t('xOriginalsHint')),
        opt('package', t('xPackage'), t('xPackageHint'))))),
      h('label', { class: 'field' }, h('span', {}, t('xPages')), h('input', { class: 'input num', placeholder: t('xPagesAll'), oninput: (ev) => { o.pages = ev.target.value.trim(); } }), h('small', { class: 'muted' }, t('xPagesHint'))),
      pathField(t('exportTo'), '', { onChange: (v) => { o.outDir = v; }, hint: '~/Desktop/Billerbook-Export' }),
      prog, info, results,
      h('div', { class: 'foot' }, h('button', { class: 'btn', onclick: close }, t('close')), startBtn),
    ];
  }, { wide: true });
}

// Soft proof: every photo through the printer's CMYK profile. Shift/Alt adds the gamut warning.
function toggleProof(gamut = false) {
  if (gamut && S.proof) S.gamut = !S.gamut;
  else { S.proof = !S.proof; S.gamut = S.proof && gamut; }
  renderTop(); renderStage(); renderStrip();
  if (S.proof) toast(t(S.gamut ? 'proofOnGamut' : 'proofOn', { profile: ed().icc ? ed().icc.split('/').pop() : t('genericCmyk') }));
}

// ---------- import: PDF, web page / HTML, Billerbook project file ----------
function importModal() {
  const e = ed();
  modal((close) => {
    const info = h('div', { class: 'muted', 'aria-live': 'polite' });
    const o = { pdfMode: 'elements', url: '', newEdition: false };
    const pdfInput = h('input', { type: 'file', accept: 'application/pdf,.pdf', class: 'input' });
    return [
      h('h2', {}, t('import')),
      h('div', { class: 'export-group' }, h('h3', {}, 'PDF'),
        h('p', { class: 'muted' }, t('impPdfHint')),
        pdfInput,
        h('div', { class: 'seg' },
          h('button', { 'aria-selected': 'true', onclick: (ev) => { o.pdfMode = 'elements'; ev.target.parentNode.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', b === ev.target)); } }, t('impPdfElements')),
          h('button', { 'aria-selected': 'false', onclick: (ev) => { o.pdfMode = 'page'; ev.target.parentNode.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', b === ev.target)); } }, t('impPdfPages'))),
        h('button', { class: 'btn primary', onclick: async () => {
          const f = pdfInput.files?.[0];
          if (!f) return toast(t('impChoosePdf'));
          try { const n = await importPdf(f, o.pdfMode, (msg) => { info.textContent = msg; }); toast(t('impDone', { n })); close(); } catch (err) { info.textContent = err.message; }
        } }, t('impPdfStart'))),
      h('div', { class: 'export-group' }, h('h3', {}, t('impWeb')),
        h('p', { class: 'muted' }, t('impWebHint')),
        h('div', { class: 'row', style: { flexWrap: 'nowrap' } },
          h('input', { class: 'input grow', placeholder: 'https://… / ~/…/page.html', oninput: (ev) => { o.url = ev.target.value.trim(); } }),
          h('button', { class: 'btn', onclick: async () => { const pth = await pickPath('file', 'HTML'); if (pth) { o.url = pth; info.textContent = pth; } } }, t('choose'))),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', onchange: (ev) => { o.newEdition = ev.target.checked; } }), ' ', t('impNewEdition')),
        h('button', { class: 'btn primary', onclick: async () => {
          if (!o.url) return;
          info.textContent = t('impLoading');
          try {
            if (S.pendingSave) await save();
            const r = await api(`/api/project/${S.project.id}/import-html`, { body: { source: o.url, edition: e.id, newEdition: o.newEdition || undefined } });
            await reloadProject({ pool: true });
            if (o.newEdition) S.ed = S.project.editions.findIndex((x) => x.id === r.edition);
            renderAll();
            toast(t('impWebDone', { pages: r.pages, photos: r.photos }) + (r.failed ? ` · ${r.failed} ${t('impFailed')}` : ''));
            close();
          } catch (err) { info.textContent = err.message; }
        } }, t('impWebStart'))),
      h('div', { class: 'export-group' }, h('h3', {}, t('impProject')),
        h('p', { class: 'muted' }, t('impProjectHint')),
        h('button', { class: 'btn', onclick: async () => {
          const pth = await pickPath('file', '.billerbook');
          if (!pth) return;
          try { const r = await api('/api/projects/import', { body: { path: pth } }); close(); await openProject(r.id); } catch (err) { info.textContent = err.message; }
        } }, t('impProjectOpen'))),
      info,
      h('div', { class: 'foot' }, h('button', { class: 'btn', onclick: close }, t('close'))),
    ];
  }, { wide: true });
}

// PDF pages into book pages. "elements": photos and text blocks become free frames you can move;
// "page": every PDF page becomes one image. PDF.js runs here in the app; nothing is uploaded anywhere.
async function importPdf(file, mode, say) {
  const pdfjs = await import('/vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, disableFontFace: true }).promise;
  const e = ed();
  const base = file.name.replace(/\.pdf$/i, '').replace(/[^\w.-]+/g, '-').slice(0, 40);
  const upload = async (blob, name) => (await api(`/api/project/${S.project.id}/upload?name=${encodeURIComponent(name)}`, { method: 'PUT', body: blob, raw: true })).key;
  const toBlob = (canvas, type = 'image/jpeg') => new Promise((r) => canvas.toBlob(r, type, 0.92));
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    say(t('impPdfPage', { a: n, b: doc.numPages }));
    const page = await doc.getPage(n);
    const vp1 = page.getViewport({ scale: 1 });
    const scale = Math.min(4000 / Math.max(vp1.width, vp1.height), 300 / 72);
    const vp = page.getViewport({ scale });
    if (mode === 'page') {
      const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      const key = await upload(await toBlob(c), `${base}-${String(n).padStart(3, '0')}.jpg`);
      pages.push({ layout: 'voll', slots: [{ key, fit: 'contain' }], texts: [] });
      continue;
    }
    // Elements: walk the drawing operations, keep each image with its position.
    const ops = await page.getOperatorList();
    const OPS = pdfjs.OPS;
    let ctm = [1, 0, 0, 1, 0, 0];
    const stack = [];
    const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
    const frames = [], slots = [], texts = [];
    const W = vp1.width, H = vp1.height;
    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i], args = ops.argsArray[i];
      if (fn === OPS.save) stack.push(ctm);
      else if (fn === OPS.restore) ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
      else if (fn === OPS.transform) ctm = mul(ctm, args);
      else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) {
        const obj = fn === OPS.paintInlineImageXObject ? args[0] : await new Promise((res) => { const id = args[0]; (id.startsWith('g_') ? page.commonObjs : page.objs).get(id, res); });
        if (!obj) continue;
        const xs = [ctm[4], ctm[4] + ctm[0], ctm[4] + ctm[2], ctm[4] + ctm[0] + ctm[2]], ys = [ctm[5], ctm[5] + ctm[1], ctm[5] + ctm[3], ctm[5] + ctm[1] + ctm[3]];
        const x0 = Math.max(0, Math.min(...xs)), x1 = Math.min(W, Math.max(...xs)), y0 = Math.max(0, Math.min(...ys)), y1 = Math.min(H, Math.max(...ys));
        if (x1 - x0 < W * 0.03 || y1 - y0 < H * 0.03) continue; // icons and rules
        const c = document.createElement('canvas'); c.width = obj.width; c.height = obj.height;
        const g = c.getContext('2d');
        if (obj.bitmap) g.drawImage(obj.bitmap, 0, 0);
        else if (obj.data) {
          const id = g.createImageData(obj.width, obj.height);
          const px = obj.width * obj.height;
          if (obj.data.length === px * 4) id.data.set(obj.data);
          else if (obj.data.length === px * 3) for (let k = 0; k < px; k++) { id.data[k * 4] = obj.data[k * 3]; id.data[k * 4 + 1] = obj.data[k * 3 + 1]; id.data[k * 4 + 2] = obj.data[k * 3 + 2]; id.data[k * 4 + 3] = 255; }
          else continue;
          g.putImageData(id, 0, 0);
        } else continue;
        // The image is drawn upside down in PDF space when the matrix flips it; mirror back.
        if (ctm[3] < 0) { const f = document.createElement('canvas'); f.width = c.width; f.height = c.height; const fg = f.getContext('2d'); fg.translate(0, c.height); fg.scale(1, -1); fg.drawImage(c, 0, 0); c.getContext('2d').clearRect(0, 0, c.width, c.height); c.getContext('2d').drawImage(f, 0, 0); }
        const key = await upload(await toBlob(c), `${base}-${String(n).padStart(3, '0')}-${slots.length + 1}.jpg`);
        frames.push({ kind: 'image', x: x0 / W, y: 1 - y1 / H, w: (x1 - x0) / W, h: (y1 - y0) / H });
        slots.push({ key, fit: 'fill' });
      }
    }
    // Text: lines from PDF.js, joined into blocks by position.
    const tc = await page.getTextContent();
    const lines = [];
    for (const it of tc.items) {
      if (!it.str?.trim()) continue;
      const size = Math.hypot(it.transform[2], it.transform[3]) || it.height || 10;
      const x = it.transform[4], yTop = H - it.transform[5] - size;
      const last = lines[lines.length - 1];
      if (last && Math.abs(last.yTop - yTop) < size * 0.4 && x >= last.x) { last.text += (x - last.x1 > size * 0.2 ? ' ' : '') + it.str; last.x1 = x + it.width; last.w = last.x1 - last.x; }
      else lines.push({ text: it.str, x, x1: x + it.width, w: it.width, yTop, size });
    }
    const blocks = [];
    for (const l of lines) {
      const b = blocks[blocks.length - 1];
      if (b && Math.abs(b.size - l.size) < 0.6 && l.yTop - b.yBottom < l.size * 1.1 && Math.abs(l.x - b.x) < l.size * 3) { b.text += `\n${l.text}`; b.yBottom = l.yTop + l.size * 1.2; b.w = Math.max(b.w, l.x1 - b.x); }
      else blocks.push({ text: l.text, x: l.x, yTop: l.yTop, yBottom: l.yTop + l.size * 1.2, w: l.w, size: l.size });
    }
    for (const b of blocks) {
      frames.push({ kind: 'text', role: 'body', x: b.x / W, y: b.yTop / H, w: Math.min(1 - b.x / W, (b.w / W) * 1.08 + 0.01), h: Math.min(1 - b.yTop / H, (b.yBottom - b.yTop) / H + 0.01) });
      // Point size relative to the book page, so the text keeps its proportion to the page.
      texts.push({ value: b.text, size: Math.round(b.size * ((e.w / 25.4) * 72 / W) * 10) / 10 });
    }
    pages.push(frames.length ? { layout: 'frei', frames, slots, texts } : { layout: 'leer', slots: [], texts: [] });
  }
  await loadPool(true);
  const at = (currentPage() ?? -1) + 1;
  mutate((pr) => {
    const ed2 = pr.editions[S.ed];
    ed2.pages.splice(at, 0, ...pages.map((x) => ({ ...ops.newPage(x.layout, x.slots), frames: x.frames, texts: x.texts })));
    ops.normalize(ed2);
  });
  return pages.length;
}

// Book templates with a live preview made from this project's own photos.
function templatesModal() {
  const e = ed();
  const list = S.catalog?.templates || TEMPLATES;
  let pick = e.template || list[0].id;
  modal((close) => {
    const prevCover = h('img', { class: 'tpl-prev cover', alt: '' });
    const prevSpread = h('img', { class: 'tpl-prev', alt: '' });
    const about = h('p', { class: 'muted' });
    const cards = h('div', { class: 'tpl-list' });
    const show = () => {
      const tp = list.find((x) => x.id === pick);
      about.textContent = nameOf({ name: tp.about });
      const base = `/api/project/${S.project.id}/template-preview.jpg?edition=${e.id}&template=${tp.id}&lang=${getLang()}`;
      prevCover.src = `${base}&what=cover&w=900`;
      prevSpread.src = `${base}&what=spread1&w=900`;
      cards.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === pick)));
    };
    for (const tp of list) {
      cards.append(h('button', { class: 'tpl-card', 'data-id': tp.id, onclick: () => { pick = tp.id; show(); } },
        h('span', { class: 'tpl-swatch', style: { background: tp.cover.bg } }, h('i', { style: { background: tp.page.bg } })),
        h('span', { style: { fontFamily: cssFamily({ family: tp.font }) } }, nameOf(tp))));
    }
    setTimeout(show);
    const apply = async (relayout) => {
      if (relayout && e.pages.length && !confirm(t('tplRelayoutConfirm'))) return;
      if (S.pendingSave) await save();
      const r = await api(`/api/project/${S.project.id}/op`, { body: { op: 'applyTemplate', args: { edition: e.id, template: pick, relayout, lang: getLang() } } });
      S.hist.push(snapshot()); S.project = r.project; changed();
      toast(t('tplApplied', { name: nameOf(list.find((x) => x.id === pick)) }));
      close();
    };
    return [
      h('h2', {}, t('templates')),
      h('div', { class: 'tpl-grid' }, cards, h('div', { class: 'tpl-view' }, h('div', { class: 'tpl-imgs' }, prevCover, prevSpread), about, h('small', { class: 'muted' }, t('tplPreviewNote')))),
      h('div', { class: 'foot' }, h('button', { class: 'btn', onclick: close }, t('cancel')),
        h('button', { class: 'btn', onclick: () => apply(false) }, t('tplStyleOnly')),
        h('button', { class: 'btn primary', onclick: () => apply(true) }, t('tplApply'))),
    ];
  }, { wide: true });
}

// Connect an AI assistant: Claude Desktop in one click, local tools by command or URL,
// ChatGPT and claude.ai through a public address with OAuth and a pairing code.
function connectModal() {
  modal((close) => {
    const box = h('div', { class: 'connect' });
    const copy = (txt) => h('button', { class: 'btn small', onclick: () => { navigator.clipboard?.writeText(txt); toast(t('copied')); } }, t('copy'));
    const codeLine = (txt) => h('div', { class: 'row', style: { flexWrap: 'nowrap' } }, h('code', { class: 'code grow' }, txt), copy(txt));
    const draw = async () => {
      const st = await api('/api/remote');
      const cmd = [st.stdio.command, ...st.stdio.args].map((x) => (/\s/.test(x) ? `"${x}"` : x)).join(' ');
      const envPrefix = st.stdio.env ? Object.entries(st.stdio.env).map(([k, v]) => `${k}=${v}`).join(' ') + ' ' : '';
      const remoteUrl = st.publicUrl ? `${st.publicUrl}/mcp` : null;
      box.innerHTML = '';
      box.append(
        h('div', { class: 'export-group' }, h('h3', {}, 'Claude Desktop'),
          h('p', { class: 'muted' }, t('ccDesktop')),
          h('button', { class: 'btn primary', onclick: async () => { try { const r = await api('/api/connect/claude-desktop', { body: {} }); toast(t('ccDesktopDone')); void r; } catch (e) { toast(e.message); } } }, t('ccDesktopBtn'))),
        h('div', { class: 'export-group' }, h('h3', {}, 'Claude Code · Codex · Cursor'),
          h('p', { class: 'muted' }, t('ccLocal')),
          codeLine(`claude mcp add --transport http billerbook ${st.local}`),
          codeLine(`${envPrefix}${cmd}`),
          h('small', { class: 'muted' }, t('ccLocalHint'))),
        h('div', { class: 'export-group' }, h('h3', {}, 'ChatGPT · claude.ai'),
          h('p', { class: 'muted' }, t('ccRemote')),
          remoteUrl ? codeLine(remoteUrl) : null,
          h('div', { class: 'row' },
            st.tunnel ? h('button', { class: 'btn', onclick: async () => { await api('/api/remote/tunnel', { body: { action: 'stop' } }); draw(); } }, t('ccTunnelStop'))
              : h('button', { class: 'btn', disabled: st.cloudflared ? null : true, onclick: async (ev) => { ev.target.disabled = true; ev.target.textContent = '…'; try { await api('/api/remote/tunnel', { body: { action: 'start' } }); } catch (e) { toast(e.message); } draw(); } }, t('ccTunnelStart')),
            h('button', { class: 'btn', onclick: async () => { const u = prompt(t('ccOwnUrl'), st.publicUrl || 'https://'); if (u != null) { try { await api('/api/remote/url', { body: { url: u.trim() || null } }); } catch (e) { toast(e.message); } draw(); } } }, t('ccOwnUrlBtn'))),
          !st.cloudflared ? h('small', { class: 'muted' }, t('ccNoCloudflared')) : null,
          remoteUrl ? h('div', {}, h('p', { class: 'muted' }, t('ccPairHint')),
            h('button', { class: 'btn primary', onclick: async () => {
              try { const r = await api('/api/remote/pair', { body: {} }); pairOut.textContent = r.code.replace(/(\d{3})(\d{3})/, '$1 $2'); } catch (err) {
                // Locked after too many wrong codes from outside: the user can unlock with a confirmation here.
                if (err.status === 423 && confirm(t('ccUnlock'))) { const r = await api('/api/remote/pair', { body: { unlock: true } }); pairOut.textContent = r.code.replace(/(\d{3})(\d{3})/, '$1 $2'); }
                else pairOut.textContent = err.message;
              } } }, t('ccPair')),
            pairOut) : null,
          st.connections.length ? h('div', { class: 'list' }, ...st.connections.map((c) => h('div', { class: 'li' }, h('span', { class: 'grow' }, `${c.name}${c.active ? '' : ` (${t('ccInactive')})`}`),
            h('button', { class: 'btn small danger', onclick: async () => { await api('/api/remote/revoke', { body: { id: c.id } }); draw(); } }, t('ccRevoke'))))) : null),
      );
    };
    const pairOut = h('div', { class: 'pair-code num', 'aria-live': 'polite' });
    draw();
    return [h('h2', {}, t('connectAi')), box, h('div', { class: 'foot' }, h('button', { class: 'btn', onclick: close }, t('close')))];
  }, { wide: true });
}

function helpModal() {
  const cfg = JSON.stringify({ mcpServers: { billerbook: S.sys.mcp } }, null, 2);
  modal((close) => [
    h('h2', {}, t('shortcuts')),
    h('div', { class: 'keys' }, STRINGS[getLang()].keys.flatMap(([k, d]) => [h('kbd', {}, k), h('span', {}, d)])),
    h('h2', { style: { fontSize: '14px' } }, t('mcp')), h('p', { class: 'muted', style: { margin: 0 } }, t('mcpText')),
    h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => { close(); connectModal(); } }, `${t('connectAi')}…`)), h('pre', { class: 'code' }, cfg),
    h('div', { class: 'row' }, h('span', { class: 'muted' }, t('language')), sel([['de', 'Deutsch'], ['en', 'English']], getLang(), (v) => { setLang(v); document.documentElement.lang = v; renderAll(); close(); helpModal(); })),
    h('div', { class: 'row' }, h('span', { class: 'muted' }, t('theme')), sel([['system', t('themeSystem')], ['light', t('themeLight')], ['dark', t('themeDark')]], getTheme(), (v) => setTheme(v))),
    h('h2', { style: { fontSize: '14px' } }, t('storage')), h('p', { class: 'muted', style: { margin: 0 } }, t('storageText')),
    h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => { close(); storageModal(); } }, `${t('storage')}…`)),
    h('h2', { style: { fontSize: '14px' } }, t('logTitle')), h('p', { class: 'muted', style: { margin: 0 } }, t('logText')),
    h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => { close(); logModal(); } }, t('logShow'))),
    h('div', { class: 'foot' }, h('button', { class: 'btn', onclick: close }, t('close'))),
  ]);
}
function logModal() {
  modal((close) => {
    const pre = h('pre', { class: 'code', style: { maxHeight: '50vh', overflow: 'auto', whiteSpace: 'pre-wrap' } }, '…');
    let all = '', file = '';
    api('/api/log?lines=400').then((r) => { all = `Billerbook ${r.version} · ${r.system}\n${r.lines.join('\n')}`; file = r.file; pre.textContent = all; pre.scrollTop = pre.scrollHeight; }).catch((e) => { pre.textContent = e.message; });
    return [h('h2', {}, t('logTitle')), pre, h('div', { class: 'foot' },
      h('button', { class: 'btn', onclick: () => navigator.clipboard.writeText(all).then(() => toast(t('copied'))) }, t('logCopy')),
      h('button', { class: 'btn', onclick: () => file && (window.billerbook?.reveal ? window.billerbook.reveal(file) : api('/api/reveal', { body: { path: file } })) }, t('reveal')),
      h('button', { class: 'btn primary', onclick: close }, t('close')))];
  }, { wide: true });
}

// ---------- keyboard ----------
const QUICK = { 1: 'voll', 2: 'zwei-a', 3: 'drei-gross', 4: 'vier-raster', 5: 'auto', 6: 'sechs-raster', 7: 'auto', 8: 'auto', 9: 'neun-kontakt' };
function bindGlobal() {
  $('#autoBtn').textContent = t('autoFill');
  $('#exportBtn').textContent = t('export');
  $('#projBtn').onclick = () => projectsModal();
  $('#autoBtn').onclick = () => autoModal();
  $('#exportBtn').onclick = () => exportModal();
  $('#proofBtn').onclick = (ev) => toggleProof(ev.altKey);
  $('#aiBtn').onclick = () => connectModal();
  $('#tplBtn').onclick = () => templatesModal();
  $('#helpBtn').onclick = () => helpModal();
  document.addEventListener('keydown', (ev) => {
    if (!S.project || $('#modal-root').children.length) return;
    const tag = ev.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || ev.target.isContentEditable) return;
    const e = ed();
    const mod = ev.metaKey || ev.ctrlKey;
    if (mod && ev.key.toLowerCase() === 'z') { ev.preventDefault(); ev.shiftKey ? redo() : undo(); return; }
    if (mod && (ev.key === '=' || ev.key === '+')) { ev.preventDefault(); return zoomTo(S.zoom * 1.25); }
    if (mod && ev.key === '-') { ev.preventDefault(); return zoomTo(S.zoom / 1.25); }
    if (mod && ev.key === '0') { ev.preventDefault(); return zoomTo(1); }
    if (mod && ev.key === '1') { ev.preventDefault(); return zoomTo(PX_PER_MM / (S.fitK || PX_PER_MM)); }
    if (mod && currentPage() != null) {
      const k = ev.key.toLowerCase(), own = pageOwner(e, currentPage());
      if (k === 'd') { ev.preventDefault(); return mutate((p) => ops.duplicatePages(p, e.id, own.owner, own.spread ? 2 : 1)); }
      if (k === 'c' && ev.shiftKey) { ev.preventDefault(); S.layoutClip = own.owner; toast(t('copyLayout')); return; }
      if (k === 'v' && ev.shiftKey && S.layoutClip != null) { ev.preventDefault(); return mutate((p) => ops.copyLayout(p, e.id, S.layoutClip, [own.owner])); }
    }
    if (mod) return;
    if (ev.key === 'p' || ev.key === 'P') return toggleProof(ev.shiftKey);
    if (ev.key === 'ArrowLeft') return go(-1);
    if (ev.key === 'ArrowRight') return go(1);
    const sl = S.sel?.kind === 'page' ? S.sel : null;
    const slotObj = sl && e.pages[pageOwner(e, sl.page).owner]?.slots[sl.slot];
    if ((ev.key === 'Delete' || ev.key === 'Backspace') && slotObj) { mutate((p) => ops.removeImage(p, e.id, sl.page, sl.slot)); S.sel = null; renderInspector(); return; }
    if (ev.key === 'f' && slotObj) return mutate((p) => ops.updateSlot(p, e.id, sl.page, sl.slot, slotObj.fit === 'contain' ? { fit: undefined } : { fit: 'contain', zoom: 1, ox: 0, oy: 0 }));
    if (ev.key === 'v' && slotObj) return mutate((p) => ops.makeFullBleed(p, e.id, sl.page, sl.slot));
    if ((ev.key === '+' || ev.key === '=') && slotObj) return mutate((p) => ops.updateSlot(p, e.id, sl.page, sl.slot, { zoom: clamp((slotObj.zoom || 1) * 1.1, 1, 6) }));
    if (ev.key === '-' && slotObj) return mutate((p) => ops.updateSlot(p, e.id, sl.page, sl.slot, { zoom: clamp((slotObj.zoom || 1) / 1.1, 1, 6) }));
    const pg = currentPage();
    if (pg == null) return;
    if (/^[1-9]$/.test(ev.key)) return mutate((p) => ops.setLayout(p, e.id, pg, QUICK[ev.key]));
    if (ev.key === ' ') { ev.preventDefault(); return mutate((p) => ops.shuffleLayout(p, e.id, pg)); }
    if (ev.key === 'a') return mutate((p) => ops.setLayout(p, e.id, pg, isSpreadPage(e.pages[pageOwner(e, pg).owner]) ? 'dps-auto' : 'auto'));
    if (ev.key === 'n') { mutate((p) => ops.insertPages(p, e.id, pageOwner(e, pg).owner + 1, 1)); S.page = pg + 1; renderAll(); }
  });
}

boot().catch((e) => { document.body.innerHTML = `<pre style="padding:20px;color:#f88">${e.stack || e}</pre>`; });

// ---------- 0.16: several free frames (Shift-click), align, distribute, order, grid ----------
function inMsel(page, idx) { return S.msel?.page === page && S.msel.set.includes(idx); }
function toggleMsel(page, idx) {
  // The first Shift-click keeps the frame selected so far and adds the clicked one; later ones toggle.
  if (S.msel?.page !== page) {
    const seed = S.sel?.kind === 'page' && S.sel.page === page && S.sel.idx != null ? S.sel.idx
      : S.shapeSel?.kind === 'page' && S.shapeSel.page === page ? `s${S.shapeSel.index}`
      : S.textSel?.box && S.textSel.kind === 'page' && S.textSel.page === page ? `b${S.textSel.index}` : null;
    S.msel = { page, set: seed != null && seed !== idx ? [seed] : [] };
  }
  const cur = new Set(S.msel.set);
  if (cur.has(idx)) cur.delete(idx); else cur.add(idx);
  S.msel = { page, set: [...cur] }; S.page = page; S.shapeSel = null; S.textSel = null; S.sel = null;
  renderStage(); renderInspector();
}
// Align row for any target: page, cover or master; items as in ops.alignItems.
function alignRow(opsTarget, items, cover) {
  const e = ed();
  const run = (op, ...args) => mutate((pr) => ops[op](pr, e.id, opsTarget, ...args));
  const b = (sym, key, fn, off) => h('button', { class: 'btn small icon', title: t(key), 'aria-label': t(key), disabled: off ? true : null, onclick: fn }, sym);
  const al = [['left', '⇤', 'alLeft'], ['hcenter', '↔', 'alHCenter'], ['right', '⇥', 'alRight'], ['top', '⤒', 'alTop'], ['vcenter', '↕', 'alVCenter'], ['bottom', '⤓', 'alBottom']];
  const refs = [['auto', t('refAuto')], ['selection', t('refSelection')], ['margins', t('refMargins')], ['page', t('refPage')], ['spread', cover ? t('refCoverAll') : t('refSpread')]];
  return h('div', { class: 'align-row' },
    h('label', { class: 'field' }, h('span', {}, t('alignTo')), sel(refs, S.alignRef || 'auto', (v) => { S.alignRef = v; })),
    h('div', { class: 'row' }, ...al.map(([m, s, k]) => b(s, k, () => run('alignItems', items, m, S.alignRef || 'auto'), !items.length)),
      b('⇄', 'distH', () => run('distributeItems', items, 'h'), items.length < 3), b('⇅', 'distV', () => run('distributeItems', items, 'v'), items.length < 3)));
}
function arrangeFields(e, owner) {
  const chosen = S.msel?.page === owner ? S.msel.set : (S.sel?.kind === 'page' && S.sel.page === owner && S.sel.idx != null ? [S.sel.idx] : []);
  const run = (op, ...args) => mutate((pr) => ops[op](pr, e.id, owner, ...args));
  const b = (sym, key, fn, off) => h('button', { class: 'btn small icon', title: t(key), 'aria-label': t(key), disabled: off ? true : null, onclick: fn }, sym);
  const order = (to) => {
    const r = mutate((pr) => ops.moveFreeFrame(pr, e.id, owner, chosen[0], to));
    S.msel = null; S.sel = r?.kind === 'image' ? { kind: 'page', page: owner, slot: r.slot, idx: r.index } : null;
    renderAll();
  };
  const g = e.layoutGrid || {};
  const setGrid = (patch) => { const n = { cols: g.cols || 1, rows: g.rows || 1, ...patch }; mutate((pr) => ops.updateEdition(pr, e.id, { layoutGrid: n.cols > 1 || n.rows > 1 ? n : null })); };
  const free = e.pages[owner]?.layout === 'frei', one = chosen.length === 1 && Number.isInteger(chosen[0]);
  return h('div', { class: 'arrange' },
    h('div', { class: 'lay-group' }, t('arrange'), chosen.length > 1 ? ` · ${chosen.length}` : ''),
    alignRow({ page: owner }, chosen),
    free ? h('div', { class: 'row' },
      h('button', { class: 'btn small', disabled: one ? null : true, onclick: () => order('front') }, t('toFront')),
      h('button', { class: 'btn small', disabled: one ? null : true, onclick: () => order('back') }, t('toBack'))) : null,
    !free ? null : h('div', { class: 'grid2' },
      h('label', { class: 'field' }, h('span', {}, `${t('grid')}: ${t('gridCols')}`), sel([['1', t('gridOff')], ...[2, 3, 4, 6, 12].map((n) => [String(n), String(n)])], String(g.cols || 1), (v) => setGrid({ cols: Number(v) }))),
      h('label', { class: 'field' }, h('span', {}, t('gridRows')), sel([['1', t('gridOff')], ...[2, 3, 4, 6].map((n) => [String(n), String(n)])], String(g.rows || 1), (v) => setGrid({ rows: Number(v) })))),
    h('small', { class: 'muted' }, t('multiHint')));
}
// Photos dropped on a page: fitting layout, as background, or free frames at the drop point.
function dropMenu(ev, page, keys, at) {
  document.querySelector('.drop-menu')?.remove();
  const e = ed();
  const esc = (k) => { if (k.key === 'Escape') close(); };
  const out = (d) => { if (!m.contains(d.target)) close(); };
  const close = () => { m.remove(); window.removeEventListener('keydown', esc, true); document.removeEventListener('pointerdown', out, true); };
  const pick = (fn) => () => { close(); fn(); };
  const m = h('div', { class: 'drop-menu', role: 'menu', style: { left: `${Math.min(ev.clientX, innerWidth - 200)}px`, top: `${Math.min(ev.clientY, innerHeight - 130)}px` } },
    h('button', { role: 'menuitem', onclick: pick(() => mutate((pr) => ops.addImagesSuggested(pr, e.id, page, keys, aspectOf))) }, t('dropFit')),
    keys.length === 1 ? h('button', { role: 'menuitem', onclick: pick(() => mutate((pr) => ops.setPageProps(pr, e.id, page, { bgPhoto: { key: keys[0], opacity: 1 } }))) }, t('dropBg')) : null,
    h('button', { role: 'menuitem', onclick: pick(() => mutate((pr) => ops.addFreeImages(pr, e.id, page, keys, at, aspectOf))) }, t('dropFree')));
  document.body.append(m);
  m.querySelector('button').focus();
  window.addEventListener('keydown', esc, true);
  setTimeout(() => document.addEventListener('pointerdown', out, true), 0);
}
function pnNum(e, key, label, def) {
  return h('label', { class: 'field' }, h('span', {}, label), h('input', { class: 'input num', type: 'number', step: 1, min: key === 'pageNumberStart' ? 0 : 1, value: e[key] ?? '', placeholder: def != null ? String(def) : '–',
    onchange: (ev) => { e[key] = ev.target.value === '' ? null : Math.max(0, Math.round(Number(ev.target.value))); } }));
}

// ---------- 0.17: zoom like Lightroom / InDesign ----------
const PX_PER_MM = 96 / 25.4;
function mountStage(st, wrap) {
  const sc = h('div', { class: 'stage-scroll' }, h('div', { class: 'stage-canvas' }, wrap));
  st.append(sc);
  const a = S.zoomAnchor; S.zoomAnchor = null;
  if (a) { sc.scrollLeft = a.fx * sc.scrollWidth - a.cx; sc.scrollTop = a.fy * sc.scrollHeight - a.cy; }
  else if (S.zoom > 1 && S.zoomScroll) { sc.scrollLeft = S.zoomScroll[0]; sc.scrollTop = S.zoomScroll[1]; }
  sc.addEventListener('scroll', () => { S.zoomScroll = [sc.scrollLeft, sc.scrollTop]; }, { passive: true });
  // Pinch on the trackpad or Cmd/Ctrl + wheel zooms around the pointer.
  sc.addEventListener('wheel', (ev) => {
    if (!(ev.ctrlKey || ev.metaKey)) return;
    ev.preventDefault();
    const r = sc.getBoundingClientRect();
    zoomTo(S.zoom * Math.exp(-ev.deltaY * 0.01), { x: ev.clientX - r.left, y: ev.clientY - r.top });
  }, { passive: false });
  // Dragging the empty area around the pages pans when zoomed in.
  sc.addEventListener('pointerdown', (ev) => {
    if (S.zoom <= 1 || (ev.target !== sc && !ev.target.classList.contains('stage-canvas'))) return;
    const s = { x: ev.clientX, y: ev.clientY, l: sc.scrollLeft, t: sc.scrollTop };
    sc.classList.add('panning');
    const mv = (m) => { sc.scrollLeft = s.l - (m.clientX - s.x); sc.scrollTop = s.t - (m.clientY - s.y); };
    const up = () => { sc.classList.remove('panning'); window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  });
}
function zoomTo(z, at) {
  if (S.view === 'overview') return;
  const sc = document.querySelector('#stage .stage-scroll');
  z = clamp(z, 0.25, 10);
  if (sc) {
    const x = at?.x ?? sc.clientWidth / 2, y = at?.y ?? sc.clientHeight / 2;
    S.zoomAnchor = { fx: (sc.scrollLeft + x) / Math.max(1, sc.scrollWidth), fy: (sc.scrollTop + y) / Math.max(1, sc.scrollHeight), cx: x, cy: y };
  }
  S.zoom = z;
  renderStage();
}
function zoomBar(k) {
  return h('div', { class: 'zoombar', role: 'group', 'aria-label': t('zoom') },
    h('button', { title: `${t('zoomOut')} (⌘−)`, 'aria-label': t('zoomOut'), onclick: () => zoomTo(S.zoom / 1.25) }, '−'),
    h('button', { class: 'zv num', title: `${t('zoomFit')} (⌘0)`, onclick: () => zoomTo(1) }, `${Math.round((k / PX_PER_MM) * 100)} %`),
    h('button', { title: `${t('zoomIn')} (⌘+)`, 'aria-label': t('zoomIn'), onclick: () => zoomTo(S.zoom * 1.25) }, '+'),
    h('button', { class: 'zt', title: `${t('zoomFit')} (⌘0)`, onclick: () => zoomTo(1) }, t('zoomFit')),
    h('button', { class: 'zt', title: '100 % (⌘1)', onclick: () => zoomTo(PX_PER_MM / (S.fitK || PX_PER_MM)) }, '1:1'));
}

// ---------- 0.17: free text boxes (titles on photos, rotated text) ----------
function addBox(target) {
  const e = ed();
  let idx = null;
  mutate((pr) => { idx = ops.addTextBox(pr, e.id, layerTarget(target)); });
  if (idx == null) return;
  S.textSel = { kind: target.kind, page: target.page, master: target.master, index: idx, role: 'title', box: true }; S.shapeSel = null;
  renderStage(); renderInspector();
  requestAnimationFrame(() => document.querySelector(`.text-frame.box[data-box="${idx}"] .text-edit`)?.focus());
}
function boxSpace(target) {
  const e = ed();
  if (target.kind === 'master') return { W: e.w, H: e.h, ...snapLines(e.w, e.h, 'R') };
  if (target.kind === 'cover' || target.kind === 'inside') {
    const cs = coverSpec(e);
    return { W: cs.W, H: cs.H, xs: [cs.W / 2, cs.front.x + cs.front.w / 2, cs.back.x + cs.back.w / 2, cs.front.x, cs.front.x + cs.front.w], ys: [cs.H / 2, cs.visible.y, cs.visible.y + cs.visible.h] };
  }
  const p = e.pages[target.page];
  const W = isSpreadPage(p) ? 2 * e.w : e.w;
  return { W, H: e.h, ...snapLines(W, e.h, target.page % 2 === 1 ? 'L' : 'R') };
}
function boxDrag(ev, onMove) {
  ev.preventDefault(); ev.stopPropagation();
  const before = snapshot();
  const move = (m) => onMove(m);
  const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); if (snapshot() !== before) { S.hist.push(before); S.fut = []; changed(); } else renderStage(); };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
}
// Move: snaps edges and centre to margins, middle and canon lines (Alt: no snapping).
function startBoxMove(ev, el, target, ix, k, key = 'boxes') {
  const b = getLayer(target, key)[ix]; if (!b) return;
  const { W, H, xs, ys } = boxSpace(target);
  const s = { x: ev.clientX, y: ev.clientY, bx: b.x, by: b.y, dy: el.offsetTop - b.y * H * k };
  boxDrag(ev, (m) => {
    const w = b.w * W, hh = b.h * H;
    let nx = s.bx * W + (m.clientX - s.x) / k, ny = s.by * H + (m.clientY - s.y) / k;
    if (!m.altKey) {
      for (const o of [0, w / 2, w]) { const v = snap(nx + o, xs, 1.5); if (v !== nx + o) { nx = v - o; break; } }
      for (const o of [0, hh / 2, hh]) { const v = snap(ny + o, ys, 1.5); if (v !== ny + o) { ny = v - o; break; } }
    }
    b.x = nx / W; b.y = ny / H;
    el.style.left = `${nx * k}px`; el.style.top = `${ny * k + s.dy}px`;
  });
}
// Corner: size; round handle: turn (Shift: 15° steps).
function addBoxHandles(el, target, ix, k, key = 'boxes') {
  const rz = h('div', { class: 'rz', title: '↘' }), rot = h('div', { class: 'rot', title: t('rotate') }, '⟳');
  rz.addEventListener('pointerdown', (ev) => {
    const b = getLayer(target, key)[ix]; if (!b) return;
    const { W, H } = boxSpace(target);
    const s = { x: ev.clientX, y: ev.clientY, w: b.w * W, h: b.h * H };
    boxDrag(ev, (m) => {
      const w = Math.max(5, s.w + (m.clientX - s.x) / k), hh = Math.max(4, s.h + (m.clientY - s.y) / k);
      b.w = w / W; b.h = hh / H;
      el.style.width = `${w * k}px`; el.style.height = `${hh * k}px`;
    });
  });
  rot.addEventListener('pointerdown', (ev) => {
    const b = getLayer(target, key)[ix]; if (!b) return;
    const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    boxDrag(ev, (m) => {
      let a = (Math.atan2(m.clientY - cy, m.clientX - cx) * 180) / Math.PI + 90;
      if (a > 180) a -= 360;
      a = m.shiftKey ? Math.round(a / 15) * 15 : Math.round(a);
      if (a) b.angle = a; else delete b.angle;
      el.style.transform = a ? `rotate(${a}deg)` : '';
    });
  });
  el.append(rz, rot);
}
function boxFields(e, target, index, b) {
  const upd = (patch) => mutate((pr) => ops.updateTextBox(pr, e.id, target, index, patch));
  const a = Number(b.angle) || 0;
  return h('div', { class: 'sec' }, h('h3', {}, t('textBox')),
    h('label', { class: 'field' }, h('span', {}, `${t('rotate')} ${a}°`), h('input', { type: 'range', min: -180, max: 180, step: 1, value: a, onchange: (ev) => upd({ angle: Number(ev.target.value) }) })),
    h('div', { class: 'row' }, ...[-90, 0, 90].map((v) => h('button', { class: 'btn small', 'aria-pressed': a === v, onclick: () => upd({ angle: v }) }, `${v}°`)),
      h('button', { class: 'btn small danger', onclick: () => { mutate((pr) => ops.removeTextBox(pr, e.id, target, index)); S.textSel = null; renderAll(); } }, t('removeTextBox'))),
    alignRow(target, [`b${index}`], !!target.cover),
    h('small', { class: 'muted' }, t('textBoxHint')));
}

// ---------- 0.18: lines and colour areas ----------
function addShapeUi(target, type) {
  const e = ed();
  let idx = null;
  mutate((pr) => { idx = ops.addShape(pr, e.id, layerTarget(target), { type, front: type === 'line' }); });
  if (idx == null) return;
  S.shapeSel = { kind: target.kind, page: target.page, master: target.master, index: idx }; S.sel = null; S.textSel = null;
  renderStage(); renderInspector();
}
function shapeEl(f, target, k) {
  const ss = S.shapeSel;
  const sel = !f.master && ss && ss.kind === target.kind && ss.page === target.page && ss.master === target.master && ss.index === f.shape;
  const line = f.type === 'line';
  const style = { left: `${f.x * k}px`, top: `${(line ? f.y + f.h / 2 : f.y) * k - (line ? 6 : 0)}px`, width: `${f.w * k}px`, height: line ? '12px' : `${f.h * k}px`, transform: f.angle ? `rotate(${f.angle}deg)` : null, opacity: f.opacity < 1 ? String(f.opacity) : null };
  const sw = (Number(f.sw) || 0) * k;
  const inner = line
    ? h('div', { class: 'shape-line', style: { borderTop: `${Math.max(1, (f.sw > 0 ? f.sw : 0.5) * k)}px solid ${f.stroke || f.fill || '#000000'}` } })
    : h('div', { class: 'shape-fill', style: { background: f.fill || 'transparent', border: f.stroke && sw ? `${sw}px solid ${f.stroke}` : 'none', borderRadius: f.type === 'ellipse' ? '50%' : '0' } });
  const el = h('div', { class: `shape${sel ? ' ssel' : ''}${f.master ? ' master' : ''}${!f.master && target.kind === 'page' && inMsel(target.page, `s${f.shape}`) ? ' msel' : ''}`, style }, inner);
  if (f.master) return el;
  el.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    if (ev.shiftKey && target.kind === 'page') { ev.preventDefault(); return toggleMsel(target.page, `s${f.shape}`); }
    if (!sel) { S.shapeSel = { kind: target.kind, page: target.page, master: target.master, index: f.shape }; S.sel = null; S.textSel = null; el.classList.add('ssel'); renderInspector(); }
    startBoxMove(ev, el, target, f.shape, k, 'shapes');
  });
  if (sel) addBoxHandles(el, target, f.shape, k, 'shapes');
  return el;
}
function renderShapeSection(el) {
  const e = ed(), ss = S.shapeSel;
  const target = { kind: ss.kind, page: ss.page, master: ss.master };
  const s = getShapes(target)[ss.index];
  if (!s) { S.shapeSel = null; return; }
  const upd = (patch) => mutate((pr) => ops.updateShape(pr, e.id, layerTarget(target), ss.index, patch));
  const color = (key, label) => h('div', { class: 'row between' }, h('span', { class: 'muted' }, label), h('div', { class: 'row' },
    h('input', { class: 'input', type: 'color', value: s[key] || '#000000', style: { width: '52px' }, onchange: (ev) => upd({ [key]: ev.target.value }) }),
    s[key] ? h('button', { class: 'btn small', onclick: () => upd({ [key]: null }) }, t('none')) : null));
  const a = Number(s.angle) || 0, line = s.type === 'line';
  el.append(h('div', { class: 'sec' }, h('h3', {}, t('shape')),
    h('div', { class: 'seg' }, ...[['rect', t('shRect')], ['ellipse', t('shEllipse')], ['line', t('shLine')]].map(([v, l]) => h('button', { 'aria-selected': (s.type || 'rect') === v, onclick: () => upd({ type: v }) }, l))),
    line ? null : color('fill', t('fillColor')),
    color('stroke', line ? t('lineColor') : t('strokeColor')),
    h('label', { class: 'field' }, h('span', {}, `${line ? t('lineWidth') : t('strokeWidth')} ${(Number(s.sw) || 0).toFixed(1)} mm`), h('input', { type: 'range', min: 0, max: 10, step: 0.1, value: Number(s.sw) || 0, onchange: (ev) => upd({ sw: Number(ev.target.value) }) })),
    h('label', { class: 'field' }, h('span', {}, `${t('opacity')} ${Math.round((s.opacity ?? 1) * 100)} %`), h('input', { type: 'range', min: 0.05, max: 1, step: 0.05, value: s.opacity ?? 1, onchange: (ev) => upd({ opacity: Number(ev.target.value) }) })),
    h('label', { class: 'field' }, h('span', {}, `${t('rotate')} ${a}°`), h('input', { type: 'range', min: -180, max: 180, step: 1, value: a, onchange: (ev) => upd({ angle: Number(ev.target.value) }) })),
    h('div', { class: 'seg' }, h('button', { 'aria-selected': !s.front, onclick: () => upd({ front: false }) }, t('behindPhotos')), h('button', { 'aria-selected': !!s.front, onclick: () => upd({ front: true }) }, t('inFront'))),
    alignRow(layerTarget(target), [`s${ss.index}`], target.kind === 'cover' || target.kind === 'inside'),
    h('div', { class: 'row' }, h('button', { class: 'btn small danger', onclick: () => { mutate((pr) => ops.removeShape(pr, e.id, layerTarget(target), ss.index)); S.shapeSel = null; renderAll(); } }, t('removeShape'))),
    h('small', { class: 'muted' }, t('shapeHint'))));
}

// ---------- 0.18: master pages ----------
function masterTextEl(f, target, k) {
  const el = h('div', { class: 'text-frame master', title: t('fromMaster'), style: { left: `${f.x * k}px`, top: `${f.y * k}px`, width: `${f.w * k}px`, height: `${f.h * k}px`, transform: f.angle ? `rotate(${f.angle}deg)` : null } });
  if (f.tx?.value?.trim() && S.project.version != null) el.append(h('img', { class: 'text-svg', alt: '', draggable: 'false', src: `/api/project/${S.project.id}/text.svg?edition=${ed().id}&page=${target.page}&frame=${f.mi}&mf=1&v=${S.project.version}-${encodeURIComponent(f.tx.value).length}` }));
  return el;
}
function newMaster() {
  const e = ed();
  let id = null;
  mutate((pr) => { id = ops.addMaster(pr, e.id); });
  if (!id) return;
  S.master = id; S.view = 'masters'; S.textSel = null; S.shapeSel = null;
  renderAll();
}
function renderMasterStage(st) {
  const e = ed();
  if (!(e.masters || []).length) {
    st.append(h('div', { class: 'empty' }, h('p', {}, t('noMasters')), h('button', { class: 'btn primary', onclick: () => newMaster() }, `+ ${t('newMaster')}`)));
    return;
  }
  const m = e.masters.find((x) => x.id === S.master) || e.masters[0];
  S.master = m.id;
  const avW = st.clientWidth - 110, avH = st.clientHeight - 70;
  const fitK = Math.max(0.5, Math.min(avW / e.w, avH / e.h) * 0.8);
  S.fitK = fitK;
  const k = fitK * S.zoom;
  const target = { kind: 'master', master: m.id };
  const bg = e.bg || '#ffffff';
  const wrap = h('div', { class: 'spread', style: { width: `${e.w * k}px`, height: `${e.h * k}px`, boxShadow: 'none' } });
  const pg = h('div', { class: 'page', style: { left: 0, width: `${e.w * k}px`, height: `${e.h * k}px`, background: bg } });
  pg.addEventListener('mousedown', (ev) => { if (ev.target === pg) { S.shapeSel = null; S.textSel = null; renderStage(); renderInspector(); } });
  for (const f of appendShapes([], m.shapes, e.w, e.h)) pg.append(shapeEl(f, target, k));
  for (const f of appendBoxes([], m.boxes, e.w, e.h)) pg.append(frameEl(f, target, k, null, { textColor: luminance(bg) < 0.45 ? '#fff' : '#1a1a1a' }));
  const sf = e.safety || 5;
  pg.append(h('div', { class: 'guide', style: { left: `${sf * k}px`, top: `${sf * k}px`, width: `${(e.w - 2 * sf) * k}px`, height: `${(e.h - 2 * sf) * k}px` } }));
  wrap.append(pg);
  st.append(h('div', { class: 'stage-label num' }, `${t('masters')} · ${m.name} · ${t('masterRightPage')}`));
  mountStage(st, wrap);
  st.append(zoomBar(k));
}
function renderMasterInspector(el) {
  const e = ed();
  const m = (e.masters || []).find((x) => x.id === S.master);
  if (S.textSel?.kind === 'master') renderTextSection(el);
  const tgt = m && { kind: 'master', master: m.id };
  el.append(h('div', { class: 'sec' }, h('h3', {}, t('masters')),
    h('div', { class: 'row', style: { flexWrap: 'wrap' } }, ...(e.masters || []).map((x) => h('button', { class: 'btn small', 'aria-pressed': x.id === S.master, onclick: () => { S.master = x.id; S.textSel = null; S.shapeSel = null; renderAll(); } }, `${x.name}${e.master === x.id ? ' ★' : ''}`)),
      h('button', { class: 'btn small', onclick: () => newMaster() }, `+ ${t('newMaster')}`)),
    m ? h('label', { class: 'field' }, h('span', {}, t('masterName')), h('input', { class: 'input', value: m.name, onchange: (ev) => mutate((pr) => ops.updateMaster(pr, e.id, m.id, { name: ev.target.value })) })) : null,
    m ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: m.mirror !== false, onchange: (ev) => mutate((pr) => ops.updateMaster(pr, e.id, m.id, { mirror: ev.target.checked })) }), ' ', t('masterMirror')) : null,
    m ? h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => addBox(tgt) }, `+ ${t('textBox')}`), h('button', { class: 'btn small', onclick: () => addShapeUi(tgt, 'rect') }, `+ ${t('shArea')}`), h('button', { class: 'btn small', onclick: () => addShapeUi(tgt, 'line') }, `+ ${t('shLine')}`)) : null,
    m ? h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => { mutate((pr) => ops.setPageMaster(pr, e.id, { id: m.id, scope: 'default' })); toast(t('masterDefaultSet')); } }, t('masterAsDefault')),
      h('button', { class: 'btn small danger', onclick: () => { if (!confirm(t('masterDeleteQ'))) return; mutate((pr) => ops.removeMaster(pr, e.id, m.id)); S.master = null; renderAll(); } }, t('remove'))) : null,
    h('small', { class: 'muted' }, t('masterHint'))));
}
