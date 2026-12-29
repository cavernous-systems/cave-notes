// Imports one file in a thread of its own (see spreadsheet.harden.js).
import { parentPort, workerData } from 'node:worker_threads';
import { findTables, firstRows, openWorkbook, readTable, tableCsv } from '../src/spreadsheet.js';
try {
  let cells = 0;
  for (const s of (await openWorkbook(workerData)).slice(0, 1)) {
    const sheet = await s.read();
    for (const t of findTables(sheet).slice(0, 1)) {
      firstRows(sheet, t.range, t.range.r1);
      const table = readTable(sheet, t.range, { headerRows: t.headerRows });
      cells += table.records.length;
      tableCsv(table);
    }
  }
  parentPort.postMessage({ kind: 'read', message: `${cells} records` });
} catch (e) {
  parentPort.postMessage({ kind: e?.name === 'DataError' || e?.constructor?.name === 'DataError' ? 'refused' : 'broke', message: String(e?.message).slice(0, 200) });
}
