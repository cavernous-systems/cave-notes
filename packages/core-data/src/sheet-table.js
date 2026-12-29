import { cellRef, columnLetters, plainNumber, tooBig } from './workbook.js';
import { columnNames } from './values.js';

/**
 * Finding the tables of a sheet and reading one. A sheet made by a person has a title above its table, notes under it, names of
 * columns over two rows, merged cells, totals, blank rows between groups, two tables side by side. `findTables` gives the likely
 * ranges, the best first; `readTable` reads one as columns and records and says what it left out, so the person can check.
 */

/** Places in the table that is read, filled or not. */
const MOST_GRID = 20_000_000;
const MOST_MERGED_ROWS = 5_000_000;

const own = (cells) => cells ? cells.filter((x) => x) : []; // (holes are skipped)
const textOf = (cell) => cell?.v ?? '';

/** The sheet's rows with what a cell merged downwards says repeated in the rows it covers. */
function filledRows(sheet) {
  if (sheet.filled) return sheet.filled;
  const rows = new Map(sheet.rows); // (the same lists; one is copied only when something is put in it)
  const order = [...rows.keys()].sort((a, b) => a - b);
  const at = (r) => { let [a, b] = [0, order.length]; while (a < b) { const k = (a + b) >> 1; order[k] < r ? (a = k + 1) : (b = k); } return a; };
  /** the cells merged over more than one column, by the rows they are in */
  const wide = new Map();
  let work = 0;
  for (const m of sheet.merges) {
    const from = sheet.rows.get(m.r1)?.[m.c1];
    for (let i = at(m.r1); i < order.length && order[i] <= m.r2; i++) {
      if (++work > MOST_MERGED_ROWS) throw tooBig(); // merged cells never lie over each other in a real sheet, so this is not one
      const r = order[i];
      if (m.c2 > m.c1) { const have = wide.get(r); have ? have.push(m) : wide.set(r, [m]); }
      if (from && r > m.r1 && !rows.get(r)[m.c1]) {
        if (rows.get(r) === sheet.rows.get(r)) rows.set(r, rows.get(r).slice());
        sheet.reach(rows.get(r), m.c1);
        rows.get(r)[m.c1] = { ...from, fill: true };
      }
    }
  }
  sheet.wide = wide;
  return (sheet.filled = { rows, order });
}

/** The cells of a row between two columns that are its own (not repeated from a merged cell above). */
const cellsIn = (cells, c1, c2) => own(cells.slice(c1, c2 + 1)).filter((x) => !x.fill);

const TOTAL = /^(?:(?:grand|sub|overall)[\s-]?)?(?:totals?|sum)\s*:?$/i;
/** A line that adds up the others: its first cell says so, and there is a number (or a formula) after it. */
function isTotal(cells, c1, c2) {
  const row = cellsIn(cells, c1, c2);
  return row.length > 1 && row[0].t === 's' && TOTAL.test(row[0].v) && row.slice(1).some((x) => x.t === 'n' || x.t === 'u' || x.t === 'e');
}

/** Merged across at least half of the columns: a heading, not a value. */
const banner = (sheet, r, c1, c2) => (sheet.wide.get(r) ?? []).some((m) => m.c1 <= c2 && m.c2 >= c1 && m.c2 - m.c1 + 1 >= Math.max(2, (c2 - c1 + 1) / 2));

/** Numbers or dates that go up in equal steps (2023, 2024, 2025; months): names of columns that happen to be numbers. */
function isSeries(cells) {
  const n = cells.map((x) => (x.t === 'd' ? Date.parse(x.v.slice(0, 10)) / 86400000 : Number(x.v)));
  if (n.length === 0) return true;
  if (cells.every((x) => x.t === 'n')) return n.every((x) => Number.isInteger(x) && x >= 0 && x <= 2200) && (n.length === 1 ? n[0] >= 1900 : n.every((x, i) => i < 2 || x - n[i - 1] === n[1] - n[0]) && n[1] !== n[0]);
  return cells.every((x) => x.t === 'd') && n.length > 1 && n.every((x, i) => i === 0 || x > n[i - 1]);
}

/** Whether a row could hold the names of columns. */
function namesLike(cells) {
  const text = cells.filter((x) => x.t === 's');
  if (text.length === 0 || text.some((x) => x.v.length > 200)) return false;
  return isSeries(cells.filter((x) => x.t !== 's'));
}

/**
 * Which rows of a block hold the names of the columns: { at, rows } (at: place in `order`), rows 0 when none does. `sure` when
 * what is under the names is of another kind than they are.
 */
function headerOf(sheet, rows, order, c1, c2) {
  const filled = (r) => cellsIn(rows.get(r), c1, c2);
  const used = new Set();
  for (const r of order) if (filled(r).length > 1 || c1 === c2) rows.get(r).forEach((x, c) => { if (x && c >= c1 && c <= c2) used.add(c); });
  const width = Math.max(1, used.size);
  let at = -1;
  for (let i = 0; i < Math.min(order.length, 12); i++) {
    const cells = own(rows.get(order[i]).slice(c1, c2 + 1));
    if (cells.length >= Math.max(Math.min(2, width), width * 0.6)) {
      if (namesLike(cells) && !(width > 1 && banner(sheet, order[i], c1, c2) && filled(order[i]).length === 1)) at = i;
      break; // the first full row is either the names or the first record
    }
  }
  if (at < 0) {
    // names for only some of the columns
    const first = order.findIndex((r) => filled(r).length > 1);
    if (first >= 0 && first < 12 && first < order.length - 1 && namesLike(filled(order[first])) && filled(order[first]).every((x) => x.t === 's') && filled(order[first]).length < width * 0.6 && !banner(sheet, order[first], c1, c2)) at = first;
    else return { at: Math.max(0, order.findIndex((r) => filled(r).length >= Math.min(2, width))), rows: 0, sure: false };
  }
  // names in groups: a row above whose cells are merged over several columns, but not over all
  let top = at;
  while (top > 0 && at - top < 2) {
    const r = order[top - 1];
    const over = (sheet.wide.get(r) ?? []).filter((m) => m.c1 >= c1 && m.c2 <= c2);
    if (order[top] - r !== 1 || over.length === 0 || (over.length === 1 && banner(sheet, r, c1, c2) && filled(r).length === 1)) break;
    top--;
  }
  // or the other way round: this row has the groups, and the next one the names under them
  let end = at;
  const across = (r) => (sheet.wide.get(r) ?? []).some((m) => m.r1 === r && m.c1 >= c1 && m.c2 <= c2 && m.c2 > m.c1);
  while (end + 1 < order.length - 1 && end - top < 2 && across(order[end]) && order[end + 1] - order[end] === 1 && namesLike(own(rows.get(order[end + 1]).slice(c1, c2 + 1)))) end++;
  const names = rows.get(order[end]);
  let sure = false;
  const under = order.slice(end + 1, end + 30);
  for (const c of used) {
    if (names[c]?.t !== 's') continue;
    const below = under.map((r) => rows.get(r)[c]).filter((x) => x);
    if (below.length > 0 && below.filter((x) => x.t !== 's').length > below.length / 2) sure = true;
  }
  return { at: top, rows: end - top + 1, sure };
}

const sameText = (a, b, c1, c2) => {
  for (let c = c1; c <= c2; c++) if (textOf(a[c]) !== textOf(b[c])) return false;
  return true;
};

/** The parts of a run of rows that stand beside each other with an empty column between, when they are tables of their own. */
function sideBySide(rows, order) {
  const wide = order.filter((r) => own(rows.get(r)).length > 1);
  const look = wide.length > 0 ? wide : order;
  const used = new Set();
  for (const r of look) rows.get(r).forEach((x, c) => { if (x) used.add(c); });
  const cols = [...used].sort((a, b) => a - b);
  const parts = [];
  for (const c of cols) parts.length > 0 && c === parts[parts.length - 1].c2 + 1 ? (parts[parts.length - 1].c2 = c) : parts.push({ c1: c, c2: c });
  const whole = [{ c1: cols[0], c2: cols[cols.length - 1], order }];
  if (parts.length < 2 || parts.some((p) => p.c1 === p.c2)) return whole;
  const each = parts.map((p) => ({ ...p, order: order.filter((r) => cellsIn(rows.get(r), p.c1, p.c2).length > 0) }));
  const ends = new Set(each.map((p) => `${p.order[0]}:${p.order[p.order.length - 1]}`));
  const first = each.map((p) => cellsIn(rows.get(p.order[0]), p.c1, p.c2).map((x) => x.v.toLowerCase()));
  const shared = first[0].some((v) => first.slice(1).some((f) => f.includes(v)));
  return ends.size > 1 || shared ? each : whole;
}

/**
 * The tables of a sheet, the largest first (those the file itself calls tables before all). Each is a range and how many of its
 * first rows hold the names of the columns.
 * @returns {Array<{ name: string | null, range: { r1: number, c1: number, r2: number, c2: number }, headerRows: number }>}
 */
export function findTables(sheet) {
  const { rows, order } = filledRows(sheet);
  if (order.length === 0) return [];
  const declared = sheet.tables
    .filter((t) => order.some((r) => r >= t.r1 && r <= t.r2 && cellsIn(rows.get(r), t.c1, t.c2).length > 0))
    .map((t) => ({ name: t.name, range: { r1: t.r1, c1: t.c1, r2: t.r2 - t.totals, c2: t.c2 }, headerRows: t.header ? 1 : 0 }));

  const blocks = [];
  for (let i = 0; i < order.length; ) {
    let j = i + 1;
    while (j < order.length && order[j] === order[j - 1] + 1) j++;
    blocks.push(...sideBySide(rows, order.slice(i, j)));
    i = j;
  }
  const found = [];
  const lone = [];
  for (const b of blocks) {
    let most = 0; // (not Math.max(...): a long sheet has more rows than a function takes values)
    for (const r of b.order) most = Math.max(most, cellsIn(rows.get(r), b.c1, b.c2).length);
    const prev = found.findLast((t) => b.c1 <= t.c2 && b.c2 >= t.c1);
    const inside = prev && b.c1 >= prev.c1 && b.c2 <= prev.c2;
    if (prev && isTotal(rows.get(b.order[0]), b.c1, b.c2) && b.order.length === 1) {
      prev.r2 = b.order[0]; // a total set apart from its table
      continue;
    }
    if (most < 2) { lone.push(b); continue; } // a title, a note
    const h = headerOf(sheet, rows, b.order, b.c1, b.c2);
    if (inside && most >= Math.max(2, prev.width / 2)) {
      const again = prev.headerRows > 0 && h.rows > 0 && sameText(rows.get(b.order[h.at + h.rows - 1]), rows.get(prev.names), prev.c1, prev.c2);
      // rows go on after a blank one, unless they start with names of their own
      if (again || !h.sure) { prev.r2 = b.order[b.order.length - 1]; prev.count += b.order.length; continue; }
    }
    found.push({ c1: b.c1, c2: b.c2, r1: b.order[h.at], r2: b.order[b.order.length - 1], headerRows: h.rows, names: b.order[h.at + Math.max(0, h.rows - 1)], width: most, count: b.order.length - h.at });
  }
  // nothing but single columns: the longest of them is a list with its name on top
  if (found.length === 0) {
    const cols = new Map();
    for (const b of lone) for (const r of b.order) rows.get(r).forEach((x, c) => { if (!x || x.fill) return; const have = cols.get(c); have ? have.push(r) : cols.set(c, [r]); });
    const [c, at] = [...cols].sort((a, b) => b[1].length - a[1].length)[0];
    const run = at.length > 2 && at[1] - at[0] > 1 && at[2] - at[1] === 1 ? at.slice(1) : at; // a title, a gap, then the list
    const [a, b] = [rows.get(run[0])[c], run.length > 1 ? rows.get(run[1])[c] : null];
    found.push({ c1: c, c2: c, r1: run[0], r2: run[run.length - 1], headerRows: a.t === 's' && b ? 1 : 0, width: 1, count: run.length });
  }
  const touches = (t, d) => t.r1 <= d.range.r2 && t.r2 >= d.range.r1 && t.c1 <= d.range.c2 && t.c2 >= d.range.c1;
  const guessed = found.filter((t) => !declared.some((d) => touches(t, d))).sort((a, b) => b.count * b.width - a.count * a.width);
  return [...declared, ...guessed.map((t) => ({ name: null, range: { r1: t.r1, c1: t.c1, r2: t.r2, c2: t.c2 }, headerRows: t.headerRows }))];
}

export const rangeText = ({ r1, c1, r2, c2 }) => `${columnLetters(c1)}${r1 + 1}:${columnLetters(c2)}${r2 + 1}`;

/** `B3:F40` (also `B:F`, `3:40`, and `B3` for everything from there on) as a range within what the sheet has, or null. */
export function parseRange(sheet, text) {
  const { rows, order } = filledRows(sheet);
  if (order.length === 0) return null;
  const parts = text.split(':');
  if (parts.length > 2) return null;
  const [a, b] = parts.map(cellRef);
  if (!a || (parts.length === 2 && !b)) return null;
  const lastRow = order[order.length - 1];
  let lastCol = 0;
  for (const cells of rows.values()) lastCol = Math.max(lastCol, cells.length - 1);
  const [ra, rb] = [a.r ?? 0, b?.r ?? lastRow];
  const [ca, cb] = [a.c ?? 0, b?.c ?? lastCol];
  if ((a.r ?? 0) > lastRow || (a.c ?? 0) > lastCol) return null; // it starts after everything
  const out = { r1: Math.min(ra, rb), r2: Math.min(Math.max(ra, rb), lastRow), c1: Math.min(ca, cb), c2: Math.min(Math.max(ca, cb), lastCol) };
  return out.r1 <= out.r2 && out.c1 <= out.c2 ? out : null;
}

/** The rows around row `near` with something in them, to choose the names of the columns from. */
export function firstRows(sheet, { c1, c2 }, near = 0, most = 25) {
  const { rows, order } = filledRows(sheet);
  const from = Math.max(0, order.filter((r) => r < near).length - 10);
  return order.slice(from, from + most * 2).map((r) => ({ row: r, texts: own(rows.get(r).slice(c1, c2 + 1)).map(textOf).filter(Boolean) })).filter((x) => x.texts.length > 0).slice(0, most);
}

/**
 * Read a range as a table.
 * @param options `headerRows` how many of the range's first rows name the columns (0: they are called Column 1, 2 …);
 *   `sideways` records stand in columns, with the names in the first; `keepTotals`, `keepHeadings`, `keepHidden` what to do with
 *   lines of totals, headings between the records, and hidden rows and columns
 * @returns columns, records as texts, and `notes`: what was left out or changed, by row number as the sheet shows it (from 1)
 */
export function readTable(sheet, range, { headerRows = 1, sideways = false, keepTotals = false, keepHeadings, keepHidden = true } = {}) {
  const { rows, order } = filledRows(sheet);
  const notes = { totals: [], headings: [], repeated: [], hidden: 0, filled: 0, errors: 0, uncalculated: 0, links: 0, outside: 0, unnamed: 0 };
  let cols = [];
  for (let c = range.c1; c <= range.c2; c++) cols.push(c);
  const inside = order.filter((r) => r >= range.r1 && r <= range.r2);
  // columns with nothing in them are left out before the table is built, and not after: a wide sheet can be nearly all empty.
  // (Kept are those under a group's name, which gives them one; `span` is how wide the table is with all of them.)
  const span = cols.filter((c) => keepHidden || !sheet.hiddenCols.has(c)).length;
  const some = new Set(sideways ? [range.c1] : []);
  for (const r of inside) rows.get(r).forEach((x, c) => { if (x) some.add(c); });
  for (const r of inside.slice(0, headerRows)) for (const m of sheet.wide.get(r) ?? []) for (let c = Math.max(m.c1, range.c1); c <= Math.min(m.c2, range.c2); c++) some.add(c);
  cols = cols.filter((c) => some.has(c));
  if (inside.length * cols.length > MOST_GRID) throw tooBig();
  let lines = inside.map((r) => ({ at: r + 1, row: r, cells: cols.map((c) => rows.get(r)[c] ?? null) }));
  for (const r of order) if (r < range.r1 || r > range.r2) notes.outside++;

  const hiddenLines = lines.filter((l) => sheet.hiddenRows.has(l.row)).length;
  const hiddenCols = cols.filter((c, i) => sheet.hiddenCols.has(c) && lines.some((l) => l.cells[i])).length;
  notes.hidden = hiddenLines + hiddenCols;
  if (!keepHidden) {
    lines = lines.filter((l) => !sheet.hiddenRows.has(l.row));
    const keep = cols.map((c) => !sheet.hiddenCols.has(c));
    lines.forEach((l) => { l.cells = l.cells.filter((_x, i) => keep[i]); });
    cols = cols.filter((_c, i) => keep[i]);
  }
  if (sideways) {
    lines = cols.map((c, i) => ({ at: c + 1, row: -1, cells: lines.map((l) => l.cells[i]) }));
    cols = lines[0]?.cells.map((_x, i) => i) ?? [];
    headerRows = Math.min(headerRows, 1);
  }
  const head = lines.slice(0, headerRows);
  let body = lines.slice(headerRows);

  // a group's name stands over all of its columns
  const headText = head.map((l, k) => l.cells.map((x, i) => {
    if (x) return textOf(x);
    if (sideways || k === head.length - 1) return '';
    const m = (sheet.wide.get(l.row) ?? []).find((g) => g.c1 < cols[i] && g.c2 >= cols[i]);
    return m ? textOf(rows.get(m.r1)?.[m.c1]) : '';
  }));
  let names = cols.map((_c, i) => [...new Set(headText.map((t) => t[i]).filter(Boolean))].join(' '));

  const width = sideways ? cols.length : span;
  const filled = (l) => l.cells.filter((x) => x && !x.fill);
  body = body.filter((l) => filled(l).length > 0);
  const last = headText[headText.length - 1];
  if (last) body = body.filter((l) => {
    const again = l.cells.every((x, i) => textOf(x) === last[i]);
    if (again) notes.repeated.push(l.at);
    return !again;
  });
  if (!sideways) {
    body = body.filter((l) => {
      if (!isTotal(l.cells, 0, cols.length - 1)) return true;
      notes.totals.push(l.at);
      return keepTotals;
    });
    // a line with one cell among wide ones is a heading or a note, or a record that is hardly filled in: only a heading for sure when it is merged across
    const lone = width >= 3 ? body.filter((l) => filled(l).length === 1) : [];
    const heading = lone.filter((l) => banner(sheet, l.row, range.c1, range.c2));
    notes.headings = lone.map((l) => l.at);
    const drop = new Set(keepHeadings === true ? [] : keepHeadings === false ? lone : heading);
    notes.headingsOut = drop.size;
    body = body.filter((l) => !drop.has(l));
  }

  // columns with neither a name nor a value are only space
  const used = cols.map((_c, i) => names[i] !== '' || body.some((l) => l.cells[i] && l.cells[i].v !== ''));
  names = names.filter((_n, i) => used[i]);
  body.forEach((l) => { l.cells = l.cells.filter((_x, i) => used[i]); });
  notes.unnamed = headerRows > 0 ? names.filter((n) => n === '').length : 0;

  const formats = names.map((_n, i) => {
    const numbers = body.map((l) => l.cells[i]).filter((x) => x && x.v !== '');
    if (numbers.length === 0 || !numbers.every((x) => x.t === 'n')) return null;
    if (numbers.every((x) => x.pct)) return 'percent';
    return numbers[0].cur && numbers.every((x) => x.cur === numbers[0].cur) ? `currency:${numbers[0].cur}` : null;
  });
  const records = body.map((l) => l.cells.map((x, i) => {
    if (!x) return '';
    if (x.t === 'e') notes.errors++;
    if (x.t === 'u') notes.uncalculated++;
    if (x.fill) notes.filled++;
    if (x.link) notes.links++;
    // a percentage is written as people say it: 12 in a column of percentages, 12% among other things
    return x.pct ? `${plainNumber(Number(x.v) * 100)}${formats[i] === 'percent' ? '' : '%'}` : x.v;
  }));
  const columns = columnNames(names).map((name, i) => ({ name, format: formats[i] }));
  return { columns, records, notes };
}

/** The table as the text of a CSV file. */
export function tableCsv({ columns, records }) {
  const write = (v) => (/[",;|\t\r\n]|^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  // (a record with nothing on its line would be a blank line)
  const line = (cells) => cells.map(write).join(',') || '""';
  return `${[columns.map((c) => c.name), ...records].map(line).join('\n')}\n`;
}
