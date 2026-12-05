'use strict';
// One test for each golden file. The golden files come from the output of the original program.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, makeSandbox, run, lf } = require('../test-support/helpers');

const goldenDir = path.join(ROOT, 'golden');
const files = fs.readdirSync(goldenDir).filter((f) => f.endsWith('.json')).sort();

test('golden folder has at least 3 cases', () => {
  assert.ok(files.length >= 3);
});

for (const file of files) {
  const golden = JSON.parse(fs.readFileSync(path.join(goldenDir, file), 'utf8'));
  test(`golden ${golden.name}: ${golden.description}`, () => {
    const dir = makeSandbox();
    const result = run(golden.args, dir);
    assert.equal(result.code, golden.exit);
    assert.equal(lf(result.stdout), lf(golden.stdout));
    assert.equal(lf(result.stderr), lf(golden.stderr));
    for (const [name, text] of Object.entries(golden.files)) {
      const written = fs.readFileSync(path.join(dir, name), 'utf8');
      assert.equal(lf(written), lf(text), `file ${name}`);
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });
}
