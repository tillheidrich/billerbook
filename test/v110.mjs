// 1.1: export settings of an edition can be changed in the app and over MCP, including the
// print boost (it was dropped before) and an ICC profile chosen as a file.
import assert from 'node:assert/strict';
import * as ops from '../public/lib/ops.js';

const pr = ops.newProject('T');
const ed = ops.addEdition(pr, { provider: 'wmd', format: 'sc-a4-hoch' });

ops.updateEdition(pr, ed.id, { printBoost: 1.05, icc: '/Library/ColorSync/Profiles/PSOcoated_v3.icc', sharpen: 'low', quality: 'compact' });
assert.equal(ed.printBoost, 1.05, 'print boost is kept');
assert.equal(ed.icc, '/Library/ColorSync/Profiles/PSOcoated_v3.icc', 'chosen ICC file is kept');
assert.equal(ed.sharpen, 'low');
assert.equal(ed.quality, 'compact');

ops.updateEdition(pr, ed.id, { printBoost: 1.5 });
assert.equal(ed.printBoost, 1.15, 'print boost is capped');
ops.updateEdition(pr, ed.id, { printBoost: null });
assert.equal(ed.printBoost, undefined, 'print boost can be switched off');
ops.updateEdition(pr, ed.id, { printBoost: '0.8' });
assert.equal(ed.printBoost, undefined, 'values at or below 1 mean off');

console.log('ok 1.1 export settings: print boost, ICC file');
