import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WorkspaceService } from '@cave-notes/service/service';
import { readFolderPackage } from '@cave-notes/service/plugins';

const enc = new TextEncoder();
const pack = (files: Record<string, string>): Record<string, Uint8Array> => Object.fromEntries(Object.entries(files).map(([k, v]) => [k, enc.encode(v)]));

const FILES = pack({
  'plugin.yaml': `plugin:
  id: tills
  name: Tills
  version: 1.0.0
  description: Count the tills.
setup:
  folder: { type: text, label: "Put the pages under", default: "Cash" }
automations:
  - automations/tills.yaml
definitions:
  - definitions/tills.yaml
templates:
  - path: templates/Till Count.md
    managed: true
pages:
  - from: Till Count
    path: "{{setup.folder}}/Till Count"
    open: true
`,
  'automations/tills.yaml': `rules:\n  - id: tills-note\n    name: Tills note\n    on: { plugin: "Tills note" }\n    do:\n      - log: "hi"\n`,
  'definitions/tills.yaml': `schema:\n  float: { type: number }\n`,
  'templates/Till Count.md': `---\nfloat: 100\n---\n# {{title}}\n\nCounted {{date}}\n`,
});

let root: string;
let appCfg: string;
let svc: WorkspaceService;
let events: Array<{ event: string; payload: unknown }> = [];

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'cave-plug-'));
  appCfg = await fs.mkdtemp(path.join(os.tmpdir(), 'cave-app-'));
  await fs.writeFile(path.join(root, 'Home.md'), '# Home\n');
  events = [];
  svc = new WorkspaceService((event, payload) => events.push({ event, payload }), { workers: 0, watchDebounceMs: 60, moveGraceMs: 200 });
  await svc.openWorkspace(root, { appConfigDir: appCfg } as never);
  for (let i = 0; i < 200 && !events.some((e) => e.event === 'index:status' && (e.payload as { state: string }).state === 'ready'); i++) await new Promise((r) => setTimeout(r, 25));
});
afterEach(async () => {
  await svc.closeWorkspace();
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(appCfg, { recursive: true, force: true });
});

describe('installing a plugin package', () => {
  it('shows what it would do without writing anything', async () => {
    const p = await svc.pluginPreview({ files: FILES, scope: 'workspace', answers: { folder: 'Tills' } });
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.name).toBe('Tills');
    expect(p.pages).toEqual([{ path: 'Tills/Till Count', open: true }]);
    expect(p.problem).toBeNull();
    await expect(fs.stat(path.join(root, '.cave-notes', 'plugins'))).rejects.toThrow();
  });

  it('installs into the workspace: a folder with a record, the starter page tied to its template, the automation loaded', async () => {
    const r = await svc.pluginInstall({ files: FILES, scope: 'workspace', answers: { folder: 'Tills' } });
    expect(r).toMatchObject({ ok: true, folder: 'Tills' });
    expect(r.open).toBe('Tills/Till Count.md');
    const page = await fs.readFile(path.join(root, 'Tills/Till Count.md'), 'utf8');
    expect(page).toContain('pluginPage: tills/till-count-1');
    expect(page).toContain('float: 100');
    expect(page).not.toContain('managed');
    expect(page).not.toContain('plugin: tills');
    // the parent page of the starter page was made, as an ordinary page
    expect(await fs.readFile(path.join(root, 'Tills.md'), 'utf8')).toContain('# Tills');
    const installed = await svc.pluginsInstalled();
    expect(installed.map((i) => [i.name, i.where, i.scope])).toEqual([['Tills', 'workspace', 'workspace']]);
    const plugins = await svc.automationPlugins();
    expect(plugins.map((x) => x.label)).toContain('Tills note');
    // the template is offered for new pages, from the plugin's folder
    expect((await svc.templatesFor(null)).templates.map((t) => t.name)).toContain('Till Count');
  });

  it('an automation makes pages from the plugin’s hidden template', async () => {
    const files = pack({
      'plugin.yaml': 'plugin:\n  id: rec\n  name: Rec\n  version: 1.0.0\n  description: Records.\nautomations:\n  - automations/rec.yaml\ntemplates:\n  - path: templates/Record.md\n    hidden: true\n',
      'automations/rec.yaml': 'rules:\n  - id: rec\n    on: button\n    do:\n      - create_page: { name: "R1", in: Home, template: Record, properties: { n: 3 } }\n',
      'templates/Record.md': '---\nkind: record\n---\n# {{title}}\n\nA record.\n',
    });
    expect(await svc.pluginInstall({ files, scope: 'workspace' })).toMatchObject({ ok: true });
    // not offered to people, but found by the automation
    expect((await svc.templatesFor(null)).templates.map((t) => t.name)).not.toContain('Record');
    for (let i = 0; i < 100 && (await svc.automationButtonAsk('rec', 'Home.md').catch(() => null)) === null; i++) await new Promise((r) => setTimeout(r, 25));
    const res = await svc.automationButton('rec', 'Home.md', {});
    expect(res.status, JSON.stringify(res)).toBe('done');
    const made = await fs.readFile(path.join(root, 'Home/R1.md'), 'utf8');
    expect(made).toContain('kind: record');
    expect(made).toContain('# R1');
    expect(made).not.toContain('hidden');
  });

  it('installs for the whole app, where every workspace sees its automations', async () => {
    const r = await svc.pluginInstall({ files: FILES, scope: 'app' });
    expect(r.ok).toBe(true);
    expect((await fs.readdir(path.join(appCfg, 'plugins')))).toContain('Tills');
    expect((await svc.automationPlugins()).map((x) => x.label)).toContain('Tills note');
    const where = (await svc.pluginsInstalled()).map((i) => i.where);
    expect(where).toEqual(['app']);
  });

  it('a broken package says what is wrong', async () => {
    const bad = await svc.pluginInstall({ files: pack({ 'plugin.yaml': 'plugin: { id: x }\n' }), scope: 'workspace' });
    expect(bad.ok).toBe(false);
    expect(bad.message).toMatch(/name.*missing/);
  });

  it('a new version of an installed plugin updates it as a whole; what was changed goes on as a copy; the starter page is not made again', async () => {
    await svc.pluginInstall({ files: FILES, scope: 'workspace', answers: { folder: 'Tills' } });
    const mine = path.join(root, '.cave-notes/plugins/Tills/automations/tills.yaml');
    await fs.appendFile(mine, '# mine\n');
    const v2 = pack({
      'plugin.yaml': new TextDecoder().decode(FILES['plugin.yaml']).replace('1.0.0', '1.1.0'),
      'automations/tills.yaml': `rules:\n  - id: tills-note\n    name: Tills note\n    on: { menu: "Tills note" }\n    do:\n      - log: "v2"\n`,
      'definitions/tills.yaml': `schema:\n  float: { type: number }\n  drawer: { type: text }\n`,
      'templates/Till Count.md': new TextDecoder().decode(FILES['templates/Till Count.md']),
    });
    const p = await svc.pluginPreview({ files: v2, scope: 'workspace' });
    expect(p.ok && p.update).toMatchObject({ installedVersion: '1.0.0', direction: 'upgrade', edited: ['automations/tills.yaml'] });
    expect(p.ok && p.answers.folder).toBe('Tills');
    const r = await svc.pluginInstall({ files: v2, scope: 'workspace' });
    expect(r).toMatchObject({ ok: true, open: null });
    expect(r.message).toMatch(/updated to 1\.1\.0\. You had changed it, so your version was kept as “Tills \(my copy\)”/);
    expect(await fs.readFile(mine, 'utf8')).toContain('v2');
    expect(await fs.readFile(mine.replace('/Tills/', '/Tills (my copy)/'), 'utf8')).toContain('# mine');
    expect(await fs.readFile(path.join(root, '.cave-notes/plugins/Tills/definitions/tills.yaml'), 'utf8')).toContain('drawer');
    expect((await svc.pluginsInstalled()).map((i) => [i.name, i.version])).toEqual([['Tills', '1.1.0'], ['Tills (my copy)', '1.0.0']]);
    expect((await svc.pluginsInstalled()).map((i) => [i.off, i.edited, i.previous])).toEqual([[true, false, '1.0.0'], [false, false, null]]);
    // the rule is in the menu once, from the copy
    expect((await svc.automationPlugins()).filter((x) => x.label === 'Tills note')).toHaveLength(1);
    expect((await svc.pluginGoBack('Tills', 'workspace')).message).toBe('“Tills” is version 1.0.0 again.');
    // taking the copy out switches the plugin itself on again
    expect((await svc.pluginRemove('Tills (my copy)', 'workspace')).message).toBe('“Tills (my copy)” was removed. “Tills” is on again.');
    expect((await svc.pluginsInstalled()).map((i) => [i.name, i.off])).toEqual([['Tills', false]]);
    // the starter page was made once
    expect((await fs.readdir(path.join(root, 'Tills'))).sort()).toEqual(['Till Count.md']);
  });

  it('removes the plugin and leaves its pages as ordinary pages', async () => {
    await svc.pluginInstall({ files: FILES, scope: 'workspace', answers: { folder: 'Tills' } });
    const r = await svc.pluginRemove('Tills', 'workspace');
    expect(r.ok).toBe(true);
    expect(await svc.pluginsInstalled()).toEqual([]);
    const page = await fs.readFile(path.join(root, 'Tills/Till Count.md'), 'utf8');
    expect(page).not.toContain('pluginPage');
    expect(page).toContain('float: 100');
    expect((await svc.automationPlugins()).map((x) => x.label)).not.toContain('Tills note');
  });
});

describe('the plugins of the whole app', () => {
  const fixture = (name: string): string => path.resolve(__dirname, 'fixtures/plugins', name);
  const open = async (): Promise<WorkspaceService> => {
    await svc.closeWorkspace();
    events = [];
    svc = new WorkspaceService((event, payload) => events.push({ event, payload }), { workers: 0, watchDebounceMs: 60, moveGraceMs: 200 });
    await svc.openWorkspace(root, { appConfigDir: appCfg } as never);
    return svc;
  };
  /** As an earlier version of Cave Notes left them: installed in the app config folder. */
  const install = async (): Promise<void> => {
    for (const n of ['Estimate page count', 'Join wrapped lines', 'Presentation themes']) expect((await svc.pluginInstall({ files: await readFolderPackage(fixture(n)), scope: 'app', answers: {} })).ok).toBe(true);
  };

  it('are none in a new installation', async () => {
    await open();
    expect(await svc.automationPlugins()).toEqual([]);
    expect(await svc.pluginsInstalled()).toEqual([]);
  });

  it('that an earlier version brought stay when the app starts again, and a removed one stays removed', async () => {
    await open();
    await install();
    await open();
    expect((await svc.automationPlugins()).map((p) => p.label).sort()).toEqual(['Estimate page count', 'Join wrapped lines']);
    expect((await svc.pluginsInstalled()).filter((i) => i.where === 'app').map((i) => i.name)).toEqual(['Estimate page count', 'Join wrapped lines', 'Presentation themes']);
    expect((await svc.uninstallPlugin('join-wrapped-lines')).ok).toBe(true);
    await open();
    expect((await svc.automationPlugins()).map((p) => p.label)).toEqual(['Estimate page count']);
  });

  it('leave a workspace’s own YAML alone: settings files, loose plugin files and folders without a manifest still work', async () => {
    await fs.mkdir(path.join(root, '.cave-notes/plugins/Mine'), { recursive: true });
    await fs.writeFile(path.join(root, '.cave-notes/workspace.yaml'), 'schema:\n  mood: { type: text }\nrules:\n  - id: own\n    name: Own\n    on: { menu: Own }\n    do: [ { log: hi } ]\n');
    await fs.writeFile(path.join(root, '.cave-notes/plugins/loose.yaml'), 'rules:\n  - id: loose\n    name: Loose\n    on: { menu: Loose }\n    do: [ { log: hi } ]\n');
    await fs.writeFile(path.join(root, '.cave-notes/plugins/Mine/rules.yaml'), 'rules:\n  - id: folder\n    name: Folder\n    on: { plugin: Folder }\n    do: [ { log: hi } ]\n');
    await open();
    await install();
    const labels = (await svc.automationPlugins()).map((p) => p.label);
    expect(labels).toEqual(expect.arrayContaining(['Own', 'Loose', 'Folder', 'Join wrapped lines']));
  });
});

describe('a file opened on its own', () => {
  const BOTH = pack({
    'plugin.yaml': 'plugin:\n  id: shout\n  name: Shout\n  version: 1.0.0\n  description: Capitals.\nautomations:\n  - automations/shout.yaml\n',
    'automations/shout.yaml': `rules:
  - id: shout
    on: { plugin: "Shout" }
    do:
      - transform_text: { steps: [ { regex: { find: "hello", replace: "HELLO" } } ] }
  - id: makes-page
    on: { plugin: "Makes a page" }
    do:
      - create_page: { name: "X" }
  - id: clock
    on: { schedule: "* * * * *" }
    do:
      - log: "tick"
`,
  });
  it('has the plugins of the whole app that work on text, and can install more there', async () => {
    await svc.closeWorkspace();
    await svc.openWorkspace(root, { file: 'Home.md', appConfigDir: appCfg } as never);
    expect(await svc.automationPlugins()).toEqual([]);
    const no = await svc.pluginPreview({ files: BOTH, scope: 'workspace' });
    expect(no.ok && no.problem).toMatch(/no workspace in this tab/);
    expect(await svc.pluginInstall({ files: BOTH, scope: 'app' })).toMatchObject({ ok: true });
    expect((await svc.pluginsInstalled()).map((i) => [i.name, i.where])).toEqual([['Shout', 'app']]);
    expect((await svc.automationPlugins()).map((p) => [p.id, p.origin])).toEqual([['shout', 'default']]);
    expect(await svc.automationPlugin('shout', 'Home.md', 'hello you', false, {})).toMatchObject({ status: 'done', text: 'HELLO you' });
    expect((await svc.automationPlugin('makes-page', 'Home.md', 'x', false, {})).status).toBe('refused');
    // nothing of a workspace was made beside the file
    expect(await fs.readdir(root)).toEqual(['Home.md']);
    // a plugin with a page of its own needs a workspace to put it in
    const page = await svc.pluginPreview({ files: FILES, scope: 'app', answers: {} });
    expect(page.ok && page.problem).toMatch(/added from a workspace/);
  });
  it('and a workspace opened later has them too', async () => {
    await svc.pluginInstall({ files: BOTH, scope: 'app' });
    expect((await svc.automationPlugins()).map((p) => p.id).sort()).toEqual(['makes-page', 'shout']);
  });
});

describe('where the pages of a plugin go', () => {
  const one = (extra = '', path = 'Reminder', setup = ''): Record<string, Uint8Array> => pack({
    'plugin.yaml': `plugin:\n  id: rem\n  name: Rem\n  version: 1.0.0\n  description: A page.\n${setup}automations: [automations/r.yaml]\ntemplates:\n  - path: templates/Reminder.md\npages:\n  - from: Reminder\n    path: "${path}"\n    open: true\n`,
    'automations/r.yaml': `rules:\n  - id: rem\n    on: button\n    do:\n      - log: "x${extra}"\n`,
    'templates/Reminder.md': '# {{title}}\n',
  });
  it('under the page the person chooses, also a folder that has no page of its own', async () => {
    await fs.mkdir(path.join(root, 'Church/Money'), { recursive: true });
    await fs.writeFile(path.join(root, 'Church/Money/Fund.md'), '# Fund\n');
    await svc.rescan();
    const p = await svc.pluginPreview({ files: one(), scope: 'workspace', under: 'Church/Money' });
    expect(p.ok && [p.placePages, p.pages[0]!.path]).toEqual([true, 'Church/Money/Reminder']);
    const r = await svc.pluginInstall({ files: one(), scope: 'workspace', under: 'Church/Money' });
    expect(r.open).toBe('Church/Money/Reminder.md');
    expect((await fs.readdir(root)).filter((n) => !n.startsWith('.')).sort()).toEqual(['Church', 'Home.md']); // no Church.md was made
  });
  it('under an ordinary page, and never outside the workspace', async () => {
    expect((await svc.pluginInstall({ files: one(), scope: 'app', under: '../../Home' })).open).toBe('Home/Reminder.md');
  });
  it('is the plugin’s own question when it asks, or counts on the place', async () => {
    const asks = one('', '{{setup.place}}/Reminder', 'setup:\n  place: { type: folder, label: "Where", default: "Home" }\n');
    const p = await svc.pluginPreview({ files: asks, scope: 'workspace', answers: { place: 'Home/Deep/er' }, under: 'Elsewhere' });
    expect(p.ok && [p.placePages, p.setup[0]!.folder, p.pages[0]!.path]).toEqual([false, true, 'Home/Deep/er/Reminder']);
    const top = await svc.pluginPreview({ files: asks, scope: 'workspace', answers: { place: '' } });
    expect(top.ok && top.pages[0]!.path).toBe('Reminder');
    const counts = one(' {{setup.f}}', '{{setup.f}}/Reminder', 'setup:\n  f: { type: text, label: "F", default: "Cash" }\n');
    const c = await svc.pluginPreview({ files: counts, scope: 'workspace', under: 'Home' });
    expect(c.ok && [c.placePages, c.pages[0]!.path]).toEqual([false, 'Cash/Reminder']);
  });
});
