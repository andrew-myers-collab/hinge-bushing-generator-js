'use strict';
// Small CSV reader. Handles quotes, doubled quotes, and CR, LF, or CRLF line ends.
// Returns an array of rows. A blank line gives an empty row.

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let started = false; // true when the current line has any character
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') { quoted = true; started = true; }
    else if (c === ',') { row.push(field); field = ''; started = true; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      if (started) row.push(field);
      rows.push(row);
      row = []; field = ''; started = false;
    } else { field += c; started = true; }
  }
  if (started) { row.push(field); rows.push(row); }
  return rows;
}

module.exports = { parseCsv };
