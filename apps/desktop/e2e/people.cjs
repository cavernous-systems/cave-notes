// People: who writes, person properties and $me, comments with names, a file outside the workspace, clashes. Run: node e2e/run.mjs e2e/people.cjs
const fs = require('node:fs');
const path = require('node:path');
module.exports = async ({ win, app }) => {
  const shots = process.env.CAVE_SHOTS;
  const ws = process.env.CAVE_SAMPLE ?? '/tmp/cave-sample';
  const js = (c) => win.webContents.executeJavaScript(c, true);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (expr, what, ms = 15000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await js(`Boolean(${expr})`)) return;
      await sleep(100);
    }
    await shot('failed');
    throw new Error(`timeout waiting for ${what}`);
  };
  const until = async (fn, what) => { for (let i = 0; i < 80; i++) { if (fn()) return; await sleep(100); } await shot('failed'); throw new Error(`timeout waiting for ${what}`); };
  const check = (c, w) => { if (!c) throw new Error(`CHECK FAILED: ${w}`); console.log('[e2e] ok:', w); };
  const read = (rel) => fs.readFileSync(path.join(ws, rel), 'utf8');
  const has = (rel) => fs.existsSync(path.join(ws, rel));
  const shot = async (n) => { await sleep(350); fs.writeFileSync(path.join(shots, `${n}.png`), (await win.webContents.capturePage()).toPNG()); };
  const type = (sel, v) => js(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const pick = (sel, v) => js(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const click = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).click()`);
  const drop = (name, text) => js(`(() => { const d = new DataTransfer(); d.items.add(new File([${JSON.stringify(text)}], ${JSON.stringify(name)})); const i = document.querySelector('[data-rows-file]'); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const options = (sel) => js(`[...document.querySelector(${JSON.stringify(sel)}).options].map((o) => o.value).filter(Boolean)`);
  try {
    win.setSize(1360, 860);
    fs.mkdirSync(path.join(ws, 'Jobs'), { recursive: true });
    fs.mkdirSync(path.join(ws, '.cave-notes', 'people'), { recursive: true });
    fs.writeFileSync(path.join(ws, '.cave-notes', 'people', 'ann.yaml'), 'name: Ann\ncolor: "#9141ac"\n');
    fs.writeFileSync(path.join(ws, 'Jobs.view'), '---\nschema:\n  assignee: person\nviews:\n  - name: All\n    type: table\n    query: under:$this\n    columns: [title, assignee]\n  - name: Mine\n    type: table\n    query: under:$this assignee:$me\n    columns: [title, assignee]\n---\n');
    fs.writeFileSync(path.join(ws, 'Jobs', 'Paint.md'), '---\nassignee: Ann\n---\n# Paint\n');
    fs.writeFileSync(path.join(ws, 'Jobs', 'Sweep.md'), '# Sweep\n\nThe floor is wide.\n');
    await waitFor('window.__cave && window.__cave.workspace.value && window.__cave.tree.rows.length > 0', 'workspace');
    await waitFor("window.__cave.indexStatus.value.state === 'ready'", 'indexing');
    await sleep(800);

    // ---- who writes
    await click('button[aria-label="Main menu"]');
    await waitFor(`[...document.querySelectorAll('.menu-item, [role=menuitem]')].some((b) => /People…/.test(b.textContent))`, 'People in the menu');
    await js(`[...document.querySelectorAll('.menu-item, [role=menuitem]')].find((b) => /People…/.test(b.textContent)).click()`);
    await waitFor(`document.querySelector('[data-member="Ann"]')`, 'Ann, who is in the workspace');
    await type('[data-person-name]', 'Lynn Martin');
    await click('[data-person-add]');
    await waitFor(`document.querySelector('[data-person="Lynn Martin"] input[type=radio]:checked')`, 'the name');
    check(fs.readdirSync(path.join(ws, '.cave-notes', 'people')).length === 1, 'nothing is written into the workspace until that is asked for');
    await click('[data-join]');
    await until(() => fs.readdirSync(path.join(ws, '.cave-notes', 'people')).length === 2, 'the file of the new person');
    check(true, 'the button puts the person in the workspace');
    await sleep(300);
    await shot('01-people');
    await click('[data-people-done]');

    // ---- assignments
    await js(`window.__cave.openPage('Jobs.view', { reveal: true })`);
    await waitFor(`document.querySelectorAll('.vb-table td[data-col=assignee] select').length === 2`, 'a dropdown of people');
    check(JSON.stringify(await options('.vb-table td[data-col=assignee] select')) === '["Ann","Lynn Martin"]', 'the team is offered');
    await pick('.vb-table td[data-path="Jobs/Sweep.md"][data-col=assignee] select', 'Lynn Martin');
    await until(() => /assignee: Lynn Martin/.test(read('Jobs/Sweep.md')), 'the name in the page');
    check(true, 'the page has the plain name');
    await js(`document.querySelectorAll('[data-view-tab]')[1].click()`);
    const rows = `[...document.querySelectorAll('.vb-table tbody tr')].map((r) => r.querySelector('td').textContent.trim()).join()`;
    await waitFor(`document.querySelectorAll('.vb-table tbody tr').length === 1`, 'only mine');
    await shot('02-mine');
    await js(`window.__cave.addProfile('Ann')`);
    await waitFor(`/Paint/.test(document.querySelector('.vb-table tbody').textContent) && !/Sweep/.test(document.querySelector('.vb-table tbody').textContent)`, 'the other person’s list');
    check(true, '$me follows whoever writes now');
    await js(`window.__cave.setMe('Lynn Martin')`);
    await waitFor(`/Sweep/.test(document.querySelector('.vb-table tbody').textContent)`, 'mine again');

    // ---- what Ann changed on her computer
    fs.mkdirSync(path.join(ws, '.cave-notes', 'changes'), { recursive: true });
    fs.writeFileSync(path.join(ws, 'Jobs', 'Paint.md'), read('Jobs/Paint.md') + '\nTwo coats.\n');
    fs.writeFileSync(path.join(ws, '.cave-notes', 'changes', 'ann-0123456789.yaml'), `by: Ann\npages:\n  Jobs/Paint.md: ${new Date().toISOString()}\n`);
    await waitFor(`document.querySelector('.row-unread')`, 'a dot in the tree');
    await shot('02b-unread');
    await click('button[aria-label="Main menu"]');
    await waitFor(`[...document.querySelectorAll('.menu-item, [role=menuitem]')].some((b) => /Recent Changes….*1 new/s.test(b.textContent))`, 'Recent Changes with a number');
    await js(`[...document.querySelectorAll('.menu-item, [role=menuitem]')].find((b) => /Recent Changes/.test(b.textContent)).click()`);
    await waitFor(`document.querySelector('.changes-list .unread[data-change="Jobs/Paint.md"]')`, 'the change in the list');
    await waitFor(`/You/.test(document.querySelector('[data-change="Jobs/Sweep.md"]')?.textContent ?? '')`, 'one’s own change');
    await shot('02c-changes');
    await click('[data-change="Jobs/Paint.md"] button');
    await waitFor(`window.__cave.current.value.path === 'Jobs/Paint.md'`, 'the page');
    await waitFor(`!document.querySelector('.row-unread')`, 'the dot going');
    check(true, 'a page somebody changed has a dot until it is opened');
    await until(() => fs.readdirSync(path.join(ws, '.cave-notes', 'changes')).some((f) => /^lynn-martin-/.test(f)), 'the list of Lynn');
    check(/by: Lynn Martin[\s\S]*Jobs\/Sweep\.md: /.test(read('.cave-notes/changes/' + fs.readdirSync(path.join(ws, '.cave-notes', 'changes')).find((f) => /^lynn-martin-/.test(f)))), 'and what is changed here is noted for the others');

    // ---- comments
    await js(`window.__cave.openPage('Jobs/Sweep.md', { reveal: true })`);
    await waitFor(`window.__cave.editor && window.__cave.editor.text().includes('floor')`, 'the page');
    await js(`(() => { const v = window.__cave.editor.view; const at = v.state.doc.toString().indexOf('wide'); v.dispatch({ selection: { anchor: at, head: at + 4 } }); v.focus(); })()`);
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'M', modifiers: ['control', 'alt'] });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'M', modifiers: ['control', 'alt'] });
    await waitFor(`/\\{>>@Lynn Martin, \\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d: <<\\}/.test(window.__cave.editor.text())`, 'a comment with the name');
    await win.webContents.insertText('How wide?');
    await js(`window.__cave.setMe('Ann')`);
    await waitFor(`[...document.querySelectorAll('.right-sidebar [role=tab], [role=tab]')].some((b) => /Notes|Annotations|Comments/.test(b.textContent))`, 'the comments tab');
    await js(`[...document.querySelectorAll('[role=tab]')].find((b) => /Notes|Annotations|Comments/.test(b.textContent)).click()`);
    await waitFor(`document.querySelector('[data-reply]')`, 'Reply');
    await click('[data-reply]');
    await waitFor(`document.querySelector('.annotation-reply')`, 'the box');
    await type('.annotation-reply', 'Four metres');
    await sleep(100);
    await click('[data-send]');
    await until(() => /How wide\?<<\}\{>>@Ann, [\d-]+ [\d:]+: Four metres<<\}/.test(read('Jobs/Sweep.md')), 'the reply in the file');
    check(true, 'question and answer are in the file, each with its name');
    await js(`window.__cave.editor.view.dispatch({ selection: { anchor: 0 } })`);
    await sleep(300);
    check((await js(`document.querySelectorAll('.cm-critic-bubble').length`)) === 1, 'and one bubble in the text');
    await shot('03-comments');
    await click('[data-resolve]');
    await waitFor(`document.querySelector('.annotations-done')`, 'the resolved list');
    await shot('04-resolved');
    await click('[data-resolve]');
    await waitFor(`!document.querySelector('.annotations-done')`, 'open again');
    check(!/✓/.test(await js('window.__cave.editor.text()')), 'opening again takes the mark away');

    // ---- mentions: Ann is writing now, Lynn asks her something on the other computer
    await js(`document.querySelector('[data-reply]').click()`);
    await waitFor(`document.querySelector('.annotation-reply')`, 'the box');
    await type('.annotation-reply', 'Ask @Ly');
    await waitFor(`document.querySelector('[data-call="Lynn Martin"]')`, 'the name to pick');
    await click('[data-call="Lynn Martin"]');
    check((await js(`document.querySelector('.annotation-reply').value`)) === 'Ask @Lynn Martin ', '@ offers the people');
    await click('[data-send]');
    await until(() => /Ask @Lynn Martin/.test(read('Jobs/Sweep.md')), 'the mention in the file');
    fs.writeFileSync(path.join(ws, 'Jobs', 'Third.md'), '# Third\n\nThe {==ladder==}{>>@Lynn Martin, 2026-12-30 09:00: @Ann, where is it?<<} is gone.\n');
    await waitFor(`[...document.querySelectorAll('.toast')].some((t) => /Lynn Martin mentioned you in “Third”/.test(t.textContent))`, 'the message');
    await waitFor(`document.querySelector('.menu-dot')`, 'the dot on the menu');
    await click('button[aria-label="Main menu"]');
    await waitFor(`[...document.querySelectorAll('.menu-item')].some((b) => /Inbox….*1 new/s.test(b.textContent))`, 'Inbox in the menu');
    await js(`[...document.querySelectorAll('.menu-item')].find((b) => /Inbox/.test(b.textContent)).click()`);
    await waitFor(`document.querySelector('.unread[data-inbox="Jobs/Third.md"]')`, 'the mention in the inbox');
    await shot('04b-inbox');
    await click('[data-inbox="Jobs/Third.md"] button');
    await waitFor(`window.__cave.current.value.path === 'Jobs/Third.md' && document.querySelector('[data-reply]') && !document.querySelector('.menu-dot')`, 'the page and its conversation');
    check((await js(`window.__cave.editor.view.state.sliceDoc(0, window.__cave.editor.view.state.selection.main.head).endsWith('{==')`)) === true, 'the inbox leads to the comment');
    await js(`window.__cave.editor.view.dispatch({ selection: { anchor: 0 } })`);

    // ---- Lynn has the page open too
    const openDir = path.join(ws, '.cave-notes', 'open');
    await js(`window.__cave.joinWorkspace()`);
    fs.mkdirSync(openDir, { recursive: true });
    fs.writeFileSync(path.join(openDir, 'lynn-martin-0123456789.yaml'), `by: Lynn Martin\npage: Jobs/Third.md\nat: ${new Date().toISOString()}\n`);
    await waitFor(`/Lynn Martin has this open/.test(document.querySelector('.also-here')?.textContent ?? '')`, 'who is here');
    await shot('04c-also-here');
    await waitFor(`[...document.querySelectorAll('.tree-row, [role=treeitem]')].some((r) => /Third/.test(r.textContent))`, 'the new page in the tree, below a view file');
    await until(() => fs.readdirSync(openDir).some((f) => /^ann-/.test(f) && /Third/.test(fs.readFileSync(path.join(openDir, f), 'utf8'))), 'the page open here, for the others');
    check(/by: Ann[\s\S]*page: Jobs\/Third\.md/.test(read('.cave-notes/open/' + fs.readdirSync(openDir).find((f) => /^ann-/.test(f)))), 'each sees that the other has the page open');
    await js(`window.__cave.setPreferences({ showOpenPage: false })`);
    await until(() => !fs.readdirSync(openDir).some((f) => /^ann-/.test(f)), 'nothing more when that is turned off');
    fs.rmSync(path.join(openDir, 'lynn-martin-0123456789.yaml'));
    await waitFor(`!document.querySelector('.also-here')`, 'Lynn gone');
    check(true, 'and it goes when somebody leaves, or turns it off');
    await js(`window.__cave.setPreferences({ showOpenPage: true })`);

    // ---- two people change the same property
    await js(`window.__cave.setConflictMerge('auto')`);
    await sleep(900);
    const now = read('Jobs/Paint.md');
    fs.writeFileSync(path.join(ws, 'Jobs', 'Paint.md'), now.replace('assignee: Ann', 'assignee: Lynn Martin'));
    await sleep(1500);
    fs.writeFileSync(path.join(ws, 'Jobs', 'Paint (conflicted copy 2026-12-29 101500).md'), now.replace('assignee: Ann', 'assignee: Bo'));
    await until(() => !has('Jobs/Paint (conflicted copy 2026-12-29 101500).md'), 'the copy merged');
    await waitFor(`[...document.querySelectorAll('.toast')].some((t) => /Use/.test(t.textContent))`, 'the notice');
    await shot('05-clash');
    const kept = /assignee: (.*)/.exec(read('Jobs/Paint.md'))[1];
    await js(`[...document.querySelectorAll('.toast button')].find((b) => /^Use/.test(b.textContent.trim())).click()`);
    await until(() => /assignee: (.*)/.exec(read('Jobs/Paint.md'))[1] !== kept, 'the other value');
    check(true, `both sides changed one property: ${kept} was kept, and one click took the other`);

    // ---- a file outside any workspace
    const solo = path.join(require('node:os').tmpdir(), `cave-solo-${process.pid}`);
    fs.mkdirSync(solo, { recursive: true });
    const file = path.join(solo, 'Shared.md');
    fs.writeFileSync(file, '# Shared\n\nHello {==there==}{>>@Zed, 2026-12-01 10:00: who?<<}\n');
    await js(`window.__cave.openFile(${JSON.stringify(file.replace(/\\/g, '/'))})`);
    await waitFor(`window.__cave.activeSingle.value && window.__cave.editor.text().includes('Hello')`, 'the file on its own');
    await waitFor(`document.querySelector('[data-reply]')`, 'its comments');
    await click('[data-reply]');
    await waitFor(`document.querySelector('.annotation-reply')`, 'the box');
    await type('.annotation-reply', 'me');
    await sleep(100);
    await click('[data-send]');
    await until(() => /who\?<<\}\{>>@Ann, [\d-]+ [\d:]+: me<<\}/.test(fs.readFileSync(file, 'utf8')), 'the reply');
    check(fs.readdirSync(solo).join() === 'Shared.md', 'names work there too, and nothing is written beside the file');
    // the other person saves the same file while this one types
    await js(`window.__cave.setConflictMerge('auto')`);
    const before = fs.readFileSync(file, 'utf8');
    await js(`window.__cave.editor.applyChanges([{ from: 0, to: 0, insert: 'TOP\\n\\n' }], { undoable: true })`);
    fs.writeFileSync(file, before.replace('me<<}', 'me<<}{>>@Zed, 2026-12-29 12:00: oh<<}'));
    await until(() => /TOP/.test(fs.readFileSync(file, 'utf8')) && /@Zed, 2026-12-29 12:00: oh/.test(fs.readFileSync(file, 'utf8')), 'both changes');
    check(true, 'two people in one file at the same time: both changes stay');
    await shot('06-single');
    console.log('[e2e] ALL CHECKS PASSED');
  } catch (e) {
    console.error('[e2e] FAILED', e);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
};
