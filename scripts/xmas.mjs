const B = 'http://127.0.0.1:4580';
const api = async (p, body) => { const r = await fetch(B + p, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); const j = await r.json(); if (!r.ok) throw new Error(`${p}: ${j.error}`); return j; };
const G = 'https://www.tillheidrich.de/gallery/';
const pr = await api('/api/projects', { name: 'Tostedt Winter', editions: [{ name: 'Year review', provider: 'standard', format: 'std-photo-210x210' }] });
const ed = pr.editions[0].id;
for (const [slug, n] of [['silvester-in-tostedt-2025-2026', 5], ['tostedt-im-schnee-drohnenaufnahmen-aus-der-nordheide-januar-2026', 8], ['sternenhimmel-ueber-tostedt-winter-nacht-im-schnee-10-januar-2026', 6], ['polarlichter-ueber-tostedt-januar-2026', 8]]) {
  try { const r = await api(`/api/project/${pr.id}/import-html`, { source: G + slug + '/', edition: ed, maxPhotos: n }); console.log(slug, r.pages, r.photos, r.failed); } catch (e) { console.log('FAIL', slug, e.message); }
}
console.log(JSON.stringify(await api(`/api/project/${pr.id}/op`, { op: 'applyTemplate', args: { edition: ed, template: 'weihnachten', relayout: false } })).slice(0, 200));
console.log(JSON.stringify({ project: pr.id, edition: ed }));
