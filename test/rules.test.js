'use strict';
// Rule tests: each rule ID fires and does not fire.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const hbg = require('../src/hbg');
const { ROOT } = require('../test-support/helpers');

const MATS = hbg.parseMaterials(fs.readFileSync(path.join(ROOT, 'materials.json'), 'utf8'));
const REF = JSON.parse(fs.readFileSync(path.join(ROOT, 'presets', 'HB-PLA-6.json'), 'utf8'));

const check = (changes) => hbg.checkBushing(hbg.docFromObject({ ...REF, ...changes }), MATS);
const codes = (findings) => findings.map((f) => f.code).sort();

test('reference preset has no findings', () => {
  assert.deepEqual(check({}), []);
});

test('HBG001 fires on an unknown key', () => {
  assert.deepEqual(codes(check({ color: 'red' })), ['HBG001']);
});

test('HBG002 fires on a missing key and not on a full file', () => {
  const data = { ...REF };
  delete data.fn;
  assert.deepEqual(codes(hbg.checkBushing(hbg.docFromObject(data), MATS)), ['HBG002']);
  assert.ok(!codes(check({})).includes('HBG002'));
});

test('HBG003 fires on a text value, a boolean, and a non-object file', () => {
  assert.deepEqual(codes(check({ length: 'long' })), ['HBG003']);
  assert.deepEqual(codes(check({ fn: true })), ['HBG003']);
  assert.deepEqual(codes(hbg.checkBushing(hbg.docFromObject([]), MATS)), ['HBG003']);
});

test('HBG004 fires on a value out of range and on a fractional fn', () => {
  const f = check({ pin_diameter: 1 });
  assert.deepEqual(f.map((x) => x.message), ['pin_diameter 1 is out of range 2..25']);
  assert.deepEqual(codes(check({ tilt_deg: 9 })), ['HBG004']);
  assert.deepEqual(check({ fn: 48.5 }).map((x) => x.message), ['fn must be a whole number']);
  assert.deepEqual(codes(check({ tilt_deg: 8 })).includes('HBG004'), false);
});

test('HBG004 range text of a fit keeps the original format', () => {
  assert.equal(check({ pin_fit: 2 })[0].message, 'pin_fit 2 is out of range -0.2..1.0');
  assert.equal(check({ knuckle_fit: -1 })[0].message, 'knuckle_fit -1 is out of range -0.5..1.0');
});

test('HBG004 checks the flange range and the negative flange', () => {
  assert.equal(check({ flange_diameter: 11 })[0].message, 'flange_diameter 11 must be 0 or 12..30');
  assert.deepEqual(check({ flange_diameter: 12 }).filter((f) => f.severity === 'error'), []);
  assert.deepEqual(check({ flange_diameter: 0, tilt_deg: 0 }), []);
  const bad = hbg.checkBushing(hbg.docFromObject({ ...REF, knuckle_bore: 'x', flange_diameter: -1 }), MATS);
  assert.ok(bad.some((f) => f.message === 'flange_diameter must not be negative'));
});

test('HBG005 fires on an unknown fit name and an unknown material', () => {
  assert.equal(check({ pin_fit: 'tight' })[0].message, "unknown pin_fit name 'tight'");
  assert.equal(check({ knuckle_fit: 'running' })[0].message, "unknown knuckle_fit name 'running'");
  assert.equal(check({ material: 'WOOD' })[0].message, "unknown material 'WOOD'");
  assert.deepEqual(check({ pin_fit: 0.2, knuckle_fit: 'snug' }), []);
});

test('HBG010 fires when the min wall is under two line widths', () => {
  const f = check({ length: 34, tilt_deg: 8 });
  assert.deepEqual(codes(f), ['HBG010']);
  assert.equal(f[0].message, 'min wall -0.495 is under two lines (0.900)');
});

test('HBG011 fires and replaces HBG010', () => {
  const f = check({ pin_diameter: 9 });
  assert.deepEqual(codes(f), ['HBG011']);
});

test('HBG012 is a warning for a narrow flange lip', () => {
  const f = check({ flange_diameter: 12, line_width: 0.6 });
  assert.deepEqual(codes(f), ['HBG012']);
  assert.equal(f[0].severity, 'warning');
});

test('HBG013 fires above a length to pin ratio of 6 and not at 6', () => {
  assert.deepEqual(codes(check({ length: 40, tilt_deg: 0 })), ['HBG013']);
  assert.deepEqual(check({ length: 36, tilt_deg: 0 }), []);
});

test('HBG014 fires for a tilt without a flange', () => {
  assert.deepEqual(codes(check({ flange_diameter: 0 })), ['HBG014']);
  assert.deepEqual(check({ flange_diameter: 0, tilt_deg: 0 }), []);
});

test('compensation order: offset, then shrink, then polygon factor', () => {
  const mat = MATS.PLA;
  const d = hbg.dims(hbg.docFromObject(REF), mat);
  assert.ok(Math.abs(d.d_t - 6.25) < 1e-12);
  const expected = (6.25 + 0.15) * 1.002 / Math.cos(Math.PI / 48);
  assert.ok(Math.abs(d.d_m - expected) < 1e-9);
  assert.ok(Math.abs(d.D_m - (10.1 - 0.05) * 1.002) < 1e-9);
  assert.ok(Math.abs(d.L_m - 20.02) < 1e-9);
});

test('parseSteps gives inclusive exact steps and rejects bad ranges', () => {
  assert.equal(hbg.parseSteps(hbg.DEFAULT_HOLE_STEPS).length, 15);
  assert.equal(hbg.parseSteps(hbg.DEFAULT_PEG_STEPS).length, 7);
  assert.deepEqual(hbg.parseSteps('0:0.1:0.05'), [0, 0.05, 0.1]);
  assert.throws(() => hbg.parseSteps('1:0:0.1'), hbg.UsageError);
  assert.throws(() => hbg.parseSteps('0:1:0'), hbg.UsageError);
  assert.throws(() => hbg.parseSteps('abc'), hbg.UsageError);
});

test('FIT001 fires on results that are not monotonic', () => {
  const rows = [['hole', 100, 'slip'], ['hole', 150, 'tight'], ['peg', 50, 'tight']];
  const { findings } = hbg.evaluateFit(rows);
  assert.ok(findings.some((f) => f.code === 'FIT001'));
  const ok = hbg.evaluateFit([['hole', 100, 'tight'], ['hole', 150, 'slip'], ['peg', 50, 'tight']]);
  assert.deepEqual(ok.findings, []);
});

test('FIT002 fires when no hole is slip or no peg is tight', () => {
  const { findings } = hbg.evaluateFit([['hole', 100, 'tight'], ['peg', 50, 'slip']]);
  assert.deepEqual(findings.map((f) => f.message), ['no hole step graded slip', 'no peg step graded tight']);
});

test('FIT003 fires on a step not in the list and on a duplicate', () => {
  const rows = [['hole', 120, 'slip'], ['peg', 50, 'tight'], ['peg', 50, 'tight']];
  const { findings } = hbg.evaluateFit(rows);
  assert.deepEqual(findings.filter((f) => f.code === 'FIT003').map((f) => f.message),
    ['hole step 0.12 is not in the coupon step list', 'duplicate peg step 0.05']);
});

test('fit picks the smallest slip hole and the largest tight peg', () => {
  const rows = [['hole', 100, 'slip'], ['hole', 150, 'slip'], ['peg', 0, 'tight'], ['peg', 100, 'tight']];
  const r = hbg.evaluateFit(rows);
  assert.equal(r.clearance, 0.1);
  assert.equal(r.interference, 0.1);
});

test('readResults rejects a wrong header and a bad row', () => {
  assert.throws(() => hbg.readResults('a,b,c\n'), /needs the header/);
  assert.throws(() => hbg.readResults(''), /needs the header/);
  assert.throws(() => hbg.readResults('kind,step_mm,result\nhole,0.1,maybe\n'), /bad row: \{'kind': 'hole'/);
  assert.throws(() => hbg.readResults('kind,step_mm,result\nhole,abc,slip\n'), /bad step in row/);
});
