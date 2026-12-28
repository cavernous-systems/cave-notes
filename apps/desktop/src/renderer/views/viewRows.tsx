import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Modal } from '../components/Dialogs';
import { Icon } from '../components/icons';
import type { Controller, DialogSpec } from '../controller';
import { SPREADSHEET_ACCEPT, SheetPicker, looksLikeSpreadsheet, openBook, pickedCsv, pickedFormats, type OpenBook, type PickedTable } from './sheetPick';

/** Where the rows of a view come from, as chosen in the dialog below. */
export type RowsChoice =
  | { kind: 'pages' }
  /** a data file the workspace has, by its path from the top */
  | { kind: 'have'; path: string }
  /** a file picked on this computer */
  | { kind: 'file'; file: File }
  /** a table taken out of a spreadsheet: it is saved as a CSV file of this name (without its ending) */
  | { kind: 'table'; name: string; csv: string; formats: Record<string, string> }
  /** a CSV file made now, with these columns */
  | { kind: 'new'; columns: string[] };

export type ViewRowsSpec = Extract<DialogSpec, { kind: 'view-rows' }>;

/** The files a view can show (the service checks again when one is copied in). */
export const DATA_FILE_ACCEPT = '.csv,.tsv,.json,.jsonl,.ndjson,.yaml,.yml';

/**
 * New View, and changing what an existing view shows: its sub-pages, or the records of a CSV (or other data) file, which can
 * be one the workspace has, one from this computer (a sheet of an Excel or OpenDocument file too), or a new one.
 */
export function ViewRowsDialog({ ctl, d }: { ctl: Controller; d: ViewRowsSpec }): JSX.Element {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Exclude<RowsChoice['kind'], 'table'>>(d.current !== null ? 'have' : d.name ? 'pages' : 'file');
  const [have, setHave] = useState<string[] | null>(null);
  const [path, setPath] = useState(d.current ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [book, setBook] = useState<OpenBook | null>(null);
  const [picked, setPicked] = useState<PickedTable | null>(null);
  const [look, setLook] = useState<'table' | 'gallery' | 'list'>('table');
  const [columns, setColumns] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nameBox = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  /** counts the files chosen: one that opens after another was chosen is forgotten */
  const asked = useRef(0);
  /** the name taken from the file chosen last */
  const given = useRef('');
  const columnsBox = useRef<HTMLInputElement>(null);
  useEffect(() => {
    nameBox.current?.focus();
    void ctl.dataFilePaths().then((files) => {
      setHave(files);
      setPath((p) => p || files[0] || '');
    });
  }, []);
  const choose = (k: typeof kind): void => {
    setKind(k);
    setError(null);
  };
  const take = (f: File | undefined): void => {
    if (!f) return;
    setFile(f);
    setBook(null);
    setPicked(null);
    choose('file');
    if (looksLikeSpreadsheet(f.name)) {
      const mine = ++asked.current;
      openBook(f).then(
        (b) => mine === asked.current && setBook(b),
        (e: unknown) => mine === asked.current && (setFile(null), setError(e instanceof Error ? e.message : String(e))),
      );
    } else asked.current++;
    // the file's name is a good name for the view, until another is typed
    const own = f.name.replace(/\.[^.]+$/, '');
    if (d.name) setName((n) => (n.trim() && n !== given.current ? n : own));
    given.current = own;
  };
  const submit = async (): Promise<void> => {
    if (busy) return;
    if (d.name && !name.trim()) return setError('Enter a name.');
    let rows: RowsChoice;
    if (kind === 'have') {
      if (!path) return setError('Choose a file.');
      rows = { kind, path };
    } else if (kind === 'file') {
      if (!file) return setError('Choose a file first.');
      if (looksLikeSpreadsheet(file.name)) {
        if (!picked) return setError(book ? 'Choose a sheet with a table in it.' : 'The spreadsheet is still being read.');
        rows = { kind: 'table', name: picked.name, csv: pickedCsv(picked), formats: pickedFormats(picked) };
      } else rows = { kind, file };
    } else if (kind === 'new') {
      const cols = columns.split(',').map((c) => c.trim()).filter(Boolean);
      if (cols.length === 0) return setError('Write at least one column name.');
      if (new Set(cols.map((c) => c.toLowerCase())).size < cols.length) return setError('Two columns have the same name.');
      rows = { kind, columns: cols };
    } else rows = { kind };
    setBusy(true);
    const err = await d.submit(name.trim(), rows, look);
    setBusy(false);
    if (err) setError(err);
    else if (ctl.dialog.value === d) ctl.dialog.value = null;
  };
  const onEnter = (e: KeyboardEvent): void => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    void submit();
  };
  const option = (k: typeof kind, label: string, detail: string, more?: JSX.Element, off = false): JSX.Element => (
    <div class={`rows-option ${kind === k ? 'on' : ''}`}>
      <label>
        <input type="radio" name="view-rows" value={k} checked={kind === k} disabled={off} onChange={() => { choose(k); if (k === 'new') setTimeout(() => columnsBox.current?.focus(), 0); }} />
        <span><span>{label}</span><small>{detail}</small></span>
      </label>
      {kind === k && more}
    </div>
  );
  return (
    <Modal title={d.title} onClose={() => ctl.closeDialog()} wide={kind === 'file' && book !== null}>
      <div class="rows-body">
      {d.body && <p class="dialog-body">{d.body}</p>}
      {d.name && (
        <label class="field">
          <span>Name</span>
          <input ref={nameBox} type="text" data-view-name value={name} spellcheck={false} onInput={(e) => { setName((e.currentTarget as HTMLInputElement).value); setError(null); }} onKeyDown={onEnter} />
        </label>
      )}
      {d.name && (
        <label class="field rows-look">
          <span>Show as</span>
          <select class="vb-input" data-view-look value={look} onChange={(e) => setLook((e.currentTarget as HTMLSelectElement).value as typeof look)}>
            <option value="table">Table</option>
            <option value="gallery">Gallery of cards</option>
            <option value="list">List</option>
          </select>
        </label>
      )}
      <fieldset
        class="rows-choice"
        onDragOver={(e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); }}
        onDrop={(e) => { const f = e.dataTransfer?.files?.[0]; if (!f) return; e.preventDefault(); e.stopPropagation(); take(f); }}
      >
        <legend>What it shows</legend>
        {option('pages', 'Pages', d.name ? 'The pages you make under this view' : 'The pages under this one')}
        {option('file', 'A spreadsheet or CSV file from this computer', 'Excel (.xlsx), OpenDocument (.ods), CSV and other data files. It is copied beside your notes; a sheet of a spreadsheet becomes a CSV file.', (
          <><div class="rows-more">
            <button type="button" class="pill-button small" data-pick-file onClick={() => picker.current?.click()}><Icon name="upload" size={12} /> {file ? 'Choose another…' : 'Choose a file…'}</button>
            <span class="rows-file">{file ? file.name : 'or drop one here'}</span>
          </div>
          {file && looksLikeSpreadsheet(file.name) && !book && !error && <p class="sheet-note">Reading the spreadsheet…</p>}
          {book && <SheetPicker key={book.fileName} book={book} onPick={(p) => { setPicked(p); if (p) setError(null); }} />}</>
        ))}
        {option('have', 'A file in this workspace', have?.length === 0 ? 'There are no CSV or other data files in it yet' : 'CSV, TSV, JSON or YAML', (
          <div class="rows-more">
            <select aria-label="File" data-have-file value={path} onChange={(e) => { setPath((e.currentTarget as HTMLSelectElement).value); setError(null); }}>
              {path && !have?.includes(path) && <option value={path}>{path}</option>}
              {(have ?? []).map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
          </div>
        ), have?.length === 0 && !path)}
        {option('new', 'A new CSV file', 'An empty one, to fill in from the view', (
          <label class="rows-more">
            <span class="rows-file">Columns</span>
            <input ref={columnsBox} type="text" data-new-columns placeholder="title, group, date" value={columns} spellcheck={false} onInput={(e) => { setColumns((e.currentTarget as HTMLInputElement).value); setError(null); }} onKeyDown={onEnter} />
          </label>
        ))}
        <input ref={picker} type="file" accept={`${SPREADSHEET_ACCEPT},${DATA_FILE_ACCEPT}`} hidden data-rows-file onChange={(e) => { const el = e.currentTarget as HTMLInputElement; take(el.files?.[0]); el.value = ''; }} />
      </fieldset>
      </div>
      {error && <p class="field-error" role="alert">{error}</p>}
      <div class="dialog-actions">
        <button class="pill-button" onClick={() => ctl.closeDialog()}>Cancel</button>
        <button class="pill-button suggested" data-rows-ok disabled={busy} onClick={() => void submit()}>{d.confirm}</button>
      </div>
    </Modal>
  );
}
