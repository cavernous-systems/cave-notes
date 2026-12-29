import { DataError, findTables, firstRows, openWorkbook, parseRange, rangeText, readTable, tableCsv, type CellRange, type FoundTable, type Sheet, type SheetTable, type TableNotes, type WorkbookSheet } from '@cave-notes/core-data/spreadsheet';
import type { JSX } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useState } from 'preact/hooks';
import { Modal } from '../components/Dialogs';
import type { Controller } from '../controller';

/**
 * Taking a table out of an Excel or OpenDocument file: choose the sheet, and see what of it will be read. Where the table is and
 * which row names its columns is guessed (see core-data's sheet-table.js); everything guessed can be changed, and what is left
 * out is said.
 */

export const SPREADSHEET_ACCEPT = '.xlsx,.xlsm,.ods,.xls';
/** Files to open as a spreadsheet; those that cannot be read (.xls) are told apart when they are opened, with what to do. */
export const looksLikeSpreadsheet = (name: string): boolean => /\.(xls|xlsx|xlsm|xlsb|xltx|ods|ots)$/i.test(name);

/** A spreadsheet that was opened, and the first sheet worth showing. */
export interface OpenBook { fileName: string; sheets: WorkbookSheet[]; start: number }

export async function openBook(file: File): Promise<OpenBook> {
  // asked before the file is read: it is all held in memory
  if (file.size > 50 * 1024 * 1024) throw new Error('The file is larger than 50 MB, which is the most that can be imported.');
  const sheets = await openWorkbook(new Uint8Array(await file.arrayBuffer()));
  let start = Math.max(0, sheets.findIndex((s) => !s.hidden));
  for (const [i, s] of sheets.entries()) {
    if (s.hidden) continue;
    if ((await s.read()).rows.size > 0) { start = i; break; }
  }
  return { fileName: file.name, sheets, start };
}

/** What was chosen: the table, and a name for it. */
export interface PickedTable { name: string; table: SheetTable }
export const pickedCsv = (p: PickedTable): string => tableCsv(p.table);
/** The formats of its columns, as a view writes them. */
export const pickedFormats = (p: PickedTable): Record<string, string> => Object.fromEntries(p.table.columns.flatMap((c) => (c.format ? [[c.name.toLowerCase(), c.format]] : [])));

const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString()} ${n === 1 ? one : many}`;
/** `row 4`, `rows 4, 9 and 12`, and no more than a few of them. */
function rowList(rows: number[]): string {
  if (rows.length === 1) return `row ${rows[0]}`;
  if (rows.length > 6) return `rows ${rows.slice(0, 5).join(', ')} and ${rows.length - 5} more`;
  return `rows ${rows.slice(0, -1).join(', ')} and ${rows[rows.length - 1]}`;
}

interface Choice { range: CellRange; headerRows: number }
type Extras = { sideways: boolean; keepTotals: boolean; keepHeadings: boolean | undefined; keepHidden: boolean };
const EXTRAS: Extras = { sideways: false, keepTotals: false, keepHeadings: undefined, keepHidden: true };

export function SheetPicker({ book, onPick }: { book: OpenBook; /** the table as chosen now, or null while there is none */ onPick: (p: PickedTable | null) => void }): JSX.Element {
  const [at, setAt] = useState(book.start);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [tables, setTables] = useState<FoundTable[]>([]);
  const [tableAt, setTableAt] = useState(0);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [cells, setCells] = useState('');
  const [extras, setExtras] = useState<Extras>(EXTRAS);
  const [error, setError] = useState<string | null>(null);

  const take = (t: FoundTable | undefined): void => {
    setChoice(t ? { range: t.range, headerRows: t.headerRows } : null);
    setCells(t ? rangeText(t.range) : '');
    setExtras(EXTRAS);
  };
  useEffect(() => {
    let live = true;
    setSheet(null);
    setError(null);
    // (looking for the tables can fail as well as reading: a sheet can turn out to be too large only then)
    book.sheets[at]!.read().then((s) => ({ s, found: findTables(s) })).then(
      ({ s, found }) => {
        if (!live) return;
        setSheet(s);
        setTables(found);
        setTableAt(0);
        take(found[0]);
      },
      (e: unknown) => {
        if (!live) return;
        setTables([]);
        take(undefined);
        setError(e instanceof DataError ? e.message : 'This sheet could not be read. The file may be damaged.');
      },
    );
    return () => { live = false; };
  }, [book, at]);

  const [table, unread] = useMemo((): [SheetTable | null, string | null] => {
    if (!sheet || !choice) return [null, null];
    try {
      return [readTable(sheet, choice.range, { headerRows: choice.headerRows, ...extras }), null];
    } catch (e) {
      return [null, e instanceof DataError ? e.message : 'This table could not be read. The file may be damaged.'];
    }
  }, [sheet, choice, extras]);
  const usable = !!table && table.columns.length > 0 && table.records.length > 0;
  // (before anything can be clicked: the button must not go on with a table that is no longer chosen)
  useLayoutEffect(() => {
    const base = book.fileName.replace(/\.[^.]+$/, '');
    onPick(usable && !error ? { name: book.sheets.filter((s) => !s.hidden).length > 1 ? `${base} - ${book.sheets[at]!.name}` : base, table: table! } : null);
  }, [table, usable, error]);

  const heads = useMemo(() => (sheet && choice ? firstRows(sheet, choice.range, choice.range.r1) : []), [sheet, choice?.range]);
  const setHeader = (value: string): void => {
    if (!choice) return;
    if (value === 'none') return setChoice({ ...choice, headerRows: 0 });
    const row = Number(value);
    const t = tables[tableAt];
    // the guess again when its row is chosen again (names over two rows)
    const range = { ...choice.range, r1: row, r2: Math.max(row, choice.range.r2) };
    setChoice({ range, headerRows: t && t.range.r1 === row && t.headerRows > 0 ? t.headerRows : 1 });
    setCells(rangeText(range));
  };
  const setRange = (text: string): void => {
    setCells(text);
    if (!sheet || !choice) return;
    const range = parseRange(sheet, text);
    if (!range) return setError('Write the cells as in a spreadsheet, such as B3:F40.');
    setError(null);
    setChoice({ range, headerRows: choice.headerRows === 0 ? 0 : range.r1 === choice.range.r1 ? choice.headerRows : 1 });
  };
  const n = table?.notes;

  return (
    <div class="sheet-pick" data-sheet-pick>
      <div class="sheet-fields">
        <label>
          <span>Sheet</span>
          <select class="vb-input" data-sheet value={at} onChange={(e) => setAt(Number((e.currentTarget as HTMLSelectElement).value))}>
            {book.sheets.map((s, i) => <option key={i} value={i}>{s.name}{s.hidden ? ' (hidden)' : ''}</option>)}
          </select>
        </label>
        {tables.length > 1 && (
          <label>
            <span>Table</span>
            <select class="vb-input" data-sheet-table value={tableAt} onChange={(e) => { const i = Number((e.currentTarget as HTMLSelectElement).value); setTableAt(i); setError(null); take(tables[i]); }}>
              {tables.map((t, i) => <option key={i} value={i}>{t.name ?? `Table ${i + 1}`} ({rangeText(t.range)})</option>)}
            </select>
          </label>
        )}
        {choice && !extras.sideways && (
          <label>
            <span>Column names</span>
            <select class="vb-input" data-sheet-header value={choice.headerRows === 0 ? 'none' : choice.range.r1} onChange={(e) => setHeader((e.currentTarget as HTMLSelectElement).value)}>
              {heads.map((h) => {
                const two = choice.headerRows > 1 && h.row === choice.range.r1;
                return <option key={h.row} value={h.row}>{two ? `Rows ${h.row + 1} to ${h.row + choice.headerRows}` : `Row ${h.row + 1}`}: {h.texts.slice(0, 4).join(' · ').slice(0, 60)}</option>;
              })}
              <option value="none">There are none</option>
            </select>
          </label>
        )}
        {choice && (
          <label>
            <span>Cells</span>
            <input type="text" class="vb-input" data-sheet-cells value={cells} spellcheck={false} title="Which cells to import, such as B3:F40" onInput={(e) => setRange((e.currentTarget as HTMLInputElement).value)} />
          </label>
        )}
      </div>
      {(error ?? unread) ? <p class="field-error" role="alert">{error ?? unread}</p>
        : !sheet ? <p class="sheet-note">Reading the sheet…</p>
        : !usable ? <p class="sheet-note" data-sheet-empty>{tables.length === 0 ? 'This sheet is empty.' : 'There are no records in these cells.'}</p>
        : (
          <div class="sheet-preview" data-sheet-preview tabIndex={0} aria-label="The first records">
            <table>
              <thead><tr>{table!.columns.map((c) => <th key={c.name}>{c.name}</th>)}</tr></thead>
              <tbody>{table!.records.slice(0, 6).map((r, i) => <tr key={i}>{r.map((v, k) => <td key={k} title={v}>{v}</td>)}</tr>)}</tbody>
            </table>
          </div>
        )}
      {table && !error && usable && <p class="sheet-count" data-sheet-count>{plural(table.records.length, 'record')}, {plural(table.columns.length, 'column')}{table.records.length > 6 ? '. The first 6 are shown.' : '.'}</p>}
      {n && !error && <Notes notes={n} extras={extras} set={(p) => setExtras({ ...extras, ...p })} />}
    </div>
  );
}

/** What is odd about the sheet and what was done about it; what can go either way has a box to tick. */
function Notes({ notes: n, extras, set }: { notes: TableNotes; extras: Extras; set: (p: Partial<Extras>) => void }): JSX.Element {
  const box = (id: string, checked: boolean, change: (on: boolean) => void, text: string): JSX.Element => (
    <label class="csv-option"><input type="checkbox" data-sheet-option={id} checked={checked} onChange={(e) => change((e.currentTarget as HTMLInputElement).checked)} /> {text}</label>
  );
  const out = n.headingsOut ?? 0;
  const said = [
    n.outside > 0 && `${plural(n.outside, 'row')} outside these cells ${n.outside === 1 ? 'is' : 'are'} not imported, such as titles and notes.`,
    n.repeated.length > 0 && `The column names come again in ${rowList(n.repeated)}: left out.`,
    n.filled > 0 && `Merged cells: their value is repeated in ${plural(n.filled, 'cell')}.`,
    n.unnamed > 0 && `${plural(n.unnamed, 'column has', 'columns have')} no name, so ${n.unnamed === 1 ? 'it gets' : 'they get'} a number.`,
    n.links > 0 && `${plural(n.links, 'cell has a link', 'cells have links')}: only the text is kept.`,
  ].filter((x): x is string => !!x);
  const warn = [
    n.uncalculated > 0 && `${plural(n.uncalculated, 'formula has', 'formulas have')} no saved result and ${n.uncalculated === 1 ? 'is' : 'are'} left empty. Open the file in Excel or LibreOffice, save it, and import it again.`,
    n.errors > 0 && `${plural(n.errors, 'cell holds an error', 'cells hold errors')} such as #N/A: left empty.`,
  ].filter((x): x is string => !!x);
  return (
    <div class="sheet-notes">
      {n.totals.length > 0 && box('totals', !extras.keepTotals, (on) => set({ keepTotals: !on }), `Leave out ${n.totals.length === 1 ? 'the line of totals' : 'the lines of totals'} (${rowList(n.totals)})`)}
      {n.headings.length > 0 && box('headings', out === n.headings.length, (on) => set({ keepHeadings: !on }), `Leave out lines with a single filled cell (${rowList(n.headings)})${out > 0 && out < n.headings.length ? `; ${out} merged across ${out === 1 ? 'is' : 'are'} left out already` : ''}`)}
      {n.hidden > 0 && box('hidden', extras.keepHidden, (on) => set({ keepHidden: on }), `Include ${plural(n.hidden, 'hidden row or column', 'hidden rows and columns')}`)}
      {box('sideways', extras.sideways, (on) => set({ sideways: on, keepHeadings: undefined }), 'Each record is a column, not a row')}
      {warn.map((t) => <p key={t} class="csv-warn">{t}</p>)}
      {said.map((t) => <p key={t} class="sheet-note">{t}</p>)}
    </div>
  );
}

/** Choose a table to go on with (notes made from a spreadsheet: the columns are asked about next). */
export function SheetDialog({ ctl, book, next }: { ctl: Controller; book: OpenBook; next: (p: PickedTable) => void }): JSX.Element {
  const [picked, setPicked] = useState<PickedTable | null>(null);
  return (
    <Modal title={`Import ${book.fileName}`} onClose={() => ctl.closeDialog()} wide>
      <div class="csv-body"><SheetPicker book={book} onPick={setPicked} /></div>
      <div class="dialog-actions">
        <button class="pill-button" onClick={() => ctl.closeDialog()}>Cancel</button>
        <button class="pill-button suggested" data-sheet-next disabled={!picked} onClick={() => picked && next(picked)}>Next</button>
      </div>
    </Modal>
  );
}
