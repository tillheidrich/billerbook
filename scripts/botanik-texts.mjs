// Clean English chapter titles for "Botanical Stories" and drop the stray "Reel" heading.
const B = 'http://127.0.0.1:4580/api/project/s34tegs7';
const p = await (await fetch(B)).json();
const ed = p.editions[0];
const T = {
  'Botanischer Garten der Uni Greifswald': ['Greifswald Botanic Garden', 'Greifswald'],
  'Botanischer-Garten der Uni-Greifswald – On-Film': ['Greifswald Botanic Garden', 'on film'],
  'Hortus Botanicus Amsterdam – August 2020': ['Hortus Botanicus', 'Amsterdam, August 2020'],
  'Hortus Botanicus Amsterdam – On-Film – 2020': ['Hortus Botanicus', 'Amsterdam, on film'],
  'Botanischer-Garten – Universität-Leiden': ['Hortus botanicus Leiden', 'Leiden'],
  'Botanischer-Garten – Universität-Leiden – On Film': ['Hortus botanicus Leiden', 'on film'],
  'Gran-Canaria – Jardín de la Marquesa – 2021': ['Jardín de la Marquesa', 'Gran Canaria, 2021'],
  'Gran-Canaria – Jardín de la Marquesa – On-Film': ['Jardín de la Marquesa', 'Gran Canaria, on film'],
  'Botanisk Have Kopenhagen': ['Botanisk Have', 'Copenhagen'],
  'Botanisk Have – Kopenhagen – On-Film': ['Botanisk Have', 'Copenhagen, on film'],
  'Botanischer-Garten auf Teneriffa – Puerto de la Cruz': ['Jardín Botánico', 'Puerto de la Cruz, Tenerife'],
  'Hannover – Berggarten – 17-Juni-2023': ['Berggarten', 'Hanover, June 2023'],
  'Tropenhaus im Vogelpark Walsrode': ['Tropical House', 'Weltvogelpark Walsrode'],
  'Tropenhaus der Universität Hamburg – Planten un Blomen': ['Tropical Greenhouses', 'Planten un Blomen, Hamburg'],
  'Botanischer Garten der Universität Greifswald – Oktober 2023': ['Greifswald Botanic Garden', 'October 2023'],
  'Botanischer Garten der Universität Greifswald – Oktober 2023 – On Film': ['Greifswald Botanic Garden', 'October 2023, on film'],
  'Botanischer Garten der Universität Utrecht – Oktober 2023': ['Utrecht University Botanic Gardens', 'October 2023'],
  'Botanischer Garten der Universität Utrecht – Oktober 2023 – On Film': ['Utrecht University Botanic Gardens', 'October 2023, on film'],
  'Botanischer Garten (Botanisk Have) in Aarhus': ['Botanisk Have', 'Aarhus'],
  'Botanischer Garten (Botanisk Have) in Aarhus – On Film': ['Botanisk Have', 'Aarhus, on film'],
  'Gärtnerei Bernstorff – Den Gamle By – Aarhus': ['Gärtnerei Bernstorff', 'Den Gamle By, Aarhus'],
  'Randers Regnskov Tropical Zoo': ['Randers Regnskov', 'Randers, Denmark'],
};
const BERN = 'The nursery was founded in the 1880s as a market garden. Today the museum’s gardeners grow the plants that once stood on windowsills and now fill the houses of Den Gamle By, along with vegetables and summer flowers.\n\nThe parade greenhouse dates from around 1850 and first stood at Bernstorff Palace. Buildings like it were made to show the plant collections of their time. It also holds the museum’s historic potted plants, many of them tended for more than a hundred years, through several generations of owners.\n\nSource: Den Gamle By, Aarhus';
const missing = [];
ed.pages = ed.pages.filter((pg) => !(pg.layout === 'kapitel' && /^Reel/.test(pg.texts?.[0]?.value || '')));
for (const pg of ed.pages) {
  if (pg.layout === 'kapitel') {
    const t = T[pg.texts[0].value];
    if (!t) { missing.push(pg.texts[0].value); continue; }
    pg.texts = [{ value: t[0] }, { value: t[1] }];
  }
  if (pg.layout === 'text-kanon' && /Gärtnerei wurde/.test(pg.texts?.[1]?.value || '')) pg.texts = [{ value: 'The plant collection of Den Gamle By' }, { value: BERN }];
}
const r = await fetch(B, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ baseVersion: p.version, project: p }) });
console.log(r.status, await r.text(), 'missing', missing);
