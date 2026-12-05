'use strict';
// Core of the hinge bushing generator: validation, compensation, coupon sets, fit evaluation.
// Demonstration only. Not load rated.
const fmt = require('./pyfmt');
const { parseCsv } = require('./csv');

const BANNER = 'Hinge bushing generator. Demonstration only. Not load rated.';
const PRESET_FILE = 'bushing_presets.json';

// Numeric keys: range and the range text used in messages.
const RANGES = {
  pin_diameter: { min: 2, max: 25, text: '2..25' },
  knuckle_bore: { min: 4, max: 40, text: '4..40' },
  length: { min: 4, max: 60, text: '4..60' },
  flange_thickness: { min: 0.8, max: 4, text: '0.8..4' },
  tilt_deg: { min: 0, max: 8, text: '0..8' },
  fn: { min: 24, max: 128, text: '24..128' },
  line_width: { min: 0.3, max: 0.8, text: '0.3..0.8' },
};
const KEYS = ['pin_diameter', 'knuckle_bore', 'length', 'flange_diameter', 'flange_thickness',
  'tilt_deg', 'pin_fit', 'knuckle_fit', 'material', 'fn', 'line_width'];
const PIN_FITS = { slip: 0.10, running: 0.25, loose: 0.40 };
const KNUCKLE_FITS = { press: 0.10, snug: 0.00 };
const PIN_FIT_RANGE = { min: -0.2, max: 1, text: '-0.2..1.0' };
const KNUCKLE_FIT_RANGE = { min: -0.5, max: 1, text: '-0.5..1.0' };

const DEFAULT_HOLE_STEPS = '-0.20:0.50:0.05';
const DEFAULT_PEG_STEPS = '-0.10:0.20:0.05';
const COUPON_FN = 48;
const RESULT_RANK = { no_fit: 0, tight: 1, slip: 2, loose: 3 };

class UsageError extends Error {}

const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const isNumber = (v) => typeof v === 'number';
const finding = (code, severity, message) => ({ code, severity, message });
const hasError = (findings) => findings.some((f) => f.severity === 'error');
const findingText = (f) => `${f.code} ${f.severity}: ${f.message}`;

// ---------- JSON documents ----------
// A document keeps the parsed value and a record of which numbers were written as floats
// (6.0 or 1e2). The messages and the JSON report need this, because Python prints 6.0 and 6 differently.

function parseDoc(text) {
  const floats = new WeakMap();
  const data = JSON.parse(text, function (key, value, context) {
    if (typeof value === 'number' && /[.eE]/.test(context.source)) {
      if (!floats.has(this)) floats.set(this, new Set());
      floats.get(this).add(key);
    }
    return value;
  });
  return {
    data,
    isFloat: (key) => data !== null && typeof data === 'object' && floats.get(data)?.has(key) === true,
  };
}

// Build a document from a plain object. Whole numbers count as integers.
function docFromObject(data) {
  return { data, isFloat: (key) => isNumber(data[key]) && !Number.isInteger(data[key]) };
}

// Python str() of a JSON value, for messages.
function valueText(v, isFloat) {
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return fmt.numberRepr(v, isFloat);
  if (v === true) return 'True';
  if (v === false) return 'False';
  if (v === null) return 'None';
  return JSON.stringify(v);
}

// ---------- materials ----------

function parseMaterials(text) {
  const data = JSON.parse(text);
  return Object.fromEntries(Object.entries(data).filter(([k]) => !k.startsWith('_')));
}

// ---------- validation ----------

function checkNumber(out, key, v, range, doc) {
  if (!isNumber(v)) out.push(finding('HBG003', 'error', `${key} is not a number`));
  else if (!(range.min <= v && v <= range.max)) {
    out.push(finding('HBG004', 'error',
      `${key} ${valueText(v, doc.isFloat(key))} is out of range ${range.text}`));
  }
}

function checkFit(out, key, doc, names, range) {
  const v = doc.data[key];
  if (typeof v === 'string') {
    if (!has(names, v)) out.push(finding('HBG005', 'error', `unknown ${key} name '${v}'`));
  } else checkNumber(out, key, v, range, doc);
}

function checkFlange(out, doc) {
  const { data } = doc;
  const v = data.flange_diameter;
  if (!isNumber(v)) {
    out.push(finding('HBG003', 'error', 'flange_diameter is not a number'));
  } else if (isNumber(data.knuckle_bore) && v !== 0) {
    const kb = data.knuckle_bore;
    if (!(kb + 2 <= v && v <= kb + 20)) {
      out.push(finding('HBG004', 'error', `flange_diameter ${valueText(v, doc.isFloat('flange_diameter'))} ` +
        `must be 0 or ${fmt.general(kb + 2)}..${fmt.general(kb + 20)}`));
    }
  } else if (v < 0) {
    out.push(finding('HBG004', 'error', 'flange_diameter must not be negative'));
  }
}

// Return the findings for one bushing document. Order follows the check table of the original.
function checkBushing(doc, materials) {
  const { data } = doc;
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    return [finding('HBG003', 'error', 'file must hold a JSON object')];
  }
  const out = [];
  for (const k of Object.keys(data)) {
    if (!KEYS.includes(k)) out.push(finding('HBG001', 'error', `unknown key '${k}'`));
  }
  for (const k of KEYS) {
    if (!has(data, k)) out.push(finding('HBG002', 'error', `missing key '${k}'`));
  }
  for (const k of KEYS.filter((key) => has(data, key))) {
    const v = data[k];
    if (has(RANGES, k)) {
      checkNumber(out, k, v, RANGES[k], doc);
      if (k === 'fn' && isNumber(v) && !Number.isInteger(v)) {
        out.push(finding('HBG004', 'error', 'fn must be a whole number'));
      }
    } else if (k === 'pin_fit') checkFit(out, k, doc, PIN_FITS, PIN_FIT_RANGE);
    else if (k === 'knuckle_fit') checkFit(out, k, doc, KNUCKLE_FITS, KNUCKLE_FIT_RANGE);
    else if (k === 'material') {
      if (typeof v !== 'string' || !has(materials, v)) {
        out.push(finding('HBG005', 'error', `unknown material '${valueText(v, doc.isFloat(k))}'`));
      }
    } else if (k === 'flange_diameter') checkFlange(out, doc);
  }
  if (hasError(out)) return out;

  const d = dims(doc, materials[data.material]);
  const lw = data.line_width;
  if (d.d_t >= d.D_t - 2 * lw) {
    out.push(finding('HBG011', 'error', 'no wall left between bore and outer diameter'));
  } else if (d.w_min < 2 * lw) {
    out.push(finding('HBG010', 'error',
      `min wall ${fmt.fixed(d.w_min, 3)} is under two lines (${fmt.fixed(2 * lw, 3)})`));
  }
  const fd = data.flange_diameter;
  if (fd > 0 && fd < d.D_t + 4 * lw) {
    out.push(finding('HBG012', 'warning', 'flange lip is under two lines wide'));
  }
  if (data.length / data.pin_diameter > 6) {
    out.push(finding('HBG013', 'warning', 'long thin bushing; the print may warp'));
  }
  if (data.tilt_deg > 0 && fd === 0) {
    out.push(finding('HBG014', 'warning', 'tilt without a flange; mark the tilt direction by hand'));
  }
  return out;
}

// ---------- compensation and tilt ----------

const radians = (deg) => deg * (Math.PI / 180);
const shrinkFactors = (mat) => [1 + mat.shrink_xy_pct / 100, 1 + mat.shrink_z_pct / 100];
const polyFactor = (fn) => 1 / Math.cos(radians(180 / fn));
const fitValue = (v, names) => (typeof v === 'string' ? names[v] : v);

// Model hole diameter: offset first, then shrink, then polygon factor.
function holeModel(target, mat, fn) {
  const [kxy] = shrinkFactors(mat);
  return (target + mat.hole_offset) * kxy * polyFactor(fn);
}

// Model outer diameter: offset first, then shrink. No polygon factor.
function outerModel(target, mat) {
  const [kxy] = shrinkFactors(mat);
  return (target - mat.outer_offset) * kxy;
}

// All dimensions of one bushing. `ints` names the values that are integers in the original.
function dims(doc, mat) {
  const { data } = doc;
  const [kxy, kz] = shrinkFactors(mat);
  const isIntSum = (a, b) => !doc.isFloat(a) && typeof data[b] !== 'string' && !doc.isFloat(b);
  const d_t = data.pin_diameter + fitValue(data.pin_fit, PIN_FITS);
  const D_t = data.knuckle_bore + fitValue(data.knuckle_fit, KNUCKLE_FITS);
  const e = data.length / 2 * Math.tan(radians(data.tilt_deg));
  const w_min = D_t / 2 - e - (d_t / 2) / Math.cos(radians(data.tilt_deg));
  const ints = new Set();
  if (isIntSum('pin_diameter', 'pin_fit')) ints.add('d_t');
  if (isIntSum('knuckle_bore', 'knuckle_fit')) ints.add('D_t');
  return {
    d_t, D_t,
    d_m: holeModel(d_t, mat, data.fn),
    D_m: outerModel(D_t, mat),
    F_m: data.flange_diameter * kxy,
    L_m: data.length * kz,
    T_m: data.flange_thickness * kz,
    e, w_min, ints,
  };
}

function computeLine(name, data, d) {
  return `${name}  bore ${fmt.fixed(d.d_t, 3)} -> ${fmt.fixed(d.d_m, 3)}` +
    `  OD ${fmt.fixed(d.D_t, 3)} -> ${fmt.fixed(d.D_m, 3)}` +
    `  L ${fmt.fixed(data.length, 3)} -> ${fmt.fixed(d.L_m, 3)}` +
    `  tilt ${fmt.fixed(data.tilt_deg, 1)}` +
    `  min wall ${fmt.fixed(d.w_min, 3)}`;
}

const DIM_KEYS = ['d_t', 'D_t', 'd_m', 'D_m', 'F_m', 'L_m', 'T_m', 'e', 'w_min'];

// JSON text of the compute report: rounded to 4 places, 2-space indent, key order of the original.
function computeJson(name, d) {
  const ascii = (s) => JSON.stringify(s).replace(/[^\x00-\x7f]/g,
    (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  const lines = [`  "name": ${ascii(name)}`];
  for (const k of DIM_KEYS) {
    const r = Number(fmt.fixed(d[k], 4));
    lines.push(`  "${k}": ${d.ints.has(k) ? String(r) : fmt.floatRepr(r)}`);
  }
  return '{\n' + lines.join(',\n') + '\n}';
}

// ---------- coupon and fit ----------

// Parse 'start:stop:step' (inclusive) into floats, exact to 0.001.
function parseSteps(text) {
  const parts = text.split(':');
  const nums = parts.map((x) => fmt.parseFloatText(x) * 1000);
  if (parts.length !== 3 || nums.some((n) => !Number.isFinite(n))) {
    throw new UsageError(`bad step range '${text}', use start:stop:step`);
  }
  const [a, b, s] = nums.map(fmt.roundHalfEven);
  if (s <= 0 || b < a) throw new UsageError(`bad step range '${text}'`);
  const count = Math.floor((b - a) / s) + 1;
  return Array.from({ length: count }, (_, i) => (a + i * s) / 1000);
}

function couponParams(mat, pin, knuckle, holeSteps, pegSteps) {
  const holes = holeSteps.map((s) => holeModel(pin + s, mat, COUPON_FN));
  const pegs = pegSteps.map((s) => outerModel(knuckle + s, mat));
  const vec = (xs) => '[' + xs.map((x) => fmt.fixed(x, 4)).join(', ') + ']';
  const params = {
    fileFormatVersion: '1',
    parameterSets: {
      coupon: {
        hole_d: vec(holes), peg_d: vec(pegs), hole_depth: '6', peg_h: '6', gap: '3', engrave: '0.4',
      },
    },
  };
  return { params, holes, pegs };
}

// Python repr of a CSV row dictionary, for the "bad row" message.
function rowRepr(header, cells) {
  const val = (v) => (v === undefined ? 'None' : fmt.strRepr(v));
  const parts = header.map((h, i) => `${fmt.strRepr(h)}: ${val(cells[i])}`);
  if (cells.length > header.length) {
    parts.push(`None: [${cells.slice(header.length).map(fmt.strRepr).join(', ')}]`);
  }
  return '{' + parts.join(', ') + '}';
}

// Read the coupon results text. Returns rows of [kind, step in micrometers, result].
function readResults(text) {
  const table = parseCsv(text);
  const header = table[0];
  const want = ['kind', 'step_mm', 'result'];
  if (!header || header.length !== 3 || header.some((h, i) => h.trim() !== want[i])) {
    throw new UsageError('results file needs the header kind,step_mm,result');
  }
  const rows = [];
  for (const cells of table.slice(1)) {
    if (cells.length === 0) continue;
    const bad = () => new UsageError(`bad row: ${rowRepr(header, cells)}`);
    if (cells.length < 3) throw bad();
    const kind = cells[0].trim();
    const result = cells[2].trim();
    if (!['hole', 'peg'].includes(kind) || !has(RESULT_RANK, result)) throw bad();
    const step = fmt.parseFloatText(cells[1]) * 1000;
    if (!Number.isFinite(step)) {
      throw new UsageError(`bad step in row: ${rowRepr(header, cells)}`);
    }
    rows.push([kind, fmt.roundHalfEven(step), result]);
  }
  return rows;
}

// Return { findings, clearance, interference } from graded coupon rows.
function evaluateFit(rows) {
  const valid = {
    hole: new Set(parseSteps(DEFAULT_HOLE_STEPS).map((s) => fmt.roundHalfEven(s * 1000))),
    peg: new Set(parseSteps(DEFAULT_PEG_STEPS).map((s) => fmt.roundHalfEven(s * 1000))),
  };
  const findings = [];
  const graded = { hole: new Map(), peg: new Map() };
  for (const [kind, step, res] of rows) {
    const label = fmt.fixed(step / 1000, 2);
    if (!valid[kind].has(step)) {
      findings.push(finding('FIT003', 'error', `${kind} step ${label} is not in the coupon step list`));
    } else if (graded[kind].has(step)) {
      findings.push(finding('FIT003', 'error', `duplicate ${kind} step ${label}`));
    } else graded[kind].set(step, res);
  }
  for (const kind of ['hole', 'peg']) {
    const ranks = [...graded[kind].entries()].sort((a, b) => a[0] - b[0])
      .map(([s, r]) => [s, kind === 'hole' ? RESULT_RANK[r] : 3 - RESULT_RANK[r]]);
    for (let i = 0; i + 1 < ranks.length; i++) {
      if (ranks[i + 1][1] < ranks[i][1]) {
        findings.push(finding('FIT001', 'warning', `${kind} results are not monotonic between ` +
          `${fmt.fixed(ranks[i][0] / 1000, 2)} and ${fmt.fixed(ranks[i + 1][0] / 1000, 2)}`));
        break;
      }
    }
  }
  const stepsWith = (kind, grade) => [...graded[kind]].filter(([, r]) => r === grade).map(([s]) => s);
  const slips = stepsWith('hole', 'slip');
  const tights = stepsWith('peg', 'tight');
  if (slips.length === 0) findings.push(finding('FIT002', 'error', 'no hole step graded slip'));
  if (tights.length === 0) findings.push(finding('FIT002', 'error', 'no peg step graded tight'));
  return {
    findings,
    clearance: slips.length ? Math.min(...slips) / 1000 : null,
    interference: tights.length ? Math.max(...tights) / 1000 : null,
  };
}

// ---------- presets ----------

// Number text with trailing zeros removed (4 places).
function trimmed(x) {
  return fmt.fixed(x, 4).replace(/0+$/, '').replace(/\.$/, '');
}

function presetSet(doc, mat) {
  const { data } = doc;
  const d = dims(doc, mat);
  return {
    bore_d: trimmed(d.d_m), outer_d: trimmed(d.D_m), length: trimmed(d.L_m),
    flange_d: trimmed(d.F_m), flange_t: trimmed(d.T_m), tilt_deg: trimmed(data.tilt_deg),
    fn: String(Math.trunc(data.fn)),
  };
}

module.exports = {
  BANNER, PRESET_FILE, KEYS, RANGES, PIN_FITS, KNUCKLE_FITS, DEFAULT_HOLE_STEPS, DEFAULT_PEG_STEPS,
  UsageError, isNumber, hasError, findingText, parseDoc, docFromObject, parseMaterials, checkBushing,
  dims, computeLine, computeJson, parseSteps, couponParams, readResults, evaluateFit, presetSet,
  holeModel, outerModel, polyFactor,
};
