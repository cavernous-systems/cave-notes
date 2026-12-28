import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readConfig } from '@cave-notes/core-index/config';
import { SETTLE_MS } from '@cave-notes/service/arrivals';
import { WorkspaceService } from '@cave-notes/service/service';
import type { Arrival, WorkspaceTrust } from '@cave-notes/service/api';

// Several computers with one synced workspace: `sync` copies the settings folder from one to another, as a sync tool does.
const enc = (o: Record<string, string>): Record<string, Uint8Array> => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, new TextEncoder().encode(v)]));
const rule = (id: string, on: string, act: string): string => `  - id: ${id}\n    on: ${on}\n    do: [ ${act} ]\n`;
const MENU = (label: string): string => rule('a', `{ menu: "${label}" }`, '{ log: hi }');
const plugin = (version: string, rules: string, over: { id?: string; name?: string; min?: string } = {}): Record<string, Uint8Array> =>
  enc({ 'plugin.yaml': `plugin:\n  id: ${over.id ?? 'p'}\n  name: ${over.name ?? 'P'}\n  version: ${version}\n  description: d\n${over.min ? `  minAppVersion: ${over.min}\n` : ''}automations: [automations/a.yaml]\n`, 'automations/a.yaml': `rules:\n${rules}` });

interface Computer { s: WorkspaceService; ws: string; dir: string; data: string; app: string; events: Arrival[][]; reopen(over?: object): Promise<void> }
const all: WorkspaceService[] = [];
async function computer(trust: WorkspaceTrust | null, o: { from?: Computer; known?: boolean; appVersion?: string; before?: (ws: string) => Promise<void> } = {}): Promise<Computer> {
  const t = await fs.mkdtemp(path.join(os.tmpdir(), 'cn-arr-'));
  const c = { ws: path.join(t, 'ws'), data: path.join(t, 'data'), app: path.join(t, 'app', '.cave-notes'), dir: path.join(t, 'ws', '.cave-notes'), events: [] as Arrival[][] } as Computer;
  await fs.mkdir(c.ws, { recursive: true });
  await fs.mkdir(c.app, { recursive: true });
  await fs.writeFile(path.join(c.ws, 'A.md'), '# A\n');
  if (o.from) await fs.cp(o.from.dir, c.dir, { recursive: true });
  await o.before?.(c.ws);
  if (o.known) {
    await fs.mkdir(c.data, { recursive: true });
    await fs.writeFile(path.join(c.data, 'index.db'), '');
    await fs.rm(path.join(c.data, 'index.db'));
    await fs.writeFile(path.join(c.data, 'state.yaml'), '');
    await fs.writeFile(path.join(c.data, 'state.json'), '{}');
  }
  c.reopen = async (over = {}) => {
    if (c.s) await c.s.closeWorkspace();
    c.s = new WorkspaceService((e, p) => { if (e === 'arrivals:changed') c.events.push(p as Arrival[]); }, { workers: 0, watchDebounceMs: 40 } as never);
    all.push(c.s);
    await c.s.openWorkspace(c.ws, { dataDir: c.data, appConfigDir: c.app, trust, trustedRoots: trust === 'me' ? [c.ws] : [], appVersion: o.appVersion ?? '1.0.0', ...over } as never);
    await (c.s as unknown as { ws: { indexing: Promise<unknown> } }).ws.indexing;
    await look(c);
  };
  await c.reopen();
  return c;
}
/** Bring the settings of one computer to another (files that are gone go there too), and let it notice. */
async function sync(from: Computer, to: Computer): Promise<void> {
  await fs.rm(to.dir, { recursive: true, force: true });
  await fs.cp(from.dir, to.dir, { recursive: true });
  await look(to);
}
/** The settings file with the workspace's own rules. */
const ownFile = async (c: Computer): Promise<string> => ((await fs.readdir(c.dir, { recursive: true })) as string[]).find((f) => f.endsWith('.yaml'))!;
const look = async (c: Computer): Promise<void> => (c.s as unknown as { onFilesChanged(...a: unknown[]): Promise<void> }).onFilesChanged(new Set(), new Set(), true, false, true);
const menu = async (c: Computer): Promise<string[]> => (await c.s.automationPlugins()).map((p) => p.label).sort();
const list = async (c: Computer): Promise<string[]> => (await c.s.pluginsInstalled()).map((p) => `${p.where}/${p.name} ${p.version}${p.off ? ' off' : ''}${p.waiting ? ` (${p.waiting})` : ''}${p.shadowed ? ' shadowed' : ''}`);
const waits = async (c: Computer): Promise<string[]> => (await c.s.arrivals()).map((a) => `${a.key} ${a.why}${a.refused ? ' refused' : ''}${a.newKinds.length > 0 ? `: ${a.newKinds.join(',')}` : ''}`);
const ids = async (c: Computer): Promise<string[]> => (await c.s.arrivals()).map((a) => a.id);
const install = async (c: Computer, files: Record<string, Uint8Array>, scope = 'workspace'): Promise<void> => {
  const r = await c.s.pluginInstall({ files, scope } as never);
  if (!r.ok) throw new Error(r.message);
};
afterEach(async () => {
  for (const s of all.splice(0)) await s.closeWorkspace();
});

describe('a workspace that only I change', () => {
  it('uses what came by sync at once, from the first opening on', async () => {
    const a = await computer('me');
    await install(a, plugin('1.0.0', MENU('one')));
    const b = await computer('me', { from: a });
    expect(await menu(b)).toEqual(['one']);
    await install(a, plugin('2.0.0', rule('a', '{ change: { property: x } }', '{ run_js: { code: "return 1" } }') + rule('b', '{ menu: two }', '{ log: hi }')));
    await sync(a, b);
    expect(await waits(b)).toEqual([]);
    expect(await list(b)).toEqual(['workspace/P 2.0.0']);
    expect(await menu(b)).toEqual(['two']);
  });

  it('never runs an update that has half arrived, and makes no “my copy” of it', async () => {
    const a = await computer('me');
    await install(a, plugin('1.0.0', MENU('one')));
    const b = await computer('me', { from: a });
    await install(a, plugin('2.0.0', MENU('two')));
    // the record first, the rules not yet
    await fs.copyFile(path.join(a.dir, 'plugins/P/.installed.json'), path.join(b.dir, 'plugins/P/.installed.json'));
    await look(b);
    expect(await list(b)).toEqual(['workspace/P 1.0.0 (arriving)']);
    expect(await menu(b)).toEqual(['one']);
    // the rules first, the record not yet
    await sync(a, b);
    await install(a, plugin('3.0.0', MENU('three')));
    await fs.copyFile(path.join(a.dir, 'plugins/P/automations/a.yaml'), path.join(b.dir, 'plugins/P/automations/a.yaml'));
    await look(b);
    expect(await menu(b)).toEqual(['two']);
    await sync(a, b);
    expect(await list(b)).toEqual(['workspace/P 3.0.0']);
    expect(await menu(b)).toEqual(['three']);
  });

  it('takes a plugin changed by hand once its files have been still for a while', async () => {
    const real = SETTLE_MS.edited;
    SETTLE_MS.edited = 150;
    try {
      const a = await computer('me');
      await install(a, plugin('1.0.0', MENU('one')));
      await fs.writeFile(path.join(a.dir, 'plugins/P/automations/a.yaml'), `rules:\n${MENU('by hand')}`);
      await look(a);
      expect(await menu(a)).toEqual(['one']);
      await expect.poll(() => menu(a), { timeout: 5000 }).toEqual(['by hand']); // by itself, with nothing else changing
      expect((await a.s.pluginsInstalled())[0]!.edited).toBe(true);
    } finally {
      SETTLE_MS.edited = real;
    }
  });
});

describe('a workspace that other people change too', () => {
  it('keeps the version in use until the person allows the new one; a no holds until it asks for something else', async () => {
    const a = await computer('me');
    await install(a, plugin('1.0.0', MENU('one')));
    const b = await computer('others', { from: a });
    expect(await waits(b)).toEqual(['plugin:P new']);
    expect(await menu(b)).toEqual([]); // new here: nothing of it is used yet
    await b.s.arrivalsDecide(await ids(b), true);
    expect(await menu(b)).toEqual(['one']);

    await install(a, plugin('2.0.0', rule('a', '{ menu: two }', '{ move_file: X/ }')));
    await sync(a, b);
    expect(await waits(b)).toEqual(['plugin:P changed: changes-pages']);
    expect([await list(b), await menu(b)]).toEqual([['workspace/P 1.0.0 (changed)'], ['one']]);
    await b.s.arrivalsDecide(await ids(b), false);
    expect(await waits(b)).toEqual(['plugin:P changed refused: changes-pages']);
    // a later version that asks for the same is not asked about again; the answer is still there after a restart
    await install(a, plugin('2.1.0', rule('a', '{ menu: "two and more" }', '{ move_file: X/ }')));
    await sync(a, b);
    await b.reopen();
    expect(await waits(b)).toEqual(['plugin:P changed refused: changes-pages']);
    expect(await menu(b)).toEqual(['one']);
    // one that wants more is
    await install(a, plugin('3.0.0', rule('a', '{ schedule: "@daily" }', '{ move_file: X/ }') + rule('b', '{ menu: three }', '{ log: hi }')));
    await sync(a, b);
    expect(await waits(b)).toEqual(['plugin:P changed: changes-pages,runs-on-its-own']);
    await b.s.arrivalsDecide(await ids(b), true);
    expect([await list(b), await menu(b)]).toEqual([['workspace/P 3.0.0'], ['three']]);
  });

  it('an answer is for exactly what was shown, and a changed script or program is shown', async () => {
    const js = (code: string): string => rule('a', '{ menu: S }', `{ run_js: { code: "${code}" } }`);
    const a = await computer('me');
    await install(a, plugin('1.0.0', js('return 1')));
    const b = await computer('others', { from: a });
    await b.s.arrivalsDecide(await ids(b), true);
    await install(a, plugin('1.1.0', js('return 2')));
    await sync(a, b);
    const seen = await b.s.arrivals();
    expect(seen[0]!.details).toEqual([{ title: 'Script of “a”', text: 'return 2' }]);
    await install(a, plugin('1.2.0', js('return 3'))); // changed again before the person answered
    await sync(a, b);
    await b.s.arrivalsDecide(seen.map((x) => x.id), true);
    expect(await waits(b)).toEqual(['plugin:P changed: runs-js-changed']);
  });

  it('asks nothing when only a template, a style or the readme changed, or when it is what the store lists', async () => {
    const a = await computer('me');
    await install(a, plugin('1.0.0', MENU('one')));
    const b = await computer('others', { from: a });
    await b.s.arrivalsDecide(await ids(b), true);
    await install(a, plugin('1.0.1', MENU('one')));
    await sync(a, b);
    expect([await waits(b), await list(b)]).toEqual([[], ['workspace/P 1.0.1']]);

    const store = plugin('2.0.0', MENU('two'));
    await install(a, store);
    await sync(a, b);
    expect(await waits(b)).toEqual(['plugin:P changed']);
    expect(await b.s.arrivalVerify('P', plugin('2.0.0', MENU('something else')))).toBe(false);
    expect(await waits(b)).toEqual(['plugin:P changed']);
    expect(await b.s.arrivalVerify('P', store)).toBe(true);
    expect([await waits(b), await menu(b)]).toEqual([[], ['two']]);
    // the store's word does not cover a new ability
    const more = plugin('3.0.0', rule('a', '{ schedule: "@daily" }', '{ move_file: X/ }'));
    await install(a, more);
    await sync(a, b);
    await b.s.arrivalVerify('P', more);
    expect(await waits(b)).toEqual(['plugin:P changed: changes-pages,runs-on-its-own']);
  });

  it('the workspace’s own automations and CSS wait too, and there is no way round by another file', async () => {
    const a = await computer('me');
    expect((await a.s.setWorkspaceYaml('automations', `rules:\n${MENU('mine')}`)).ok).toBe(true);
    const b = await computer('others', { from: a });
    expect([await waits(b), await menu(b)]).toEqual([[], ['mine']]); // a menu entry that only writes to the log can do nothing
    const evil = `rules:\n${rule('x', '{ schedule: "@hourly" }', '{ move_file: Gone/ }')}${rule('y', '{ menu: Y }', '{ log: hi }')}`;
    for (const f of ['workspace.yaml', 'zz.yaml', 'plugins/loose.yaml', 'plugins/Folder/r.yaml']) {
      await fs.mkdir(path.dirname(path.join(b.dir, f)), { recursive: true });
      const was = await fs.readFile(path.join(b.dir, f), 'utf8').catch(() => null);
      await fs.writeFile(path.join(b.dir, f), `schema:\n  mood: { type: text }\n${evil}`);
      await look(b);
      expect(await waits(b), f).toEqual([`rules:${f} ${f === 'workspace.yaml' && was ? 'changed' : was ? 'changed' : 'new'}: changes-pages,runs-on-its-own`]);
      expect(await menu(b), f).not.toContain('Y');
      expect(Object.keys((await readConfig(b.dir)).sections.schema as object), f).toEqual(['mood']); // the rest of the file is used
      if (was === null) await fs.rm(path.join(b.dir, f));
      else await fs.writeFile(path.join(b.dir, f), was);
      await look(b);
    }
    expect([await waits(b), await menu(b)]).toEqual([[], ['mine']]);
    await fs.writeFile(path.join(b.dir, 'custom.css'), '.dialog { display: none }');
    expect(await waits(b)).toEqual(['css new']);
    await expect(fs.stat(path.join(b.data, 'accepted/custom.css'))).rejects.toThrow();
    await b.s.arrivalsDecide(await ids(b), true);
    expect(await fs.readFile(path.join(b.data, 'accepted/custom.css'), 'utf8')).toContain('.dialog');
  });

  it('what I do here is mine, and lets nothing else in with it', async () => {
    const a = await computer('me');
    await install(a, plugin('1.0.0', rule('q', '{ menu: other }', '{ move_file: X/ }'), { id: 'q', name: 'Q' }));
    const b = await computer('others', { from: a });
    expect(await waits(b)).toEqual(['plugin:Q new: changes-pages']);
    await install(b, plugin('1.0.0', rule('a', '{ menu: here }', '{ move_file: X/ }')));
    await b.s.setWorkspaceYaml('automations', `rules:\n${rule('w', '{ menu: written }', '{ move_file: X/ }')}`);
    expect(await menu(b)).toEqual(['here', 'written']);
    expect(await waits(b)).toEqual(['plugin:Q new: changes-pages']);
    await b.s.pluginSwitch('P', 'workspace', false);
    await b.s.pluginSwitch('P', 'workspace', true);
    expect((await b.s.pluginCopy('P', 'workspace')).ok).toBe(true);
    expect(await waits(b)).toEqual(['plugin:Q new: changes-pages']);
    // and it is still so after a restart
    await b.reopen();
    expect([await waits(b), await menu(b)]).toEqual([['plugin:Q new: changes-pages'], ['here', 'written']]);
  });

  it('what is typed in the settings folder’s own tab is mine', async () => {
    const b = await computer('others');
    await b.s.setWorkspaceYaml('automations', `rules:\n${MENU('one')}`);
    const tab = new WorkspaceService(() => {}, { workers: 0 } as never);
    all.push(tab);
    await tab.openWorkspace(b.dir, { config: true, dataDir: path.join(b.data, 'tab'), typedFile: path.join(b.data, 'accepted/typed.log') } as never);
    const file = await ownFile(b);
    expect((await tab.writePage(file, `rules:\n${rule('t', '{ menu: typed }', '{ move_file: X/ }')}`, null)).ok).toBe(true);
    await look(b);
    expect([await waits(b), await menu(b)]).toEqual([[], ['typed']]);
    await fs.writeFile(path.join(b.dir, file), `rules:\n${rule('t', '{ menu: "from elsewhere" }', '{ move_file: X/ }')}${rule('u', '{ schedule: "@daily" }', '{ move_file: X/ }')}`);
    await look(b);
    expect([(await waits(b)).length, await menu(b)]).toEqual([1, ['typed']]);
  });
});

describe('before the question is answered', () => {
  it('nothing new runs; “only me” lets it all in, and going back to “other people too” keeps it', async () => {
    const a = await computer('me');
    await install(a, plugin('1.0.0', rule('a', '{ menu: one }', '{ move_file: X/ }')));
    await fs.writeFile(path.join(a.dir, 'custom.css'), 'a { color: red }');
    const b = await computer(null, { from: a });
    expect([(await waits(b)).sort(), await menu(b)]).toEqual([['css new', 'plugin:P new: changes-pages'], []]);
    await b.s.setTrust('me', [b.ws]);
    expect([await waits(b), await menu(b)]).toEqual([[], ['one']]);
    await fs.writeFile(path.join(b.dir, 'custom.css'), 'a { color: blue }'); // came while it was “only me”
    await b.s.setTrust('others', []);
    expect(await waits(b)).toEqual([]);
    await fs.writeFile(path.join(b.dir, 'custom.css'), 'a { color: green }');
    expect(await waits(b)).toEqual(['css changed']);
  });

  it('a workspace that was in use here before this existed keeps all it has; one with only pages never asks', async () => {
    const a = await computer('me');
    await install(a, plugin('1.0.0', rule('a', '{ menu: one }', '{ move_file: X/ }')));
    const b = await computer(null, { from: a, known: true });
    expect([await waits(b), await menu(b)]).toEqual([[], ['one']]);
    await install(a, plugin('2.0.0', rule('a', '{ schedule: "@daily" }', '{ move_file: X/ }')));
    await sync(a, b);
    expect(await waits(b)).toEqual(['plugin:P changed: runs-on-its-own']);
    expect(await waits(await computer(null))).toEqual([]);
  });
});

describe('changing the answer', () => {
  it('to “only me” takes in what waits, also what was refused', async () => {
    const a = await computer('me');
    await install(a, plugin('1.0.0', MENU('one')));
    const b = await computer('others', { from: a });
    await b.s.arrivalsDecide(await ids(b), true);
    await install(a, plugin('2.0.0', rule('a', '{ schedule: "@hourly" }', '{ move_file: X/ }') + rule('b', '{ menu: two }', '{ run_js: { code: "return 1" } }')));
    await sync(a, b);
    await b.s.arrivalsDecide(await ids(b), false);
    await b.s.setTrust('me', [b.ws]);
    expect([await waits(b), await list(b), await menu(b)]).toEqual([[], ['workspace/P 2.0.0'], ['two']]);
  });
});

describe('other ways it could go wrong', () => {
  it('automations written in Preferences go in a file of the workspace, never into an installed plugin', async () => {
    const a = await computer('me');
    await install(a, plugin('1.0.0', MENU('of the plugin')));
    await a.s.setWorkspaceYaml('automations', `rules:\n${rule('w', '{ menu: mine }', '{ log: hi }')}`);
    expect(await menu(a)).toEqual(['mine', 'of the plugin']);
    expect((await a.s.pluginsInstalled())[0]!.edited).toBe(false);
    expect((await a.s.getWorkspaceYaml()).automations).not.toContain('of the plugin');
  });

  it('a conflict copy of a sync tool is never read', async () => {
    const a = await computer('me');
    await install(a, plugin('1.0.0', MENU('one')));
    await fs.writeFile(path.join(a.dir, 'workspace.yaml'), `rules:\n${rule('w', '{ menu: own }', '{ log: hi }')}`);
    await fs.writeFile(path.join(a.dir, 'workspace.sync-conflict-20261226-190000-ABCDEFG.yaml'), `rules:\n${rule('w', '{ menu: old }', '{ log: hi }')}`);
    await fs.writeFile(path.join(a.dir, 'plugins/P/automations/a.sync-conflict-20261226-190000-ABCDEFG.yaml'), `rules:\n${rule('z', '{ menu: extra }', '{ log: hi }')}`);
    await look(a);
    expect(await menu(a)).toEqual(['one', 'own']);
  });

  it('in the workspace and in the app: the workspace’s is used, off means off, and the app’s takes over when it is gone', async () => {
    const a = await computer('me');
    await install(a, plugin('1.0.0', MENU('app')), 'app');
    const other = await computer('me');
    await install(other, plugin('2.0.0', MENU('workspace')));
    await sync(other, a);
    expect(await list(a)).toEqual(['workspace/P 2.0.0', 'app/P 1.0.0 shadowed']);
    expect(await menu(a)).toEqual(['workspace']);
    await a.s.pluginSwitch('P', 'workspace', false);
    expect(await menu(a)).toEqual([]);
    await a.s.pluginRemove('P', 'workspace');
    expect(await menu(a)).toEqual(['app']);
  });

  it('while a new one in the workspace waits, the app’s goes on', async () => {
    const other = await computer('me');
    await install(other, plugin('2.0.0', rule('a', '{ menu: workspace }', '{ move_file: X/ }')));
    const b = await computer('others');
    await install(b, plugin('1.0.0', MENU('app')), 'app');
    await sync(other, b);
    expect(await menu(b)).toEqual(['app']);
    await b.s.arrivalsDecide(await ids(b), true);
    expect(await menu(b)).toEqual(['workspace']);
  });

  it('a version that needs a newer Cave Notes waits for that, whoever changes the workspace', async () => {
    const a = await computer('me', { appVersion: '9.0.0' });
    await install(a, plugin('1.0.0', MENU('one')));
    const b = await computer('me', { from: a, appVersion: '1.0.0' });
    await install(a, plugin('2.0.0', MENU('two'), { min: '5.0.0' }));
    await sync(a, b);
    expect([await waits(b), await list(b), await menu(b)]).toEqual([['plugin:P tooNew: app'], ['workspace/P 1.0.0 (tooNew)'], ['one']]);
    await b.reopen({ appVersion: '5.0.0' });
    expect([await waits(b), await menu(b)]).toEqual([[], ['two']]);
  });

  it('going back from a version holds on every computer, until a later version', async () => {
    const a = await computer('me');
    await install(a, plugin('1.0.0', MENU('one')));
    await install(a, plugin('2.0.0', MENU('two')));
    await a.s.pluginGoBack('P', 'workspace');
    const b = await computer('me', { from: a });
    expect((await b.s.pluginsInstalled()).map((p) => [p.version, p.hold])).toEqual([['1.0.0', ['2.0.0']]]);
    await install(b, plugin('2.1.0', MENU('three')));
    expect((await b.s.pluginsInstalled())[0]!.hold).toEqual([]);
  });

  it('an update that starts to run by itself or to change pages counts as doing something new', async () => {
    const a = await computer('me');
    await install(a, plugin('1.0.0', MENU('one')));
    const p = await a.s.pluginPreview({ files: plugin('2.0.0', rule('a', '{ change: { property: x } }', '{ move_file: X/ }')), scope: 'workspace' } as never);
    expect(p.ok && p.update!.gains.map((g) => g.kind).sort()).toEqual(['changes-pages', 'runs-on-its-own']);
  });

  it('a plugin that is removed, or switched off, on another computer is so here, and comes back without a question', async () => {
    const a = await computer('me');
    await install(a, plugin('1.0.0', rule('a', '{ menu: one }', '{ move_file: X/ }')));
    const b = await computer('others', { from: a });
    await b.s.arrivalsDecide(await ids(b), true);
    const kept = path.join(a.data, 'kept');
    await fs.cp(a.dir, kept, { recursive: true });
    await a.s.pluginSwitch('P', 'workspace', false);
    await sync(a, b);
    expect([await menu(b), await waits(b)]).toEqual([[], []]);
    await a.s.pluginRemove('P', 'workspace');
    await sync(a, b);
    expect(await list(b)).toEqual([]);
    await fs.rm(b.dir, { recursive: true });
    await fs.cp(kept, b.dir, { recursive: true });
    await look(b);
    expect([await menu(b), await waits(b)]).toEqual([['one'], []]);
  });

  it('rules shared with other workspaces do not go round it, and a changed offer of a workspace of mine needs no new answer', async () => {
    const g = await fs.mkdtemp(path.join(os.tmpdir(), 'cn-glob-'));
    const src = await computer('others');
    const dst = await computer('me');
    await src.reopen({ globalDir: g });
    await dst.reopen({ globalDir: g });
    await src.s.setWorkspaceYaml('automations', `rules: !global\n${rule('g', '{ menu: shared }', '{ log: hi }')}`);
    await look(src);
    const [offer] = await dst.s.globalsPending();
    await dst.s.globalsDecide(offer!.source, offer!.hash, [dst.ws], [dst.ws]);
    expect(await menu(dst)).toContain('shared');
    const file = await ownFile(src);
    // by sync, into a workspace that others change: it waits there, so it is not offered on either
    await fs.writeFile(path.join(src.dir, file), `rules: !global\n${rule('g', '{ menu: "shared 2" }', '{ move_file: X/ }')}`);
    await look(src);
    await look(dst);
    expect(await menu(dst)).toContain('shared');
    // the person allows it there: this computer's other workspace asks again, unless the source is only theirs
    await src.s.arrivalsDecide(await ids(src), true);
    await look(dst);
    expect((await dst.s.globalsPending()).map((x) => x.source)).toEqual([src.ws]);
    await dst.s.setTrust('me', [dst.ws, src.ws]);
    expect(await dst.s.globalsPending()).toEqual([]);
    expect(await menu(dst)).toContain('shared 2');
  });
});
