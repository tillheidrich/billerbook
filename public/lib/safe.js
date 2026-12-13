// Values from projects end up in SVG, CSS and HTML strings (editor, previews, exports). Projects can
// come from MCP clients, remote assistants and .billerbook files, so these checks run on every save
// and every package import. Colours must be plain colour values, never markup.

const COLOR = /^(#[0-9a-f]{3,8}|transparent|none|currentColor|rgba?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?\s*(,\s*[\d.]+%?\s*)?\))$/i;
const COLOR_KEYS = new Set(['color', 'bg', 'fill', 'stroke', 'background']);
const FAMILY = /^[\w:. -]{1,80}$/;
const FONT_ID = /^[\w-]{1,64}$/;
const FONT_FACE = /^\d{3}-(normal|italic)$/;
import { TONES } from './tones.js';
const TONE_IDS = new Set(TONES.map((t) => t.id));

export const isColor = (v) => typeof v === 'string' && COLOR.test(v.trim());
// For string building: an unsafe value becomes the fallback.
export const safeColor = (v, fallback = '#ffffff') => (isColor(v) ? v.trim() : fallback);
export const safeNumber = (v, d = 1, min = 0, max = 1) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };

// Returns a list of problems ({ path, value }); fix=true repairs them in place (drops the value).
// Edition geometry with fallbacks, used where a value ends up in SVG/HTML markup.
const GEOMETRY = { w: 210, h: 297, bleed: 3, safety: 5, margin: 12, gutter: 6, gap: 4, ppi: 300 };

export function checkProject(project, { fix = false } = {}) {
  const problems = [];
  const walk = (o, at) => {
    if (!o || typeof o !== 'object') return;
    for (const k of Object.keys(o)) {
      const v = o[k];
      const here = `${at}.${k}`;
      if (COLOR_KEYS.has(k) && typeof v === 'string' && !isColor(v)) { problems.push({ path: here, value: v }); if (fix) delete o[k]; continue; }
      if (k === 'opacity' && v != null && !(typeof v === 'number' && Number.isFinite(v))) { problems.push({ path: here, value: v }); if (fix) o[k] = safeNumber(v); continue; }
      if (k === 'family' && typeof v === 'string' && !FAMILY.test(v)) { problems.push({ path: here, value: v }); if (fix) delete o[k]; continue; }
      // Tones end up in file names (IDML links): only the known ids.
      if (k === 'tone' && v != null && v !== '' && !(typeof v === 'string' && TONE_IDS.has(v))) { problems.push({ path: here, value: v }); if (fix) delete o[k]; continue; }
      // Crop aspect of a photo in a frame: a plain ratio between 1:5 and 5:1.
      if (k === 'aspect' && /\.slots\.\d+$/.test(at) && v != null && !(typeof v === 'number' && Number.isFinite(v) && v >= 0.2 && v <= 5)) { problems.push({ path: here, value: v }); if (fix) delete o[k]; continue; }
      // Cell settings of a photo (Lightroom cell panel): padding, shape, border.
      if (/\.slots\.\d+$/.test(at) && k === 'inset' && v != null && !(typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 50)) { problems.push({ path: here, value: v }); if (fix) delete o[k]; continue; }
      if (/\.slots\.\d+$/.test(at) && k === 'radius' && v != null && !(typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 200)) { problems.push({ path: here, value: v }); if (fix) delete o[k]; continue; }
      if (/\.slots\.\d+$/.test(at) && k === 'shape' && v != null && !['rect', 'round', 'circle'].includes(v)) { problems.push({ path: here, value: v }); if (fix) delete o[k]; continue; }
      if (/\.slots\.\d+$/.test(at) && k === 'border' && v != null && !(typeof v === 'object' && Number.isFinite(Number(v.w)) && Number(v.w) >= 0 && Number(v.w) <= 20 && (v.color == null || isColor(v.color)))) { problems.push({ path: here, value: '[border]' }); if (fix) delete o[k]; continue; }
      if (/\.slots\.\d+$/.test(at) && (k === 'flipH' || k === 'flipV') && v != null && typeof v !== 'boolean') { problems.push({ path: here, value: v }); if (fix) delete o[k]; continue; }
      if (/^editions\.\d+\.pages\.\d+$/.test(at) && k === 'mirror' && v != null && typeof v !== 'boolean') { problems.push({ path: here, value: v }); if (fix) delete o[k]; continue; }
      if (/^editions\.\d+$/.test(at) && ['pageNumberFrom', 'pageNumberTo', 'pageNumberStart'].includes(k) && v != null && !(Number.isInteger(v) && v >= 0 && v <= 9999)) { problems.push({ path: here, value: v }); if (fix) delete o[k]; continue; }
      if (/^editions\.\d+$/.test(at) && k === 'layoutGrid' && v != null && !(typeof v === 'object' && [v.cols, v.rows].every((x) => x == null || (Number.isInteger(x) && x >= 1 && x <= 24)) && (v.gap == null || (Number.isFinite(v.gap) && v.gap >= 0 && v.gap <= 50)))) { problems.push({ path: here, value: '[grid]' }); if (fix) delete o[k]; continue; }
      if (/^editions\.\d+$/.test(at) && GEOMETRY[k] != null && v != null && !(typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 5000)) { problems.push({ path: here, value: '[number]' }); if (fix) { const x = Number(v); o[k] = Number.isFinite(x) && x >= 0 && x <= 5000 ? x : GEOMETRY[k]; } continue; }
      if (/\.boxes\.\d+$/.test(at) && ['x', 'y', 'w', 'h', 'angle'].includes(k) && v != null && !(typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 360)) { problems.push({ path: here, value: '[number]' }); if (fix) { if (k === 'angle') delete o[k]; else o[k] = { x: 0.3, y: 0.4, w: 0.4, h: 0.12 }[k]; } continue; }
      if (/\.boxes\.\d+$/.test(at) && k === 'role' && v != null && !['title', 'body', 'caption', 'spine', 'back', 'cover', 'chapter'].includes(v)) { problems.push({ path: here, value: v }); if (fix) o[k] = 'title'; continue; }
      if (/\.shapes\.\d+$/.test(at) && ['x', 'y', 'w', 'h', 'angle', 'sw', 'opacity'].includes(k) && v != null && !(typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 360)) { problems.push({ path: here, value: '[number]' }); if (fix) delete o[k]; continue; }
      if (/\.shapes\.\d+$/.test(at) && k === 'type' && !['rect', 'ellipse', 'line'].includes(v)) { problems.push({ path: here, value: v }); if (fix) o[k] = 'rect'; continue; }
      if (/\.frames\.\d+$/.test(at) && k === 'angle' && v != null && !(typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 360)) { problems.push({ path: here, value: '[number]' }); if (fix) delete o[k]; continue; }
      if ((/^editions\.\d+\.masters\.\d+$/.test(at) && k === 'id') || ((/^editions\.\d+$/.test(at) || /^editions\.\d+\.pages\.\d+$/.test(at)) && k === 'master')) { if (v != null && !(typeof v === 'string' && /^[\w-]{1,40}$/.test(v))) { problems.push({ path: here, value: '[id]' }); if (fix) delete o[k]; } continue; }
      if (/^editions\.\d+\.masters\.\d+$/.test(at) && k === 'name' && !(typeof v === 'string' && v.length <= 80)) { problems.push({ path: here, value: '[name]' }); if (fix) o[k] = 'Master'; continue; }
      if (k === 'toneStrength' && v != null && !(typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1)) { problems.push({ path: here, value: v }); if (fix) o[k] = safeNumber(v); continue; }
      // A page subset only exists while exporting; a stored one is never legitimate.
      if (k === 'subset' && /^editions\.\d+$/.test(at)) { problems.push({ path: here, value: '[subset]' }); if (fix) delete o[k]; continue; }
      if ((k === 'isbn' || k === 'addon') && v != null && !/^[\dXx -]{0,24}$/.test(String(v))) { problems.push({ path: here, value: v }); if (fix) delete o[k]; continue; }
      if (v && typeof v === 'object') walk(v, here);
    }
  };
  walk(project?.editions, 'editions');
  walk(project?.textStyles, 'textStyles');
  const fonts = Array.isArray(project?.fonts) ? project.fonts : [];
  for (const f of [...fonts]) {
    const bad = !FONT_ID.test(String(f?.id)) || Object.keys(f?.files || {}).some((k) => !FONT_FACE.test(k)) || (f?.family && !FAMILY.test(f.family));
    if (bad) { problems.push({ path: `fonts.${f?.id}`, value: f?.id }); if (fix) project.fonts.splice(project.fonts.indexOf(f), 1); }
  }
  return problems;
}
