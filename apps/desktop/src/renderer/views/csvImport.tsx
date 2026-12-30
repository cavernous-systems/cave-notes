import {
  IMPORT_KINDS, addSchemaChoices, addSchemaEntry, cardColumnsOf, choicesAfter, csvRecords, importedPageText, kindOfProperty, newPageDefaults, planImport, propertyName, recordValues, schemaDefForImport, withMisfits,
  type ColumnPlan, type ImportKind, type ImportTarget, type KnownProperty, type Row, type ViewConfig,
} from '@cave-notes/ui-views';
import type { JSX } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import type { Controller } from '../controller';
import { stripExt } from '../paths';
import type { DataSource } from '../../shared/api';
import { Modal } from '../components/Dialogs';
import { looksLikeSpreadsheet, openBook } from './sheetPick';

/**
 * Importing a CSV file (or a sheet of a spreadsheet) into a view, and making the records of a view's data file into notes: a dialog shows, for every column, where it goes (the title, a property the workspace
 * has, a new property, or nowhere) and what kind of values it holds, all guessed (see ui-views' importCsv.ts) and all
 * changeable, with a preview of the first pages. Rows whose title is a page the view shows already are asked about, every time.
 */

/** Most rows one import makes into pages. */
const MOST_ROWS = 2000;

/** Most records of a data file made into notes at once: it is all of them or none, so that nothing is left behind. */
const MOST_NOTES = 5000;

export type DuplicateChoice = 'update' | 'skip' | 'new';
interface ImportOptions { duplicates: DuplicateChoice; addChoices: boolean; /** what becomes of the data file the records came from */ file?: 'keep' | 'trash' }

export interface CsvImportJob {
  fileName: string;
  columns: string[];
  records: Array<Record<string, string>>;
  plans: ColumnPlan[];
  known: KnownProperty[];
  /** the pages the view shows already: title in lower case → path */
  existing: Map<string, string>;
  hideTitle: boolean;
  /** the records of a data file become notes (and the view shows those) */
  convert?: boolean;
  run: (plans: ColumnPlan[], opts: ImportOptions) => Promise<void>;
}

/** What the import needs of the view it goes into. */
export interface ImportView {
  query: string;
  config: ViewConfig;
  /** change the view's settings (its columns, for a view that was empty) */
  update: (patch: { columns: string[]; cardColumns?: string[] }) => void;
}

/** Every record of a query (to tell which rows of the file are pages the view has already). */
async function everyRow(ctl: Controller, query: string): Promise<Row[]> {
  const all: Row[] = [];
  for (let off = 0; off < 20000; off += 1000) {
    const r = await ctl.queryView(query, null, 1000, off);
    all.push(...(r.rows as Row[]));
    if (r.rows.length < 1000 || (r.total !== null && all.length >= r.total)) break;
  }
  return all;
}

/** Read the file, guess, and open the dialog. */
export async function startCsvImport(ctl: Controller, file: File, view: ImportView): Promise<void> {
  if (looksLikeSpreadsheet(file.name)) {
    try {
      const book = await openBook(file);
      ctl.dialog.value = { kind: 'sheet-pick', book, next: ({ name, table }) => {
        const columns = table.columns.map((c) => c.name);
        void planCsvImport(ctl, name, columns, table.records.map((r) => Object.fromEntries(r.flatMap((v, i) => (v === '' ? [] : [[columns[i]!, v]])))), view);
      } };
    } catch (e) {
      ctl.toast(e instanceof Error ? e.message : String(e));
    }
    return;
  }
  const { columns, records } = csvRecords(await file.text());
  await planCsvImport(ctl, file.name, columns, records, view);
}

/** The properties the workspace has. */
async function knownProperties(ctl: Controller): Promise<KnownProperty[]> {
  await ctl.ensureFacetKeys();
  return ctl.facetKeys.value.filter((k) => k.declared || k.pages > 0).map((k) => ({ key: k.key, type: k.type, ...(k.declared ? { declared: true } : {}), ...(k.person ? { person: true } : {}), ...(k.schemaType ? { schemaType: k.schemaType } : {}), ...(k.list ? { list: true } : {}), ...(k.values ? { values: k.values } : {}) }));
}

async function planCsvImport(ctl: Controller, fileName: string, columns: string[], records: Array<Record<string, string>>, view: ImportView): Promise<void> {
  if (records.length === 0 || columns.length === 0) {
    ctl.toast('That file has no records.');
    return;
  }
  const known = await knownProperties(ctl);
  const rows = view.query.trim() ? await everyRow(ctl, view.query) : [];
  // a property some page of the view holds several values of is a list there, declared or not
  const lists = new Set(rows.flatMap((r) => Object.entries(r.attrs).filter(([, v]) => v.length > 1).map(([k]) => k)));
  for (const k of known) if (lists.has(k.key)) k.list = true;
  const existing = new Map(rows.filter((r) => !r.workspace && !r.isVirtual).map((r) => [r.title.trim().toLowerCase(), r.path]));
  const hideTitle = view.config.hideTitle === true;
  const job: CsvImportJob = {
    fileName,
    columns,
    records,
    plans: planImport(columns, records, known, { hideTitle }),
    known,
    existing,
    hideTitle,
    run: (plans, opts) => runImport(ctl, job, plans, opts, view, rows.length === 0),
  };
  ctl.dialog.value = { kind: 'csv-import', job };
}

/** Put the new properties, and new choices of the existing ones, into the workspace's schema in one change. */
async function declareProperties(ctl: Controller, job: CsvImportJob, plans: ColumnPlan[], addChoices: boolean): Promise<void> {
  const valuesOf = (p: ColumnPlan): string[] => job.records.map((r) => r[p.column] ?? '');
  const sections = await ctl.loadWorkspaceYaml();
  let schema = sections.schema;
  let changed = false;
  const use = (next: string | null): void => {
    if (next !== null) {
      schema = next;
      changed = true;
    }
  };
  for (const p of plans) {
    if (p.target.to === 'new') {
      use(addSchemaEntry(schema, p.target.name, schemaDefForImport(p.kind, choicesAfter(p, valuesOf(p)))));
      if (p.endTo) use(addSchemaEntry(schema, p.endTo, { type: 'date' }));
    } else if (p.target.to === 'existing' && addChoices && (p.kind === 'select' || p.kind === 'multiselect')) {
      use(addSchemaChoices(schema, p.target.name, choicesAfter(p, valuesOf(p))));
    }
  }
  if (changed) {
    const r = await ctl.saveWorkspaceYaml('schema', schema);
    if (!r.ok) ctl.toast(`The new properties could not be added to the workspace's schema (${r.error}); the pages are made anyway.`);
  }
}

/** The properties the columns go to, in the file's order. */
const namesOf = (plans: ColumnPlan[]): string[] => plans.flatMap((p) => (p.target.to === 'new' || p.target.to === 'existing' ? [p.target.name, ...(p.endTo ? [p.endTo] : [])] : []));

async function runImport(ctl: Controller, job: CsvImportJob, plans: ColumnPlan[], opts: ImportOptions, view: ImportView, wasEmpty: boolean): Promise<void> {
  // 1. the properties
  await declareProperties(ctl, job, plans, opts.addChoices);

  // 2. the pages
  const defaults = newPageDefaults(view.query);
  const made: string[] = [];
  const fresh: Array<{ title: string; content: string }> = [];
  let updated = 0;
  let skipped = 0;
  const rows = job.records.slice(0, MOST_ROWS);
  await ctl.withBusy(`Importing ${job.fileName}`, async (set) => {
    await ctl.inAttributeGroup(async () => {
      for (let i = 0; i < rows.length; i++) {
        set(i / rows.length);
        const { title, values } = recordValues(plans, rows[i]!, opts.addChoices);
        if (!title && !job.hideTitle) {
          skipped++;
          continue;
        }
        const same = title ? job.existing.get(title.toLowerCase()) : undefined;
        if (same && opts.duplicates === 'skip') {
          skipped++;
          continue;
        }
        if (same && opts.duplicates === 'update') {
          for (const [k, v] of Object.entries(values)) await ctl.setPageAttribute(same, k, v);
          updated++;
          continue;
        }
        const text = importedPageText(title, { ...defaults.attrs, ...values }, !job.hideTitle);
        if (job.hideTitle) await ctl.createViewPage(title, text, defaults.under, { numbered: true, startAt: i + 1, quiet: true, collect: made });
        else fresh.push({ title, content: text });
      }
      if (fresh.length > 0) made.push(...(await ctl.createImportedPages(defaults.under, fresh, set)));
    });
  }, 0);
  await ctl.showMade(made);
  ctl.viewTick.value++;

  // 3. a view that had nothing in it shows the imported columns, in the file's order; one with its own list gets the new ones
  const names = namesOf(plans);
  if (wasEmpty) view.update({ columns: [...(job.hideTitle ? [] : ['title']), ...names], ...(view.config.type === 'gallery' && !view.config.cardColumns && names.length > cardColumnsOf(names).length ? { cardColumns: cardColumnsOf(names) } : {}) });
  else if (view.config.columns?.length) {
    const add = names.filter((n) => !view.config.columns!.some((c) => c.toLowerCase() === n.toLowerCase()));
    if (add.length > 0) view.update({ columns: [...view.config.columns, ...add] });
  }

  const parts = [`${made.length} ${made.length === 1 ? 'page' : 'pages'} made`];
  if (updated > 0) parts.push(`${updated} updated`);
  if (skipped > 0) parts.push(`${skipped} skipped`);
  if (job.records.length > MOST_ROWS) parts.push(`the last ${job.records.length - MOST_ROWS} rows left out (${MOST_ROWS} at most at a time)`);
  ctl.toast(`Imported ${job.fileName}: ${parts.join(', ')}.`, made.length > 0 || updated > 0 ? {
    label: 'Undo',
    run: () => void (async () => {
      if (updated > 0) await ctl.undoAttribute();
      if (made.length > 0) await ctl.trashMade(made);
    })(),
  } : undefined);
}

// ---------------------------------------------------------------- a data file into notes

/** What making notes needs of the view of a data file. */
export interface TableView {
  page: string;
  source: DataSource;
  /** the file by its path from the top of the workspace, its columns, and the one that names a record */
  file: string;
  columns: string[];
  titleColumn: string | null;
  /** whether the page has sub-pages already (the notes then get a page of their own to live under) */
  hasPages: boolean;
  /** the view's settings with the pages below `under` in place of the file: before and after */
  settings: (under: string, rename: (column: string) => string | null, all: string[]) => { before: string; after: string };
  update: (settings: string) => void;
}

/** Ask how the columns of a data file become properties, then make each record a note and let the view show those. */
export async function startTableToNotes(ctl: Controller, view: TableView): Promise<void> {
  const records: Array<Record<string, string>> = [];
  for (;;) {
    const r = await ctl.queryRecords(view.source, '', undefined, 1000, records.length);
    if (r.errors.length > 0) return void ctl.toast(r.errors.join(' '));
    if ((r.total ?? 0) > MOST_NOTES) return void ctl.toast(`This table has ${r.total!.toLocaleString()} records. At most ${MOST_NOTES.toLocaleString()} can be made into notes.`);
    records.push(...(r.rows as Row[]).map((row) => Object.fromEntries(Object.entries(row.attrs).map(([k, v]) => [k, v.map((x) => x.text).join(', ')]).filter(([, v]) => v !== ''))));
    if (r.rows.length < 1000) break;
  }
  if (records.length === 0) return void ctl.toast('That file has no records.');
  const known = await knownProperties(ctl);
  const job: CsvImportJob = {
    fileName: view.file.split('/').pop()!,
    columns: view.columns,
    records,
    plans: planImport(view.columns, records, known, { title: view.titleColumn, keepAll: true }),
    known,
    existing: new Map(),
    hideTitle: false,
    convert: true,
    run: (plans, opts) => runToNotes(ctl, job, plans, opts, view),
  };
  ctl.dialog.value = { kind: 'csv-import', job };
}

async function runToNotes(ctl: Controller, job: CsvImportJob, plans: ColumnPlan[], opts: ImportOptions, view: TableView): Promise<void> {
  await declareProperties(ctl, job, plans, opts.addChoices);
  const made: string[] = [];
  let holder: string | null = null;
  try {
    if (view.hasPages) holder = await ctl.makeHolder(view.page, job.fileName.replace(/\.[^.]+$/, ''));
    const under = stripExt(holder ?? view.page);
    const pages = job.records.map((record, i) => {
      const { title, values } = recordValues(plans, record, opts.addChoices);
      // every record becomes a note, one without a title too
      const name = title.replace(/\s+/g, ' ') || `Untitled ${i + 1}`;
      return { title: name, content: importedPageText(name, values) };
    });
    await ctl.withBusy(`Making notes from ${job.fileName}`, async (set) => { made.push(...(await ctl.createImportedPages(under, pages, set))); }, 0);
  } catch (e) {
    ctl.toast(e instanceof Error ? e.message : String(e));
  }
  const pages = [...made, ...(holder ? [holder] : [])];
  await ctl.showMade(pages);
  if (made.length !== job.records.length) {
    // the table stays as it is: nothing is lost when only some of the notes could be made
    ctl.toast(`Only ${made.length} of ${job.records.length} notes could be made, so the view still shows ${job.fileName}.`, pages.length > 0 ? { label: 'Remove them', run: () => void ctl.trashMade(pages) } : undefined);
    return;
  }

  // the view shows the notes now
  const to = new Map<string, string | null>();
  for (const p of plans) {
    const name = p.target.to === 'title' ? 'title' : p.target.to === 'skip' ? null : p.target.name;
    for (const k of [p.column.toLowerCase(), propertyName(p.column)]) if (!to.has(k)) to.set(k, name);
  }
  const { before, after } = view.settings(holder ? stripExt(holder) : '$this', (c) => to.get(c.trim().toLowerCase()) ?? null, namesOf(plans));
  view.update(after);
  ctl.record.value = null; // the record in the Preview pane was one of the file
  await ctl.flush(); // the view is saved before its file goes
  const gone = opts.file === 'trash' ? await ctl.trashDataFile(view.file) : null;
  ctl.toast(`Made ${made.length} ${made.length === 1 ? 'note' : 'notes'} from ${job.fileName}.${gone ? ' The file is in the trash.' : ''}`, {
    label: 'Undo',
    run: () => void (async () => {
      if (gone && !(await ctl.putFileBack(gone))) return ctl.toast(`${job.fileName} could not be taken out of the trash, so nothing was undone. Look in your file manager’s trash.`);
      if (!(await ctl.swapPageText(view.page, after, before))) return ctl.toast('The view was changed since, so this cannot be undone. The notes stay.');
      await ctl.trashMade(pages);
    })(),
  });
}

// ---------------------------------------------------------------- the dialog

const targetKey = (t: ImportTarget): string => (t.to === 'existing' ? `existing:${t.name}` : t.to === 'new' ? 'new' : t.to);

export function CsvImportDialog({ ctl, job }: { ctl: Controller; job: CsvImportJob }): JSX.Element {
  const [plans, setPlans] = useState<ColumnPlan[]>(job.plans);
  const [duplicates, setDuplicates] = useState<DuplicateChoice | null>(null);
  const [addChoices, setAddChoices] = useState(true);
  const [file, setFile] = useState<'keep' | 'trash' | null>(null);
  const [busy, setBusy] = useState(false);
  const valuesOf = (p: ColumnPlan): string[] => job.records.map((r) => r[p.column] ?? '');
  const declared = (name: string): boolean => !!job.known.find((k) => k.key === name)?.declared;

  const change = (i: number, next: Partial<ColumnPlan>): void => {
    setPlans((ps) => ps.map((p, k) => {
      if (k === i) return withMisfits({ ...p, ...next }, valuesOf({ ...p, ...next }));
      // there is one title column
      if (next.target?.to === 'title' && p.target.to === 'title') return { ...p, target: { to: 'new', name: propertyName(p.column) } };
      return p;
    }));
  };
  const setTarget = (i: number, value: string): void => {
    const p = plans[i]!;
    if (value === 'title' || value === 'skip') return change(i, { target: { to: value } });
    if (value === 'new') return change(i, { target: { to: 'new', name: propertyName(p.column) } });
    const name = value.slice('existing:'.length);
    const k = job.known.find((x) => x.key === name);
    if (!k) return;
    // a declared property keeps its kind; another keeps the kind chosen for the column
    if (k.declared) change(i, { target: { to: 'existing', name, sure: true }, kind: kindOfProperty(k), choices: [...(k.values ?? [])] });
    else change(i, { target: { to: 'existing', name, sure: true } });
  };
  const setKind = (i: number, kind: ImportKind): void => {
    const p = plans[i]!;
    // choices are worked out from the values when a column becomes a select
    const choices = kind === 'select' || kind === 'multiselect' ? choicesAfter({ ...p, kind, choices: [] }, valuesOf(p)) : [];
    change(i, { kind, choices });
  };

  const titleCol = plans.find((p) => p.target.to === 'title');
  const matches = useMemo(() => {
    if (!titleCol) return 0;
    return job.records.filter((r) => job.existing.has((r[titleCol.column] ?? '').trim().toLowerCase())).length;
  }, [titleCol?.column]);
  const preview = useMemo(() => job.records.slice(0, 3).map((r) => {
    const { title, values } = recordValues(plans, r, addChoices);
    return importedPageText(title, values, !job.hideTitle);
  }), [plans, addChoices]);
  const names = plans.flatMap((p) => (p.target.to === 'new' ? [p.target.name.trim()] : []));
  const clash = names.find((n, i) => n === '' || names.indexOf(n) !== i || job.known.some((k) => k.key.toLowerCase() === n.toLowerCase()));
  const noTitle = !job.hideTitle && !titleCol;
  const ready = !busy && !noTitle && !clash && (matches === 0 || duplicates !== null) && (!job.convert || file !== null);
  const count = job.convert ? job.records.length : Math.min(job.records.length, MOST_ROWS);
  const lost = job.convert ? plans.filter((p) => p.target.to === 'skip' && p.filled > 0).map((p) => p.column) : [];

  return (
    <Modal title={job.convert ? `Turn ${job.fileName} into Notes` : `Import ${job.fileName}`} onClose={() => !busy && ctl.closeDialog()} full>
      <div class="csv-body">
      <p class="dialog-body csv-intro">{job.records.length} {job.records.length === 1 ? 'row' : 'rows'}, one {job.convert ? 'note' : 'page'} each. Check what each column becomes; the guesses can be changed.</p>
      <div class="csv-scroll">
        <table class="csv-plan">
          <thead>
            <tr><th>Column</th><th>Goes to</th><th>Kind</th><th>Values</th></tr>
          </thead>
          <tbody>
            {plans.map((p, i) => (
              <tr key={p.column} class={p.target.to === 'skip' ? 'skipped' : ''} data-csv-column={p.column}>
                <td>
                  <strong>{p.column}</strong>
                  <div class="csv-samples">{p.samples.length ? p.samples.join(' · ') : <span class="vb-dim">empty</span>}</div>
                </td>
                <td>
                  <select aria-label={`Where ${p.column} goes`} value={targetKey(p.target)} onChange={(e) => setTarget(i, (e.currentTarget as HTMLSelectElement).value)}>
                    {!job.hideTitle && <option value="title">Page title</option>}
                    <option value="new">New property</option>
                    {job.known.length > 0 && (
                      <optgroup label="Existing property">
                        {job.known.map((k) => <option key={k.key} value={`existing:${k.key}`}>{k.key}</option>)}
                      </optgroup>
                    )}
                    <option value="skip">Don’t import</option>
                  </select>
                  {p.target.to === 'new' && (
                    <input class="vb-input csv-name" aria-label={`Property name for ${p.column}`} value={p.target.name} onInput={(e) => change(i, { target: { to: 'new', name: (e.currentTarget as HTMLInputElement).value.trim().replace(/\s+/g, '_') } })} />
                  )}
                  {p.target.to === 'existing' && !p.target.sure && <div class="csv-guess" title="Check that this is the right property">Guessed from {p.target.why ?? 'a similar name'}</div>}
                </td>
                <td>
                  {p.target.to === 'title' || p.target.to === 'skip' ? <span class="vb-dim">—</span> : p.target.to === 'existing' && declared(p.target.name) ? (
                    <span title="This property's kind is set in the workspace's schema">{IMPORT_KINDS.find((k) => k.id === p.kind)?.label}</span>
                  ) : (
                    <select aria-label={`Kind of ${p.column}`} value={p.kind} onChange={(e) => setKind(i, (e.currentTarget as HTMLSelectElement).value as ImportKind)}>
                      {IMPORT_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                    </select>
                  )}
                </td>
                <td class="csv-values">
                  {(p.target.to === 'new' || p.target.to === 'existing') && (p.kind === 'select' || p.kind === 'multiselect') && (
                    p.target.to === 'new'
                      ? <input class="vb-input csv-choices" aria-label={`Choices of ${p.column}`} title="The choices, separated by commas" value={p.choices.join(', ')} onChange={(e) => change(i, { choices: (e.currentTarget as HTMLInputElement).value.split(',').map((x) => x.trim()).filter(Boolean) })} />
                      : declared(p.target.name) ? <span class="csv-choice-list">{p.choices.join(', ') || <span class="vb-dim">no choices yet</span>}</span> : null
                  )}
                  {p.target.to !== 'skip' && p.target.to !== 'title' && p.misfits > 0 && (
                    <div class="csv-warn">{p.misfits} {p.misfits === 1 ? 'value isn’t' : 'values aren’t'} {p.kind === 'links' ? 'links to pages' : `a ${IMPORT_KINDS.find((k) => k.id === p.kind)?.label.toLowerCase()}`}: kept as text</div>
                  )}
                  {p.kind === 'date' && p.slashes && p.target.to !== 'skip' && p.target.to !== 'title' && (
                    <label class="csv-range">
                      <input type="checkbox" data-csv-day-first checked={p.dayFirst === true} onChange={(e) => change(i, { dayFirst: (e.currentTarget as HTMLInputElement).checked })} />
                      The day comes first, as in 31/12/2026
                    </label>
                  )}
                  {p.kind === 'date' && p.ranges > 0 && p.target.to !== 'skip' && p.target.to !== 'title' && (
                    <label class="csv-range">
                      <input type="checkbox" checked={p.endTo !== null} onChange={(e) => change(i, { endTo: (e.currentTarget as HTMLInputElement).checked ? `${p.target.to === 'skip' || p.target.to === 'title' ? propertyName(p.column) : p.target.name}_end` : null })} />
                      {p.ranges} {p.ranges === 1 ? 'is a range' : 'are ranges'}: keep the end dates{p.endTo ? <> as <code>{p.endTo}</code></> : ''}
                    </label>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {plans.some((p) => p.target.to === 'existing' && declared(p.target.name) && (p.kind === 'select' || p.kind === 'multiselect')) && (
        <label class="csv-option">
          <input type="checkbox" checked={addChoices} onChange={(e) => setAddChoices((e.currentTarget as HTMLInputElement).checked)} />
          Values that aren’t yet choices of an existing select become new choices (else they are kept as text)
        </label>
      )}

      {matches > 0 && (
        <fieldset class="csv-dupes" data-csv-dupes>
          <legend>{matches} {matches === 1 ? 'row has' : 'rows have'} the title of a page this view already has. For those rows:</legend>
          {([['update', 'Update those pages', 'Their properties take the values from the file; their text is not touched.'], ['skip', 'Skip those rows', 'Those pages stay as they are.'], ['new', 'Make new pages anyway', 'Each gets a numbered file name; its title stays the same.']] as const).map(([v, label, hint]) => (
            <label key={v} class="csv-dupe">
              <input type="radio" name="csv-dupes" value={v} checked={duplicates === v} onChange={() => setDuplicates(v)} />
              <span><strong>{label}</strong> <span class="vb-dim">{hint}</span></span>
            </label>
          ))}
        </fieldset>
      )}

      {job.convert && (
        <fieldset class="csv-dupes" data-csv-file>
          <legend>Afterwards, {job.fileName} should:</legend>
          {([['keep', 'Stay in the workspace', 'As a backup. Changes to the notes are not written into it.'], ['trash', 'Go to the trash', 'Other views and charts that show this file will no longer find it.']] as const).map(([v, label, hint]) => (
            <label key={v} class="csv-dupe">
              <input type="radio" name="csv-file" value={v} checked={file === v} onChange={() => setFile(v)} />
              <span><strong>{label}</strong> <span class="vb-dim">{hint}</span></span>
            </label>
          ))}
          {file === 'trash' && lost.length > 0 && <p class="csv-warn" data-csv-lost>{lost.join(', ')} will not be in the notes, only in the file in the trash.</p>}
        </fieldset>
      )}

      <details class="csv-preview">
        <summary>Preview of the first {preview.length === 1 ? 'page' : `${preview.length} pages`}</summary>
        {preview.map((t, i) => <pre key={i}>{t}</pre>)}
      </details>

      </div>
      {noTitle && <p class="csv-warn">Choose the column that holds the page titles.</p>}
      {clash && <p class="csv-warn">{clash === '' ? 'A new property needs a name.' : `“${clash}” is already a property, or used twice: choose it as an existing property, or give another name.`}</p>}
      <div class="dialog-actions">
        <button class="pill-button" disabled={busy} onClick={() => ctl.closeDialog()}>Cancel</button>
        <button class="pill-button suggested" data-csv-import disabled={!ready} title={matches > 0 && duplicates === null ? 'Say first what to do with the rows that match pages already here' : job.convert && file === null ? 'Say first what should happen to the file' : undefined} onClick={() => {
          setBusy(true);
          ctl.closeDialog();
          void job.run(plans, { duplicates: duplicates ?? 'new', addChoices, ...(file ? { file } : {}) });
        }}>{job.convert ? 'Make' : 'Import'} {count} {job.convert ? (count === 1 ? 'note' : 'notes') : count === 1 ? 'page' : 'pages'}</button>
      </div>
    </Modal>
  );
}
