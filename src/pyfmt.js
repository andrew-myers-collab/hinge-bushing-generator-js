'use strict';
// Number formatting helpers that match Python output (format specs, repr, round).
// JavaScript toFixed rounds exact ties up. Python rounds them to even. These helpers use Python rules.

// Round half to even, like Python round() on one float.
function roundHalfEven(x) {
  const f = Math.floor(x);
  const d = x - f;
  if (d < 0.5) return f;
  if (d > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
}

// Same as Python format(x, '.<digits>f').
function fixed(x, digits) {
  if (!Number.isFinite(x)) return Number.isNaN(x) ? 'nan' : (x < 0 ? '-inf' : 'inf');
  const neg = x < 0 || Object.is(x, -0);
  const s = Math.abs(x).toFixed(Math.min(digits + 30, 100));
  const [whole, frac] = s.split('.');
  const rest = frac.slice(digits);
  const lead = rest[0];
  const tail = /[1-9]/.test(rest.slice(1));
  let n = BigInt(whole + frac.slice(0, digits));
  const lastOdd = n % 2n === 1n;
  if (lead > '5' || (lead === '5' && (tail || lastOdd))) n += 1n;
  let t = n.toString().padStart(digits + 1, '0');
  if (digits > 0) t = t.slice(0, t.length - digits) + '.' + t.slice(t.length - digits);
  return (neg ? '-' : '') + t;
}

// Same as Python format(x, '+.<digits>f').
function signed(x, digits) {
  const t = fixed(x, digits);
  return t.startsWith('-') ? t : '+' + t;
}

// Same as Python format(x, 'g') (6 significant digits).
function general(x) {
  if (x === 0) return '0';
  const e = Number(x.toExponential(5).split('e')[1]);
  const strip = (t) => (t.includes('.') ? t.replace(/\.?0+$/, '') : t);
  if (e < -4 || e >= 6) {
    const [m, ex] = x.toExponential(5).split('e');
    const sign = ex[0] === '-' ? '-' : '+';
    return strip(m) + 'e' + sign + ex.replace(/^[+-]/, '').padStart(2, '0');
  }
  return strip(x.toFixed(5 - e));
}

// Same as Python repr() of a float.
function floatRepr(x) {
  if (Number.isNaN(x)) return 'nan';
  if (!Number.isFinite(x)) return x < 0 ? '-inf' : 'inf';
  if (Object.is(x, -0)) return '-0.0';
  const a = Math.abs(x);
  if (a !== 0 && (a >= 1e16 || a < 1e-4)) {
    const [m, ex] = x.toExponential().split('e');
    return m + 'e' + ex[0] + ex.slice(1).padStart(2, '0');
  }
  const s = String(x);
  return s.includes('.') ? s : s + '.0';
}

// Python repr of a number: an integer from the source keeps no ".0".
function numberRepr(x, isFloat) {
  return isFloat ? floatRepr(x) : String(x);
}

// Python float(text) for decimal text. Returns NaN when the text is not a number.
function parseFloatText(text) {
  const t = text.trim().replace(/(\d)_(?=\d)/g, '$1');
  if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return Number(t);
  if (/^[+-]?(inf|infinity)$/i.test(t)) return t.startsWith('-') ? -Infinity : Infinity;
  return NaN;
}

const BACKSLASH = String.fromCharCode(92);

// Python repr of a str.
function strRepr(s) {
  const q = s.includes("'") && !s.includes('"') ? '"' : "'";
  let out = '';
  for (const ch of s) {
    if (ch === BACKSLASH) out += BACKSLASH + BACKSLASH;
    else if (ch === q) out += BACKSLASH + q;
    else if (ch === '\n') out += BACKSLASH + 'n';
    else if (ch === '\r') out += BACKSLASH + 'r';
    else if (ch === '\t') out += BACKSLASH + 't';
    else if (ch < ' ' || ch === '\x7f') out += BACKSLASH + 'x' + ch.charCodeAt(0).toString(16).padStart(2, '0');
    else out += ch;
  }
  return q + out + q;
}

module.exports = { roundHalfEven, fixed, signed, general, floatRepr, numberRepr, parseFloatText, strRepr };
