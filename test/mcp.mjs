import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
// MCP end to end over stdio. Without an argument it makes its own photo folder, so it runs in npm test.
fs.rmSync('/tmp/fbs-mcp', { recursive: true, force: true });
fs.mkdirSync('/tmp/fbs-mcp/out', { recursive: true });
let dir = process.argv[2];
if (!dir) {
  dir = '/tmp/fbs-mcp/photos';
  fs.mkdirSync(dir, { recursive: true });
  for (let i = 0; i < 16; i++) {
    const [w, h] = i % 3 === 2 ? [1600, 2400] : [2400, 1600];
    await sharp({ create: { width: w, height: h, channels: 3, background: ['#b45', '#48a', '#6a5', '#c93'][i % 4] } })
      .jpeg({ quality: 80 }).withExif({ IFD0: {}, IFD2: { DateTimeOriginal: `2026:0${1 + (i % 6)}:1${i % 9} 12:00:00` } }).toFile(path.join(dir, `IMG_${String(i).padStart(3, '0')}.jpg`));
  }
}
const env = { ...process.env, BILLERBOOK_PORT: String(4600 + Math.floor(Math.random() * 300)), BILLERBOOK_DATA: '/tmp/fbs-mcp/data', BILLERBOOK_CACHE: '/tmp/fbs-mcp/cache' };
const c = new Client({ name: 't', version: '1' });
await c.connect(new StdioClientTransport({ command: 'node', args: ['--disable-warning=ExperimentalWarning', 'mcp.mjs'], env }));
const tools = await c.listTools(); console.log('tools', tools.tools.length, tools.tools.map((t) => t.name).join(' '));
const call = async (name, args) => { const r = await c.callTool({ name, arguments: args }); if (r.isError) throw new Error(r.content[0].text); return r.content[0]; };
const p = JSON.parse((await call('create_project', { name: 'MCP Test', image_folder: dir })).text); console.log('project', p.id, p.editions.map((e) => e.name));
console.log((await call('auto_layout', { project: 'MCP Test', edition: 'Hardcover', per_page: 4 })).text);
const imgs = JSON.parse((await call('list_images', { project: 'MCP Test', edition: 'Softcover', filter: 'unplaced', limit: 3 })).text); console.log('unplaced softcover', imgs.total);
await call('add_edition', { project: 'MCP Test', name: 'Mini', format: 'sc-a5-hoch', copy_from: 'Hardcover' });
await call('set_page_layout', { project: 'MCP Test', edition: 'Mini', page: 1, layout: 'dps-voll' });
const v = await call('view_spread', { project: 'MCP Test', edition: 'Mini', spread: 1 }); fs.writeFileSync('/tmp/fbs-mcp/view.jpg', Buffer.from(v.data, 'base64')); console.log('view', v.type, v.mimeType);
console.log((await call('preflight', { project: 'MCP Test', edition: 'Mini' })).text.slice(0, 300));
const ex = JSON.parse((await call('export_pdf', { project: 'MCP Test', edition: 'Mini', preview: true, out_dir: '/tmp/fbs-mcp/out' })).text); console.log('export', ex.state, ex.files.map((f) => f.file));
// 0.10 print setup through MCP only
const fm = JSON.parse((await call('list_formats', { provider: 'kdp' })).text); console.log('kdp papers', fm[0].bindings.softcover.papers.map((x) => x.id).join(','));
await call('add_edition', { project: 'MCP Test', name: 'KDP', provider: 'kdp', format: 'kdp-sc-85x11', paper: 'cream', copy_from: 'Hardcover' });
const specs = JSON.parse((await call('get_print_specs', { project: 'MCP Test', edition: 'KDP' })).text); console.log('kdp spine', specs.spine, 'cover', specs.cover.pdf_mm);
const saal = JSON.parse((await call('set_print_setup', { project: 'MCP Test', edition: 'Mini', provider: 'saal', format: 'saal-30x30' })).text); console.log('saal', saal.interior.layout, saal.interior.pdfPages, saal.interior.pdfPage_mm);
const tpl = JSON.parse((await call('import_cover_template', { project: 'MCP Test', edition: 'Mini', width_mm: 700, height_mm: 340 })).text); console.log('template spine', tpl.spine);
console.log((await call('page_tools', { project: 'MCP Test', edition: 'Hardcover', action: 'duplicate', page: 1 })).text);
console.log((await call('page_tools', { project: 'MCP Test', edition: 'Hardcover', action: 'save_layout', page: 1, name: 'Mein Layout' })).text.slice(0, 80));
console.log((await call('set_page_style', { project: 'MCP Test', edition: 'Hardcover', page: 2, gap: 8, hide_number: true })).text);
console.log((await call('lightroom_usage', {})).text.slice(0, 200));
const prof = JSON.parse((await call('save_print_profile', { project: 'MCP Test', from_edition: 'KDP', name: 'Copy shop' })).text); console.log('profile', prof.id);
// 0.11 design and output tools through MCP only
const cat = JSON.parse((await call('design_catalog', { project: 'MCP Test', edition: 'Hardcover' })).text); console.log('catalog', cat.families.length, 'fonts', cat.graphics.length, 'graphics', cat.tones.length, 'tones');
await call('set_text_style', { project: 'MCP Test', edition: 'Hardcover', preset: 'classic' });
await call('set_text_style', { project: 'MCP Test', edition: 'Hardcover', style: 'caption', italic: true, size: 9 });
await call('set_page_layout', { project: 'MCP Test', edition: 'Hardcover', page: 0, layout: 'tafel-legende' });
await call('format_text', { project: 'MCP Test', edition: 'Hardcover', page: 0, index: 0, value: 'Tostedt im Schnee' });
await call('set_tone', { project: 'MCP Test', edition: 'Hardcover', page: 0, slot: 0, tone: 'bw' });
await call('set_background_graphic', { project: 'MCP Test', edition: 'Hardcover', page: 0, graphic: 'paper-warm' });
console.log('barcode', (await call('set_barcode', { project: 'MCP Test', edition: 'KDP', mode: 'placeholder' })).text);
const pv = await call('view_spread', { project: 'MCP Test', edition: 'Hardcover', page: 0, soft_proof: true, gamut: true }); fs.writeFileSync('/tmp/fbs-mcp/proof.jpg', Buffer.from(pv.data, 'base64')); console.log('proof view', pv.mimeType);
const used = JSON.parse((await call('list_used_files', { project: 'MCP Test', edition: 'Hardcover' })).text); console.log('used files', used.length, used[0].tone);
const ex2 = JSON.parse((await call('export_pdf', { project: 'MCP Test', edition: 'Hardcover', parts: ['proof', 'screen', 'filelist', 'epub'], out_dir: '/tmp/fbs-mcp/out2' })).text); console.log('export 0.11', ex2.state, ex2.files.map((f) => f.part).join(','));
if (ex2.state !== 'done') throw new Error(ex2.error);
// 0.16 tools through MCP only
const ks = JSON.parse((await call('list_images', { project: 'MCP Test', edition: 'Hardcover', limit: 3 })).text).images.map((x) => x.key);
console.log('fit', (await call('place_images', { project: 'MCP Test', edition: 'Hardcover', page: 4, keys: ks.slice(0, 2), mode: 'fit_layout' })).text.slice(0, 60));
console.log('free', (await call('place_images', { project: 'MCP Test', edition: 'Hardcover', page: 5, keys: [ks[2]], mode: 'free', at_x: 0.3, at_y: 0.4 })).text);
await call('adjust_image', { project: 'MCP Test', edition: 'Hardcover', page: 5, slot: 0, flip_h: true });
console.log('mirror', (await call('edit_frames', { project: 'MCP Test', edition: 'Hardcover', page: 5, action: 'mirror_layout' })).text);
console.log('align', (await call('edit_frames', { project: 'MCP Test', edition: 'Hardcover', page: 5, action: 'align', indices: [0], mode: 'hcenter' })).text);
await call('update_edition', { project: 'MCP Test', edition: 'Hardcover', settings: { pageNumbers: 'outer', pageNumberFrom: 3, layoutGrid: { cols: 3, rows: 2 } } });
await call('manage_project', { project: 'MCP Test', action: 'delete_edition', edition: 'Mini' });
await call('manage_project', { project: 'MCP Test', action: 'rename', name: 'MCP Test' });
const tb = JSON.parse((await call('text_boxes', { project: 'MCP Test', edition: 'Hardcover', page: 4, action: 'add', value: 'Titel', angle: 15, size: 30, color: '#ffffff' })).text);
await call('text_boxes', { project: 'MCP Test', edition: 'Hardcover', page: 4, action: 'update', index: tb.index, x: 0.2, angle: -90, value: 'Neu' });
const tl = JSON.parse((await call('text_boxes', { project: 'MCP Test', edition: 'Hardcover', page: 4, action: 'list' })).text); console.log('boxes', tl.length, tl[0].angle, tl[0].value);
if (tl[0].angle !== -90 || tl[0].value !== 'Neu' || tl[0].color !== '#ffffff') throw new Error('text_boxes update');
await call('text_boxes', { project: 'MCP Test', edition: 'Hardcover', cover: true, action: 'add', value: 'Cover' });
await call('text_boxes', { project: 'MCP Test', edition: 'Hardcover', page: 4, action: 'remove', index: tb.index });
const sh = JSON.parse((await call('shapes', { project: 'MCP Test', edition: 'Hardcover', page: 4, action: 'add', type: 'rect', fill: '#e0a458', x: 0, y: 0.8, w: 1, h: 0.2 })).text);
await call('shapes', { project: 'MCP Test', edition: 'Hardcover', page: 4, action: 'update', index: sh.index, angle: 5, front: true });
const ms = JSON.parse((await call('master_pages', { project: 'MCP Test', edition: 'Hardcover', action: 'add', name: 'Kolumne' })).text);
await call('text_boxes', { project: 'MCP Test', edition: 'Hardcover', master: ms.id, action: 'add', value: '{page}', x: 0.85, y: 0.94, w: 0.1, h: 0.04 });
await call('master_pages', { project: 'MCP Test', edition: 'Hardcover', action: 'assign', id: ms.id, scope: 'default' });
const ml = JSON.parse((await call('master_pages', { project: 'MCP Test', edition: 'Hardcover', action: 'list' })).text); console.log('masters', ml.masters[0].boxes, ml.masters[0].pages.length);
if (ml.default !== ms.id || ml.masters[0].boxes !== 1) throw new Error('master_pages');
await call('edit_frames', { project: 'MCP Test', edition: 'Hardcover', page: 5, action: 'update', index: 0, angle: 12 });
// UI smoke: static + api
for (const u of ['/', '/app.js', '/api/system', `/api/project/${p.id}/pool`, '/api/fonts.css', '/fonts/eb-garamond/eb-garamond-latin-400-normal.woff', `/api/design-catalog?p=${p.id}`]) { const r = await fetch(`http://127.0.0.1:${env.BILLERBOOK_PORT}${u}`); console.log(u, r.status); }
console.log('ok mcp over stdio: tools, projects, layout, export, UI smoke');
await c.close(); process.exit(0);
