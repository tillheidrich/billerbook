// Numbers in README and website must match the code (review 13 Dec 2026, F5).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const tools = (read('mcp.mjs').match(/^server\.tool\(/gm) || []).length;
for (const f of ['README.md', 'site/build.py', 'docs/mcp.md']) {
  const s = read(f);
  for (const m of s.matchAll(/(\d+) (?:MCP )?(?:tools|Werkzeugen|Werkzeuge)\b/g)) assert.equal(Number(m[1]), tools, `${f}: "${m[0]}" but mcp.mjs registers ${tools}`);
}
const { LAYOUT_ORDER } = await import('../public/lib/layouts.js');
for (const f of ['README.md', 'site/build.py']) {
  for (const m of read(f).matchAll(/(\d+) (?:page and spread )?(?:layouts|Layouts)\b/g)) if (Number(m[1]) > 20) assert.equal(Number(m[1]), LAYOUT_ORDER.length, `${f}: "${m[0]}" but there are ${LAYOUT_ORDER.length} layouts`);
}
const { STRINGS } = await import('../public/lib/i18n.js');
const de = Object.keys(STRINGS.de), en = Object.keys(STRINGS.en);
const missingEn = de.filter((k) => !(k in STRINGS.en)), missingDe = en.filter((k) => !(k in STRINGS.de));
assert.deepEqual(missingEn, [], `English texts missing: ${missingEn.join(', ')}`);
assert.deepEqual(missingDe, [], `German texts missing: ${missingDe.join(', ')}`);
console.log(`ok docs: ${tools} MCP tools named consistently, German and English texts complete`);
