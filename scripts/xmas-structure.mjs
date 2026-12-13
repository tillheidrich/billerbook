const B = 'http://127.0.0.1:4580/api/project/' + process.argv[2];
const p = await (await fetch(B)).json();
const ed = p.editions[0];
const rid = () => Math.random().toString(36).slice(2, 10);
const page = (layout, slots = [], texts = []) => ({ id: rid(), layout, slots, texts });
const files = p.sources.files;
const dirs = [...new Set(files.map((f) => f.split('/').slice(0, -1).join('/')))];
const chapters = [['Silvester', '31. Dezember 2025'], ['Schnee', 'Januar 2026'], ['Sternenhimmel', '10. Januar 2026'], ['Polarlichter', '21. Januar 2026']];
const pages = [page('text-kanon', [], [{ value: 'Unser Winter' }, { value: 'Silvester über Tostedt, Schnee in der Nordheide, ein Sternenhimmel über den Feldern und Polarlichter im Januar. Für euch, frohe Weihnachten.' }])];
dirs.forEach((d, i) => {
  pages.push(page('kapitel', [], [{ value: chapters[i][0] }, { value: chapters[i][1] }]));
  for (const f of files.filter((x) => x.startsWith(d + '/'))) pages.push(page('tafel', [{ key: `f:${f}` }]));
});
ed.pages = pages;
const r = await fetch(B, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ baseVersion: p.version, project: p }) });
console.log(r.status, dirs.length, pages.length);
