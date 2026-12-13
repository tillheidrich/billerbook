// Gives a monograph a rhythm: chapter openers on the right, a full-bleed hero spread per chapter,
// diptychs for matching pairs, breathing pages. Keeps every photo and every text.
import sharp from 'sharp';
import fs from 'node:fs';
const B = (process.env.BB || 'http://127.0.0.1:4580') + '/api/project/' + process.argv[2];
const p = await (await fetch(B)).json();
fs.writeFileSync(`/tmp/${p.id}-before-rhythm.json`, JSON.stringify(p));
const ed = p.editions[0];
const rid = () => Math.random().toString(36).slice(2, 10);
const page = (layout, slots = [], texts = []) => ({ id: rid(), layout, slots, texts });
const aspect = async (key) => { const m = await sharp(key.replace(/^f:/, '')).metadata(); return (m.orientation >= 5 ? m.height / m.width : m.width / m.height); };

// Split into chapters: [kapitel, text pages..., photos...]
const chapters = []; let cur = null;
for (const pg of ed.pages) {
  if (pg.spanned) continue;
  if (pg.layout === 'kapitel') { cur = { head: pg, texts: [], photos: [] }; chapters.push(cur); continue; }
  if (!cur) { cur = { head: null, texts: [], photos: [] }; chapters.push(cur); }
  const s = (pg.slots || []).filter(Boolean);
  if (s.length) for (const x of s) cur.photos.push({ ...x, a: await aspect(x.key) });
  else if ((pg.texts || []).some((t) => t.value)) cur.texts.push(pg);
}
const out = [];
const right = () => out.length % 2 === 0; // index 0 is the first right page
let nSingle = 0;
for (const ch of chapters) {
  if (ch.head) { if (!right()) out.push(page('leer')); out.push(ch.head); }
  for (const t of ch.texts) out.push(t);
  const ph = [...ch.photos];
  // hero: the widest landscape photo, shown as the first spread
  let heroIdx = -1, best = 1.3;
  ph.forEach((x, i) => { if (x.a > best) { best = x.a; heroIdx = i; } });
  const hero = heroIdx >= 0 ? ph.splice(heroIdx, 1)[0] : null;
  let heroDone = !hero, spreadsSinceDip = 0;
  while (ph.length || !heroDone) {
    if (!right()) { // left page: a spread may start here
      if (!heroDone) { out.push(page('dps-randlos-weiss', [hero], [{ value: '' }]), { ...page('leer'), spanned: true }); heroDone = true; continue; }
      const [x, y] = ph;
      if (x && y && spreadsSinceDip >= 1 && Math.abs(x.a - y.a) < 0.25) {
        out.push(page('dps-diptychon', [x, y]), { ...page('leer'), spanned: true }); ph.splice(0, 2); spreadsSinceDip = 0; continue;
      }
    }
    if (!ph.length) { if (!heroDone) { out.push(page('leer')); continue; } break; }
    const x = ph.shift(); nSingle++; spreadsSinceDip++;
    const lay = nSingle % 5 === 0 ? 'atem' : nSingle % 7 === 0 && x.a > 1 ? 'atem-ecke' : 'tafel';
    out.push(page(lay, [x]));
  }
}
for (const pg of out) for (const s of pg.slots) delete s.a;
if (out.length % 2) out.push(page('leer'));
const before = ed.pages.flatMap((q) => q.slots || []).filter(Boolean).length;
const after = out.flatMap((q) => q.slots).filter(Boolean).length;
if (before !== after && !process.env.ALLOW_DROP) throw new Error(`photo count changed ${before} -> ${after}`);
ed.pages = out;
const r = await fetch(B, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ baseVersion: p.version, project: p }) });
console.log(r.status, await r.text(), 'pages', out.length, 'photos', after, out.reduce((m, q) => (m[q.layout] = (m[q.layout] || 0) + 1, m), {}));
