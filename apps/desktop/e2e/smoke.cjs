// The shortest useful walk through the app, on any system: open, index, search, save, rename with links, change from outside. Run: node e2e/run.mjs e2e/smoke.cjs
const fs = require('node:fs');
const path = require('node:path');
module.exports = async ({ win, app }) => {
  const ws = process.env.CAVE_SAMPLE ?? '/tmp/cave-sample';
  const js = (c) => win.webContents.executeJavaScript(c, true);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (expr, what) => { for (let i = 0; i < 200; i++) { if (await js(`Boolean(${expr})`)) return; await sleep(100); } throw new Error(`timeout waiting for ${what}`); };
  const until = async (fn, what) => { for (let i = 0; i < 100; i++) { try { if (fn()) return; } catch { /* not there yet */ } await sleep(100); } throw new Error(`timeout waiting for ${what}`); };
  const ok = (w) => console.log('[e2e] ok:', w);
  const read = (rel) => fs.readFileSync(path.join(ws, rel), 'utf8');
  try {
    await waitFor('window.__cave && window.__cave.workspace.value && window.__cave.tree.rows.length > 0', 'the workspace');
    await waitFor("window.__cave.indexStatus.value.state === 'ready'", 'the index');
    if (/\\/.test(await js('window.__cave.workspace.value.root'))) throw new Error('the window got a path with \\');
    ok('a workspace opens and is indexed');
    await js(`window.__cave.ws.createPage(null, 'Smoke', '# Smoke\\n\\nfindable words\\n')`);
    await js(`window.__cave.ws.createPage('Smoke.md', 'Inner', '# Other title\\n\\n[[Smoke/Inner]] and [up](../Smoke.md)\\n')`);
    await until(() => read('Smoke/Inner.md').includes('Other'), 'the new pages');
    await sleep(600);
    const hits = await js(`window.__cave.ws.search('findable', {}).then((r) => r.results.map((x) => x.path))`);
    if (hits[0] !== 'Smoke.md') throw new Error(`search found ${JSON.stringify(hits)}`);
    ok('pages are made and found');
    await js(`window.__cave.openPage('Smoke.md')`);
    await waitFor(`window.__cave.current.value?.path === 'Smoke.md'`, 'the page');
    for (let i = 0; i < 12; i++) {
      await js(`(() => { const v = window.__cave.editor.view; v.dispatch({ changes: { from: v.state.doc.length, insert: 'line ${i}\\n' }, userEvent: 'input' }); return window.__cave.flush(); })()`);
      if (!read('Smoke.md').includes(`line ${i}`)) await until(() => read('Smoke.md').includes(`line ${i}`), `save ${i}`);
    }
    ok('it saves again and again');
    fs.writeFileSync(path.join(ws, 'Smoke.md'), read('Smoke.md').replace('findable words', 'changed outside'));
    await waitFor(`window.__cave.editor.text().includes('changed outside')`, 'the change from outside');
    ok('a change made by another program arrives');
    await js(`(async () => { const p = await window.__cave.ws.planMove('Smoke.md', null, 'Smoke Two'); return window.__cave.ws.applyPlan(p); })()`);
    await until(() => /Smoke(%20| )Two\.md/.test(read('Smoke Two/Inner.md')), 'the link in the moved page');
    ok('renaming a page moves its folder and mends its links');
    console.log('[e2e] ALL CHECKS PASSED');
  } catch (e) {
    console.log('[e2e] FAILED', e && e.stack ? e.stack : e);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
};
