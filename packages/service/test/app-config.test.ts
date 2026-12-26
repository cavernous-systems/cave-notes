import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { appRuleFiles, removeAppRule, removeRuleFromFile } from '../src/app-config';
import { orderPlugins } from '../src/service';
import { rulesText } from '../src/workspace-file';

const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'cn-appcfg-'));
const plugin = (id: string, label: string): string => `rules:\n  - id: ${id}\n    on: { plugin: "${label}" }\n    do:\n      - log: "hi"\n`;

describe('the plugins of the app config folder', () => {
  it('removes one rule of a file with several and keeps the rest', async () => {
    const target = path.join(tmp(), 'app-config', '.cave-notes');
    fs.mkdirSync(path.join(target, 'plugins'), { recursive: true });
    fs.writeFileSync(path.join(target, 'plugins/two.yaml'), `# mine\nrules:\n  - id: a\n    on: { plugin: "A" }\n  - id: b\n    on: { plugin: "B" }\n`);
    expect(await removeAppRule(target, 'a')).toBe(true);
    const text = fs.readFileSync(path.join(target, 'plugins/two.yaml'), 'utf8');
    expect(text).toContain('# mine');
    expect(text).toContain('id: b');
    expect(text).not.toContain('id: a');
  });

  it('skips a file that is not valid YAML', async () => {
    const target = path.join(tmp(), '.cave-notes');
    fs.mkdirSync(path.join(target, 'plugins'), { recursive: true });
    fs.writeFileSync(path.join(target, 'plugins/bad.yaml'), 'rules: [unclosed');
    fs.writeFileSync(path.join(target, 'plugins/ok.yaml'), plugin('ok', 'Fine'));
    expect([...(await appRuleFiles(target)).keys()]).toEqual(['ok']);
  });

  it('reads the automations of an installed plugin folder as well', async () => {
    const target = path.join(tmp(), '.cave-notes');
    fs.mkdirSync(path.join(target, 'plugins/Tools/automations'), { recursive: true });
    fs.writeFileSync(path.join(target, 'plugins/Tools/.installed.json'), '{}');
    fs.writeFileSync(path.join(target, 'plugins/Tools/automations/t.yaml'), plugin('t', 'Tool'));
    expect((await appRuleFiles(target)).get('t')).toBe('plugins/Tools/automations/t.yaml');
  });
});

describe('a workspace and the plugins of the app', () => {
  const app = (): string => {
    const dir = tmp();
    fs.mkdirSync(path.join(dir, 'plugins'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'plugins/a.yaml'), `rules:\n  - id: a\n    on: { plugin: \"Alpha\" }\n    do: [ { log: shipped } ]\n  - id: z\n    on: { plugin: \"Z\" }\n    do: [ { log: z } ]\n`);
    return dir;
  };
  it('has them even with no settings of its own', async () => {
    const dir = tmp();
    expect(await rulesText(dir, undefined)).toBeNull();
    const text = (await rulesText(dir, undefined, app()))!;
    expect(text).toContain('id: a');
  });
  it('lets its own rule with the same id win, and an empty rules: does not switch them off', async () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'workspace.yaml'), 'rules:\n  - id: a\n    on: { plugin: "Mine" }\n');
    const base = app();
    const text = (await rulesText(dir, undefined, base))!;
    expect(text).toContain('Mine');
    expect(text).not.toContain('Alpha');
    expect(text).toContain('id: z');
    fs.writeFileSync(path.join(dir, 'workspace.yaml'), 'rules: []\n');
    expect((await rulesText(dir, undefined, base))!).toContain('id: a');
  });
  it('removes a rule from a settings file, dropping the key with the last one', async () => {
    const file = path.join(tmp(), 'workspace.yaml');
    fs.writeFileSync(file, 'name: x\nrules:\n  - id: a\n    on: { plugin: A }\n  - id: b\n    on: { plugin: B }\n');
    expect(await removeRuleFromFile(file, 'a')).toBe(true);
    expect(await removeRuleFromFile(file, 'nope')).toBe(false);
    expect(await removeRuleFromFile(file, 'b')).toBe(true);
    expect(fs.readFileSync(file, 'utf8')).toBe('name: x\n');
  });
});

describe('the order of the Plugins menu', () => {
  it('puts the person’s own first, as written, then those offered, then the shipped ones by name', () => {
    const p = (id: string, label: string, extra: object = {}) => ({ id, label, ask: [], origin: 'workspace' as const, ...extra });
    const out = orderPlugins([p('z', 'zebra', { origin: 'default' }), p('m2', 'My second'), p('a', 'apple', { origin: 'default' }), p('o', 'Offered', { pending: { source: '/x', name: 'X' } }), p('m1', 'My first'), p('b', 'Banana', { origin: 'default' })]);
    expect(out.map((x) => x.id)).toEqual(['m2', 'm1', 'o', 'a', 'b', 'z']);
  });
});

describe('templates of the app', () => {
  it('are offered in a workspace, and the workspace’s own of the same name win', async () => {
    const { listTemplates, findTemplate } = await import('../src/templates');
    const root = tmp();
    const app = tmp();
    fs.mkdirSync(path.join(root, '.cave-notes', 'templates'), { recursive: true });
    fs.writeFileSync(path.join(root, '.cave-notes', 'templates', 'Meeting.md'), '# Workspace meeting\n');
    fs.writeFileSync(path.join(app, 'Meeting.md'), '# App meeting\n');
    fs.writeFileSync(path.join(app, 'Journal.md'), '# App journal\n');
    const list = await listTemplates(root, null, app);
    expect(list.map((t) => t.name).sort()).toEqual(['Journal', 'Meeting']);
    expect((await findTemplate(root, null, 'Meeting', app))!.text).toContain('Workspace meeting');
    const j = (await findTemplate(root, null, 'journal', app))!;
    expect(j.abs).toBe(path.join(app, 'Journal.md'));
    expect(j.text).toContain('App journal');
    expect((await listTemplates(root, null)).map((t) => t.name)).toEqual(['Meeting']);
  });
});

describe('the settings of a new installation', () => {
  it('keep everything off until the setup screen is answered, except updates of the app; an older settings file is set up already', async () => {
    const { DEFAULT_SETTINGS, normalizeSettings } = await import('../src/settings');
    expect(DEFAULT_SETTINGS).toMatchObject({ setupDone: false, updateMode: 'install', pluginUpdates: false, automationJs: false, automationShell: false });
    expect(normalizeSettings({ theme: 'dark' })).toMatchObject({ setupDone: true, pluginUpdates: false });
    expect(normalizeSettings({ setupDone: false }).setupDone).toBe(false);
  });
});
