import JSZip from 'jszip';
import { DataError } from './values.js';

/**
 * Reading an Excel (.xlsx, .xlsm) or OpenDocument (.ods) workbook into plain cells: what each cell holds as a data file would
 * write it (dates as 2026-03-04, numbers without their looks), where cells are merged, and what is hidden. Which of the cells
 * make a table is worked out in sheet-table.js. Formulas give the result that was saved with them; nothing is calculated here.
 *
 * A cell is { t, v }: `t` is s (text), n (number), d (date or time), b (true/false), e (an error such as #N/A) or u (a formula
 * whose result was never saved); `v` its text, empty for e and u. `pct` marks a percentage (`v` is the fraction), `cur` an
 * amount of money (its currency), `link` a cell with a link.
 */

export const SPREADSHEET_EXTENSIONS = ['xlsx', 'xlsm', 'ods'];
export const isSpreadsheet = (file) => /\.(xlsx|xlsm|ods)$/i.test(file);

/** Bigger than this is not read: the file, one part of it unpacked, and the filled cells of a sheet. */
const MOST_BYTES = 50 * 1024 * 1024;
const MOST_UNPACKED = 400 * 1024 * 1024;
const MOST_IN_ALL = 600 * 1024 * 1024;
const MOST_CELLS = 3_000_000;
const MOST_COLUMNS = 16384;
/** As in Excel and LibreOffice: a row further down is outside any sheet, as a column past MOST_COLUMNS is. */
const MOST_ROWS = 1_048_576;
/** Cells and the empty places before them, all rows together: a row is a list up to its last cell, so rows that reach far take memory with nothing in them. */
const MOST_PLACES = 30_000_000;
const MOST_MERGES = 200_000;

export const tooBig = () => new DataError('This spreadsheet is too large to import. Copy the part you need into a smaller file.');

const damaged = () => new DataError('This spreadsheet could not be read. It may be damaged.');

// ---------------------------------------------------------------- XML

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const codePoint = (n) => (n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '');
const unescape = (s) => (s.includes('&') ? s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => (hex ? codePoint(parseInt(hex, 16)) : dec ? codePoint(Number(dec)) : (Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : all))) : s);
const local = (name) => name.slice(name.indexOf(':') + 1);

/** The attributes of a tag, by their full name and by the name without its prefix (the first of two such wins). */
function attributes(text) {
  const out = {};
  // one after the other from the start (looking for the next one anywhere would take for ever on a long text that has none)
  const re = /[\s/]*([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
  for (let m; (m = re.exec(text)); ) {
    const value = unescape(m[2] ?? m[3]);
    out[m[1]] = value;
    out[local(m[1])] ??= value;
  }
  return out;
}

/**
 * Walk through XML: `open(name, attrs, empty)`, `close(name)`, `text(string)`. Names come without their prefix (files differ in
 * it); attributes are read when `attrs()` is called. It goes through the text once, whatever is in it: something that is opened
 * and never ends means the file is cut off, and nothing of it is taken.
 */
function walk(xml, { open, close, text }) {
  const end = (mark, from) => {
    const at = xml.indexOf(mark, from);
    if (at < 0) throw damaged();
    return at;
  };
  const nameRe = /[^\s/>]+/y;
  for (let i = 0; i < xml.length; ) {
    if (xml[i] !== '<') {
      const at = xml.indexOf('<', i);
      const to = at < 0 ? xml.length : at;
      text?.(unescape(xml.slice(i, to)));
      i = to;
    } else if (xml.startsWith('<!--', i)) i = end('-->', i + 4) + 3;
    else if (xml.startsWith('<![CDATA[', i)) {
      const to = end(']]>', i + 9);
      text?.(xml.slice(i + 9, to));
      i = to + 3;
    } else if (xml[i + 1] === '?') i = end('?>', i + 2) + 2;
    else if (xml[i + 1] === '!') i = end('>', i + 2) + 1;
    else {
      const closing = xml[i + 1] === '/';
      nameRe.lastIndex = i + (closing ? 2 : 1);
      const m = nameRe.exec(xml);
      if (!m) { i++; continue; } // a < that starts nothing
      const from = nameRe.lastIndex;
      // the end of the tag: the first > that is not inside quotes
      let to = from;
      for (;;) {
        const gt = end('>', to);
        let q = to;
        while (q < gt && xml[q] !== '"' && xml[q] !== "'") q++;
        if (q >= gt) { to = gt; break; }
        to = end(xml[q], q + 1) + 1;
      }
      const name = local(m[0]);
      if (closing) close?.(name);
      else {
        const empty = xml[to - 1] === '/';
        open?.(name, () => attributes(xml.slice(from, empty ? to - 1 : to)), empty);
        if (empty) close?.(name);
      }
      i = to + 1;
    }
  }
}

/** How much was unpacked of each open file, all its parts together. */
const unpacked = new WeakMap();

/** A part as bytes. What the zip says about its size is only what it says: it is counted while unpacking, and stopped when it is too much. */
function unpack(zip, file) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    const before = unpacked.get(zip) ?? 0;
    const stream = file.internalStream('uint8array');
    const stop = (e) => { stream.pause(); chunks.length = 0; reject(e); };
    stream.on('data', (chunk) => {
      size += chunk.length;
      if (size > MOST_UNPACKED || before + size > MOST_IN_ALL) stop(tooBig());
      else chunks.push(chunk);
    }).on('error', () => stop(damaged())).on('end', () => {
      unpacked.set(zip, before + size);
      const out = new Uint8Array(size);
      let at = 0;
      for (const c of chunks) { out.set(c, at); at += c.length; }
      resolve(out);
    }).resume();
  });
}

async function part(zip, name) {
  const file = zip.file(name) ?? zip.file(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'))[0];
  if (!file) return null;
  if ((file._data?.uncompressedSize ?? 0) > MOST_UNPACKED) throw tooBig();
  const bytes = await unpack(zip, file);
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : null;
  return new TextDecoder(utf16 ?? 'utf-8').decode(bytes);
}

// ---------------------------------------------------------------- values

const pad = (n, w = 2) => String(n).padStart(w, '0');
/** Text without the characters no file should hold, with ordinary spaces. */
const clean = (s) => s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b\ufeff]/g, '').replace(/[\u00a0\u202f]/g, ' ').trim();
const textCell = (s) => {
  const v = clean(s);
  return v === '' ? null : /^#(N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NUM!|NULL!|SPILL!|CALC!|GETTING_DATA)$/.test(v) ? { t: 'e', v: '' } : { t: 's', v };
};
/** A number to the 15 digits a spreadsheet keeps, so 0.1 + 0.2 is 0.3 and not 0.30000000000000004. */
export const plainNumber = (n) => String(Number(n.toPrecision(15)));

const clock = (seconds) => {
  const h = Math.floor(seconds / 3600);
  const s = seconds % 60;
  return `${pad(h)}:${pad(Math.floor((seconds % 3600) / 60))}${s ? `:${pad(s)}` : ''}`;
};

/** The day (and time) a spreadsheet's number stands for. `kind` is date, time or datetime. */
export function serialText(n, kind, from1904 = false) {
  if (!Number.isFinite(n) || n < 0 || n > 2958466) return null;
  let days = Math.floor(n);
  let seconds = Math.round((n - days) * 86400);
  if (seconds === 86400) { days++; seconds = 0; }
  if (kind === 'time') return clock(days * 86400 + seconds);
  if (days === 0 && !from1904) return clock(seconds); // a time of day in a cell drawn as a date
  // Excel counts a 29 February 1900 that never was: the days before it are one off
  const real = from1904 ? days + 1462 : days < 60 ? days + 1 : days;
  const d = new Date(Date.UTC(1899, 11, 30) + real * 86400000);
  const day = `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  return kind === 'datetime' && seconds ? `${day} ${clock(seconds)}` : day;
}

const CURRENCIES = { $: 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY', '₹': 'INR' };

/** What a number format makes of a number: { kind: date | time | datetime | percent | code | number, … }. */
export function formatKind(code) {
  if (!code || /^general$/i.test(code)) return { kind: 'number' };
  const first = /^(?:"[^"]*"|\\.|\[[^\]]*\]|[^;"\\[])*/.exec(code)[0];
  const money = /\[\$([^\]-]*)/.exec(first)?.[1] ?? /[$€£¥₹]/.exec(first.replace(/\[[^\]]*\]/g, ''))?.[0];
  const elapsed = /\[(h+|m+|s+)\]/i.test(first);
  const bare = first.replace(/"[^"]*"|\\.|_.|\*.|\[[^\]]*\]/g, '');
  const day = /[yd]/i.test(bare) || (/m/i.test(bare) && !/[hs]/i.test(bare) && !elapsed);
  const time = elapsed || /[hs]/i.test(bare);
  if ((day || time) && !/[0#?]/.test(bare.replace(/s\.?0+/gi, 's'))) return { kind: day && time ? 'datetime' : day ? 'date' : 'time' };
  if (bare.includes('%')) return { kind: 'percent' };
  // 00000 and 00000-0000: a code whose zeros count
  const literal = first.replace(/\\(.)/g, '$1').replace(/"([^"]*)"/g, '$1');
  if (/^0+(?:[- ]0+)*$/.test(literal) && literal.length > 1) return { kind: 'code', mask: literal };
  const cur = money ? CURRENCIES[money.trim()] ?? (/^[A-Z]{3}$/.test(money.trim()) ? money.trim() : undefined) : undefined;
  return cur ? { kind: 'number', cur } : { kind: 'number' };
}

const BUILTIN = { 9: '0%', 10: '0.00%', 14: 'yyyy-mm-dd', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm', 19: 'h:mm:ss', 20: 'h:mm', 21: 'h:mm:ss', 22: 'yyyy-mm-dd h:mm', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss' };
for (const id of [27, 28, 29, 30, 31, 36, 50, 51, 52, 53, 54, 57, 58]) BUILTIN[id] = 'yyyy-mm-dd'; // dates of East Asian versions
for (const id of [32, 33, 34, 35, 55, 56]) BUILTIN[id] = 'h:mm:ss';

function numberCell(n, f, from1904) {
  if (f.kind === 'date' || f.kind === 'time' || f.kind === 'datetime') {
    const v = serialText(n, f.kind, from1904);
    if (v !== null) return { t: 'd', v };
  }
  if (f.kind === 'code' && Number.isInteger(n) && n >= 0) {
    const digits = pad(n, f.mask.replace(/\D/g, '').length).split('');
    let v = '';
    for (const c of [...f.mask].reverse()) v = (c === '0' ? digits.pop() ?? '' : c) + v;
    return { t: 's', v: digits.join('') + v };
  }
  return { t: 'n', v: plainNumber(n), ...(f.kind === 'percent' ? { pct: true } : {}), ...(f.cur ? { cur: f.cur } : {}) };
}

// ---------------------------------------------------------------- a sheet

class Sheet {
  constructor(name, hidden) {
    this.name = name;
    this.hidden = hidden;
    /** the rows with something in them, by number (from 0); cells by column number, with holes where there is nothing */
    this.rows = new Map();
    this.merges = [];
    this.hiddenRows = new Set();
    this.hiddenCols = new Set();
    /** the ranges the file itself calls tables */
    this.tables = [];
    this.count = 0;
    this.places = 0;
  }

  merge(m) {
    if (this.merges.length >= MOST_MERGES) throw tooBig();
    this.merges.push(m);
  }

  /** Hide the columns `from` up to (not with) `to`. */
  hideCols(from, to) {
    const [a, b] = [Math.max(0, Math.floor(from) || 0), Math.min(MOST_COLUMNS, Math.floor(to) || 0)];
    if (this.hiddenCols.size >= MOST_COLUMNS || (this.hides = (this.hides ?? 0) + Math.max(0, b - a)) > 2_000_000) return; // (the same ones over and over)
    for (let i = a; i < b; i++) this.hiddenCols.add(i);
  }

  put(r, c, cell) {
    if (!cell || !Number.isSafeInteger(r) || r < 0 || r >= MOST_ROWS || !Number.isSafeInteger(c) || c < 0 || c >= MOST_COLUMNS) return; // outside any sheet there is
    if (++this.count > MOST_CELLS) throw tooBig();
    let row = this.rows.get(r);
    if (!row) this.rows.set(r, (row = []));
    this.reach(row, c);
    row[c] = cell;
  }

  /** Before a cell is put in a row: counted while the sheet is read, not after it is all in memory. */
  reach(row, c) {
    if (c >= row.length && (this.places += c + 1 - row.length) > MOST_PLACES) throw tooBig();
  }
}

/** `BC12` as numbers from 0. A missing part is null (`A:C`, `3:9`). */
export function cellRef(ref) {
  const m = /^\$?([A-Z]{1,3})?\$?(\d{1,7})?$/i.exec(ref.trim());
  if (!m || (!m[1] && !m[2])) return null;
  const c = m[1] ? [...m[1].toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : null;
  return { r: m[2] ? Number(m[2]) - 1 : null, c };
}
export function columnLetters(c) {
  let s = '';
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
const area = (ref) => {
  const [a, b] = ref.split(':').map(cellRef);
  const z = b ?? a;
  return a && z && a.r !== null && a.c !== null && z.r !== null && z.c !== null ? { r1: a.r, c1: a.c, r2: z.r, c2: z.c } : null;
};

// ---------------------------------------------------------------- Excel

const join = (from, target) => {
  if (target.startsWith('/')) return target.slice(1);
  const out = from.split('/').slice(0, -1);
  for (const p of target.split('/')) p === '..' ? out.pop() : p !== '.' && out.push(p);
  return out.join('/');
};

async function relations(zip, of) {
  const cut = of.lastIndexOf('/') + 1;
  const xml = await part(zip, `${of.slice(0, cut)}_rels/${of.slice(cut)}.rels`);
  const out = new Map();
  if (xml) walk(xml, { open: (n, attrs) => { if (n === 'Relationship') { const a = attrs(); if (a.TargetMode !== 'External') out.set(a.Id, { type: (a.Type ?? '').split('/').pop(), path: join(of, a.Target ?? '') }); } } });
  return out;
}

/** Excel writes characters XML cannot hold as _x000D_. */
const unmask = (s) => (s.includes('_x') ? s.replace(/_x([0-9a-f]{4})_/gi, (_all, h) => String.fromCharCode(parseInt(h, 16))) : s);

/** The texts of the elements called `item`: their runs joined, without the pronunciation Japanese files carry. */
function stringItems(xml, item) {
  const out = [];
  let s = null;
  let inText = false;
  let phonetic = false;
  walk(xml, {
    open: (n) => { if (n === item) s = ''; else if (n === 'rPh') phonetic = true; else if (n === 't') inText = true; },
    close: (n) => { if (n === item) { out.push(unmask(s ?? '')); s = null; } else if (n === 'rPh') phonetic = false; else if (n === 't') inText = false; },
    text: (x) => { if (inText && !phonetic && s !== null) s += x; },
  });
  return out;
}

async function openExcel(zip) {
  const top = await relations(zip, '');
  const book = [...top.values()].find((r) => r.type === 'officeDocument')?.path ?? 'xl/workbook.xml';
  const xml = await part(zip, book);
  if (xml === null) {
    if (/\.bin$/i.test(book) || zip.file(/workbook\.bin$/i).length > 0) throw new DataError('This is an Excel binary workbook (.xlsb), which cannot be read here. Save it as .xlsx first.');
    throw new DataError('This file does not hold a workbook. It may be damaged, or another kind of file with a spreadsheet’s name.');
  }
  const rels = await relations(zip, book);
  let from1904 = false;
  const listed = [];
  walk(xml, { open: (n, attrs) => {
    if (n === 'workbookPr') from1904 = /^(1|true)$/i.test(attrs().date1904 ?? '');
    else if (n === 'sheet') {
      const a = attrs();
      const rel = rels.get(a['r:id'] ?? a.id);
      if (rel && rel.type === 'worksheet') listed.push({ name: a.name ?? `Sheet ${listed.length + 1}`, hidden: /hidden/i.test(a.state ?? ''), path: rel.path }); // charts are sheets too, without cells
    }
  } });
  const byType = (t, usual) => [...rels.values()].find((r) => r.type === t)?.path ?? join(book, usual);
  let shared = null;
  const once = async () => {
    if (shared) return shared;
    const strings = await part(zip, byType('sharedStrings', 'sharedStrings.xml'));
    const styles = await part(zip, byType('styles', 'styles.xml'));
    const codes = { ...BUILTIN };
    const formats = [];
    let inCells = false;
    if (styles) walk(styles, {
      open: (n, attrs) => {
        if (n === 'numFmt') { const a = attrs(); codes[a.numFmtId] = a.formatCode; }
        else if (n === 'cellXfs') inCells = true;
        else if (n === 'xf' && inCells) formats.push(attrs().numFmtId ?? '0');
      },
      close: (n) => { if (n === 'cellXfs') inCells = false; },
    });
    const kinds = new Map();
    const kindOf = (id) => { if (!kinds.has(id)) kinds.set(id, formatKind(codes[id])); return kinds.get(id); };
    return (shared = { strings: strings ? stringItems(strings, 'si') : [], formats: formats.map(kindOf) });
  };
  return listed.map(({ name, hidden, path }) => ({ name, hidden, read: async () => excelSheet(zip, path, new Sheet(name, hidden), await once(), from1904) }));
}

async function excelSheet(zip, path, sheet, { strings, formats }, from1904) {
  const xml = await part(zip, path);
  if (xml === null) throw new DataError(`The sheet “${sheet.name}” is missing from the file, which may be damaged.`);
  let r = -1;
  let c = -1;
  let cell = null; // the cell being read
  let into = null; // which of its texts
  let phonetic = false;
  walk(xml, {
    open: (n, attrs) => {
      if (n === 'c') {
        const a = attrs();
        const at = a.r ? cellRef(a.r) : null; // some programs leave the position out: then it is the next one
        c = at?.c ?? c + 1;
        if (at?.r != null) r = at.r;
        cell = { type: a.t ?? 'n', style: Number(a.s ?? 0), v: null, is: '', formula: false };
      } else if (n === 'row') {
        const a = attrs();
        r = a.r ? Number(a.r) - 1 : r + 1;
        c = -1;
        if (/^(1|true)$/i.test(a.hidden ?? '')) sheet.hiddenRows.add(r);
      } else if (cell) {
        if (n === 'v') { into = 'v'; cell.v = ''; } else if (n === 't') into = 'is'; else if (n === 'f') cell.formula = true; else if (n === 'rPh') phonetic = true;
      } else if (n === 'mergeCell') {
        const m = area(attrs().ref ?? '');
        if (m) sheet.merge(m);
      } else if (n === 'col') {
        const a = attrs();
        if (/^(1|true)$/i.test(a.hidden ?? '')) sheet.hideCols(Number(a.min) - 1, Number(a.max));
      } else if (n === 'hyperlink') {
        const m = area(attrs().ref ?? '');
        const at = m && sheet.rows.get(m.r1)?.[m.c1];
        if (at) at.link = true;
      }
    },
    close: (n) => {
      if (n === 'c' && cell) {
        sheet.put(r, c, excelCell(cell, strings, formats[cell.style] ?? { kind: 'number' }, from1904));
        cell = null;
      } else if (n === 'v' || n === 't') into = null;
      else if (n === 'rPh') phonetic = false;
    },
    text: (x) => { if (cell && into && !phonetic) cell[into] += x; },
  });
  for (const rel of (await relations(zip, path)).values()) {
    if (rel.type !== 'table') continue;
    const t = await part(zip, rel.path);
    if (t) walk(t, { open: (n, attrs) => {
      if (n !== 'table') return;
      const a = attrs();
      const m = area(a.ref ?? '');
      if (m) sheet.tables.push({ ...m, name: a.displayName ?? a.name ?? 'Table', header: a.headerRowCount !== '0', totals: Number(a.totalsRowCount ?? 0) || 0 });
    } });
  }
  return sheet;
}

function excelCell({ type, v, is, formula }, strings, format, from1904) {
  if (type === 'inlineStr') return textCell(unmask(is));
  if (v === null || (v === '' && type === 'n')) return formula ? { t: 'u', v: '' } : null;
  switch (type) {
    case 's': return textCell(strings[Number(v)] ?? '');
    case 'str': return textCell(unmask(v));
    case 'e': return { t: 'e', v: '' };
    case 'b': return { t: 'b', v: /^(1|true)$/i.test(v.trim()) ? 'TRUE' : 'FALSE' };
    case 'd': return isoCell(v.trim()) ?? textCell(v);
    default: {
      const n = Number(v);
      return Number.isFinite(n) ? numberCell(n, format, from1904) : textCell(v);
    }
  }
}

/** `2026-03-04T00:00:00` as a day, with the time when there is one. */
function isoCell(s) {
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2})(?::(\d{2})(?:\.\d+)?)?Z?)?$/.exec(s);
  if (!m) return null;
  const time = m[2] && `${m[2]}${m[3] && m[3] !== '00' ? `:${m[3]}` : ''}`;
  return { t: 'd', v: time && time !== '00:00' ? `${m[1]} ${time}` : m[1] };
}

// ---------------------------------------------------------------- OpenDocument

async function openOds(zip) {
  const manifest = await part(zip, 'META-INF/manifest.xml');
  if (manifest && /<(?:\w+:)?encryption-data\b/.test(manifest)) throw new DataError('This spreadsheet is protected with a password. Save a copy without one, then import that.');
  const xml = await part(zip, 'content.xml');
  if (xml === null) throw new DataError('This file does not hold a spreadsheet. It may be damaged.');
  const sheets = odsSheets(xml);
  return sheets.map((s) => ({ name: s.name, hidden: s.hidden, read: async () => s }));
}

function odsSheets(xml) {
  const sheets = [];
  const hiddenStyles = new Set();
  let style = '';
  let sheet = null;
  let depth = 0; // a table inside a cell's drawing is not a sheet
  let skip = 0; // inside something that is not a cell's own text: notes, drawings, the record of changes
  let r = 0;
  let c = 0;
  let col = 0;
  let row = null;
  let cell = null;
  const many = (n) => Math.max(1, Math.min(1048576, Number(n) || 1));
  walk(xml, {
    open: (n, attrs, empty) => {
      if (n === 'annotation' || n === 'shapes' || n === 'tracked-changes' || n === 'frame' || n === 'custom-shape' || n === 'forms') { skip++; return; }
      if (skip) return;
      switch (n) {
        case 'style': style = attrs()['style:name'] ?? ''; break;
        case 'table-properties': if (attrs()['table:display'] === 'false') hiddenStyles.add(style); break;
        case 'table': {
          if (depth++ > 0) break;
          const a = attrs();
          sheet = new Sheet(a['table:name'] ?? `Sheet ${sheets.length + 1}`, hiddenStyles.has(a['table:style-name']));
          sheets.push(sheet);
          r = 0;
          col = 0;
          break;
        }
        case 'table-column': {
          const a = attrs();
          const k = many(a['table:number-columns-repeated']);
          if (/collapse|filter/.test(a['table:visibility'] ?? '')) sheet?.hideCols(col, col + k);
          col += k;
          break;
        }
        case 'table-row': {
          const a = attrs();
          row = { cells: [], times: many(a['table:number-rows-repeated']), hidden: /collapse|filter/.test(a['table:visibility'] ?? '') };
          c = 0;
          break;
        }
        case 'table-cell':
        case 'covered-table-cell': {
          const a = attrs();
          cell = { a, text: '', lines: 0, link: false, covered: n === 'covered-table-cell' };
          break;
        }
        case 'p': case 'h': if (cell && cell.lines++ > 0) cell.text += '\n'; break;
        case 's': if (cell) cell.text += ' '.repeat(Math.min(100, many(attrs()['text:c']))); break;
        case 'tab': if (cell) cell.text += '\t'; break;
        case 'line-break': if (cell) cell.text += '\n'; break;
        case 'a': if (cell) cell.link = true; break;
        default:
      }
      void empty;
    },
    close: (n) => {
      if (n === 'annotation' || n === 'shapes' || n === 'tracked-changes' || n === 'frame' || n === 'custom-shape' || n === 'forms') { skip--; return; }
      if (skip) return;
      if ((n === 'table-cell' || n === 'covered-table-cell') && cell && row) {
        const times = many(cell.a['table:number-columns-repeated']);
        const value = cell.covered ? null : odsCell(cell);
        if (value) for (let i = 0; i < Math.min(times, 16384 - c); i++) row.cells.push([c + i, value]);
        const down = many(cell.a['table:number-rows-spanned']);
        const across = many(cell.a['table:number-columns-spanned']);
        if (value && (down > 1 || across > 1)) sheet?.merge({ r1: r, c1: c, r2: r + down - 1, c2: c + across - 1 });
        c += times;
        cell = null;
      } else if (n === 'table-row' && row && sheet) {
        // the empty rows down to the end of the sheet are one row repeated a million times; one with cells in it that is
        // repeated past what may be read is refused before any copy is made, not after millions of rows are in memory
        // (rows past the end of any sheet are left out, as columns are)
        const times = Math.max(0, Math.min(row.times, MOST_ROWS - r));
        if (row.cells.length > 0 && sheet.count + times * row.cells.length > MOST_CELLS) throw tooBig();
        if (row.cells.length > 0) for (let i = 0; i < times; i++) for (const [at, v] of row.cells) sheet.put(r + i, at, { ...v });
        if (row.hidden && row.cells.length > 0) for (let i = 0; i < times; i++) sheet.hiddenRows.add(r + i);
        r += row.times;
        row = null;
      } else if (n === 'table') { if (--depth === 0) sheet = null; }
    },
    text: (x) => { if (cell && cell.lines > 0 && !skip) cell.text += x.replace(/\s+/g, ' '); },
  });
  return sheets;
}

function odsCell({ a, text, link }) {
  const type = a['office:value-type'];
  const value = a['office:value'];
  const shown = clean(text);
  if (a['calcext:value-type'] === 'error' || /^(Err:\d+|#(N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NUM!))$/.test(shown)) return { t: 'e', v: '' };
  const out = (() => {
    switch (type) {
      case undefined: return shown !== '' ? textCell(text) : a['table:formula'] ? { t: 'u', v: '' } : null;
      case 'float': case 'percentage': case 'currency': {
        const n = Number(value);
        if (!Number.isFinite(n)) return textCell(text);
        // a code drawn with its zeros (00420, 02134-0001)
        if (type === 'float' && /^0\d+(?:[- ]\d+)*$/.test(shown) && Number(shown.replace(/\D/g, '')) === n) return { t: 's', v: shown };
        return { t: 'n', v: plainNumber(n), ...(type === 'percentage' ? { pct: true } : {}), ...(type === 'currency' && /^[A-Z]{3}$/.test(a['office:currency'] ?? '') ? { cur: a['office:currency'] } : {}) };
      }
      case 'date': return isoCell(a['office:date-value'] ?? '') ?? textCell(text);
      case 'time': {
        const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)(?:[.,]\d+)?S)?$/.exec(a['office:time-value'] ?? '');
        return m ? { t: 'd', v: clock(Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)) } : textCell(text);
      }
      case 'boolean': return { t: 'b', v: a['office:boolean-value'] === 'true' ? 'TRUE' : 'FALSE' };
      default: return textCell(shown !== '' ? text : a['office:string-value'] ?? '');
    }
  })();
  if (out && link) out.link = true;
  return out;
}

// ---------------------------------------------------------------- the file

/**
 * Open a workbook. Gives its sheets in order; `read()` gives the cells of one.
 * @param {Uint8Array} bytes
 * @returns {Promise<Array<{ name: string, hidden: boolean, read: () => Promise<Sheet> }>>}
 */
export async function openWorkbook(bytes) {
  if (bytes.byteLength > MOST_BYTES) throw tooBig();
  if (bytes.byteLength === 0) throw new DataError('The file is empty.');
  // the container of Excel's files before 2007, and of newer ones with a password
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) {
    const names = new TextDecoder('utf-16le').decode(bytes.subarray(0, bytes.byteLength & ~1));
    throw new DataError(names.includes('EncryptedPackage') ? 'This spreadsheet is protected with a password. Save a copy without one, then import that.' : 'This is an old Excel file (.xls). Open it in Excel or LibreOffice and save it as .xlsx or .ods, then import that.');
  }
  let zip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new DataError('This is not an Excel or OpenDocument spreadsheet, whatever its name says, or it is damaged.');
  }
  let sheets;
  try {
    sheets = zip.file('content.xml') && !zip.file('[Content_Types].xml') ? await openOds(zip) : await openExcel(zip);
  } catch (e) {
    throw e instanceof DataError ? e : new DataError('This spreadsheet could not be read. It may be damaged.');
  }
  if (sheets.length === 0) throw new DataError('This spreadsheet has no sheets with cells in them.');
  return sheets.map((s) => ({ ...s, read: async () => {
    try {
      return await s.read();
    } catch (e) {
      throw e instanceof DataError ? e : damaged();
    }
  } }));
}
