// CMYK separation: photos must be separated straight into the print profile.
// Regression for 21.12.2026: converting with libvips' generic CMYK and only tagging the target
// profile afterwards mapped RGB 0..32 onto one CMYK value (blocked shadows).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { exportOptions } from '../lib/pdf.mjs';
import { defaultPrintProfile } from '../lib/icc.mjs';

const icc = defaultPrintProfile();
if (!icc) { console.log('separation: no print profile on this computer, skipped'); process.exit(0); }

// Same pipeline as renderImage for CMYK output.
const sep = async (buf) => sharp(buf, { raw: { width: 256, height: 2, channels: 3 } }).withIccProfile('srgb').withIccProfile(icc).raw().toBuffer();
const g = Buffer.alloc(256 * 2 * 3);
for (let x = 0; x < 256; x++) for (let y = 0; y < 2; y++) { const i = (y * 256 + x) * 3; g[i] = g[i + 1] = g[i + 2] = x; }
const out = await sep(g);
const px = (x) => [...out.slice(x * 4, x * 4 + 4)];
const tac = (p) => p.reduce((a, v) => a + v, 0) / 2.55;

// Shadows stay separated: no two of these grey levels may share one CMYK value.
const levels = [0, 8, 16, 24, 32].map((x) => px(x).join(','));
assert.equal(new Set(levels).size, levels.length, `shadows blocked: ${levels.join(' | ')}`);
// Ink limit of the profile is respected (FOGRA39 330 %, PSO Coated v3 300 %), with a little rounding room.
for (let x = 0; x < 256; x += 4) assert.ok(tac(px(x)) <= 335, `ink limit exceeded at RGB ${x}: ${tac(px(x)).toFixed(0)} %`);
// Paper white stays paper white.
assert.deepEqual(px(255), [0, 0, 0, 0]);

// Print boost: off by default, edition setting wins, capped at 1.15, never in RGB/preview.
const ed = { colorMode: 'cmyk', pages: [] };
const env = process.env.PRINT_BOOST; delete process.env.PRINT_BOOST;
assert.equal(exportOptions(ed).boost, 0);
assert.equal(exportOptions({ ...ed, printBoost: 1.03 }).boost, 1.03);
assert.equal(exportOptions({ ...ed, printBoost: 3 }).boost, 1.15);
assert.equal(exportOptions({ ...ed, printBoost: 1.03 }, { preview: true }).boost, 0);
assert.equal(exportOptions({ colorMode: 'rgb', printBoost: 1.03 }).boost, 0);
if (env !== undefined) process.env.PRINT_BOOST = env;

fs.rmSync(path.join(os.tmpdir(), 'bb-sep'), { recursive: true, force: true });
console.log(`separation ok (${path.basename(icc)}: black ${px(0).map((v) => Math.round(v / 2.55)).join('/')} = ${tac(px(0)).toFixed(0)} %)`);
