'use strict';
// Shared test helpers: run the CLI in a temporary folder that has a copy of the data files.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { main, ROOT } = require('../src/cli');

function makeSandbox() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hbg-'));
  fs.copyFileSync(path.join(ROOT, 'materials.json'), path.join(dir, 'materials.json'));
  fs.mkdirSync(path.join(dir, 'presets'));
  for (const f of fs.readdirSync(path.join(ROOT, 'presets'))) {
    if (f.startsWith('HB-')) fs.copyFileSync(path.join(ROOT, 'presets', f), path.join(dir, 'presets', f));
  }
  fs.cpSync(path.join(ROOT, 'samples'), path.join(dir, 'samples'), { recursive: true });
  return dir;
}

// Run the CLI. Arguments that start with "@" name a file under the project folder.
function run(argv, dir) {
  let stdout = '';
  let stderr = '';
  const args = argv.map((a) => (a.startsWith('@') ? path.join(ROOT, a.slice(1)) : a));
  const code = main(args, {
    root: dir, cwd: dir, stdout: (s) => { stdout += s; }, stderr: (s) => { stderr += s; },
  });
  return { code, stdout, stderr };
}

const lf = (s) => s.replace(/\r\n/g, '\n');

module.exports = { ROOT, makeSandbox, run, lf };
