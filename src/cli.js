'use strict';
// Command line of the hinge bushing generator: check, compute, coupon, fit, presets, demo.
const fs = require('node:fs');
const path = require('node:path');
const fmt = require('./pyfmt');
const hbg = require('./hbg');

const ROOT = path.resolve(__dirname, '..');
const { UsageError } = hbg;

// Option tables. kind: 'string' | 'float' | 'choice'.
const COMMANDS = {
  check: { positionals: ['file'], options: {} },
  compute: {
    positionals: ['file'],
    options: { format: { kind: 'choice', choices: ['text', 'json'], default: 'text' } },
  },
  coupon: {
    positionals: [],
    options: {
      material: { kind: 'string', required: true },
      pin: { kind: 'float', required: true },
      knuckle: { kind: 'float', required: true },
      'hole-steps': { kind: 'string', default: hbg.DEFAULT_HOLE_STEPS },
      'peg-steps': { kind: 'string', default: hbg.DEFAULT_PEG_STEPS },
      out: { kind: 'string', default: 'coupon.json' },
    },
  },
  fit: { positionals: ['results'], options: { material: { kind: 'string' } } },
  presets: { positionals: [], options: {} },
  demo: { positionals: [], options: {} },
};

const USAGE = `usage: hbg {${Object.keys(COMMANDS).join(',')}} ...\n${hbg.BANNER}`;

class ArgError extends Error {}

// Parse the arguments of one command. Throws ArgError (exit code 2) on bad input.
function parseArgs(argv) {
  const name = argv[0];
  if (name === undefined) throw new ArgError('the following arguments are required: cmd');
  if (!Object.prototype.hasOwnProperty.call(COMMANDS, name)) {
    throw new ArgError(`argument cmd: invalid choice: '${name}' (choose from ${Object.keys(COMMANDS).join(', ')})`);
  }
  const spec = COMMANDS[name];
  const args = { cmd: name };
  const positionals = [];
  const looksNegative = (t) => /^-\.?\d/.test(t); // same rule as Python 3.14 argparse
  const isOption = (t) => t.startsWith('-') && t.length > 1 && !looksNegative(t);
  let rest = argv.slice(1);
  let only = false;
  while (rest.length) {
    let tok = rest[0];
    rest = rest.slice(1);
    if (!only && tok === '--') { only = true; continue; }
    if (only || !isOption(tok)) { positionals.push(tok); continue; }
    if (!tok.startsWith('--')) throw new ArgError(`unrecognized arguments: ${tok}`);
    let inline;
    const eq = tok.indexOf('=');
    if (eq > 0) { inline = tok.slice(eq + 1); tok = tok.slice(0, eq); }
    const matches = Object.keys(spec.options).filter((o) => `--${o}` === tok);
    const found = matches.length ? matches
      : Object.keys(spec.options).filter((o) => `--${o}`.startsWith(tok));
    if (found.length !== 1) throw new ArgError(`unrecognized arguments: ${tok}`);
    const key = found[0];
    const opt = spec.options[key];
    let value = inline;
    if (value === undefined) {
      if (rest.length === 0 || isOption(rest[0])) throw new ArgError(`argument --${key}: expected one argument`);
      value = rest[0];
      rest = rest.slice(1);
    }
    if (opt.kind === 'float') {
      const num = fmt.parseFloatText(value);
      if (Number.isNaN(num)) throw new ArgError(`argument --${key}: invalid float value: ${fmt.strRepr(value)}`);
      value = num;
    } else if (opt.kind === 'choice' && !opt.choices.includes(value)) {
      throw new ArgError(`argument --${key}: invalid choice: ${fmt.strRepr(value)}`);
    }
    args[key] = value;
  }
  if (positionals.length < spec.positionals.length) {
    throw new ArgError(`the following arguments are required: ${spec.positionals.slice(positionals.length).join(', ')}`);
  }
  if (positionals.length > spec.positionals.length) {
    throw new ArgError(`unrecognized arguments: ${positionals.slice(spec.positionals.length).join(' ')}`);
  }
  spec.positionals.forEach((p, i) => { args[p] = positionals[i]; });
  for (const [key, opt] of Object.entries(spec.options)) {
    if (args[key] !== undefined) continue;
    if (opt.required) throw new ArgError(`the following arguments are required: --${key}`);
    if (opt.default !== undefined) args[key] = opt.default;
  }
  return args;
}

// ---------- file helpers ----------

function readText(ctx, file) {
  try {
    return fs.readFileSync(path.resolve(ctx.cwd, file), 'utf8');
  } catch (err) {
    throw new UsageError(`cannot read ${file}: ${err.message}`);
  }
}

function loadDoc(ctx, file) {
  const text = readText(ctx, file);
  try {
    return hbg.parseDoc(text);
  } catch (err) {
    throw new UsageError(`cannot read ${file}: ${err.message}`);
  }
}

function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n', 'utf8');
}

function loadMaterials(root) {
  const file = path.join(root, 'materials.json');
  try {
    return hbg.parseMaterials(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new UsageError(`cannot read materials.json: ${err.message}`);
  }
}

// Stem of a file name, like the original: the name without its last suffix.
function stem(file) {
  const name = path.basename(file);
  const i = name.lastIndexOf('.');
  return i > 0 && i < name.length - 1 ? name.slice(0, i) : name;
}

// ---------- commands ----------

function cmdCheckCompute(args, ctx, mats) {
  const doc = loadDoc(ctx, args.file);
  const fs_ = hbg.checkBushing(doc, mats);
  const bad = hbg.hasError(fs_);
  if (args.cmd === 'check') {
    if (fs_.length) fs_.forEach((f) => ctx.out(hbg.findingText(f)));
    else ctx.out('OK');
    return bad ? 1 : 0;
  }
  fs_.forEach((f) => ctx.err(hbg.findingText(f)));
  if (bad) return 1;
  const d = hbg.dims(doc, mats[doc.data.material]);
  const name = stem(args.file);
  ctx.out(args.format === 'json' ? hbg.computeJson(name, d) : hbg.computeLine(name, doc.data, d));
  return 0;
}

function cmdCoupon(args, ctx, mats) {
  if (!Object.prototype.hasOwnProperty.call(mats, args.material)) {
    throw new UsageError(`unknown material '${args.material}'`);
  }
  for (const [label, v, range] of [['pin', args.pin, hbg.RANGES.pin_diameter],
    ['knuckle', args.knuckle, hbg.RANGES.knuckle_bore]]) {
    if (!(range.min <= v && v <= range.max)) {
      throw new UsageError(`--${label} ${fmt.floatRepr(v)} is out of range ${range.text}`);
    }
  }
  const hs = hbg.parseSteps(args['hole-steps']);
  const ps = hbg.parseSteps(args['peg-steps']);
  const { params, holes, pegs } = hbg.couponParams(mats[args.material], args.pin, args.knuckle, hs, ps);
  writeJson(path.resolve(ctx.cwd, args.out), params);
  ctx.out('idx  kind  step_mm  target_mm  model_mm');
  const row = (i, kind, s, target, model) => `${String(i).padStart(3)}  ${kind}  ${fmt.signed(s, 2)}    ` +
    `${fmt.fixed(target, 3).padStart(8)}   ${fmt.fixed(model, 3).padStart(8)}`;
  hs.forEach((s, i) => ctx.out(row(i, 'hole', s, args.pin + s, holes[i])));
  ps.forEach((s, i) => ctx.out(row(i, 'peg ', s, args.knuckle + s, pegs[i])));
  ctx.out(`Wrote ${args.out}`);
  return 0;
}

function cmdFit(args, ctx, mats) {
  if (args.material !== undefined && !Object.prototype.hasOwnProperty.call(mats, args.material)) {
    throw new UsageError(`unknown material '${args.material}'`);
  }
  const { findings, clearance, interference } = hbg.evaluateFit(hbg.readResults(readText(ctx, args.results)));
  findings.forEach((f) => ctx.out(hbg.findingText(f)));
  if (hbg.hasError(findings)) return 1;
  const tag = args.material ? ` for ${args.material}` : '';
  ctx.out(`Coupon results${tag}: pin clearance ${fmt.fixed(clearance, 2)} mm (pin_fit ${fmt.fixed(clearance, 2)}), ` +
    `knuckle interference ${fmt.fixed(interference, 2)} mm (knuckle_fit ${fmt.fixed(interference, 2)})`);
  return 0;
}

function cmdPresets(ctx, mats) {
  const dir = path.join(ctx.root, 'presets');
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && f !== hbg.PRESET_FILE).sort();
  } catch (err) {
    files = [];
  }
  const presets = files.map((f) => [f.slice(0, -5), loadDoc({ cwd: dir }, f)]);
  let bad = false;
  for (const [name, doc] of presets) {
    const fs_ = hbg.checkBushing(doc, mats);
    fs_.forEach((f) => ctx.out(`${name}: ${hbg.findingText(f)}`));
    bad = bad || hbg.hasError(fs_);
  }
  if (bad || presets.length === 0) {
    ctx.err('Presets are not valid; file not written.');
    return 1;
  }
  const sets = Object.fromEntries(presets.map(([n, doc]) => [n, hbg.presetSet(doc, mats[doc.data.material])]));
  writeJson(path.join(dir, hbg.PRESET_FILE), { fileFormatVersion: '1', parameterSets: sets });
  ctx.out(hbg.BANNER);
  ctx.out(`Wrote presets/${hbg.PRESET_FILE} (${presets.length} synthetic presets, all valid)`);
  return 0;
}

// Run the main commands of the original on the sample data and print the summary lines.
function cmdDemo(ctx, mats) {
  const steps = [
    () => cmdPresets(ctx, mats),
    () => cmdCheckCompute({ cmd: 'compute', format: 'text', file: path.join(ctx.root, 'presets', 'HB-PLA-6.json') }, ctx, mats),
    () => cmdFit({ results: path.join(ctx.root, 'samples', 'coupon_results_ok.csv') }, ctx, mats),
  ];
  for (const step of steps) {
    const rc = step();
    if (rc !== 0) return rc;
  }
  return 0;
}

// Run the program. Returns the exit code. Options: root, cwd, stdout, stderr (functions that take a string).
function main(argv, options = {}) {
  const ctx = {
    root: options.root || ROOT,
    cwd: options.cwd || process.cwd(),
    out: (s) => (options.stdout || ((t) => process.stdout.write(t)))(s + '\n'),
    err: (s) => (options.stderr || ((t) => process.stderr.write(t)))(s + '\n'),
  };
  if (argv[0] === '-h' || argv[0] === '--help') {
    ctx.out(USAGE);
    return 0;
  }
  let args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    if (!(err instanceof ArgError)) throw err;
    ctx.err(USAGE);
    ctx.err(`hbg: error: ${err.message}`);
    return 2;
  }
  try {
    const mats = loadMaterials(ctx.root);
    if (args.cmd === 'check' || args.cmd === 'compute') return cmdCheckCompute(args, ctx, mats);
    if (args.cmd === 'coupon') return cmdCoupon(args, ctx, mats);
    if (args.cmd === 'fit') return cmdFit(args, ctx, mats);
    if (args.cmd === 'presets') return cmdPresets(ctx, mats);
    return cmdDemo(ctx, mats);
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    ctx.err(`error: ${err.message}`);
    return 2;
  }
}

module.exports = { main, parseArgs, ROOT };
