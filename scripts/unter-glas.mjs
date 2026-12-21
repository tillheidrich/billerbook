// Builds the sample edition "unter glas" from the Botanical Stories photos: a portrait art book in
// the manner of contemporary independent photo books. Coloured section pages with small spaced
// type, full-bleed photos next to white pages, photos that run off one edge, small photos in a lot
// of white. Usage: BB=http://127.0.0.1:<port> node scripts/unter-glas.mjs <projectId>
const B = process.env.BB || 'http://127.0.0.1:4620';
const PID = process.argv[2];
const api = async (p, body, method) => {
  const r = await fetch(B + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', origin: B }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json(); if (!r.ok) throw new Error(`${p} ${body?.op || ''}: ${j.error}`); return j;
};
const op = (o, args) => api(`/api/project/${PID}/op`, { op: o, args: { edition: ED, ...args }, returnProject: false });

const ROSE = '#EBA8BC', WHITE = '#FFFFFF', PAPER = '#FBFAF7';
let project = await api(`/api/project/${PID}`);
const pool = new Map((await api(`/api/project/${PID}/pool`)).items.map((i) => [i.key, i]));
const src = project.editions[0];

// Chapters from the first edition: a chapter page, then its photos.
const chapters = [];
for (const p of src.pages) {
  if (p.layout === 'kapitel') chapters.push({ title: p.texts?.[0]?.value || '', photos: [] });
  else if (chapters.length) for (const s of p.slots) if (s?.key) chapters.at(-1).photos.push(s.key);
}
const pick = [
  ['Greifswald', 'botanischer garten der universität', /Greifswald/],
  ['Amsterdam', 'hortus botanicus', /Amsterdam/],
  ['Leiden', 'hortus botanicus leiden', /Leiden/],
  ['Kopenhagen', 'botanisk have', /Kopenhagen|Copenhagen/],
  ['Aarhus', 'botanisk have aarhus', /Aarhus/],
  ['Kanaren', 'jardín de la marquesa · puerto de la cruz', /Teneriffa|Marquesa/],
];
const groups = pick.map(([name, sub, re]) => ({ name, sub, photos: chapters.filter((c) => re.test(c.title)).flatMap((c) => c.photos) })).filter((g) => g.photos.length >= 5);

// New portrait edition.
const before = new Set(project.editions.map((e) => e.id));
await api(`/api/project/${PID}/op`, { op: 'addEdition', args: { name: 'unter glas', provider: 'wmd', format: 'hc-a4-hoch' }, returnProject: false });
project = await api(`/api/project/${PID}`);
const ED = project.editions.find((e) => !before.has(e.id)).id;
const have = project.editions.find((e) => e.id === ED).pages.length;
if (have) await op('deletePages', { from: 0, count: have });
await op('updateEdition', { patch: { bg: WHITE, font: 'jost', pageNumbers: 'none', margin: 14, gutter: 4, wholePhotos: false } });
for (const [style, patch] of Object.entries({
  title: { family: 'jost', size: 9, weight: 400, caps: true, tracking: 420, color: WHITE, align: 'left' },
  body: { family: 'cormorant-garamond', size: 10.5, leading: 1.45, color: WHITE, align: 'left' },
  caption: { family: 'jost', size: 6.5, weight: 300, tracking: 60, color: '#6b6b66', align: 'left' },
  chapter: { family: 'jost', size: 8.5, weight: 300, tracking: 30, color: WHITE, align: 'left' },
})) await op('setTextStyle', { style, patch });

let page = 0;
const newPage = async (layout = 'leer') => { await op('insertPages', { at: page, count: 1, layout }); return page++; };
const box = async (pg, init, props) => {
  const r = await op('addTextBox', { target: { page: pg }, init });
  await op('setTextProps', { target: { page: pg, box: true }, index: r.result, patch: props });
};
const frame = async (pg, rect, key, tone) => {
  await op('addFreeFrame', { page: pg, kind: 'image' });
  const p = (await api(`/api/project/${PID}`)).editions.find((e) => e.id === ED).pages[pg];
  const i = p.frames.length - 1;
  await op('updateFreeFrame', { page: pg, index: i, rect });
  await op('placeImage', { page: pg, slot: i, key });
  if (tone) await op('setTone', { target: { page: pg }, slot: i, tone });
};
const rose = async (pg) => op('setPageProps', { page: pg, patch: { bg: ROSE, hideNumber: true } });
const aspect = (k) => { const i = pool.get(k); return i?.w ? i.w / i.h : 1.5; };

// Page 1 (right): title on rose.
let pg = await newPage(); await rose(pg);
await box(pg, { x: 0.12, y: 0.12, w: 0.7, h: 0.05, value: 'unter glas', role: 'title' }, { style: 'title' });
await box(pg, { x: 0.12, y: 0.17, w: 0.7, h: 0.05, value: 'gewächshäuser und botanische gärten, 2018 – 2024', role: 'caption' }, { style: 'chapter' });

// Spread 2–3: contents.
pg = await newPage(); await rose(pg);
pg = await newPage(); await rose(pg);
const toc = groups.map((g, i) => `${String(i + 1).padStart(2, '0')}   ${g.name.toLowerCase()} · ${g.sub}`).join('\n');
await box(pg, { x: 0.12, y: 0.62, w: 0.76, h: 0.25, value: toc, role: 'body' }, { style: 'chapter', leading: 1.9 });

// Spread 4–5: prologue.
pg = await newPage(); await rose(pg);
pg = await newPage(); await rose(pg);
await box(pg, { x: 0.3, y: 0.18, w: 0.5, h: 0.04, value: 'unter glas', role: 'title' }, { style: 'title' });
await box(pg, { x: 0.3, y: 0.24, w: 0.46, h: 0.5, role: 'body', value:
  'Draußen ist Winter, drinnen sind es dreißig Grad. Die Brille beschlägt, die Kamera auch, und für einen Moment sieht man nur Grün und Licht.\n\nDiese Fotos entstanden in Gewächshäusern und botanischen Gärten zwischen Greifswald und Teneriffa, digital und auf Film. Orte, an denen jemand eine andere Welt unter Glas gestellt hat, damit sie bleibt.' }, { style: 'body' });

// Photo spreads: five recipes, chosen by the shape of the photos.
const recipes = {
  // A: one landscape photo across the whole spread
  wide: async (ks) => { const l = await newPage('dps-voll'); page++; await op('placeImage', { page: l, slot: 0, key: ks[0] }); return 1; },
  // B: full-bleed portrait left, white right with a photo that runs off the right edge
  bleedRight: async (ks) => {
    const l = await newPage('voll'); await op('placeImage', { page: l, slot: 0, key: ks[0] });
    const h = Math.min(0.6, (0.58 * 210 / aspect(ks[1])) / 297);
    const r = await newPage(); await frame(r, { x: 0.42, y: 1 - h, w: 0.58, h }, ks[1]);
    await box(r, { x: 0.42, y: 0.08, w: 0.5, h: 0.03, value: 'feuchte luft, beschlagene linse', role: 'caption' }, { style: 'caption' });
    return 2;
  },
  // C: landscape photo on top of the left page, the next one across the middle of the right page
  stagger: async (ks) => {
    const l = await newPage(); await frame(l, { x: 0, y: 0, w: 1, h: 0.42 }, ks[0]);
    const r = await newPage(); await frame(r, { x: 0.06, y: 0.27, w: 0.94, h: 0.46 }, ks[1]);
    return 2;
  },
  // D: black and white across the gutter, white margin on the right
  gutterBw: async (ks) => {
    const l = await newPage('dps-voll'); page++;
    await op('toFreeLayout', { page: l });
    await op('updateFreeFrame', { page: l, index: 0, rect: { x: 0, y: 0.1, w: 0.84, h: 0.74 } });
    await op('placeImage', { page: l, slot: 0, key: ks[0] });
    await op('setTone', { target: { page: l }, slot: 0, tone: 'bw' });
    return 1;
  },
  // E: small portrait photo in a lot of white, full-bleed photo on the right
  pause: async (ks) => {
    const l = await newPage(); const a = aspect(ks[0]); const w = 0.36, h = w * 210 / 297 / a;
    await frame(l, { x: (1 - w) / 2, y: (1 - h) / 2, w, h }, ks[0]);
    const r = await newPage('voll'); await op('placeImage', { page: r, slot: 0, key: ks[1] });
    return 2;
  },
};

for (const [i, g] of groups.entries()) {
  // Chapter opener: two rose pages, a few lines set in steps.
  let l = await newPage(); await rose(l);
  let r = await newPage(); await rose(r);
  await box(r, { x: 0.12, y: 0.44, w: 0.6, h: 0.03, value: `${String(i + 1).padStart(2, '0')}   ${g.name.toLowerCase()}`, role: 'title' }, { style: 'title' });
  await box(r, { x: 0.3, y: 0.48, w: 0.6, h: 0.03, value: g.sub, role: 'caption' }, { style: 'chapter' });
  const land = g.photos.filter((k) => aspect(k) >= 1.2), port = g.photos.filter((k) => aspect(k) < 1.2);
  const take = (arr) => arr.shift();
  const plan = ['wide', 'bleedRight', 'stagger', 'pause', 'gutterBw'];
  for (const name of plan) {
    const need = { wide: [land], bleedRight: [port, land], stagger: [land, land], pause: [port, port.length ? port : land], gutterBw: [land] }[name];
    if (need.some((a) => !a.length) || (name === 'stagger' && land.length < 2) || (name === 'pause' && port.length + land.length < 2)) continue;
    const ks = need.map(take).filter(Boolean);
    if (ks.length < need.length) continue;
    await recipes[name](ks);
  }
}
// Closing right page on rose, even page count.
let last = await newPage(); await rose(last);
await box(last, { x: 0.12, y: 0.86, w: 0.7, h: 0.03, value: 'gesetzt mit billerbook', role: 'caption' }, { style: 'chapter' });
const total = (await api(`/api/project/${PID}`)).editions.find((e) => e.id === ED).pages.length;
if (total % 2) { last = await newPage(); await rose(last); }

// Cover: black and white photo all round, title in rose.
const coverKey = groups[0].photos[0] || src.pages.find((p) => p.slots?.[0]?.key).slots[0].key;
await op('setCover', { layout: 'cover-wrap-title', slot: 0, key: [...pool.keys()].find((k) => aspect(k) > 1.3) || coverKey });
await op('setTone', { target: { cover: true }, slot: 0, tone: 'bw' });
await op('setCover', { texts: [{ value: 'unter\nglas' }, { value: 'unter glas' }] });
await op('setTextProps', { target: { cover: true }, index: 0, patch: { family: 'dm-serif-display', size: 66, color: ROSE, align: 'left', leading: 0.88 } });
await op('setTextProps', { target: { cover: true }, index: 1, patch: { family: 'jost', size: 9, caps: true, tracking: 300, color: ROSE } });
console.log(JSON.stringify({ edition: ED, pages: (await api(`/api/project/${PID}`)).editions.find((e) => e.id === ED).pages.length, chapters: groups.map((g) => [g.name, g.photos.length]) }));
