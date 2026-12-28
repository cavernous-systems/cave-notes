import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import JSZip from 'jszip';
import { readData } from '../src/index.js';
import { findTables, openWorkbook, parseRange, rangeText, readTable, tableCsv } from '../src/spreadsheet.js';
import { formatKind, serialText } from '../src/workbook.js';

const fixture = (name) => new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
const letters = (c) => String.fromCharCode(65 + c);
/** A small .xlsx: rows of values (null: no cell), written the way Excel does or, with `bare`, without cell positions. */
async function book(rows, { merges = [], bare = false, sheet = '', cell } = {}) {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<Types/>');
  zip.file('_rels/.rels', '<Relationships><Relationship Id="r1" Type="http://purl.oclc.org/ooxml/officeDocument/relationships/officeDocument" Target="/xl/workbook.xml"/></Relationships>');
  zip.file('xl/workbook.xml', '<x:workbook xmlns:x="m" xmlns:r="r"><x:sheets><x:sheet name="A &amp; B" sheetId="1" r:id="rId1"/></x:sheets></x:workbook>');
  zip.file('xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Type="x/worksheet" Target="worksheets/s.xml"/></Relationships>');
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const xml = rows.map((r, i) => `<x:row${bare ? '' : ` r="${i + 1}"`}>${r.map((v, c) => {
    const at = bare ? '' : ` r="${letters(c)}${i + 1}"`;
    if (cell?.(v)) return `<x:c${at} ${cell(v)}</x:c>`;
    return v === null ? (bare ? '<x:c/>' : '') : typeof v === 'number' ? `<x:c${at}><x:v>${v}</x:v></x:c>` : `<x:c${at} t="inlineStr"><x:is><x:t>${esc(v)}</x:t></x:is></x:c>`;
  }).join('')}</x:row>`).join('');
  zip.file('xl/worksheets/s.xml', `<x:worksheet xmlns:x="m">${sheet}<x:sheetData>${xml}</x:sheetData><x:mergeCells>${merges.map((m) => `<x:mergeCell ref="${m}"/>`).join('')}</x:mergeCells></x:worksheet>`);
  return (await openWorkbook(await zip.generateAsync({ type: 'uint8array' })))[0].read();
}
const tables = (sheet) => findTables(sheet).map((t) => `${rangeText(t.range)} ${t.headerRows}`);
const first = (sheet, opts = {}) => { const t = findTables(sheet)[0]; return readTable(sheet, t.range, { headerRows: t.headerRows, ...opts }); };
const names = (t) => t.columns.map((c) => c.name);

for (const file of ['messy.xlsx', 'messy.ods']) {
  test(`${file}: a workbook with a title, blank and hidden rows, totals, notes and merged cells`, async () => {
    const sheets = await openWorkbook(fixture(file));
    assert.deepEqual(sheets.filter((s) => s.hidden).map((s) => s.name), ['Secret']);
    const get = async (name) => sheets.find((s) => s.name === name).read();
    const inventory = first(await get('Inventory'));
    assert.equal(tableCsv(inventory), 'Item,Code,Bought,Price,Discount,In stock\nLamp,00420,2026-03-04,19.5,12,TRUE\n"Desk, oak",00007,2026-12-14,250,5,FALSE\n"Chair ""Ada""",00031,2025-01-31,0.3,7.5,TRUE\n"Multi\nline",99999,,1000000,0,\n');
    assert.deepEqual(inventory.notes.totals, [11]);
    assert.equal(inventory.notes.hidden, 1);
    assert.equal(inventory.notes.outside, 3);
    assert.equal(inventory.columns[4].format, 'percent');
    // the text goes back through the reader of data files as it was
    const back = readData(tableCsv(inventory), { file: 'x.csv' });
    assert.deepEqual(back.columns.map((c) => c.type), ['string', 'string', 'date', 'number', 'number', 'bool']);
    const sales = first(await get('Sales'));
    assert.deepEqual(names(sales), ['Region', 'Q1 Units', 'Q1 Value', 'Q2 Units', 'Q2 Value']);
    assert.deepEqual(sales.records.map((r) => r[0]), ['North', 'North', 'South']);
    assert.deepEqual(tables(await get('Two tables')), ['A1:B4 1', 'D1:E3 1']);
    assert.deepEqual(first(await get('Times')).records, [['2026-01-02 15:30', '09:05', '27:30']]);
    const bare = first(await get('No names'));
    assert.deepEqual([names(bare), bare.records.length], [['Column 1', 'Column 2', 'Column 3'], 2]);
    assert.deepEqual(findTables(await get('Empty')), []);
  });
}

test('a table the file itself declares comes first, with its own name', async () => {
  const s = await (await openWorkbook(fixture('messy.xlsx'))).find((x) => x.name === 'Declared').read();
  assert.deepEqual(findTables(s).map((t) => [t.name, rangeText(t.range)])[0], ['Cities', 'A2:B4']);
});

test('groups of rows with blank rows between are one table; a table with names of its own is another', async () => {
  const s = await book([['Name', 'City'], ['Bo', 'Rome'], [], ['Al', 'Oslo'], ['Cy', 'Bonn'], [], ['Name', 'City'], ['Di', 'Kyiv'], [], ['Year', 'Rain'], ['a', 4], ['b', 5]]);
  assert.deepEqual(tables(s), ['A1:B8 1', 'A10:B12 1']);
  const t = first(s);
  assert.deepEqual(t.records.map((r) => r[0]), ['Bo', 'Al', 'Cy', 'Di']);
  assert.deepEqual(t.notes.repeated, [7]);
});

test('years as names of columns, columns without a name, the same name twice, an empty column between', async () => {
  const s = await book([['Land', 2023, 2024, 2025, null, null, 'Note', 'note'], ['NL', 1, 2, 3, null, 'x', 'q', 'p'], ['BE', 4, 5, 6, null, 'y', 'r', 's']]);
  const t = first(s);
  assert.deepEqual(names(t), ['Land', '2023', '2024', '2025', 'Column 5', 'Note', 'note 2']);
  assert.equal(t.notes.unnamed, 1);
  assert.deepEqual(t.records[0], ['NL', '1', '2', '3', 'x', 'q', 'p']);
});

test('a line with one cell is kept unless it is merged across, and can go either way', async () => {
  const s = await book([['Item', 'Qty', 'Price'], ['Fruit', null, null], ['Apple', 1, 2], ['Pear', null, null], ['Plum', 3, 4]], { merges: ['A2:C2'] });
  assert.deepEqual(first(s).records.map((r) => r[0]), ['Apple', 'Pear', 'Plum']);
  assert.deepEqual(first(s).notes.headings, [2, 4]);
  assert.equal(first(s, { keepHeadings: true }).records.length, 4);
  assert.equal(first(s, { keepHeadings: false }).records.length, 2);
});

test('a total can be kept, and a record that only begins like one is kept', async () => {
  const s = await book([['Item', 'Qty'], ['Total Recall', 1], ['Apple', 2], ['Total', 3]]);
  assert.deepEqual(first(s).records.map((r) => r[0]), ['Total Recall', 'Apple']);
  assert.equal(first(s, { keepTotals: true }).records.length, 3);
});

test('records in columns', async () => {
  const s = await book([['Name', 'Bo', 'Al'], ['Age', 4, 5], ['City', 'Rome', 'Oslo']]);
  const t = readTable(s, parseRange(s, 'A1:C3'), { sideways: true });
  assert.deepEqual([names(t), t.records], [['Name', 'Age', 'City'], [['Bo', '4', 'Rome'], ['Al', '5', 'Oslo']]]);
});

test('a single column is a list; cells without positions are read in order', async () => {
  const s = await book([['Name'], ['Bo'], ['Al']], { bare: true });
  assert.deepEqual([tables(s), first(s).records], [['A1:A3 1'], [['Bo'], ['Al']]]);
});

test('ranges as typed', async () => {
  const s = await book([['a', 'b', 'c'], ['1', '2', '3'], ['4', '5', '6']]);
  assert.deepEqual(['b2:C3', 'B:B', '2:3', 'B2', '$A$1:$B$99'].map((t) => rangeText(parseRange(s, t))), ['B2:C3', 'B1:B3', 'A2:C3', 'B2:C3', 'A1:B3']);
  for (const bad of ['', 'x!', 'A1:B2:C3', 'Z9']) assert.equal(parseRange(s, bad), null);
});

test('errors, formulas never calculated and true/false', async () => {
  const cell = (v) => ({ err: 't="e"><x:v>#N/A</x:v>', f: '><x:f>1+1</x:f>', yes: 't="b"><x:v>1</x:v>' })[v];
  const t = first(await book([['A', 'B', 'C'], ['x', 'err', 'yes'], ['y', 'f', 'yes']], { cell }));
  assert.deepEqual(t.records, [['x', '', 'TRUE'], ['y', '', 'TRUE']]);
  assert.deepEqual([t.notes.errors, t.notes.uncalculated], [1, 1]);
});

test('names that hold a separator go through a CSV file', async () => {
  const t = first(await book([['a|b|c', 'd;e;f'], ['1,5', ' x ']]));
  const back = readData(tableCsv(t), { file: 't.csv' });
  assert.deepEqual(back.columns.map((c) => c.name), ['a|b|c', 'd;e;f']);
  assert.equal(back.rows[0].cells['a|b|c'][0].text, '1,5');
});

test('files that cannot be read say what to do', async () => {
  const says = (bytes, re) => assert.rejects(openWorkbook(bytes), re);
  await says(new Uint8Array(), /empty/);
  await says(new TextEncoder().encode('<html>'), /not an Excel/);
  await says(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0]), /old Excel file.*save it as \.xlsx/);
  const locked = new Uint8Array(200);
  locked.set([0xd0, 0xcf]);
  [...'EncryptedPackage'].forEach((c, i) => { locked[64 + i * 2] = c.charCodeAt(0); });
  await says(locked, /password/);
  const zip = new JSZip();
  zip.file('word/document.xml', '<w/>');
  await says(await zip.generateAsync({ type: 'uint8array' }), /does not hold a workbook/);
});

test('dates and number formats', () => {
  assert.deepEqual([[46085, 'date'], [46085.5, 'datetime'], [46085.99999999, 'datetime'], [1, 'date'], [59, 'date'], [61, 'date'], [0.75, 'time'], [1.25, 'time']].map(([n, k]) => serialText(n, k)), ['2026-03-04', '2026-03-04 12:00', '2026-03-05', '1900-01-01', '1900-02-28', '1900-03-01', '18:00', '30:00']);
  assert.equal(serialText(44623, 'date', true), '2026-03-04');
  const kind = (c) => formatKind(c).kind;
  assert.deepEqual(['General', '0.00', '#,##0 "days"', '[Red]-0', '0.00E+00', 'dd/mm/yyyy', '[$-409]mmmm d, yyyy;@', 'h:mm AM/PM', '[h]:mm', 'yyyy\\-mm\\-dd hh:mm', 'mm:ss.0', '0.0%', '00000', '00000\\-0000'].map(kind), ['number', 'number', 'number', 'number', 'number', 'date', 'date', 'time', 'time', 'datetime', 'time', 'percent', 'code', 'code']);
  assert.equal(formatKind('[$€-407] #,##0.00').cur, 'EUR');
  assert.equal(formatKind('"$"#,##0.00').cur, 'USD');
});
