// Writes dist/latest-mac.yml in the format electron-updater reads, so installed Electron versions
// (1.0.x) find the native app and update to it. The native app itself checks GitHub Releases.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const [version, out = 'dist'] = process.argv.slice(2);
const names = ['x64.zip', 'arm64.zip', 'x64.dmg', 'arm64.dmg'].map((s) => `Billerbook-${version}-${s}`).filter((n) => fs.existsSync(path.join(out, n)));
const files = names.map((n) => {
  const buf = fs.readFileSync(path.join(out, n));
  return { url: n, sha512: crypto.createHash('sha512').update(buf).digest('base64'), size: buf.length };
});
const main = files.find((f) => f.url.endsWith('.zip'));
if (!main) { console.error('no zip in', out); process.exit(1); }
const yml = [
  `version: ${version}`,
  'files:',
  ...files.flatMap((f) => [`  - url: ${f.url}`, `    sha512: ${f.sha512}`, `    size: ${f.size}`]),
  `path: ${main.url}`,
  `sha512: ${main.sha512}`,
  `releaseDate: '${new Date().toISOString()}'`,
  '',
].join('\n');
fs.writeFileSync(path.join(out, 'latest-mac.yml'), yml);
console.log(yml);
