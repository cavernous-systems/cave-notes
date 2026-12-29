// Exporting a canvas: PNG, JPG, SVG and HTML, in the app's colours or others, all of it or what is selected.
// Run: node e2e/run.mjs e2e/canvas-export.cjs
const fs = require('node:fs');
const path = require('node:path');
const { dialog, BrowserWindow, nativeImage } = require('electron');
module.exports = async ({ win, app }) => {
  const shots = process.env.CAVE_SHOTS;
  const ws = process.env.CAVE_SAMPLE ?? '/tmp/cave-sample';
  const js = (c) => win.webContents.executeJavaScript(c, true);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, what, ms = 20000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (await f()) return; await sleep(80); }
    throw new Error(`timeout waiting for ${what}`);
  };
  const waitFor = (expr, what, ms) => until(() => js(`Boolean(${expr})`), what, ms);
  const check = (c, w) => { if (!c) throw new Error(`CHECK FAILED: ${w}`); console.log('[e2e] ok:', w); };
  const shot = async (n, w = win) => {
    await sleep(400);
    const img = await Promise.race([w.webContents.capturePage(), sleep(5000).then(() => null)]);
    if (img) fs.writeFileSync(path.join(shots, `${n}.png`), img.toPNG());
  };
  const q = JSON.stringify;
  const click = (s) => js(`document.querySelector(${q(s)}).click()`);
  const text = (s) => js(`document.querySelector(${q(s)})?.innerText ?? ''`);
  const set = async (s, v) => { await js(`(() => { const i = document.querySelector(${q(s)}); i.value = ${q(String(v))}; i.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(100); };
  const tick = async (s, on) => { if ((await js(`document.querySelector(${q(s)}).checked`)) !== on) await click(s); await sleep(100); };
  const ready = () => waitFor(`document.querySelector('[data-canvas-export]:not(:disabled)')`, 'the preview');
  const bad = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') bad.push(e.message); });
  // the save dialog answers by itself
  const out = path.join(shots, 'out');
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  let asked = null;
  dialog.showSaveDialog = async (...a) => { asked = a.at(-1); return { canceled: false, filePath: path.join(out, asked.defaultPath) }; };
  const save = async (name) => {
    asked = null;
    await click('[data-canvas-export]');
    await until(() => fs.existsSync(path.join(out, name)) && fs.statSync(path.join(out, name)).size > 0, name);
    await waitFor(`window.__cave.dialog.value?.kind === 'exported'`, 'the message that it is done');
    return fs.readFileSync(path.join(out, name));
  };
  const open = async () => { await js(`window.__cave.closeDialog(); window.__cave.openExport()`); await waitFor(`document.querySelector('[data-canvas-format]')`, 'the dialog'); await ready(); };
  try {
    win.setSize(1300, 900);
    await waitFor('window.__cave && window.__cave.workspace.value && window.__cave.tree.rows.length > 0', 'workspace');
    // a photo larger than it is shown, a picture with see-through parts, and one of a kind drawing programs do not read
    const photo = await js(`(() => { const c = document.createElement('canvas'); c.width = 2400; c.height = 1600; const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 2400, 1600); g.addColorStop(0, '#2a6'); g.addColorStop(1, '#a26'); x.fillStyle = g; x.fillRect(0, 0, 2400, 1600); for (let i = 0; i < 4000; i++) { x.fillStyle = 'hsl(' + (i * 7) % 360 + ' 60% 50%)'; x.fillRect((i * 97) % 2400, (i * 53) % 1600, 22, 22); } const t = document.createElement('canvas'); t.width = t.height = 40; const y = t.getContext('2d'); y.fillStyle = '#3584e4'; y.beginPath(); y.arc(20, 20, 10, 0, 7); y.fill(); return [c.toDataURL('image/jpeg', 0.95), t.toDataURL('image/png'), c.toDataURL('image/webp')].map((d) => d.split(',')[1]); })()`);
    fs.mkdirSync(path.join(ws, 'Pics'), { recursive: true });
    ['photo.jpg', 'dot.png', 'photo.webp'].forEach((f, i) => fs.writeFileSync(path.join(ws, 'Pics', f), Buffer.from(photo[i], 'base64')));
    fs.writeFileSync(path.join(ws, 'Shown page.md'), '---\nstatus: x\n---\n# Shown page\n\nSome **bold** text of a page.\n\n- one\n- two\n\n```mermaid\nflowchart LR\n  A[Start] --> B[End]\n```\n');
    const n = (id, type, x, y, width, height, more) => ({ id, type, x, y, width, height, ...more });
    const canvas = {
      nodes: [
        n('g', 'group', -40, -60, 860, 420, { label: 'A <group> & more', color: '5' }),
        n('t', 'text', 0, 0, 260, 300, { text: '# Heading\nPlain, **bold**, *slanted* and `code`.\n- first item\n- [x] done\n> a quote\nSee [the site](https://example.org/?a=1&b=2) and [[Shown page]]' }),
        n('d', 'text', 320, 0, 200, 140, { text: 'Decide?', shape: 'diamond', color: '1', fill: '3' }),
        n('p', 'text', 580, 0, 200, 60, { text: 'Pill', shape: 'pill', borderStyle: 'dashed', fill: '#224488' }),
        n('e', 'text', 580, 100, 200, 100, { text: 'Ellipse', shape: 'ellipse', borderStyle: 'dotted', borderWidth: 4, color: '#e66100' }),
        n('s', 'text', 340, 180, 180, 170, { text: 'Star', shape: 'star', color: '3' }),
        n('b', 'text', 580, 230, 200, 100, { text: 'On a picture', background: 'Pics/photo.jpg' }),
        n('r', 'text', 860, 230, 200, 100, { text: 'Tiled', background: 'Pics/dot.png', backgroundStyle: 'repeat' }),
        n('i', 'file', 860, 0, 200, 140, { file: 'Pics/photo.webp' }),
        n('f', 'file', 0, 400, 320, 320, { file: 'Shown page.md' }),
        n('l', 'link', 360, 400, 220, 70, { url: 'https://example.org/some/long/path' }),
        n('h', 'text', 360, 500, 220, 90, { text: 'שלום עולם and Greek λόγος\nemoji 🎉 fine' }),
        n('o', 'text', 620, 400, 200, 60, { text: Array.from({ length: 12 }, (_, i) => `line ${i}`).join('\n') }),
        n('x', 'text', 9000, 200, 200, 80, { text: 'Far away' }),
        n('m', 'file', 860, 400, 200, 70, { file: 'Pics/gone.png' }),
      ],
      edges: [
        { id: 'e1', fromNode: 't', toNode: 'd', fromSide: 'right', toSide: 'left', label: 'then', color: '4' },
        { id: 'e2', fromNode: 'd', toNode: 's', fromSide: 'bottom', toSide: 'top', lineStyle: 'dashed', lineWidth: 4, fromEnd: 'arrow' },
        { id: 'e3', fromNode: 'f', toNode: 'l', fromSide: 'right', toSide: 'left', lineStyle: 'dotted' },
        { id: 'e4', fromNode: 'p', toNode: 'e', fromSide: 'bottom', toSide: 'top', front: true },
      ],
      looseEdges: [{ id: 'e5', fromX: 640, fromY: 520, toX: 800, toY: 700, color: '#c01c28' }],
    };
    fs.writeFileSync(path.join(ws, 'Map.canvas'), JSON.stringify(canvas));
    fs.writeFileSync(path.join(ws, 'Blank.canvas'), '');
    await sleep(1500);
    await js(`window.__cave.openPage('Map.canvas', { reveal: true })`);
    await waitFor(`window.__cave.canvasView.value?.current.nodes.length === 15`, 'the canvas');
    await sleep(1500);
    await js(`(() => { const v = window.__cave; v.toggleLeft?.(); })()`);
    await js(`window.__cave.canvasView.value.setViewport({ x: 70, y: 110, zoom: 1 })`);
    await shot('00-app');
    const before = bad.splice(0); // (what opening a canvas says)
    if (before.length > 0) console.log('[e2e] note: said while opening:', before.join(' | '));

    // ---- the dialog
    await js(`localStorage.removeItem('cave-notes.canvas.export')`);
    await open();
    check((await js(`document.querySelector('.dialog h2, .dialog-title')?.innerText`)) === 'Export Canvas', 'Export on a canvas asks about pictures, not documents');
    check(/1 card has more text than fits/.test(await text('[data-canvas-cut]')), 'it says that a card has more text than fits');
    check(/picture on this canvas could not be read/.test(await text('[data-canvas-missing]')), 'and that a picture is missing');
    await shot('01-dialog');

    // ---- SVG
    await set('[data-canvas-format]', 'svg');
    const svg = (await save('Map.svg')).toString('utf8');
    check(asked.filters[0].extensions[0] === 'svg' && asked.title === 'Export Canvas', 'the save dialog is for that kind of file');
    check(!/cave-asset|foreignObject|var\(--|context-stroke|NaN|undefined/.test(svg.replace(/base64,[^"]*/g, '')), 'the SVG has nothing in it that only the app understands');
    for (const t of ['A &lt;group&gt; &amp; more', 'Heading', 'bold', 'slanted', 'then', 'Far away', 'Start', 'שלום']) check(svg.includes(t), `the text “${t}” is in it`);
    check(svg.includes('xlink:href="https://example.org/?a=1&amp;b=2"') && svg.includes('xlink:href="https://example.org/some/long/path"'), 'links go where they went');
    const wellFormed = await js(`(() => { const d = new DOMParser().parseFromString(${q(svg)}, 'image/svg+xml'); return d.querySelector('parsererror')?.textContent ?? 'ok'; })()`);
    check(wellFormed === 'ok', `it is well-formed (${wellFormed})`);
    check(svg.length < 1_500_000, `large photos are made smaller (${Math.round(svg.length / 1000)} kB)`);

    // ---- only what is selected, on white, see-through
    await js(`window.__cave.closeDialog(); window.__cave.canvasView.value.select(${q(canvas.nodes.filter((x) => x.x < 5000).map((x) => x.id))}); window.__cave.openCanvasExport(true)`);
    await waitFor(`document.querySelector('[data-canvas-format]')`, 'the dialog');
    await ready();
    check(await js(`document.querySelector('[data-canvas-selection]').checked`), 'an export of the selection starts with only that');
    await set('[data-canvas-format]', 'png');
    await set('[data-canvas-scale]', 1);
    const dark = nativeImage.createFromBuffer(await save('Map.png'));
    check(dark.getSize().width > 1100 && dark.getSize().width < 1250, `the picture has the size of the cards (${q(dark.getSize())})`);
    const pixel = (img, x, y) => { const { width } = img.getSize(); const b = img.toBitmap(); const i = (y * width + x) * 4; return [b[i + 2], b[i + 1], b[i], b[i + 3]]; };
    check(q(pixel(dark, 2, 2)) === '[30,30,30,255]', 'dark, as on the screen');
    fs.renameSync(path.join(out, 'Map.png'), path.join(out, 'dark.png'));
    await js(`window.__cave.closeDialog(); window.__cave.openCanvasExport(true)`);
    await waitFor(`document.querySelector('[data-canvas-format]')`, 'the dialog');
    await ready();
    check((await js(`document.querySelector('[data-canvas-scale]').value`)) === '1', 'the choices are remembered');
    await set('[data-canvas-colors]', 'light');
    await ready();
    await set('[data-canvas-scale]', 2);
    await tick('[data-canvas-background]', false);
    await shot('02-see-through');
    const light = nativeImage.createFromBuffer(await save('Map.png'));
    check(light.getSize().width === dark.getSize().width * 2, 'twice the size');
    check(pixel(light, 2, 2)[3] === 0, 'see-through where there is nothing');
    check(pixel(light, 2 * 1000, 2 * 160)[3] === 255 || pixel(light, 2 * 200, 2 * 120)[3] === 255, 'but the cards are solid');
    check((await js(`document.documentElement.dataset.theme`)) !== 'light', 'the app keeps its own colours');
    fs.renameSync(path.join(out, 'Map.png'), path.join(out, 'light.png'));

    await js(`window.__cave.closeDialog(); window.__cave.openCanvasExport(true)`);
    await waitFor(`document.querySelector('[data-canvas-format]')`, 'the dialog');
    await ready();
    await set('[data-canvas-format]', 'jpg');
    const jpg = await save('Map.jpg');
    check(jpg[0] === 0xff && jpg[1] === 0xd8 && pixel(nativeImage.createFromBuffer(jpg), 4, 4)[0] > 250, 'a JPG has a background all the same');

    // ---- a web page
    await js(`window.__cave.closeDialog(); window.__cave.openCanvasExport(true)`);
    await waitFor(`document.querySelector('[data-canvas-format]')`, 'the dialog');
    await ready();
    await set('[data-canvas-format]', 'html');
    await tick('[data-canvas-background]', true);
    const html = (await save('Map.html')).toString('utf8');
    check(!/cave-asset|data-node=/.test(html), 'the web page stands alone');
    const w = new BrowserWindow({ show: false, width: 1300, height: 900, webPreferences: { sandbox: true } });
    const asks = [];
    w.webContents.session.webRequest.onBeforeRequest((r, cb) => { if (r.webContentsId === w.webContents.id && !/^(file|data):/.test(r.url)) asks.push(r.url); cb({}); });
    await w.loadFile(path.join(out, 'Map.html'));
    const there = (c) => w.webContents.executeJavaScript(c, true);
    check((await there(`document.querySelectorAll('.cv-node').length`)) === 14, 'every card is on it');
    check((await there(`[...document.querySelectorAll('a')].map((a) => a.href).join()`)) === 'https://example.org/?a=1&b=2,https://example.org/some/long/path', 'with its links');
    check((await there(`(() => { const b = [...document.querySelectorAll('.cv-body')].find((x) => /line 11/.test(x.textContent)); return b.scrollHeight > b.clientHeight; })()`)), 'a card with much text scrolls');
    await there(`document.querySelectorAll('#zoom button')[1].click()`);
    check((await there(`document.querySelectorAll('#zoom button')[1].textContent`)) === '100%', 'the zoom buttons work');
    await there(`document.querySelectorAll('#zoom button')[3].click()`);
    check(asks.length === 0, `it asks for nothing from anywhere ${asks}`);
    await shot('03-web-page', w);
    w.destroy();

    // ---- nothing to export, and the text of a canvas
    await js(`window.__cave.closeDialog(); window.__cave.openPage('Blank.canvas', { reveal: true })`);
    await waitFor(`window.__cave.current.value?.path === 'Blank.canvas' && window.__cave.canvasView.value?.current.nodes.length === 0`, 'an empty canvas');
    await js(`window.__cave.openExport()`);
    await waitFor(`/nothing on this canvas/.test(document.querySelector('.toasts')?.innerText)`, 'an empty canvas says so');
    check((await js(`document.querySelectorAll('.cm-canvas-wrap[aria-hidden]').length`)) === 0, 'nothing is left behind in the window');
    const real = bad.filter((m) => !/cave-asset|ERR_|Failed to load resource/.test(m)); // (the picture that is not there)
    check(real.length === 0, `no errors in the console ${real.join(' | ')}`);
    console.log('[e2e] ALL CHECKS PASSED');
  } catch (e) {
    console.error('[e2e] FAILED', e, bad);
    await shot('failed');
    process.exitCode = 1;
  } finally {
    app.exit(process.exitCode ?? 0);
  }
};
