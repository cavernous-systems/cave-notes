// Spreadsheets: a sheet chosen into a gallery, its records opened with a click, the table made into notes, and Undo.
// Run: node e2e/run.mjs e2e/spreadsheet.cjs
const fs = require('node:fs');
const path = require('node:path');
module.exports = async ({ win, app }) => {
  const shots = process.env.CAVE_SHOTS;
  const ws = process.env.CAVE_SAMPLE ?? '/tmp/cave-sample';
  const fixtures = path.resolve(__dirname, '../../../packages/core-data/test/fixtures');
  const js = (c) => win.webContents.executeJavaScript(c, true);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, what, ms = 15000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (await f()) return; await sleep(80); }
    throw new Error(`timeout waiting for ${what}`);
  };
  const waitFor = (expr, what, ms) => until(() => js(`Boolean(${expr})`), what, ms);
  const check = (c, w) => { if (!c) throw new Error(`CHECK FAILED: ${w}`); console.log('[e2e] ok:', w); };
  const shot = async (n) => {
    await sleep(400);
    const img = await Promise.race([win.webContents.capturePage(), sleep(5000).then(() => null)]);
    if (img) fs.writeFileSync(path.join(shots, `${n}.png`), img.toPNG());
  };
  const read = (f) => fs.readFileSync(path.join(ws, f), 'utf8');
  const has = (f) => fs.existsSync(path.join(ws, f));
  const q = JSON.stringify;
  const click = (s) => js(`document.querySelector(${q(s)}).click()`);
  const text = (s) => js(`document.querySelector(${q(s)})?.innerText ?? ''`);
  const set = (s, v) => js(`(() => { const i = document.querySelector(${q(s)}); i.value = ${q(String(v))}; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const file = (name, as = name) => `(() => { const b = Uint8Array.from(atob(${q(fs.readFileSync(path.join(fixtures, name)).toString('base64'))}), (c) => c.charCodeAt(0)); return new File([b], ${q(as)}); })()`;
  const drop = (f) => js(`(() => { const d = new DataTransfer(); d.items.add(${f}); document.querySelector('.rows-choice').dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })); })()`);
  /** A real click at the middle of an element, as a person makes it. */
  const press = async (expr) => {
    const p = await js(`(() => { const r = (${expr}).getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
    win.webContents.sendInputEvent({ type: 'mouseDown', ...p, button: 'left', clickCount: 1 });
    win.webContents.sendInputEvent({ type: 'mouseUp', ...p, button: 'left', clickCount: 1 });
    await sleep(150);
  };
  const sheet = async (name) => { await js(`(() => { const s = document.querySelector('[data-sheet]'); s.value = [...s.options].find((o) => o.text === ${q(name)}).value; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(200); };
  const bad = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') bad.push(e.message); });
  try {
    win.setSize(1300, 900);
    await waitFor('window.__cave && window.__cave.workspace.value && window.__cave.tree.rows.length > 0', 'workspace');
    await waitFor("window.__cave.indexStatus.value.state === 'ready'", 'indexing');

    // ---- choosing a sheet
    await js(`window.__cave.newViewFile('top')`);
    await waitFor(`document.querySelector('[data-view-name]')`, 'the New View dialog');
    await click('input[value=file]');
    await sleep(100);
    await drop(`new File(['\\u00d0'], 'x.xlsx')`);
    await waitFor(`/not an Excel/.test(document.querySelector('.field-error')?.innerText)`, 'a file that is no spreadsheet is refused in words');
    await drop(file('messy.xlsx', 'Shop.xlsx'));
    await waitFor(`document.querySelector('[data-sheet-preview]')`, 'the preview');
    check((await js(`document.querySelector('[data-view-name]').value`)) === 'Shop', 'the view takes the name of the file chosen last');
    check(/^4 records, 6 columns/.test(await text('[data-sheet-count]')), 'the table is found under its title');
    check((await js(`document.querySelector('[data-sheet-header]').selectedOptions[0].text`)).startsWith('Row 4: Item'), 'and the row of its names');
    check((await js(`document.querySelector('[data-sheet-option=totals]').checked`)) && /row 11/.test(await text('.sheet-notes')), 'the line of totals is left out, and says so');
    check(/\(hidden\)/.test(await text('[data-sheet]')), 'hidden sheets are marked');
    await shot('01-pick-sheet');
    await click('[data-sheet-option=totals]');
    await waitFor(`/^5 records/.test(document.querySelector('[data-sheet-count]').innerText)`, 'the total kept when asked');
    await click('[data-sheet-option=totals]');
    await set('[data-sheet-cells]', 'nonsense');
    await waitFor(`/such as B3:F40/.test(document.querySelector('.sheet-pick .field-error')?.innerText)`, 'cells that make no sense');
    await click('[data-rows-ok]');
    await waitFor(`/Choose a sheet/.test(document.querySelector('.dialog > .field-error')?.innerText)`, 'no import of a wrong range');
    await set('[data-sheet-cells]', 'A4:C11');
    await waitFor(`/3 columns/.test(document.querySelector('[data-sheet-count]')?.innerText)`, 'cells chosen by hand');
    await sheet('Empty');
    await waitFor(`/empty/.test(document.querySelector('[data-sheet-empty]')?.innerText)`, 'an empty sheet');
    await sheet('Two tables');
    await waitFor(`document.querySelector('[data-sheet-table]')?.options.length === 2`, 'two tables to choose from');
    await sheet('Sales');
    await waitFor(`/Q1 Units/.test(document.querySelector('[data-sheet-preview]')?.innerText)`, 'names over two rows');
    await shot('02-two-row-names');
    await sheet('Inventory');
    await waitFor(`/^4 records, 6/.test(document.querySelector('[data-sheet-count]')?.innerText)`, 'back');
    await set('[data-view-look]', 'gallery');
    await set('[data-view-name]', 'Shop');
    await click('[data-rows-ok]');
    await waitFor(`document.querySelectorAll('.vb-gallery .vb-card').length === 4`, 'a card for each record');
    const csv = read('Shop/Shop - Inventory.csv');
    check(csv.startsWith('Item,Code,Bought,Price,Discount,In stock\nLamp,00420,2026-03-04,19.5,12,TRUE\n"Desk, oak"'), 'one CSV file holds the table');
    check(!has('Shop/Shop.xlsx'), 'and the spreadsheet itself is not copied');
    check((await js(`document.querySelector('.vb-card').querySelectorAll('.vb-card-prop').length`)) === 3, 'three properties on a card');
    await shot('03-gallery');

    // ---- opening records
    await press(`document.querySelector('.vb-card .vb-card-prop')`);
    await waitFor(`document.querySelector('.vb-peek')`, 'the panel, with one click (on a value too)');
    check((await js(`document.querySelectorAll('.vb-peek dt').length`)) === 6 && /12%/.test(await text('.vb-peek')), 'every property is in the panel');
    check(await js(`(() => { const r = document.querySelector('.vb-peek').getBoundingClientRect(); return [[20, 70], [100, 200], [200, r.height - 60], [r.width - 20, 300]].every(([x, y]) => document.elementFromPoint(r.x + x, r.y + y)?.closest('.vb-peek')); })()`), 'nothing lies over the panel');
    await shot('04-panel');
    await click('.vb-peek [aria-label="Next record"]');
    await waitFor(`/oak/.test(document.querySelector('.vb-peek-title').innerText)`, 'the next record');
    await js(`document.querySelector('.vb-peek').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await waitFor(`!document.querySelector('.vb-peek')`, 'Escape closes it');
    check(await js(`/oak/.test(document.activeElement.innerText) && document.activeElement.classList.contains('vb-card')`), 'and the focus is on its card');

    // ---- into notes
    await click('[data-vb-expand]');
    await waitFor(`document.querySelector('[data-to-notes]')`, 'the button');
    await shot('05-controls');
    await click('[data-to-notes]');
    await waitFor(`document.querySelector('[data-csv-file]')`, 'the dialog');
    check(await js(`document.querySelector('[data-csv-import]').disabled`), 'it waits for what should happen to the file');
    await click('input[name=csv-file][value=trash]');
    await sleep(100);
    await shot('06-to-notes');
    await click('[data-csv-import]');
    await until(() => has('Shop/Lamp.md') && !has('Shop/Shop - Inventory.csv'), 'the notes, and the file gone');
    check(/code: "00420"\nbought: 2026-03-04\nprice: 19.5\ndiscount: 12\nin_stock: true/.test(read('Shop/Lamp.md')), 'a note has the values as properties');
    check(!/source/.test(read('Shop.view')) && /query: under:\$this/.test(read('Shop.view')) && /type: gallery/.test(read('Shop.view')), 'the view shows the notes, still as a gallery');
    await waitFor(`document.querySelectorAll('.vb-gallery .vb-card').length === 4 && !document.querySelector('.vb-foot .vb-file')`, 'their cards');
    await sleep(800);
    await shot('07-notes');
    await press(`document.querySelector('.vb-card .vb-cover')`);
    await waitFor(`[...document.querySelectorAll('.vb-peek button')].some((b) => b.innerText === 'Open page')`, 'the panel of a note');
    await shot('08-note-panel');
    await click('.vb-peek [aria-label="Close"]');
    await js(`[...document.querySelectorAll('button')].find((b) => b.innerText === 'Undo').click()`);
    await until(() => has('Shop/Shop - Inventory.csv') && !has('Shop/Lamp.md'), 'Undo');
    await until(() => /source: Shop - Inventory\.csv/.test(read('Shop.view')), 'the settings again');
    check(read('Shop/Shop - Inventory.csv') === csv, 'the file is as it was');
    await waitFor(`document.querySelector('.vb-foot .vb-file') && document.querySelectorAll('.vb-card').length === 4`, 'the table again');

    await waitFor(`/Removed 4 pages/.test(document.querySelector('.toasts')?.innerText)`, 'the end of Undo');
    await sleep(500);

    // ---- Ctrl+Z in the panel, and codes that were edited there
    await press(`document.querySelector('.vb-card .vb-cover')`);
    await waitFor(`document.querySelector('.vb-peek')`, 'the panel again');
    await js(`document.querySelector('.vb-peek input[type=checkbox]').click()`);
    await until(() => /Lamp,00420,2026-03-04,19\.5,12,FALSE/.test(read('Shop/Shop - Inventory.csv')), 'a tick in the panel');
    await js(`document.querySelector('.vb-peek').dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }))`);
    await until(() => read('Shop/Shop - Inventory.csv') === csv, 'Ctrl+Z');
    await click('.vb-peek [aria-label="Close"]');
    check(true, 'a change made in the panel, and taken back there');

    // ---- keeping the file, on a page that has sub-pages already
    fs.writeFileSync(path.join(ws, 'Shop', 'Older.md'), '# Older\n');
    await until(async () => (await js(`window.__cave.queryView('under:Shop', null, 5, 0).then((r) => r.rows.length)`)) === 1, 'the other page');
    await js(`document.querySelector('[data-to-notes]') || document.querySelector('[data-vb-expand]').click()`);
    await waitFor(`document.querySelector('[data-to-notes]')`, 'the button');
    await click('[data-to-notes]');
    await waitFor(`document.querySelector('[data-csv-file]')`, 'the dialog');
    await click('input[name=csv-file][value=keep]');
    await sleep(100);
    await click('[data-csv-import]');
    await until(() => has('Shop/Shop - Inventory/Lamp.md'), 'the notes in a page of their own');
    await waitFor(`document.querySelectorAll('.vb-card').length === 4 && !document.querySelector('.vb-foot .vb-file')`, 'only them in the view');
    check(has('Shop/Shop - Inventory.csv'), 'the file stays');

    // ---- a sheet straight into notes, with the upload button of a view of pages
    fs.writeFileSync(path.join(ws, 'People.view'), '---\nviews:\n  - type: gallery\n    query: under:$this\n---\n');
    await until(() => js(`window.__cave.openPage('People.view', { reveal: true }).then(() => window.__cave.current.value?.path === 'People.view')`), 'the page');
    await waitFor(`document.querySelector('[data-import-csv]')`, 'the upload button');
    await js(`(() => { const d = new DataTransfer(); d.items.add(${file('messy.ods', 'Shop.ods')}); const i = document.querySelector('[data-import-csv]'); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await waitFor(`document.querySelector('[data-sheet-next]:not(:disabled)')`, 'the sheet');
    await click('[data-sheet-next]');
    await waitFor(`document.querySelector('[data-csv-import]')`, 'the columns');
    await click('[data-csv-import]');
    await until(() => has('People/Lamp.md'), 'the pages');
    await until(() => /cardColumns: \[code, bought, price\]/.test(read('People.view')), 'a short card');
    check(/columns: \[title, code, bought, price, discount, in_stock\]/.test(read('People.view')), 'with every column in the view');
    check(bad.length === 0, `no errors in the console ${bad.join(' | ')}`);
    console.log('[e2e] ALL CHECKS PASSED');
  } catch (e) {
    console.error('[e2e] FAILED', e, bad);
    await shot('failed');
    process.exitCode = 1;
  } finally {
    app.exit(process.exitCode ?? 0);
  }
};
