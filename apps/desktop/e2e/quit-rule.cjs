// Quitting the app while a rule is halfway: the rule finishes first. Run: node e2e/run.mjs e2e/quit-rule.cjs
const fs = require('node:fs');
const path = require('node:path');
module.exports = async ({ win, app }) => {
  const ws = process.env.CAVE_SAMPLE ?? '/tmp/cave-sample';
  const js = (c) => win.webContents.executeJavaScript(c, true);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (expr, what) => { for (let i = 0; i < 150; i++) { if (await js(`Boolean(${expr})`)) return; await sleep(100); } throw new Error(`timeout waiting for ${what}`); };
  const PARTS = 40;
  try {
    await waitFor("window.__cave && window.__cave.workspace.value && window.__cave.indexStatus.value.state === 'ready'", 'the workspace');
    await js(`window.__cave.setTrust('me')`); // (rules put in the folder from outside would wait for an OK)
    const steps = Array.from({ length: PARTS }, (_, i) => `      - create_page: { name: "Part ${i + 1}", in: Quit }`).join('\n');
    fs.mkdirSync(path.join(ws, 'Quit'), { recursive: true });
    fs.writeFileSync(path.join(ws, 'Quit', 'Job.md'), '---\nkind: quitjob\nstatus: todo\n---\n# Job\n');
    fs.mkdirSync(path.join(ws, '.cave-notes'), { recursive: true });
    fs.writeFileSync(path.join(ws, '.cave-notes', 'automations.yaml'), `rules:\n  - id: many\n    where: kind:quitjob\n    on: button\n    do:\n${steps}\n      - set_property: { status: done }\n`);
    await js('window.__cave.ws.automationReload()');
    for (let i = 0; ; i++) {
      if (await js("window.__cave.ws.automationStatus().then((s) => s.rules.some((r) => r.id === 'many'))")) break;
      if (i > 100) throw new Error('timeout waiting for the rule: ' + JSON.stringify(await js('window.__cave.ws.automationStatus()')).slice(0, 900));
      await sleep(100);
    }
    // the last thing the process does: what the rule left behind
    process.on('exit', () => {
      const made = fs.readdirSync(path.join(ws, 'Quit')).filter((n) => n.startsWith('Part ')).length;
      const done = /status: done/.test(fs.readFileSync(path.join(ws, 'Quit', 'Job.md'), 'utf8'));
      fs.writeSync(1, made === PARTS && done ? `[e2e] ok: the rule finished before the app ended\n` : `[e2e] FAIL the rule was cut off after ${made} of ${PARTS} pages (done: ${done})\n`);
    });
    void js("void window.__cave.ws.automationButton('many', 'Quit/Job.md').catch(() => {})").catch(() => {});
    for (let i = 0; !fs.existsSync(path.join(ws, 'Quit', 'Part 1.md')); i++) { if (i > 1000) throw new Error('the rule did not start'); await sleep(5); }
    const made = fs.readdirSync(path.join(ws, 'Quit')).filter((n) => n.startsWith('Part ')).length;
    console.log(`[e2e] quitting after ${made} of ${PARTS} pages`);
    app.quit();
  } catch (err) {
    console.log('[e2e] FAIL', err);
    app.quit();
  }
};
