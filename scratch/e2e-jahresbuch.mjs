// End-to-end run of the yearly-book workflow against Till's real catalog (read-only),
// in a throwaway data folder. Usage: node scratch/e2e-jahresbuch.mjs <step> [json-args]
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import fs from 'node:fs';
const app = '/Applications/Billerbook.app/Contents';
const t = new StdioClientTransport({
  command: `${app}/MacOS/Billerbook`,
  args: [`${app}/Resources/app/mcp.mjs`],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', BILLERBOOK_DATA: process.env.BBDATA || '/tmp/bb-e2e/data', BILLERBOOK_PORT: process.env.BBPORT || '4599' },
  stderr: 'pipe',
});
const c = new Client({ name: 'e2e', version: '1' });
await c.connect(t);
const calls = JSON.parse(process.argv[2] || '[]');
for (const [name, args, max] of calls) {
  const t0 = Date.now();
  let out;
  try {
    const r = await c.callTool({ name, arguments: args || {} }, undefined, { timeout: 900000 });
    out = (r.content || []).map((p, i) => {
      if (p.type === 'text') return p.text;
      if (p.type === 'image') { const f = `/tmp/bb-e2e/${name}-${Date.now()}-${i}.${p.mimeType.split('/')[1]}`; fs.writeFileSync(f, Buffer.from(p.data, 'base64')); return `[image → ${f}]`; }
      return `[${p.type}]`;
    }).join('\n');
    if (r.isError) out = 'ERROR: ' + out;
  } catch (e) { out = 'THROW: ' + e.message; }
  console.log(`\n=== ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)\n${out.slice(0, max || 1800)}`);
}
await c.close();
