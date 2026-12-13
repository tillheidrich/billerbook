// Builds "Botanical Stories" from the botanical galleries on tillheidrich.de with Billerbook's own API.
const B = process.env.BB || 'http://127.0.0.1:4620';
const api = async (p, body) => { const r = await fetch(B + p, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); const j = await r.json(); if (!r.ok) throw new Error(`${p}: ${j.error}`); return j; };
const G = 'https://www.tillheidrich.de/gallery/';
const galleries = [
  ['botanischer-garten-der-uni-greifswald', 7], ['botanischer-garten-der-uni-greifswald-on-film', 4],
  ['hortus-botanicus-amsterdam-august-2020', 7], ['hortus-botanicus-amsterdam-on-film-2020', 4],
  ['botanischer-garten-universitaet-leiden', 6], ['botanischer-garten-universitaet-leiden-on-film', 4],
  ['gran-canaria-jardin-de-la-marquesa-2021', 6], ['gran-canaria-jardin-de-la-marquesa-on-film', 4],
  ['botanisk-have-kopenhagen', 7], ['botanisk-have-kopenhagen-on-film', 4],
  ['botanischer-garten-auf-teneriffa-puerto-de-la-cruz', 6],
  ['hannover-berggarten-17-juni-2023', 6],
  ['tropenhaus-im-vogelpark-walsrode', 5],
  ['tropenhaus-der-universitaet-hamburg-planten-un-blomen', 6],
  ['botanischer-garten-der-universitaet-greifswald-oktober-2023', 6], ['botanischer-garten-der-universitaet-greifswald-oktober-2023-on-film', 4],
  ['botanischer-garten-der-universitaet-utrecht-oktober-2023', 6], ['botanischer-garten-der-universitaet-utrecht-oktober-2023-on-film', 4],
  ['botanischer-garten-botanisk-have-in-aarhus', 7], ['botanischer-garten-botanisk-have-in-aarhus-on-film', 4],
  ['gaertnerei-bernstorff-den-gamle-by-aarhus', 5],
  ['randers-regnskov-tropical-zoo', 5], ['through-the-lens-of-leica-m6-canon-r5-cinematic-beauty-at-copenhagen-botanical-gardens', 4],
];
const pr = await api('/api/projects', { name: 'Botanical Stories', editions: [{ name: 'Bildband', provider: 'wmd', format: 'hc-a4-quer' }] });
const ed = pr.editions[0].id;
for (const [slug, n] of galleries) {
  try { const r = await api(`/api/project/${pr.id}/import-html`, { source: G + slug + '/', edition: ed, maxPhotos: n }); console.log(slug, r.pages, r.photos, r.failed || ''); }
  catch (e) { console.log('FAIL', slug, e.message); }
}
await api(`/api/project/${pr.id}/op`, { op: 'applyTemplate', args: { edition: ed, template: 'botanik', relayout: false } });
console.log(JSON.stringify({ project: pr.id, edition: ed }));
