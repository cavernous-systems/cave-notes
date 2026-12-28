export class DataError extends Error {}
export const SPREADSHEET_EXTENSIONS: string[];
export function isSpreadsheet(file: string): boolean;

/** The cells of a sheet; only the functions below look inside. */
export interface Sheet { readonly name: string; readonly hidden: boolean; readonly rows: ReadonlyMap<number, unknown[]> }
export interface WorkbookSheet { name: string; hidden: boolean; read(): Promise<Sheet> }
export function openWorkbook(bytes: Uint8Array): Promise<WorkbookSheet[]>;

/** Rows and columns from 0, both ends included. */
export interface CellRange { r1: number; c1: number; r2: number; c2: number }
export interface FoundTable { /** the name the file gives it, when it is a table of the file's own */ name: string | null; range: CellRange; headerRows: number }
export function findTables(sheet: Sheet): FoundTable[];
export function rangeText(range: CellRange): string;
export function parseRange(sheet: Sheet, text: string): CellRange | null;
export function firstRows(sheet: Sheet, cols: { c1: number; c2: number }, near?: number, most?: number): Array<{ row: number; texts: string[] }>;

export interface TableOptions { headerRows?: number; sideways?: boolean; keepTotals?: boolean; keepHeadings?: boolean; keepHidden?: boolean }
/** What was left out or changed; lists hold row numbers as the sheet shows them (from 1). */
export interface TableNotes {
  totals: number[];
  /** lines with a single filled cell; `headingsOut` of them were left out */
  headings: number[];
  headingsOut?: number;
  repeated: number[];
  hidden: number;
  filled: number;
  errors: number;
  uncalculated: number;
  links: number;
  outside: number;
  unnamed: number;
}
export interface SheetTable { columns: Array<{ name: string; /** a view's `formats` entry that draws it as the sheet does */ format: string | null }>; records: string[][]; notes: TableNotes }
export function readTable(sheet: Sheet, range: CellRange, options?: TableOptions): SheetTable;
export function tableCsv(table: { columns: Array<{ name: string }>; records: string[][] }): string;
