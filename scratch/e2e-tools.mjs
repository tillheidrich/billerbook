// Lists the MCP tools of the installed app with their input schemas (keys only).
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
const app = '/Applications/Billerbook.app/Contents';
const t = new StdioClientTransport({
  command: `${app}/MacOS/Billerbook`,
  args: [`${app}/Resources/app/mcp.mjs`],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', BILLERBOOK_DATA: '/tmp/bb-e2e/data', BILLERBOOK_PORT: '4599' },
});
const c = new Client({ name: 'e2e', version: '1' });
await c.connect(t);
const { tools } = await c.listTools();
for (const x of tools) console.log(x.name, '|', Object.keys(x.inputSchema?.properties || {}).join(','), '|', (x.description || '').slice(0, 110).replace(/\n/g, ' '));
await c.close();
