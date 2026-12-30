/**
 * Three-way merge of a CSV or TSV file, row by row and cell by cell. Rows are lines of the file (a quoted cell may run over
 * several). Rows whose first column names them are told apart by it. Changes to different rows, or to different cells of one row, all stay; where both changed the same cell the side
 * saved later wins and the other value is reported. Rows nobody touched keep exactly the bytes they had.
 */
import { merge3 } from './diff.js';

const DELIMS = [',', ';', '\t', '|'];

/** The rows of the file as raw text, each with its line end. */
export function csvRows(text) {
  const out = [];
  let start = 0;
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') quoted = !quoted;
    else if (text[i] === '\n' && !quoted) {
      out.push(text.slice(start, i + 1));
      start = i + 1;
    }
  }
  if (start < text.length) out.push(text.slice(start));
  return out;
}

const split = (row) => {
  const eol = /\r?\n$/.exec(row)?.[0] ?? '';
  return { body: row.slice(0, row.length - eol.length), eol };
};

/** The cells of a row as they are written, quotes and all. */
function cells(body, delim) {
  const out = [];
  let start = 0;
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '"') quoted = !quoted;
    else if (body[i] === delim && !quoted) {
      out.push(body.slice(start, i));
      start = i + 1;
    }
  }
  out.push(body.slice(start));
  return out;
}
const bare = (cell) => (/^\s*"[\s\S]*"\s*$/.test(cell) ? cell.trim().slice(1, -1).replace(/""/g, '"') : cell);

function delimOf(header) {
  let best = ',';
  let most = 0;
  for (const d of DELIMS) {
    const n = cells(header, d).length;
    if (n > most) [best, most] = [d, n];
  }
  return best;
}

/** @returns {{ text: string, clashes: Array<{ what: string, key: string, kept: string, other: string }> }} */
export function mergeCsv({ base, newer, older }) {
  const [b, w, o] = [csvRows(base), csvRows(newer), csvRows(older)];
  const eol = split((w[0] ?? o[0] ?? '\n')).eol || '\n';
  // the line end is no part of what a row says, so the last row is the same row when one is added after it
  const strip = (rows) => rows.map((r) => split(r).body);
  const [B, W, O] = [strip(b), strip(w), strip(o)];
  const delim = delimOf(W[0] ?? O[0] ?? '');
  const heads = cells(W[0] ?? '', delim).map(bare);
  const clashes = [];
  const mergeRow = (x, y, z) => {
    const [cb, cw, co] = [cells(x, delim), cells(y, delim), cells(z, delim)];
    const n = Math.max(cw.length, co.length);
    const out = [];
    for (let i = 0; i < n; i++) {
      const [vb, vw, vo] = [cb[i], cw[i], co[i]];
      if (vw === vo || vo === vb) out.push(vw);
      else if (vw === vb) out.push(vo);
      else {
        out.push(vw ?? vo);
        if (vw !== undefined && vo !== undefined) clashes.push({ what: bare(cw[0] ?? ''), key: heads[i] ?? `column ${i + 1}`, kept: bare(vw), other: bare(vo) });
      }
    }
    while (out.length > 0 && out[out.length - 1] === undefined) out.pop();
    return out.map((c) => c ?? '').join(delim);
  };
  const key = (row) => bare(cells(row, delim)[0] ?? '').trim();
  const [KB, KW, KO] = [B, W, O].map((rows) => new Map(rows.map((r) => [key(r), r])));
  // the first column says which row is which, when no two rows of a file have the same one
  const keyed = KB.size === B.length && KW.size === W.length && KO.size === O.length && ![KB, KW, KO].some((m) => m.has(''));
  let lines = [];
  let sure = true;
  for (const c of merge3(B, W, O)) {
    if (c.ok) {
      lines.push(...c.ok);
      continue;
    }
    const { base: x, a, b: y } = c.conflict;
    if (x.length === a.length && x.length === y.length && x.every((row, i) => key(row) === key(a[i]) || key(row) === key(y[i]))) x.forEach((row, i) => lines.push(mergeRow(row, a[i], y[i])));
    else {
      // rows were added or taken out in the same place where others were changed: keep every row of both, if they cannot be told apart
      sure = false;
      const have = new Set(a);
      lines.push(...a, ...y.filter((r) => !have.has(r) && !x.includes(r)));
    }
  }
  if (keyed && (!sure || new Set(lines.map(key)).size < lines.length)) {
    clashes.length = 0;
    const out = new Map();
    for (const [k, row] of KW) {
      if (KO.has(k)) out.set(k, mergeRow(KB.get(k) ?? '', row, KO.get(k)));
      else if (KB.get(k) !== row) out.set(k, row); // (else the other side took it out)
    }
    // what only the other side has goes after the row it follows there
    const follow = new Map();
    let after = null;
    for (const [k, row] of KO) {
      if (out.has(k)) after = k;
      else if (!KW.has(k) && KB.get(k) !== row) {
        if (!follow.has(after)) follow.set(after, []);
        follow.get(after).push(row);
      } // (else it was taken out here)
    }
    lines = [...(follow.get(null) ?? [])];
    for (const [k, row] of out) {
      lines.push(row);
      if (follow.has(k)) for (const r of follow.get(k)) lines.push(r);
    }
  }
  const ends = [newer, older].some((t) => t === '' || /\n$/.test(t));
  return { text: lines.length === 0 ? '' : lines.join(eol) + (ends ? eol : ''), clashes };
}
