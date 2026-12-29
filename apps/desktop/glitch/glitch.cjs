// Looks for glitches in the real app: words typed that go missing, pages that flash or jump, slow keys, lost focus, menus that
// stay, things that pile up. Run (after `npm run build`): node e2e/run.mjs glitch/glitch.cjs   [GLITCH_SEED=7 GLITCH_STEPS=300]
const fs = require('node:fs');
const path = require('node:path');
module.exports = async ({ win, app }) => {
  const ws = process.env.CAVE_SAMPLE ?? '/tmp/cave-sample';
  const wc = win.webContents;
  const js = (c) => wc.executeJavaScript(c, true);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const file = (rel) => path.join(ws, rel);
  const put = (rel, text) => { fs.mkdirSync(path.dirname(file(rel)), { recursive: true }); fs.writeFileSync(file(rel), text); };
  const read = (rel) => fs.readFileSync(file(rel), 'utf8');
  const waitFor = async (expr, what, ms = 20000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (await js(`Boolean(${expr})`).catch(() => false)) return true; await sleep(50); }
    throw new Error(`timeout waiting for ${what}`);
  };
  const results = [];
  const check = (ok, what, info = '') => { results.push([!!ok, what]); console.log(`[glitch] ${ok ? 'ok' : 'GLITCH'}: ${what}${info !== '' ? ` (${info})` : ''}`); };
  const key = (keyCode, modifiers = []) => {
    wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    if (keyCode.length === 1 && !modifiers.includes('control') && !modifiers.includes('alt')) wc.sendInputEvent({ type: 'char', keyCode, modifiers });
    wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
  };
  const click = (x, y, button = 'left') => {
    x = Math.round(x); y = Math.round(y);
    wc.sendInputEvent({ type: 'mouseMove', x, y });
    wc.sendInputEvent({ type: 'mouseDown', x, y, button, clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x, y, button, clickCount: 1 });
  };
  const open = async (p) => { await js(`window.__cave.openPage(${JSON.stringify(p)}, { reveal: true })`); await waitFor(`window.__cave.current.value?.path === ${JSON.stringify(p)}`, p); };
  const saved = () => waitFor("window.__cave.saveState.value === 'saved'", 'saved');
  const text = () => js('window.__cave.editor.text()');
  const toEnd = () => js('(() => { const v = window.__cave.editor.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.length }, scrollIntoView: true }); })()');
  const errors = [];
  wc.on('console-message', (e) => { const m = e.message ?? ''; if (e.level === 'error' && !/ResizeObserver|net::ERR|Content Security/.test(m)) errors.push(m.slice(0, 200)); });
  const part = async (name, fn) => { try { await fn(); } catch (e) { check(false, name, e.message); } };
  try {
    win.setSize(1360, 840);
    const para = (n) => `Paragraph ${n} with **bold** words, a [[Page 3]] link, and enough text to wrap over the edge of the page at least once, so that heights are only known when it is drawn.`;
    for (let i = 0; i < 40; i++) put(`Many/Page ${i}.md`, `---\nstatus: ${['todo', 'doing', 'done'][i % 3]}\nkind: item\n---\n# Page ${i}\n\nText of page ${i}.\n`);
    put('Many.md', '# Many\n');
    put('Long.md', `# Long\n\n${Array.from({ length: 1500 }, (_, i) => (i % 25 ? para(i) : `## Part ${i / 25}`)).join('\n\n')}\n`);
    put('View.md', '# View\n\nAbove.\n\n```view\ntype: table\nquery: kind:item\ncolumns: [title, status]\n```\n\nBelow.\n');
    for (const n of ['A', 'B', 'C']) put(`Type ${n}.md`, `# Type ${n}\n\nStart.\n`);
    await waitFor('window.__cave && window.__cave.workspace.value && window.__cave.tree.rows.length > 0', 'workspace');
    await waitFor("window.__cave.indexStatus.value.state === 'ready' && window.__cave.tree.rows.some((r) => r.path === 'Type C.md')", 'indexing');
    await sleep(1500);
    await js(`(() => {
      const g = (window.__g = { shifts: [], long: [], frames: null });
      const name = (n) => n && n.nodeType === 1 ? (n.id ? '#' + n.id : '.' + String(n.className?.baseVal ?? n.className).trim().split(/\\s+/).slice(0, 2).join('.')) : n ? 'text' : '?';
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.sources.some((s) => s.previousRect.width && s.currentRect.width)) g.shifts.push({ t: e.startTime, v: e.value, what: e.sources.filter((s) => s.previousRect.width && s.currentRect.width).map((s) => name(s.node) + ' ' + Math.round(s.previousRect.y) + '>' + Math.round(s.currentRect.y) + ' x' + Math.round(s.previousRect.x) + '>' + Math.round(s.currentRect.x)).slice(0, 3) }); }).observe({ type: 'layout-shift', buffered: false });
      new PerformanceObserver((l) => { for (const e of l.getEntries()) g.long.push({ t: e.startTime, d: e.duration }); }).observe({ type: 'longtask', buffered: false });
      g.reset = () => { g.shifts.length = 0; g.long.length = 0; g.at = performance.now(); };
      g.watch = (fn) => { const w = { on: true, seen: [] }; g.frames = w; const f = () => { if (!w.on) return; const v = fn(); if (w.seen[w.seen.length - 1] !== v) w.seen.push(v); requestAnimationFrame(f); }; requestAnimationFrame(f); };
      g.stop = () => { g.frames.on = false; return g.frames.seen; };
    })()`);
    const shifts = async (min = 0.002) => (await js('window.__g.shifts')).filter((s) => s.v > min);

    // 1. what is typed is kept
    await part('typing while pages open', async () => {
      // a slow disk: reading a page takes 300 ms
      await js("(() => { const s = window.__cave.active, w = s.ws; window.__slow = () => { s.ws = new Proxy(w, { get: (t, k) => k !== 'readPage' ? t[k] : async (...a) => { const d = await t.readPage(...a); await new Promise((x) => setTimeout(x, 300)); return d; } }); }; window.__fast = () => { s.ws = w; }; })()");
      for (const slow of [false, true]) {
        await open('Type A.md'); await toEnd(); await sleep(100);
        if (slow) await js('window.__slow()');
        const word = slow ? 'slowwords' : 'fastwords';
        for (let i = 0; i < 4; i++) { key(word[i]); await sleep(15); }
        await js("void window.__cave.openPage('Type B.md')");
        for (let i = 4; i < word.length; i++) { key(word[i]); await sleep(30); }
        await waitFor("window.__cave.current.value.path === 'Type B.md'", 'Type B');
        await sleep(1200); await saved();
        await js('window.__fast()');
        const a = read('Type A.md'), b = read('Type B.md');
        const all = (a.match(/(?:slow|fast)\w*/g) ?? []).pop() ?? '';
        const kept = [...word].every((c, i) => i < 4 || (a + b).includes(word.slice(4, i + 1)) || b.includes(word.slice(i)));
        check(a.includes(word) || (all + b).length >= word.length && kept && (all.length + (b.length - '# Type B\n\nStart.\n'.length)) === word.length, `what is typed while another page opens is kept${slow ? ', on a slow disk' : ''}`, `A has “${all}”, B is ${JSON.stringify(b.slice(0, 40))}`);
        put('Type B.md', '# Type B\n\nStart.\n'); await sleep(900);
      }
    });
    await part('typing while tabs change', async () => {
      await open('Type A.md'); const one = await js('window.__cave.activeTabId.value');
      await js("window.__cave.openInNewTab('Type B.md')"); await sleep(900); const two = await js('window.__cave.activeTabId.value');
      for (const slow of [false, true]) {
        put('Type A.md', '# Type A\n\nStart.\n'); put('Type B.md', '# Type B\n\nStart.\n'); await sleep(900);
        await js(`window.__cave.activateTab('${one}')`); await sleep(500); await toEnd();
        if (slow) await js('window.__slow()');
        for (const c of 'tabw') { key(c); await sleep(15); }
        await js(`void window.__cave.activateTab('${two}')`);
        for (const c of 'ordstyped') { key(c); await sleep(25); }
        await sleep(1500); await saved(); await js('window.__fast()');
        const extra = (read('Type A.md') + read('Type B.md')).replace(/# Type [AB]|Start\.|\s/g, '');
        check([...extra].sort().join('') === [...'tabwordstyped'].sort().join(''), `what is typed while the tab changes is kept${slow ? ', on a slow disk' : ''}`, `${JSON.stringify(read('Type A.md').slice(8))} and ${JSON.stringify(read('Type B.md').slice(0, 30))}`);
      }
      await js(`window.__cave.closeTab('${two}')`); await sleep(400);
    });
    await part('typing while saved and changed outside', async () => {
      await open('Type C.md'); await toEnd();
      const line = 'the quick brown fox jumps over the lazy dog again and again ';
      for (let i = 0; i < 180; i++) {
        key(line[i % line.length] === ' ' ? 'Space' : line[i % line.length]);
        if (line[i % line.length] === ' ') wc.sendInputEvent({ type: 'char', keyCode: ' ' });
        await sleep(12);
        if (i % 60 === 30) fs.writeFileSync(file('Type C.md'), read('Type C.md').replace('# Type C\n', `# Type C\n\nOutside ${i}.\n`));
      }
      await sleep(2500);
      const got = await text(); const want = Array.from({ length: 180 }, (_, i) => line[i % line.length]).join('').trimEnd();
      check(got.includes(want), 'steady typing survives saves and changes from outside', got.includes(want) ? '' : JSON.stringify(got.slice(0, 330)));
      check(/Outside 30/.test(got) && /Outside 150/.test(got), 'and the outside changes are in', (got.match(/Outside \d+/g) ?? []).join());
      check(!/<<<<|>>>>/.test(got), 'without conflict marks');
      await saved().catch(() => {}); check(read('Type C.md') === await text(), 'and the file is what the editor shows');
    });

    // 2. fast clicking about
    await part('fast page changes', async () => {
      await js("(() => { for (let i = 0; i < 40; i++) setTimeout(() => void window.__cave.openPage('Many/Page ' + i + '.md'), i * 12); })()");
      await sleep(1800);
      const s = await js("({ p: window.__cave.current.value.path, t: window.__cave.editor.text().includes('# Page 39'), tab: window.__cave.tabs.value.find((t) => t.id === window.__cave.activeTabId.value).path, tree: document.querySelector('.tree .selected, .tree [aria-selected=true]')?.textContent })");
      check(s.p === 'Many/Page 39.md' && s.t && s.tab === s.p && /Page 39/.test(s.tree ?? ''), 'after a run of fast page changes, text, tab and tree agree', JSON.stringify(s));
      let clean = true; for (let i = 0; i < 40; i++) if (!read(`Many/Page ${i}.md`).includes(`Text of page ${i}.\n`)) clean = false;
      check(clean, 'and no page got another page’s text');
    });
    await part('flashes', async () => {
      await js("window.__g.reset(); window.__g.watch(() => { const c = document.querySelector('.cm-content'); return !c ? 'no editor' : c.textContent.trim() ? 'text' : 'blank'; })");
      for (let i = 0; i < 12; i++) { await open(`Many/Page ${i}.md`); await sleep(120); }
      const seen = await js('window.__g.stop()');
      check(seen.length === 1, 'changing pages never shows an empty editor', seen.join(' > '));
      const s = await shifts(); check(!s.length, 'and nothing jumps', s.slice(0, 4).map((x) => `${x.v.toFixed(3)} ${x.what.join('; ')}`).join(' | '));
    });
    await part('tab changes', async () => {
      await open('Long.md'); await sleep(500);
      await js("window.__cave.editor.scrollToLine(900)"); await sleep(500);
      const top = await js('window.__cave.editor.topLine()'); const first = await js('window.__cave.activeTabId.value');
      await js("window.__cave.openInNewTab('View.md')"); await waitFor("document.querySelectorAll('.vb-table tbody tr').length > 5", 'the table'); await sleep(500);
      const second = await js('window.__cave.activeTabId.value');
      await js("window.__g.reset(); window.__g.watch(() => { const c = document.querySelector('.cm-content'); return !c ? 'no editor' : c.textContent.trim() ? 'text' : 'blank'; })");
      let worst = 0;
      for (let i = 0; i < 6; i++) {
        await js(`window.__cave.activateTab('${i % 2 ? second : first}')`); await sleep(450);
        if (!(i % 2)) worst = Math.max(worst, Math.abs((await js('window.__cave.editor.topLine()')) - top));
      }
      const seen = await js('window.__g.stop()');
      check(worst <= 1, 'a long page is where it was left after changing tabs', `off by ${worst} lines`);
      check(!seen.some((x) => x !== 'text'), 'changing tabs never shows an empty editor', seen.join(' > '));
      const s = await shifts(0.01); check(!s.length, 'changing tabs: nothing jumps', s.slice(0, 5).map((x) => `${x.v.toFixed(3)} ${x.what.join('; ')}`).join(' | '));
      for (let i = 0; i < 20; i++) void js(`void window.__cave.activateTab('${i % 2 ? second : first}')`);
      await sleep(2500);
      const st = await js("({ tab: window.__cave.tabs.value.find((t) => t.id === window.__cave.activeTabId.value).path, page: window.__cave.current.value.path, text: window.__cave.editor.text().slice(0, 8) })");
      check(st.tab === st.page && st.text.startsWith('# ' + st.page.replace('.md', '')), 'after twenty tab clicks at once, tab and page agree', JSON.stringify(st));
      await js(`window.__cave.closeTab('${second}')`); await sleep(400);
    });
    await part('a view fills in', async () => {
      await open('Type A.md'); await sleep(300); await js('window.__g.reset()');
      await open('View.md'); await waitFor("document.querySelectorAll('.vb-table tbody tr').length > 5", 'the table'); await sleep(900);
      await open('Type A.md'); await sleep(400); await js('window.__g.reset()');
      await js("window.__g.watch(() => { const b = [...document.querySelectorAll('.cm-line')].find((l) => /^Below/.test(l.textContent)); return b ? Math.round(b.getBoundingClientRect().top) : null; })");
      await open('View.md'); await sleep(1500);
      const seen = (await js('window.__g.stop()')).filter((x) => x !== null);
      check(new Set(seen).size <= 1, 'text under a table seen before does not move when its page opens again', seen.join(' > '));
      // the same table, while a page it lists changes: the rows stay, nothing collapses
      await js("window.__g.watch(() => { const r = document.querySelectorAll('.vb-table tbody tr').length; return r + '@' + Math.round(document.querySelector('.vb-table')?.getBoundingClientRect().height ?? 0); })");
      for (let i = 0; i < 4; i++) { put('Many/Page 2.md', read('Many/Page 2.md') + `\nmore ${i}\n`); await sleep(700); }
      const rows = await js('window.__g.stop()'); check(rows.length === 1, 'a table stays still while one of its pages changes', rows.join(' > '));
    });

    // 3. keys are quick
    await part('typing speed', async () => {
      for (const [p, what] of [['Type A.md', 'a short page'], ['Long.md', 'a very long page'], ['View.md', 'a page with a table']]) {
        await open(p); await sleep(700); await toEnd(); await sleep(400);
        await js("(() => { window.__g.reset(); window.__lat = []; const c = document.querySelector('.cm-content'); window.__kd ??= addEventListener('keydown', (e) => { const t = e.timeStamp; requestAnimationFrame(() => setTimeout(() => window.__lat.push(performance.now() - t))); }, true) ?? true; })()");
        for (let i = 0; i < 60; i++) { key('abcdefghij'[i % 10]); await sleep(35); }
        await sleep(900);
        const lat = (await js('window.__lat')).sort((a, b) => a - b); const long = await js('window.__g.long.map((x) => Math.round(x.d))');
        const p95 = Math.round(lat[Math.floor(lat.length * 0.95)] ?? 0);
        check(p95 < 100, `keys show quickly on ${what}`, `half within ${Math.round(lat[lat.length >> 1])} ms, 95% within ${p95} ms, slowest ${Math.round(lat[lat.length - 1])} ms; pauses ${long.join(',') || 'none'}`);
        const vis = await js("(() => { const v = window.__cave.editor.view, c = v.coordsAtPos(v.state.selection.main.head), r = v.scrollDOM.getBoundingClientRect(); return !!c && c.top >= r.top && c.bottom <= r.bottom; })()");
        check(vis, `the cursor stays in sight while typing on ${what}`);
      }
    });

    // 4. focus and menus
    await part('focus and menus', async () => {
      await open('Type A.md'); await toEnd(); await sleep(300);
      for (const [name, go] of [['Preferences', 'openPreferences()'], ['Help', "openHelp('about')"], ['Plugins', 'openPlugins()'], ['Export', 'openExport()'], ['Shortcuts', 'openShortcuts()']]) {
        await toEnd(); await js(`void window.__cave.${go}`); await sleep(700);
        const up = await js("!!document.querySelector('[role=dialog], dialog, .dialog, .modal')");
        key('Escape'); await sleep(350);
        const s = await js("({ gone: !document.querySelector('[role=dialog], dialog, .dialog, .modal'), at: document.activeElement?.className?.slice?.(0, 40) || document.activeElement?.tagName })");
        check(up && s.gone, `Escape closes ${name}`, up ? '' : 'it did not open'); check(/cm-content/.test(s.at), `and the cursor is back in the page after ${name}`, s.at);
        if (!s.gone) await js('window.__cave.closeDialog?.()');
      }
      const box = await js("(() => { const b = [...document.querySelectorAll('.headerbar button')].map((x) => { const r = x.getBoundingClientRect(); return { t: x.title || x.getAttribute('aria-label') || x.textContent, x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width }; }); return b.filter((x) => x.w > 0); })()");
      const menu = box.find((b) => /menu/i.test(b.t));
      if (menu) {
        const isUp = () => js("!!document.querySelector('.menu, [role=menu], .popover')");
        const seen = []; for (let i = 0; i < 6; i++) { click(menu.x, menu.y); await sleep(200); seen.push(await isUp()); }
        check(seen.join() === 'true,false,true,false,true,false', 'the menu button opens and closes the menu each time', seen.join());
        if (await isUp()) { key('Escape'); await sleep(200); }
      }
    });

    await part('undo', async () => {
      await open('Type A.md');
      await js("window.__cave.deletePage('Many/Page 30.md')"); await sleep(400); await js("window.__cave.deletePage('Many/Page 31.md')"); await sleep(400);
      await js("[...document.querySelectorAll('.toast button')].find((b) => b.textContent === 'Undo').click()"); await sleep(1500);
      check(fs.existsSync(file('Many/Page 31.md')) && !fs.existsSync(file('Many/Page 30.md')), 'the Undo on the screen undoes the last thing done');
    });

    // 5. sizes
    await part('window sizes', async () => {
      const bad = [];
      for (const p of ['View.md', 'Long.md']) { await open(p); await sleep(400);
        for (const w of [1360, 1100, 900, 760, 620, 480, 380]) {
          win.setSize(w, 780); await sleep(450);
          const o = await js("(() => { const W = innerWidth; const out = [...document.querySelectorAll('.headerbar button, .tabbar button, .toolbar button, .status *')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && getComputedStyle(b).visibility !== 'hidden' && (r.right > W + 1 || r.left < -1) && !b.closest('.sidebar'); }).map((b) => b.title || b.className); return { page: document.documentElement.scrollWidth - W, out: out.slice(0, 3), W }; })()");
          if (o.page > 0 || o.out.length) bad.push(`${p} at ${w}: ${JSON.stringify(o)}`);
        } }
      win.setSize(1360, 840); await sleep(600);
      check(!bad.length, 'nothing is cut off from full width down to phone width', bad.slice(0, 4).join(' | '));
    });

    // 6. nothing piles up
    await part('memory', async () => {
      const count = async () => { wc.debugger.isAttached() || wc.debugger.attach('1.3'); await wc.debugger.sendCommand('HeapProfiler.collectGarbage'); const m = await wc.debugger.sendCommand('Memory.getDOMCounters'); return m; };
      const round = async () => { for (let i = 0; i < 40; i++) { await js(`window.__cave.openPage('${i % 4 === 3 ? 'View.md' : `Many/Page ${i}.md`}')`); await sleep(30); } await sleep(500); };
      await round(); await round(); const a = await count(); await round(); await round(); await round(); const b = await count();
      check(b.nodes < a.nodes * 1.25 && b.jsEventListeners < a.jsEventListeners * 1.25, 'opening 120 more pages leaves nothing behind', `elements ${a.nodes} > ${b.nodes}, listeners ${a.jsEventListeners} > ${b.jsEventListeners}`);
      wc.debugger.detach();
    });

    // 7. random use
    await part('random use', async () => {
      let seed = Number(process.env.GLITCH_SEED ?? 1); const steps = Number(process.env.GLITCH_STEPS ?? 250);
      const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
      const acts = []; let stuck = null; const before = errors.length;
      const pages = ['Type A.md', 'Type B.md', 'View.md', 'Many/Page 5.md', 'Long.md'];
      for (let i = 0; i < steps && !stuck; i++) {
        const a = rnd(12); acts.push(a);
        if (a < 3) for (let k = 0; k < 5; k++) key('abcde'[rnd(5)]);
        else if (a === 3) key(['Up', 'Down', 'Left', 'Right', 'PageDown', 'Home', 'End'][rnd(7)]);
        else if (a === 4) key('Enter'); else if (a === 5) key('Backspace'); else if (a === 6) key('Tab', rnd(2) ? ['shift'] : []);
        else if (a === 7) key('z', ['control']); else if (a === 8) key('Escape');
        else if (a === 9) await js(`void window.__cave.openPage('${pages[rnd(5)]}')`);
        else if (a === 10) { const r = await js("(() => { const r = document.querySelector('.cm-content')?.getBoundingClientRect(); return r && { x: r.x, y: Math.max(r.y, 90), w: r.width }; })()"); if (r) click(r.x + rnd(Math.max(1, Math.floor(r.w))), r.y + rnd(500), rnd(4) ? 'left' : 'right'); }
        else fs.appendFileSync(file(pages[rnd(4)]), `\noutside ${i}\n`);
        await sleep(rnd(70));
        if (i % 25 === 24) { const r = await Promise.race([js('1'), sleep(5000).then(() => null)]); if (r === null) stuck = i; }
      }
      check(!stuck, 'random use never freezes the window', stuck ?? `${steps} steps, seed ${process.env.GLITCH_SEED ?? 1}`);
      for (let i = 0; i < 4; i++) { key('Escape'); await sleep(150); }
      const err = errors.slice(before); check(!err.length, 'random use causes no errors', [...new Set(err)].slice(0, 4).join(' | '));
      await sleep(2500);
      const p = await js('window.__cave.current.value?.path'); const st = await js('window.__cave.saveState.value');
      check(st === 'saved' && read(p) === await text(), 'afterwards the file is what the editor shows', `${p}, ${st}`);
      const left = await js("[...document.querySelectorAll('.menu, .popover, [role=menu], .cm-tooltip')].filter((x) => x.getClientRects().length).map((x) => x.className)"); check(!left.length, 'and no menu or hint is left on the screen', left.join());
    });
    check(!errors.length, 'no errors in the console', [...new Set(errors)].slice(0, 4).join(' | '));
  } catch (e) { check(false, 'the run', e.stack); }
  const bad = results.filter(([ok]) => !ok).length;
  console.log(bad ? `[glitch] ${bad} of ${results.length} FOUND A GLITCH` : `[glitch] PASSED (${results.length} checks)`);
  app.exit(bad ? 1 : 0);
};
