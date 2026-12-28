// Excel and OpenDocument workbooks as tables (apart from index.js, so that what only reads data files does not load the unzipping).
export { DataError } from './values.js';
export { SPREADSHEET_EXTENSIONS, isSpreadsheet, openWorkbook } from './workbook.js';
export { findTables, firstRows, parseRange, rangeText, readTable, tableCsv } from './sheet-table.js';
