// Renders pages, spreads and the cover as images. Used for the MCP previews (an AI looks at its
// own layout), for JPEG/PNG export, for the EPUB and for soft-proofed views. Draws the same
// things as the PDF writer: photos with tone, background graphics and photos, text with the
// real fonts, page numbers and the barcode.

import sharp from 'sharp';
import { placement, flipFocal, intersect, spreadsOf, luminance } from '../public/lib/geometry.js';
import { buildFrames, pageOwner, coverFrames, insideOf, pageNumberFor } from '../public/lib/layouts.js';
import { resolveStyle } from '../public/lib/text.js';
import { pageGraphic } from '../public/lib/graphics.js';
import { thumbnail } from './store.mjs';
import { textFrameCommands, svgPath, layoutText, linePath } from './fonts.mjs';
import { applyTone, renderGraphic, softProof, proofProfile } from './imagefx.mjs';

const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

// Source pixels for a photo: the original file for exports, a thumbnail for quick previews.
async function sourceOf(project, it, quality) {
  if (quality === 'original' && it.file) {
    return { input: it.file, w: it.w, h: it.h, rotate: true };
  }
  const tf = await thumbnail(project, it, quality === 'original' ? 2400 : 1200);
  if (!tf) return null;
  const m = await sharp(tf).metadata();
  return { input: tf, w: m.width, h: m.height, rotate: false };
}

async function photoLayer({ project, it, slot, frame, clip, k, quality, opacity = null, under = '#ffffff' }) {
  const src = await sourceOf(project, it, quality);
  if (!src) return null;
  const pl = placement(frame.w, frame.h, src.w, src.h, slot, flipFocal(it.focal, slot));
  const drawn = { x: frame.x + pl.dx, y: frame.y + pl.dy, w: pl.dw, h: pl.dh };
  const vis = intersect(drawn, clip);
  if (!vis) return null;
  const sx = pl.sx + (vis.x - drawn.x) / pl.s, sy = pl.sy + (vis.y - drawn.y) / pl.s;
  const ext = { left: Math.max(0, Math.floor(sx)), top: Math.max(0, Math.floor(sy)), width: Math.max(1, Math.round(vis.w / pl.s)), height: Math.max(1, Math.round(vis.h / pl.s)) };
  ext.width = Math.min(ext.width, src.w - ext.left); ext.height = Math.min(ext.height, src.h - ext.top);
  if (slot?.flipH) ext.left = Math.max(0, src.w - ext.left - ext.width);
  if (slot?.flipV) ext.top = Math.max(0, src.h - ext.top - ext.height);
  const tw = Math.max(1, Math.round(vis.w * k)), th = Math.max(1, Math.round(vis.h * k));
  let s = sharp(src.input, { failOn: 'none', limitInputPixels: false });
  if (src.rotate) s = s.rotate();
  s = s.extract(ext).resize(tw, th, { fit: 'fill' });
  if (slot?.tone) s = applyTone(s, slot.tone, slot.toneStrength);
  let buf = await s.toColourspace('srgb').png().toBuffer();
  if (slot?.flipH || slot?.flipV) { let m = sharp(buf); if (slot.flipH) m = m.flop(); if (slot.flipV) m = m.flip(); buf = await m.png().toBuffer(); }
  const out = slot?.fit === 'contain' ? drawn : frame;
  const ox = (out.x - vis.x) * k, oy = (out.y - vis.y) * k, ow = out.w * k, oh = out.h * k;
  const shapeSvg = (extra, inset = 0) => frame.shape === 'circle'
    ? `<ellipse cx="${(ox + ow / 2).toFixed(1)}" cy="${(oy + oh / 2).toFixed(1)}" rx="${(ow / 2 - inset).toFixed(1)}" ry="${(oh / 2 - inset).toFixed(1)}" ${extra}/>`
    : `<rect x="${(ox + inset).toFixed(1)}" y="${(oy + inset).toFixed(1)}" width="${(ow - 2 * inset).toFixed(1)}" height="${(oh - 2 * inset).toFixed(1)}" rx="${frame.shape === 'round' ? Math.max(0, frame.radius * k - inset).toFixed(1) : 0}" ${extra}/>`;
  if (frame.shape) {
    const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${tw}" height="${th}">${shapeSvg('fill="#fff"')}</svg>`);
    buf = await sharp(buf).ensureAlpha().composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  }
  if (frame.border) {
    const bw = Math.max(1, frame.border.w * k);
    const ring = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${tw}" height="${th}">${shapeSvg(`fill="none" stroke="${esc(frame.border.color)}" stroke-width="${bw.toFixed(1)}"`, bw / 2)}</svg>`);
    buf = await sharp(buf).ensureAlpha().composite([{ input: ring }]).png().toBuffer();
  }
  if (opacity != null && opacity < 1) {
    const rgba = await sharp(buf).removeAlpha().ensureAlpha(Math.max(0, Math.min(1, opacity))).png().toBuffer();
    buf = await sharp(rgba).flatten({ background: under }).png().toBuffer();
  }
  return { input: buf, left: Math.round(vis.x * k), top: Math.round(vis.y * k) };
}

const turnedBox = (f) => {
  const a = ((f.angle || 0) * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  const w = f.w * c + f.h * s, h = f.w * s + f.h * c;
  return { x: f.x + f.w / 2 - w / 2, y: f.y + f.h / 2 - h / 2, w, h };
};
// A layer cut to the visible window (sharp cannot place overlays outside the canvas).
async function clipLayer(buf, w, h, left, top, clip, k) {
  const L = Math.round(clip.x * k), T = Math.round(clip.y * k), R = Math.round((clip.x + clip.w) * k), B = Math.round((clip.y + clip.h) * k);
  const x0 = Math.max(left, L), y0 = Math.max(top, T), x1 = Math.min(left + w, R), y1 = Math.min(top + h, B);
  if (x1 - x0 < 1 || y1 - y0 < 1) return null;
  const whole = x0 === left && y0 === top && x1 === left + w && y1 === top + h;
  return { input: whole ? buf : await sharp(buf).extract({ left: x0 - left, top: y0 - top, width: x1 - x0, height: y1 - y0 }).png().toBuffer(), left: x0, top: y0 };
}
// Turned photo: rendered for its whole frame (shape, border, tone), then turned around the centre.
async function turnedPhotoLayer({ project, it, slot, frame, clip, k, quality }) {
  const l = await photoLayer({ project, it, slot, frame, clip: frame, k, quality });
  if (!l) return null;
  const rot = await sharp(l.input).ensureAlpha().rotate(frame.angle, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const m = await sharp(rot).metadata();
  const cx = (frame.x + frame.w / 2) * k, cy = (frame.y + frame.h / 2) * k;
  return clipLayer(rot, m.width, m.height, Math.round(cx - m.width / 2), Math.round(cy - m.height / 2), clip, k);
}
// Line or colour area as an SVG layer over the visible window.
function shapeLayer(f, clip, k) {
  const W = Math.max(1, Math.round(clip.w * k)), H = Math.max(1, Math.round(clip.h * k));
  const x = (f.x - clip.x) * k, y = (f.y - clip.y) * k, w = f.w * k, h = f.h * k, cx = x + w / 2, cy = y + h / 2;
  const sw = (f.sw > 0 ? f.sw : 0) * k;
  let el;
  if (f.type === 'line') el = `<line x1="${x}" y1="${cy}" x2="${x + w}" y2="${cy}" stroke="${esc(f.stroke || f.fill || '#000000')}" stroke-width="${Math.max(1, (f.sw > 0 ? f.sw : 0.5) * k)}"/>`;
  else {
    const paint = `fill="${f.fill ? esc(f.fill) : 'none'}"${f.stroke && sw ? ` stroke="${esc(f.stroke)}" stroke-width="${sw}"` : ''}`;
    el = f.type === 'ellipse' ? `<ellipse cx="${cx}" cy="${cy}" rx="${Math.max(0, w / 2 - sw / 2)}" ry="${Math.max(0, h / 2 - sw / 2)}" ${paint}/>`
      : `<rect x="${x + sw / 2}" y="${y + sw / 2}" width="${Math.max(0, w - sw)}" height="${Math.max(0, h - sw)}" ${paint}/>`;
  }
  const op = f.opacity < 1 ? ` opacity="${f.opacity}"` : '';
  return { input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><g${op} transform="rotate(${f.angle || 0} ${cx} ${cy})">${el}</g></svg>`), left: Math.round(clip.x * k), top: Math.round(clip.y * k) };
}

// Draws one owner page (or spread) onto the canvas. x0: where the owner's left edge sits on the canvas (mm).
async function drawOwner({ project, ed, pool, ownerIndex, x0, clip, k, quality, layers, svg, placeholders }) {
  const p = ed.pages[ownerIndex];
  const own = pageOwner(ed, ownerIndex);
  const W = own.spread ? 2 * ed.w : ed.w, H = ed.h;
  const bg = p.bg || ed.bg || '#ffffff';
  svg.bg.push(`<rect x="${(x0 * k).toFixed(1)}" y="0" width="${(W * k).toFixed(1)}" height="${(H * k).toFixed(1)}" fill="${esc(bg)}"/>`);
  const gfx = pageGraphic(ed, p);
  if (gfx) {
    const buf = await sharp(await renderGraphic(gfx, W, H, { ppi: k * 25.4, bg, inset: ed.safety ?? 8 })).resize(Math.max(1, Math.round(W * k)), Math.max(1, Math.round(H * k)), { fit: 'fill' }).png().toBuffer();
    const vis = intersect({ x: x0, y: 0, w: W, h: H }, clip);
    if (vis) {
      const m = await sharp(buf).metadata();
      const left = Math.max(0, Math.round((vis.x - x0) * k)), width = Math.min(m.width - left, Math.round(vis.w * k));
      const top = 0, height = Math.min(m.height, Math.round(clip.h * k));
      layers.push({ input: await sharp(buf).extract({ left, top, width: Math.max(1, width), height }).png().toBuffer(), left: Math.round(vis.x * k), top: 0 });
    }
  }
  const aspectOf = (key) => { const it = pool.get(key); return it?.w ? it.w / it.h : null; };
  if (p.bgPhoto?.key && pool.get(p.bgPhoto.key)) {
    const l = await photoLayer({ project, it: pool.get(p.bgPhoto.key), slot: { tone: p.bgPhoto.tone }, frame: { x: x0, y: 0, w: W, h: H }, clip, k, quality, opacity: p.bgPhoto.opacity ?? 0.35, under: bg });
    if (l) layers.push(l);
  }
  const textColor = luminance(bg) < 0.45 ? '#ffffff' : '#1a1a1a';
  for (const f of buildFrames(ed, ownerIndex, aspectOf)) {
    const fr = { ...f, x: f.x + x0 };
    if (f.kind === 'shape') { const l = shapeLayer(fr, clip, k); if (l) layers.push(l); continue; }
    if (!intersect(f.angle ? turnedBox(fr) : fr, clip)) continue;
    if (f.kind === 'text') {
      const tx = f.tx || (f.box != null ? p.boxes?.[f.box] : p.texts?.[f.text]);
      if (tx?.value?.trim()) {
        const st = resolveStyle(ed, f.role || 'body', tx);
        const { cmds } = textFrameCommands(project, st, tx.value, fr, { rotate: f.role === 'spine' && f.box == null, angle: f.angle || 0 });
        svg.fg.push(`<path d="${svgPath(cmds, k)}" fill="${esc(st.color || textColor)}"${st.opacity < 1 ? ` fill-opacity="${st.opacity}"` : ''}/>`);
      } else if (placeholders) svg.fg.push(`<rect x="${fr.x * k}" y="${fr.y * k}" width="${fr.w * k}" height="${fr.h * k}" fill="none" stroke="#bbb" stroke-dasharray="6 4"/>`);
      continue;
    }
    const slot = p.slots?.[f.slot];
    const it = slot && pool.get(slot.key);
    if (!it) {
      if (placeholders) {
        svg.fg.push(`<rect x="${fr.x * k}" y="${fr.y * k}" width="${fr.w * k}" height="${fr.h * k}" fill="#e6e6e6" stroke="#bbb"/>`);
        svg.fg.push(`<text x="${(fr.x + fr.w / 2) * k}" y="${(fr.y + fr.h / 2) * k}" font-size="${6 * k}" text-anchor="middle" fill="#999" font-family="Helvetica">${f.slot + 1}</text>`);
      }
      continue;
    }
    const l = f.angle ? await turnedPhotoLayer({ project, it, slot, frame: fr, clip, k, quality }) : await photoLayer({ project, it, slot, frame: fr, clip, k, quality });
    if (l) layers.push(l);
  }
}

function pageNumberSvg(project, ed, i, x0, k, bg) {
  const pn = pageNumberFor(ed, i);
  if (!pn) return '';
  const st = resolveStyle(ed, 'caption', { size: 8, italic: false, caps: false, tracking: 0, ...(ed.textStyles?.pagenum || {}) });
  const L = layoutText(project, st, pn.text, { x: 0, y: 0, w: 1000, h: 100 });
  const ln = L.lines[0];
  const x = x0 + pn.x - (pn.align === 'right' ? ln.w : pn.align === 'center' ? ln.w / 2 : 0);
  const cmds = linePath(L.chain, { ...ln, x, y: pn.y }, L.sizeMm, st.tracking);
  return `<path d="${svgPath(cmds, k)}" fill="${st.color || (luminance(bg) < 0.45 ? '#ffffff' : '#333333')}"/>`;
}

// pages: array of page indexes to show side by side (null = empty half).
async function renderPages(project, ed, pool, pages, { width = 1600, quality = 'thumb', proof = null, format = 'jpeg', placeholders = true, gutterLine = true } = {}) {
  const W = ed.w, H = ed.h;
  const k = width / (pages.length * W);
  const cw = Math.round(pages.length * W * k), ch = Math.round(H * k);
  const layers = [], svg = { bg: [], fg: [] };
  const done = new Set();
  for (let side = 0; side < pages.length; side++) {
    const i = pages[side];
    if (i == null) { svg.bg.push(`<rect x="${side * W * k}" y="0" width="${W * k}" height="${ch}" fill="#ffffff"/>`); continue; }
    const own = pageOwner(ed, i);
    const clip = { x: side * W, y: 0, w: W, h: H };
    const x0 = side * W - own.offsetX;
    // A spread owner shown on both halves is drawn once with the full clip.
    if (own.spread && pages.includes(own.owner) && pages.includes(own.owner + 1) && pages.length === 2) {
      if (done.has(own.owner)) continue;
      done.add(own.owner);
      await drawOwner({ project, ed, pool, ownerIndex: own.owner, x0: 0, clip: { x: 0, y: 0, w: 2 * W, h: H }, k, quality, layers, svg, placeholders });
      continue;
    }
    await drawOwner({ project, ed, pool, ownerIndex: own.owner, x0, clip, k, quality, layers, svg, placeholders });
    const p = ed.pages[own.owner];
    svg.fg.push(pageNumberSvg(project, ed, i, side * W, k, p.bg || ed.bg || '#ffffff'));
  }
  // Clip: drawOwner paints whole spreads; mask the halves that are not shown.
  if (gutterLine && pages.length === 2) svg.fg.push(`<line x1="${W * k}" y1="0" x2="${W * k}" y2="${ch}" stroke="#00000022" stroke-width="1.5"/>`);
  return compose(cw, ch, layers, svg, { proof, format, ed });
}

export async function renderSpread(project, ed, pool, spreadIndex, width = 1600, opts = {}) {
  const sp = spreadsOf(ed.pages.length)[spreadIndex];
  if (!sp) throw new Error(`spread ${spreadIndex} does not exist`);
  return renderPages(project, ed, pool, [sp[0], sp[1]], { width, ...opts });
}

export async function renderPage(project, ed, pool, pageIndex, width = 1200, opts = {}) {
  if (!ed.pages[pageIndex]) throw new Error(`page ${pageIndex} does not exist`);
  return renderPages(project, ed, pool, [pageIndex], { width, ...opts });
}

export async function renderCover(project, ed, pool, width = 1800, { guides = true, quality = 'thumb', proof = null, format = 'jpeg', inside = false } = {}) {
  if (inside) ed = insideOf(ed);
  const aspectOf = (key) => { const it = pool.get(key); return it?.w ? it.w / it.h : null; };
  const { cs, frames } = coverFrames(ed, aspectOf);
  const k = width / cs.W;
  const cw = Math.round(cs.W * k), ch = Math.round(cs.H * k);
  const cd = ed.coverDesign || {};
  const bg = cd.bg || '#ffffff';
  const layers = [], svg = { bg: [`<rect width="${cw}" height="${ch}" fill="${esc(bg)}"/>`], fg: [] };
  const clip = { x: 0, y: 0, w: cs.W, h: cs.H };
  if (cd.bgGraphic?.id) layers.push({ input: await sharp(await renderGraphic(cd.bgGraphic, cs.W, cs.H, { ppi: k * 25.4, bg, inset: cs.bleed + (ed.safety ?? 6) })).resize(cw, ch, { fit: 'fill' }).png().toBuffer(), left: 0, top: 0 });
  const textColor = luminance(bg) < 0.45 ? '#ffffff' : '#1a1a1a';
  for (const f of frames) {
    if (f.kind === 'shape') { const l = shapeLayer(f, { x: 0, y: 0, w: cs.W, h: cs.H }, k); if (l) layers.push(l); continue; }
    if (f.kind === 'text') {
      const tx = f.box != null ? cd.boxes?.[f.box] : cd.texts?.[f.text];
      if (tx?.value?.trim()) {
        const st = resolveStyle(ed, f.role || 'body', tx);
        const { cmds } = textFrameCommands(project, st, tx.value, f, { rotate: f.role === 'spine' && f.box == null, angle: f.angle || 0 });
        svg.fg.push(`<path d="${svgPath(cmds, k)}" fill="${esc(st.color || textColor)}"${st.opacity < 1 ? ` fill-opacity="${st.opacity}"` : ''}/>`);
      }
      continue;
    }
    const slot = cd.slots?.[f.slot];
    const it = slot && pool.get(slot.key);
    if (!it) { svg.fg.push(`<rect x="${f.x * k}" y="${f.y * k}" width="${f.w * k}" height="${f.h * k}" fill="#e6e6e6" stroke="#bbb"/>`); continue; }
    const l = await photoLayer({ project, it, slot, frame: f, clip, k, quality });
    if (l) layers.push(l);
  }
  const { barcodeInfo } = await import('./pdf.mjs');
  const bc = barcodeInfo(ed, cs);
  if (bc && !bc.error) {
    svg.fg.push(`<rect x="${bc.x * k}" y="${bc.y * k}" width="${bc.width * k}" height="${bc.height * k}" fill="#ffffff"/>`);
    if (bc.mode === 'isbn') {
      for (const b of bc.g.bars) svg.fg.push(`<rect x="${((bc.x + b.x) * k).toFixed(2)}" y="${((bc.y + b.y) * k).toFixed(2)}" width="${(b.w * k).toFixed(2)}" height="${(b.h * k).toFixed(2)}" fill="#000"/>`);
      for (const t of bc.g.texts) {
        const st = { family: 'work-sans', weight: 400, italic: false, size: t.size / (25.4 / 72) / 0.72, leading: 1, tracking: 0, align: 'left', caps: false };
        const L = layoutText(project, st, t.text, { x: 0, y: 0, w: 500, h: 50 });
        const ln = L.lines[0];
        const cmds = linePath(L.chain, { ...ln, x: bc.x + t.x - (t.align === 'center' ? ln.w / 2 : 0), y: bc.y + t.y + t.size }, L.sizeMm, 0);
        svg.fg.push(`<path d="${svgPath(cmds, k)}" fill="#000"/>`);
      }
    } else if (guides) svg.fg.push(`<text x="${(bc.x + bc.width / 2) * k}" y="${(bc.y + bc.height / 2) * k}" font-size="${3 * k}" text-anchor="middle" fill="#999" font-family="Helvetica">barcode</text>`);
  }
  if (guides) {
    const v = cs.visible;
    svg.fg.push(`<rect x="${v.x * k}" y="${v.y * k}" width="${v.w * k}" height="${v.h * k}" fill="none" stroke="#ff3b30" stroke-dasharray="8 6"/>`);
    for (const x of [cs.spine.x, cs.spine.x + cs.spine.w]) svg.fg.push(`<line x1="${x * k}" y1="0" x2="${x * k}" y2="${ch}" stroke="#ff3b3088"/>`);
  }
  return compose(cw, ch, layers, svg, { proof, format, ed });
}

async function compose(cw, ch, layers, svg, { proof = null, format = 'jpeg', ed } = {}) {
  // Rounding can push a layer one pixel past the canvas; sharp refuses that, so trim.
  for (const l of layers) {
    const m = await sharp(l.input).metadata();
    const w = Math.min(m.width, cw - l.left), h = Math.min(m.height, ch - l.top);
    if (w < m.width || h < m.height) l.input = await sharp(l.input).extract({ left: 0, top: 0, width: Math.max(1, w), height: Math.max(1, h) }).png().toBuffer();
  }
  const wrap = (parts) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${cw}" height="${ch}">${parts.join('')}</svg>`);
  let img = sharp({ create: { width: cw, height: ch, channels: 3, background: '#ffffff' } })
    .composite([{ input: wrap(svg.bg), left: 0, top: 0 }, ...layers, { input: wrap(svg.fg), left: 0, top: 0 }]);
  let buf = await img.jpeg({ quality: 92 }).toBuffer();
  if (proof) buf = await softProof(buf, proof.profile || proofProfile(ed), { gamut: !!proof.gamut });
  if (format === 'png') return sharp(buf).png().toBuffer();
  if (format === 'jpeg-hq') return sharp(buf).jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).withIccProfile('srgb').toBuffer();
  return proof ? buf : sharp(buf).jpeg({ quality: 82 }).toBuffer();
}
