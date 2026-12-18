// Lightroom previews: the store of Lightroom Classic 16 (one JPEG per size) and the older .lrprev,
// portrait photos stored unturned, new thumbnails after an edit in Lightroom.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-lrprev-'));
process.env.BILLERBOOK_DATA = path.join(tmp, 'data');
const { lightroomPreview, lightroomPreviewVersion, lightroomCroppedSizes } = await import('../lib/catalog.mjs');
const { thumbnail } = await import('../lib/store.mjs');

const catalog = path.join(tmp, 'Test.lrcat');
fs.writeFileSync(catalog, '');
const dir = path.join(tmp, 'Test Previews.lrdata');
fs.mkdirSync(dir);
const db = new DatabaseSync(path.join(dir, 'previews.db'));
db.exec(`create table ImageCacheEntry (imageId, uuid, digest, orientation);
  create table Pyramid (uuid, digest, croppedWidth, croppedHeight);`);

// Left half red, right half blue, stored as landscape.
const jpeg = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: '#0000ff' } })
  .composite([{ input: { create: { width: w / 2, height: h, channels: 3, background: '#ff0000' } }, left: 0, top: 0 }]).jpeg().toBuffer();
async function add(id, uuid, orientation, { old = false, digest = 'd1' } = {}) {
  db.prepare('delete from ImageCacheEntry where imageId = ?').run(id);
  db.prepare('insert into ImageCacheEntry values (?,?,?,?)').run(id, uuid, digest, orientation);
  db.prepare('insert into Pyramid values (?,?,?,?)').run(uuid, digest, 6000, 4000);
  const folder = path.join(dir, uuid[0], uuid.slice(0, 4));
  fs.mkdirSync(folder, { recursive: true });
  if (old) {
    const part = async (w, h) => Buffer.concat([Buffer.from('AgHg'), await jpeg(w, h)]);
    fs.writeFileSync(path.join(folder, `${uuid}-${digest}.lrprev`), Buffer.concat([await part(300, 200), await part(1200, 800)]));
  } else for (const [w, h] of [[300, 200], [900, 600], [1800, 1200]]) fs.writeFileSync(path.join(folder, `${uuid}-${digest}_${w}`), await jpeg(w, h));
}
await add(1, 'AAAA1111-0000', 'AB');
await add(2, 'BBBB2222-0000', 'BC');
await add(3, 'CCCC3333-0000', 'DA');
await add(4, 'DDDD4444-0000', 'BC', { old: true });
await add(5, 'EEEE5555-0000', 'BA');

const width = async (id, size) => (await sharp((await lightroomPreview(catalog, id, size)).input).metadata()).width;
assert.equal(await width(1, 400), 900, 'smallest stored size that is large enough');
assert.equal(await width(1, 900), 900);
assert.equal(await width(1, 2400), 1800, 'largest size when none is large enough');
assert.equal(await width(4, 400), 1200, 'older .lrprev: largest image inside');
assert.equal(await lightroomPreview(catalog, 99, 400), null);

const sizes = lightroomCroppedSizes(catalog);
assert.deepEqual(sizes.get(1), { w: 6000, h: 4000 });
assert.deepEqual(sizes.get(2), { w: 4000, h: 6000 }, 'portrait: sides swapped');
assert.deepEqual(sizes.get(3), { w: 4000, h: 6000 });

const project = { id: 't', sources: { lightroom: { catalog } } };
const look = async (id) => {
  const f = await thumbnail(project, { lrId: id, name: 'x' }, 400);
  const { data, info } = await sharp(f).raw().toBuffer({ resolveWithObject: true });
  const at = (x, y) => { const i = (Math.floor(y * (info.height - 1)) * info.width + Math.floor(x * (info.width - 1))) * info.channels; return data[i] > 128 ? 'red' : 'blue'; };
  return { f, portrait: info.height > info.width, top: at(0.5, 0.1), bottom: at(0.5, 0.9), left: at(0.1, 0.5), right: at(0.9, 0.5) };
};
let r = await look(1); assert.ok(!r.portrait && r.left === 'red' && r.right === 'blue');
r = await look(2); assert.ok(r.portrait && r.top === 'red' && r.bottom === 'blue', 'BC: turned 90° clockwise');
r = await look(3); assert.ok(r.portrait && r.top === 'blue' && r.bottom === 'red', 'DA: turned 90° anticlockwise');
r = await look(4); assert.ok(r.portrait && r.top === 'red', '.lrprev is turned too');
r = await look(5); assert.ok(!r.portrait && r.left === 'blue' && r.right === 'red', 'BA: mirrored');

// Edited in Lightroom: new digest, new thumbnail.
const before = (await look(1)).f, v1 = lightroomPreviewVersion(catalog, 1);
await add(1, 'AAAA1111-0000', 'AB', { digest: 'd2' });
assert.notEqual(lightroomPreviewVersion(catalog, 1), v1);
assert.notEqual((await look(1)).f, before, 'edited photo gets a new thumbnail');

db.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('ok - Lightroom previews: Classic 16 and older stores, portrait photos, edits');
process.exit(0);
