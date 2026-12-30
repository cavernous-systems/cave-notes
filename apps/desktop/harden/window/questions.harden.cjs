// The windows that ask before something may run, used as a person does: with the mouse and the keyboard. Nothing may run without
// its own yes; a key or click meant for something else is never a yes; a question is always answerable, and never blocks the next.
const fs = require('node:fs');
const path = require('node:path');
const { dialog } = require('electron');
module.exports = async ({ win, app }) => {
  const h = require('./lib.cjs')({ win, app });
  const { js, sleep, check, ws } = h;
  // no password dialog of the system: this computer is played as one without
  const access = fs.accessSync;
  fs.accessSync = (p, ...a) => { if (path.basename(String(p)) === 'pkexec') throw new Error('not here'); return access(p, ...a); };
  // (the question about JavaScript is the system's own window; what it was asked and what it answers)
  const native = [];
  let nativeAnswer = 0;
  dialog.showMessageBox = async (...a) => { native.push(a[a.length - 1]); return { response: nativeAnswer }; };
  const key = (keyCode, w = win) => { w.webContents.sendInputEvent({ type: 'keyDown', keyCode }); if (keyCode === 'Enter' || keyCode === 'Space') w.webContents.sendInputEvent({ type: 'char', keyCode: keyCode === 'Enter' ? '\r' : ' ' }); w.webContents.sendInputEvent({ type: 'keyUp', keyCode }); };
  const clickAt = ({ x, y }, w = win) => { for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) w.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 }); };
  const find = (sel, text) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((b) => b.getClientRects().length && (${JSON.stringify(text ?? null)} === null || b.textContent.trim().includes(${JSON.stringify(text ?? '')})))`;
  const at = async (sel, text) => js(`(() => { const e = ${find(sel, text)}; if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const click = async (sel, text) => { const p = await at(sel, text); if (!p) throw new Error(`nothing to click: ${sel} ${text ?? ''}`); clickAt(p); await sleep(250); return p; };
  const Q = '.permission-layer';
  const question = () => js(`(() => { const q = document.querySelector('${Q} .dialog'); if (!q) return null; const b = [...q.querySelectorAll('.dialog-actions button')]; const r = q.getBoundingClientRect(); return { title: q.querySelector('h2').textContent, line: q.querySelector('p')?.textContent, details: q.querySelector('pre')?.textContent ?? null, safe: b[0].textContent, risky: b[1].textContent, wakes: b[1].disabled, focus: document.activeElement === b[0], html: q.querySelectorAll('pre *, h2 *, p *').length, inside: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, seen: b.every((x) => { const y = x.getBoundingClientRect(); return y.bottom <= innerHeight && y.top >= 0 && document.elementFromPoint(y.x + y.width / 2, y.y + y.height / 2) === x; }) }; })()`);
  const asked = async (ms = 6000) => { for (let t = 0; t < ms; t += 100) { const q = await question(); if (q) return q; await sleep(100); } return null; };
  const gone = async () => { for (let t = 0; t < 3000; t += 100) { if (!(await question())) return true; await sleep(100); } return false; };
  const press = (rule, page = 'Page.md') => js(`(() => { window.__r ??= {}; window.__r[${JSON.stringify(rule)}] = 'waiting'; window.__cave.ws.automationButton(${JSON.stringify(rule)}, ${JSON.stringify(page)}).then((r) => { window.__r[${JSON.stringify(rule)}] = r.status + ': ' + r.detail; }, (e) => { window.__r[${JSON.stringify(rule)}] = 'threw ' + e.message; }); })()`);
  const result = async (rule, ms = 8000) => { for (let t = 0; t < ms; t += 100) { const r = await js(`window.__r?.[${JSON.stringify(rule)}]`); if (r && r !== 'waiting') return r; await sleep(100); } return 'waiting'; };
  const text = (p = 'Page.md') => fs.readFileSync(path.join(ws, p), 'utf8');
  const setting = (k) => js(`window.__cave.settings.value[${JSON.stringify(k)}]`);
  const part = async (name, f) => { try { await f(); } catch (e) { check(false, `${name}: ${e.message}`); } };
  const script = (n) => `{ run_js: { code: "return page.text + '\\\\nBY ${n}\\\\n'" } }`;
  const long = 'x'.repeat(400) + ' ' + Array.from({ length: 300 }, (_, i) => `// line ${i}`).join('\\n');
  try {
    h.write('Page.md', '# Page\n\nWords.\n');
    h.write('.cave-notes/automations.yaml', `rules:
${['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'].map((n) => `  - { id: ${n}, on: button, do: [ ${script(n)} ] }`).join('\n')}
  - { id: byitself, on: { change: status }, do: [ ${script('byitself')} ] }
  - { id: prog, on: button, runs: everywhere, do: [ { run_shell: { command: "echo ran >> ran.txt" } } ] }
  - { id: html, on: button, do: [ { run_js: { code: "// <img src=x onerror='document.title=1'>\\n// ${long}\\nreturn null" } } ] }
  - { id: turned, on: button, do: [ { run_js: { code: "return null // \\u202Eevil\\u202C \\u200Bhidden\\u0007" } } ] }
`);
    await h.ready();
    await js("window.__cave.openPage('Page.md')");

    await part('what came with the workspace', async () => {
      await sleep(1500);
      const ruleIds = () => js('window.__cave.ws.automationStatus().then((s) => s.rules.map((r) => r.id))');
      check((await ruleIds()).length === 0, 'rules that came with the workspace are not in use before anyone said yes');
      if (!(await at('.dialog'))) await js('window.__cave.openArrivals?.() ?? window.__cave.openPlugins()');
      await sleep(400);
      key('Escape'); await sleep(500);
      check((await ruleIds()).length === 0, 'Escape on that question is not a yes');
      await js('window.__cave.openPlugins()'); await sleep(700);
      check(!!(await at('.waiting')), 'what waits can be found in the Plugins window, also when no plugin is installed');
      await click('.dialog label', 'Other people too'); await sleep(600);
      check((await ruleIds()).length === 0, 'saying who changes the workspace (other people too) allows nothing yet');
      await sleep(500);
      await click('.waiting button', 'Allow'); await sleep(2500);
      check((await ruleIds()).length >= 10, 'after it, they are in use');
      for (let i = 0; i < 3; i++) { key('Escape'); await sleep(250); }
    });

    await part('the switches', async () => {
      const open = async () => { await js("window.__cave.openPreferences('sync')"); await sleep(600); if (!(await at('.pref-row', 'Let automations run programs'))) await js("window.__cave.openPreferences('automations')"); await sleep(500); };
      await open();
      const flip = (label) => click('.pref-row', label);
      await flip('Let automations run JavaScript'); await sleep(500);
      check(native.length === 1 && native[0].defaultId === 0 && native[0].cancelId === 0 && !(await setting('automationJs')), 'JavaScript asks first; Cancel is what Enter and Escape give, and leaves it off');
      check((await js(`${find('.pref-row', 'Let automations run JavaScript')}.querySelector('input').checked`)) === false, 'and the switch shows that it is off');
      nativeAnswer = 1; await flip('Let automations run JavaScript'); await sleep(600);
      check(await setting('automationJs'), 'JavaScript is on after a yes');
      if (!(await setting('automationJsAsk'))) { await flip('Show each script before it runs'); await sleep(400); }
      check(await setting('automationJsAsk'), 'each script is shown before it runs');
      await flip('Let automations run programs');
      let q = await asked();
      check(q && q.focus && q.wakes, `turning on programs asks; the safe answer has the focus and the other one sleeps (${q?.title})`);
      const risky = await at(`${Q} .dialog-actions button:nth-child(2)`);
      clickAt(risky); key('Tab'); key('Enter'); await sleep(250);
      const still = await question();
      if (still) { key('Escape'); await gone(); }
      check(!(await setting('automationShell')), 'a click and keys at once, before the question can be read, do not turn programs on');
      await flip('Let automations run programs'); await asked(); key('Escape'); await gone(); await sleep(400);
      check(!(await setting('automationShell')), 'Escape leaves programs off');
      check(!!(await at('.pref-row', 'Let automations run programs')), 'and closes only the question, not Preferences under it');
      if (!(await at('.pref-row', 'Let automations run programs'))) await open();
      const shown = () => js(`${find('.pref-row', 'Let automations run programs')}.querySelector('input').checked`);
      check((await shown()) === false, 'and the switch shows that they are off');
      await flip('Let automations run programs'); await asked(); await sleep(1200);
      await click(`${Q} .dialog-actions button:nth-child(2)`); await sleep(500);
      check((await setting('automationShell')) && (await shown()), 'a real yes turns them on, and the switch shows it');
      for (let i = 0; i < 2; i++) { key('Escape'); await sleep(300); }
    });

    await part('a script', async () => {
      await press('one');
      let q = await asked();
      check(q && /one/.test(q.title) && q.details.includes('BY one'), 'the question says which rule asks, and has the script');
      check(q?.inside && q?.seen, 'both answers can be seen');
      key('Enter');
      check(await gone() && !/BY one/.test(text()), 'Enter is a no');
      check(/skipped|failed|refused/.test(await result('one')), 'and the button says that it did not run');
      await press('one'); await sleep(1200);
      check(!(await question()) && !/BY one/.test(text()), 'a no is remembered');
      await press('two'); await asked(); clickAt(await at(`${Q} .dialog-actions button:nth-child(2)`)); await sleep(150);
      check(!!(await question()) && !/BY two/.test(text()), 'a click where Allow is, before it woke up, does nothing');
      await sleep(1100);
      const onAllow = () => js(`document.activeElement === document.querySelector('${Q} .dialog-actions button:nth-child(2)')`);
      const inIt = () => js(`!!document.activeElement.closest('${Q}')`);
      let kept = true, reached = false;
      for (let i = 0; i < 12; i++) { key('Tab'); await sleep(60); kept &&= await inIt(); }
      for (let i = 0; i < 8 && !reached; i++) { key('Tab'); await sleep(60); reached = await onAllow(); }
      check(kept && reached, 'Tab goes round in the question and does not leave it');
      key('Enter'); await sleep(400);
      check(!!(await question()) && !/BY two/.test(text()), 'Enter does not press Allow, also when Tab moved to it');
      await click(`${Q} .dialog-actions button:nth-child(2)`);
      await result('two'); await sleep(500);
      check(/BY two/.test(text()), 'a click on Allow runs it');
      await press('two'); await sleep(1000);
      check(!(await question()), 'and it does not ask again');
      await press('three'); await asked();
      clickAt({ x: 8, y: 450 }); await sleep(300);
      check(!(await question()) && !/BY three/.test(text()), 'a click beside the question is a no');
    });

    await part('while typing', async () => {
      await js("(() => { const v = window.__cave.editor.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.length } }); })()");
      await press('four');
      for (let i = 0; i < 40; i++) { key(i % 7 === 6 ? 'Space' : i % 11 === 10 ? 'Enter' : 'A'); await sleep(50); }
      await sleep(300);
      check(!/BY four/.test(text()), 'typing on while a question appears never allows it');
      if (await question()) { key('Escape'); await gone(); }
    });

    await part('two at once', async () => {
      await press('five'); await press('six'); await asked(); await sleep(1200);
      check((await js(`document.querySelectorAll('${Q}').length`)) === 1, 'two requests: one question at a time');
      const first = (await question()).title;
      const spot = await at(`${Q} .dialog-actions button:nth-child(2)`);
      clickAt(spot); await sleep(120); clickAt(spot); await sleep(200); clickAt(spot); await sleep(500);
      const second = await question();
      const [a, b] = /five/.test(first) ? ['five', 'six'] : ['six', 'five'];
      check(text().includes(`BY ${a}`) && !text().includes(`BY ${b}`) && second?.title.includes(b), 'clicking on quickly allows the first and not the one after it');
      key('Escape'); await gone(); await result(b);
    });

    await part('in the background', async () => {
      await js("(() => { const v = window.__cave.editor.view; v.focus(); })()");
      fs.writeFileSync(path.join(ws, 'Other.md'), '---\nstatus: a\n---\n# Other\n'); await sleep(1500);
      fs.writeFileSync(path.join(ws, 'Other.md'), '---\nstatus: b\n---\n# Other\n'); await sleep(3000);
      check(!(await question()), 'a rule that starts by itself does not put a question in the way');
      const review = await at('.toast button', 'Review');
      check(!!review && !/BY byitself/.test(text('Other.md')), 'it waits, with a message that has Review');
      if (review) { clickAt(review); const q = await asked(); check(q && /byitself/.test(q.title), 'Review asks the question'); await sleep(1100); await click(`${Q} .dialog-actions button:nth-child(2)`); await sleep(1500); check(/BY byitself/.test(text('Other.md')), 'and after a yes the rule runs for its page'); }
    });

    await part('hostile words', async () => {
      await press('html');
      let q = await asked();
      check(q && q.html === 0 && q.details.includes('<img src=x'), 'HTML in a script is shown as text');
      await click(`${Q} summary`); await sleep(300); q = await question();
      check(q.inside && q.seen, 'a very long script does not push the answers off the window');
      key('Escape'); await gone(); await result('html');
      await press('turned'); q = await asked();
      check(q && !/[\u202A-\u202E\u2066-\u2069\u200B-\u200F\u0007]/.test(q.details + q.title) && q.details.includes('U+202E'), 'characters that turn text round or cannot be seen are made visible');
      key('Escape'); await gone();
    });

    await part('a program', async () => {
      await press('prog'); const q = await asked();
      check(q && q.details.includes('echo ran >> ran.txt'), `a program shows its command (${q?.risky})`);
      check(!fs.existsSync(path.join(ws, 'ran.txt')), 'and has not run yet');
      key('Escape'); await gone(); await sleep(500);
      check(!fs.existsSync(path.join(ws, 'ran.txt')), 'nor after a no');
    });

    await part('forgetting', async () => {
      await js('window.__cave.forgetScriptApprovals()'); await sleep(300);
      await press('two'); check(!!(await asked()), 'after “forget”, what was allowed asks again'); key('Escape'); await gone(); await result('two');
    });

    await part('a window that goes away', async () => {
      await press('seven'); check(!!(await asked()), 'a question is open');
      win.webContents.reload(); await sleep(1500);
      await h.waitFor('window.__cave && window.__cave.workspace.value && window.__cave.tree.rows.length > 0', 'the window again'); await sleep(1500);
      check(!/BY seven/.test(text()), 'reloading the window under a question is not a yes');
      check(!(await question()), 'the question went with the window it was in');
      check(!!(await at('.toast button', 'Review')), 'and its request waits, with a message that has Review');
      await press('eight');
      const q = await asked(8000);
      check(!!q && /eight/.test(q.title), 'and the next question is still asked');
      if (q) { await sleep(1100); await click(`${Q} .dialog-actions button:nth-child(2)`); await result('eight'); await sleep(400); check(/BY eight/.test(text()), 'and can be answered'); }
    });
  } catch (e) { check(false, `the script stopped: ${e.stack || e}`); }
  h.finish();
};
