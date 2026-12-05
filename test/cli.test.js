'use strict';
// Input tests, number format tests, and the demo test.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const fmt = require('../src/pyfmt');
const { parseCsv } = require('../src/csv');
const { makeSandbox, run } = require('../test-support/helpers');

const PRESET_FILE_NAME = 'bushing_presets.json';
const sandbox = makeSandbox();
test.after(() => fs.rmSync(sandbox, { recursive: true, force: true }));

test('missing input file gives exit 2', () => {
  const r = run(['check', 'no_such_file.json'], sandbox);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /^error: cannot read no_such_file\.json/);
});

test('empty input file gives exit 2', () => {
  fs.writeFileSync(path.join(sandbox, 'empty.json'), '');
  assert.equal(run(['check', 'empty.json'], sandbox).code, 2);
  fs.writeFileSync(path.join(sandbox, 'empty.csv'), '');
  const r = run(['fit', 'empty.csv'], sandbox);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /needs the header/);
});

test('bad value in a bushing file gives exit 1 with a finding', () => {
  fs.writeFileSync(path.join(sandbox, 'bad.json'), '{"pin_diameter": "six"}');
  const r = run(['check', 'bad.json'], sandbox);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /HBG003 error: pin_diameter is not a number/);
});

test('a bad row in the results file gives exit 2', () => {
  fs.writeFileSync(path.join(sandbox, 'row.csv'), 'kind,step_mm,result\nhole,0.1,maybe\n');
  const r = run(['fit', 'row.csv'], sandbox);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /bad row/);
});

test('wrong option and missing command give exit 2', () => {
  assert.equal(run(['check', 'x.json', '--bogus'], sandbox).code, 2);
  assert.equal(run(['compute', '--format', 'xml', 'x.json'], sandbox).code, 2);
  assert.equal(run([], sandbox).code, 2);
  assert.equal(run(['frobnicate'], sandbox).code, 2);
  assert.equal(run(['coupon', '--material', 'PLA'], sandbox).code, 2);
});

test('unknown material and out of range pin give exit 2', () => {
  const base = ['coupon', '--knuckle', '10', '--out', 'x.json'];
  assert.equal(run([...base, '--material', 'WOOD', '--pin', '6'], sandbox).code, 2);
  const r = run([...base, '--material', 'PLA', '--pin', '30'], sandbox);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /--pin 30\.0 is out of range 2\.\.25/);
  assert.equal(run(['fit', 'samples/coupon_results_ok.csv', '--material', 'WOOD'], sandbox).code, 2);
});

test('bad step range gives exit 2', () => {
  const r = run(['coupon', '--material', 'PLA', '--pin', '6', '--knuckle', '10', '--hole-steps', '1:0:0.1'], sandbox);
  assert.equal(r.code, 2);
});

test('option forms: equals sign and negative number value', () => {
  const r = run(['coupon', '--material=PLA', '--pin=6', '--knuckle=10', '--peg-steps', '-0.1:0.1:0.05', '--out', 'o.json'], sandbox);
  assert.equal(r.code, 0);
  assert.ok(fs.existsSync(path.join(sandbox, 'o.json')));
});

test('help exits 0', () => {
  assert.equal(run(['--help'], sandbox).code, 0);
});

test('demo exits 0 and prints the four summary lines', () => {
  const r = run(['demo'], sandbox);
  assert.equal(r.code, 0);
  assert.deepEqual(r.stdout.trimEnd().split('\n'), [
    'Hinge bushing generator. Demonstration only. Not load rated.',
    'Wrote presets/bushing_presets.json (5 synthetic presets, all valid)',
    'HB-PLA-6  bore 6.250 -> 6.427  OD 10.100 -> 10.070  L 20.000 -> 20.020  tilt 2.0  min wall 1.574',
    'Coupon results: pin clearance 0.15 mm (pin_fit 0.15), knuckle interference 0.10 mm (knuckle_fit 0.10)',
  ]);
});

test('presets with an invalid preset writes no file and gives exit 1', () => {
  const dir = makeSandbox();
  fs.rmSync(path.join(dir, 'presets', PRESET_FILE_NAME), { force: true });
  fs.writeFileSync(path.join(dir, 'presets', 'HB-BAD.json'), '{"length": 99}');
  const r = run(['presets'], dir);
  assert.equal(r.code, 1);
  assert.ok(!fs.existsSync(path.join(dir, 'presets', PRESET_FILE_NAME)));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('fixed rounds exact ties to even like Python', () => {
  assert.equal(fmt.fixed(0.125, 2), '0.12');
  assert.equal(fmt.fixed(0.375, 2), '0.38');
  assert.equal(fmt.fixed(2.5, 0), '2');
  assert.equal(fmt.fixed(-0.001, 2), '-0.00');
  assert.equal(fmt.signed(0.05, 2), '+0.05');
});

test('floatRepr, general format, and round half even', () => {
  assert.equal(fmt.floatRepr(6), '6.0');
  assert.equal(fmt.floatRepr(0.25), '0.25');
  assert.equal(fmt.floatRepr(1e16), '1e+16');
  assert.equal(fmt.floatRepr(1.5e-7), '1.5e-07');
  assert.equal(fmt.general(12), '12');
  assert.equal(fmt.general(11.5), '11.5');
  assert.equal(fmt.roundHalfEven(0.5), 0);
  assert.equal(fmt.roundHalfEven(1.5), 2);
  assert.equal(fmt.roundHalfEven(-0.5), 0);
});

test('parseFloatText follows Python float rules', () => {
  assert.equal(fmt.parseFloatText(' 6.5 '), 6.5);
  assert.equal(fmt.parseFloatText('1_0'), 10);
  assert.ok(Number.isNaN(fmt.parseFloatText('abc')));
  assert.ok(Number.isNaN(fmt.parseFloatText('')));
});

test('csv reader handles quotes, CRLF, and blank lines', () => {
  assert.deepEqual(parseCsv('a,"b,c"\r\n\r\nd,e'), [['a', 'b,c'], [], ['d', 'e']]);
  assert.deepEqual(parseCsv('x,"y""z"\n'), [['x', 'y"z']]);
  assert.deepEqual(parseCsv(''), []);
});
