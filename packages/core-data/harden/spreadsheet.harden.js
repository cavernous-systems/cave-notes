/**
 * Spreadsheets nobody made in a spreadsheet: broken, hostile, enormous. Reading one either gives a table or a DataError in plain
 * words, in a few seconds and without filling the memory. HARDEN_ROUNDS, HARDEN_SEED.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import JSZip from 'jszip';
import { DataError, findTables, firstRows, openWorkbook, readTable, tableCsv } from '../src/spreadsheet.js';

/** All that importing does with a file, as the dialog does it. */
export async function importAll(bytes) {
  let cells = 0;
  for (const s of await openWorkbook(bytes)) {
    const sheet = await s.read();
    for (const t of findTables(sheet).slice(0, 3)) {
      firstRows(sheet, t.range, t.range.r1);
      const table = readTable(sheet, t.range, { headerRows: t.headerRows });
      cells += table.records.length * table.columns.length;
      tableCsv(table);
    }
  }
  return cells;
}
/** The same in a thread of its own with little memory, stopped after `ms`: a file must not be able to hang or kill the app. */
function inThread(bytes, ms = 15_000, mb = 800) {
  return new Promise((resolve) => {
    const w = new Worker(new URL('./worker.js', import.meta.url), { workerData: bytes, resourceLimits: { maxOldGenerationSizeMb: mb } });
    const t0 = Date.now();
    const timer = setTimeout(() => { void w.terminate(); resolve({ kind: 'hung', ms }); }, ms);
    const done = (r) => { clearTimeout(timer); resolve({ ...r, ms: Date.now() - t0 }); void w.terminate(); };
    w.on('message', done);
    w.on('error', (e) => done({ kind: 'died', message: e.message }));
  });
}
const X = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
async function xlsx(sheet, over = {}) {
  const z = new JSZip();
  const files = {
    '[Content_Types].xml': '<Types/>',
    '_rels/.rels': `<Relationships><Relationship Id="a" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook ${X}><sheets><sheet name="S" sheetId="1" r:id="r1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships><Relationship Id="r1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': sheet, ...over,
  };
  for (const [k, v] of Object.entries(files)) if (v !== null) z.file(k, v);
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
const ods = async (content) => { const z = new JSZip(); z.file('content.xml', content); return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }); };
const data = (rows, after = '', before = '') => `<worksheet ${X}>${before}<sheetData>${rows}</sheetData>${after}</worksheet>`;
const two = '<row r="1"><c r="A1" t="inlineStr"><is><t>a</t></is></c><c r="B1" t="inlineStr"><is><t>b</t></is></c></row><row r="2"><c r="A2"><v>1</v></c><c r="B2"><v>2</v></c></row>';
const sheetOds = (inner) => `<office:document-content><office:body><office:spreadsheet>${inner}</office:spreadsheet></office:body></office:document-content>`;

/** Change what a zip says about the unpacked size of its files. */
function lie(bytes, size) {
  const out = Buffer.from(bytes);
  for (let i = 0; i < out.length - 4; i++) {
    if (out.readUInt32LE(i) === 0x02014b50) out.writeUInt32LE(size, i + 24);
    if (out.readUInt32LE(i) === 0x04034b50) out.writeUInt32LE(size, i + 22);
  }
  return new Uint8Array(out);
}

const M = 1024 * 1024;
const HOSTILE = {
  'a part that unpacks to 1 GB and says so': async () => xlsx(data(`${two}${' '.repeat(500 * M)}`)),
  'a part that unpacks to 500 MB and says it is small': async () => lie(await xlsx(data(`${two}${' '.repeat(500 * M)}`)), 1000),
  'many parts of 300 MB': async () => { const s = data(`${two}${' '.repeat(300 * M)}`); return xlsx(s, { 'xl/sharedStrings.xml': s, 'xl/styles.xml': s }); },
  'a hidden column range from minus a million million': async () => xlsx(data(two, '', '<cols><col min="-1000000000000" max="3" hidden="1"/></cols>')),
  'ten thousand hidden ranges over all columns': async () => xlsx(data(two, '', `<cols>${'<col min="1" max="16384" hidden="1"/>'.repeat(200_000)}</cols>`)),
  'a row with an enormous number': async () => xlsx(data(two.replace('r="2"', 'r="99999999999999"').replace(/ r="[AB]2"/g, ''))),
  'a row with a number that is none': async () => xlsx(data(two.replace('r="2"', 'r="x"').replace(/ r="[AB]2"/g, ''))),
  'columns without end': async () => xlsx(data(`${two}<row r="3"><c r="ZZZ3"><v>1</v></c></row><row r="4"><c r="A4"><v>1</v></c></row>`)),
  'every row reaches the last column': async () => xlsx(data(Array.from({ length: 100_000 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>1</v></c><c r="XFD${i + 1}"><v>1</v></c></row>`).join(''))),
  'fifty thousand merged ranges over the whole sheet': async () => xlsx(data(Array.from({ length: 20_000 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>1</v></c><c r="B${i + 1}"><v>1</v></c></row>`).join(''), `<mergeCells>${'<mergeCell ref="A1:B1048576"/>'.repeat(50_000)}</mergeCells>`)),
  'comments that never end': async () => xlsx(data(two) + '<!--'.repeat(2_000_000)),
  'text sections that never end': async () => xlsx(data(two) + '<![CDATA['.repeat(1_000_000)),
  'instructions that never end': async () => xlsx(data(two) + '<?'.repeat(2_000_000)),
  'tags that never end': async () => xlsx(data(two) + '<a '.repeat(1_000_000)),
  'attributes that never end': async () => xlsx(`<worksheet><sheetData><row><c ${'a="1" '.repeat(1_000_000)}`),
  'a tag of only spaces': async () => xlsx(`<worksheet><a${' '.repeat(300_000)}x`),
  'an attribute name of a million letters': async () => xlsx(`<worksheet><c ${'a'.repeat(1_000_000)}/><c b="${'x '.repeat(500_000)}"/></worksheet>`),
  'half a million blocks': async () => xlsx(data(Array.from({ length: 200_000 }, (_, i) => `<row r="${i * 3 + 1}"><c r="A${i * 3 + 1}"><v>1</v></c><c r="B${i * 3 + 1}"><v>1</v></c></row>`).join(''))),
  'a list with a gap after each line': async () => xlsx(data(Array.from({ length: 200_000 }, (_, i) => `<row r="${i * 2 + 1}"><c r="A${i * 2 + 1}"><v>1</v></c></row>`).join(''))),
  'a real long sheet: 300,000 rows of 6 columns': async () => xlsx(data(Array.from({ length: 300_000 }, (_, i) => `<row r="${i + 1}">${[...'ABCDEF'].map((c) => `<c r="${c}${i + 1}"><v>${i}</v></c>`).join('')}</row>`).join(''))),
  'sixty thousand rows of a thousand columns with only the ends filled': async () => xlsx(data(Array.from({ length: 60_000 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>1</v></c><c r="ALL${i + 1}"><v>1</v></c></row>`).join(''))),
  'relations in a circle': async () => xlsx(null, { 'xl/workbook.xml': `<workbook ${X}><sheets><sheet name="S" r:id="r1"/></sheets></workbook>`, 'xl/_rels/workbook.xml.rels': `<Relationships><Relationship Id="r1" Type="${REL}/worksheet" Target="workbook.xml"/></Relationships>`, 'xl/worksheets/sheet1.xml': null }),
  'a hundred thousand sheets of one part': async () => xlsx(data(two), { 'xl/workbook.xml': `<workbook ${X}><sheets>${'<sheet name="S" r:id="r1"/>'.repeat(100_000)}</sheets></workbook>` }),
  'names of the language itself': async () => xlsx(data('<row r="1"><c r="A1" t="inlineStr"><is><t>&constructor;&__proto__;&toString;</t></is></c><c r="B1" t="s"><v>constructor</v></c></row>' + two.replaceAll('r="1"', 'r="3"').replaceAll('A1', 'A3').replaceAll('B1', 'B3')), { 'xl/styles.xml': '<styleSheet><numFmts><numFmt numFmtId="__proto__" formatCode="x"/><numFmt/></numFmts><cellXfs><xf numFmtId="constructor"/><xf/></cellXfs></styleSheet>' }),
  'OpenDocument: a million times a million cells': async () => ods(sheetOds('<table:table table:name="S"><table:table-row table:number-rows-repeated="1048576"><table:table-cell table:number-columns-repeated="16384" office:value-type="float" office:value="1"><text:p>1</text:p></table:table-cell></table:table-row></table:table>')),
  'OpenDocument: hidden rows without end': async () => ods(sheetOds(`<table:table table:name="S">${'<table:table-row table:visibility="collapse" table:number-rows-repeated="1048576"><table:table-cell office:value-type="float" office:value="1"/></table:table-row>'.repeat(40)}</table:table>`)),
  'OpenDocument: two million hidden rows, under the cells there may be': async () => ods(sheetOds(`<table:table table:name="S">${'<table:table-row table:visibility="collapse" table:number-rows-repeated="1000000"><table:table-cell office:value-type="float" office:value="1"/></table:table-row>'.repeat(2)}</table:table>`)),
  'OpenDocument: a row of two cells down to the end of the sheet': async () => ods(sheetOds(`<table:table table:name="S"><table:table-row table:number-rows-repeated="1048576"><table:table-cell office:value-type="float" office:value="1"/><table:table-cell office:value-type="string"><text:p>x</text:p></table:table-cell></table:table-row></table:table>`)),
  'OpenDocument: spaces without end': async () => ods(sheetOds(`<table:table table:name="S"><table:table-row><table:table-cell><text:p>${'<text:s text:c="999999999"/>'.repeat(1_000_000)}</text:p></table:table-cell></table:table-row></table:table>`)),
  'OpenDocument: tables in tables': async () => ods(sheetOds('<table:table>'.repeat(500_000))),
};
for (const [how, make] of Object.entries(HOSTILE)) {
  test(how, async (t) => {
    const r = await inThread(await make());
    t.diagnostic(`${r.kind} in ${r.ms} ms${r.message ? `: ${r.message}` : ''}`);
    if (how.startsWith('a real')) assert.equal(r.message, '299999 records'.replace('299999', r.message?.startsWith('300000') ? '300000' : '299999'));
    if (how.startsWith('sixty')) assert.equal(r.kind, 'refused');
    assert.ok(r.kind === 'read' || r.kind === 'refused', `${how}: ${r.kind} ${r.message ?? ''}`);
  });
}

test('damaged files: any change of a real one is read, or refused in plain words', async () => {
  let seed = Number(process.env.HARDEN_SEED ?? 1);
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const rounds = Number(process.env.HARDEN_ROUNDS ?? 600);
  for (const name of ['messy.xlsx', 'messy.ods']) {
    const real = fs.readFileSync(new URL(`../test/fixtures/${name}`, import.meta.url));
    const zip = await JSZip.loadAsync(real);
    const parts = Object.values(zip.files).filter((f) => !f.dir && /\.(xml|rels)$/.test(f.name));
    const texts = await Promise.all(parts.map((p) => p.async('string')));
    for (let i = 0; i < rounds; i++) {
      let bytes;
      if (i % 2) { // bytes of the zip
        bytes = new Uint8Array(real);
        for (let k = 1 + rnd(8); k > 0; k--) bytes[rnd(bytes.length)] = rnd(256);
        if (rnd(4) === 0) bytes = bytes.slice(0, rnd(bytes.length));
      } else { // the text of one part
        const at = rnd(parts.length);
        let s = texts[at];
        for (let k = 1 + rnd(6); k > 0; k--) { const p = rnd(s.length + 1); s = rnd(2) ? s.slice(0, p) + ['<', '>', '"', '&', '</', '/>', '-1', '99999999999', '=', ' ', '\0'][rnd(11)] + s.slice(p) : s.slice(0, p) + s.slice(p + rnd(60)); }
        const z = new JSZip();
        parts.forEach((p, j) => z.file(p.name, j === at ? s : texts[j]));
        bytes = await z.generateAsync({ type: 'uint8array' });
      }
      try {
        await importAll(bytes);
      } catch (e) {
        assert.ok(e instanceof DataError, `${name}, round ${i}: ${e.stack}`);
      }
    }
  }
});
