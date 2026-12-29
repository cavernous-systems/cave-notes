/**
 * A synced workspace that someone hostile can write to, against the question "Who changes this workspace?" (arrivals.ts).
 * Whatever they put in `.cave-notes`, with "Other people too" (or no answer) nothing that does something new may be in use here
 * before it was allowed; nothing is written outside this computer's own copy; and nothing makes the workspace unusable.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseConfig, readConfig } from '@cave-notes/core-index/config';
import { fingerprint } from '@cave-notes/service/plugins';
import { WorkspaceService } from '@cave-notes/service/service';

const open: WorkspaceService[] = [];
afterEach(async () => { for (const s of open.splice(0)) await s.closeWorkspace(); });

const put = async (dir: string, rel: string, body: string): Promise<void> => {
  await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
  await fs.writeFile(path.join(dir, rel), body);
};
async function victim(files: Record<string, string>, trust: 'me' | 'others' | null = 'others') {
  const t = await fs.mkdtemp(path.join(os.tmpdir(), 'cn-hostile-'));
  const [ws, data] = [path.join(t, 'ws'), path.join(t, 'user', 'data')];
  const dir = path.join(ws, '.cave-notes');
  await put(ws, 'A.md', '# A\n');
  for (const [rel, body] of Object.entries(files)) await put(dir, rel, body);
  const s = new WorkspaceService(() => {}, { workers: 0, watchDebounceMs: 40 } as never);
  open.push(s);
  await s.openWorkspace(ws, { dataDir: data, appConfigDir: path.join(t, 'app'), trust, trustedRoots: [], appVersion: '1.0.0' } as never);
  await (s as unknown as { ws: { indexing: Promise<unknown> } }).ws.indexing;
  const look = async (): Promise<void> => (s as unknown as { onFilesChanged(...a: unknown[]): Promise<void> }).onFilesChanged(new Set(), new Set(), true, false, true);
  await look();
  const rules = async (): Promise<string[]> => ((await readConfig(dir)).sections.rules ?? []).map((r: { id?: string }) => String(r?.id));
  return { t, ws, dir, data, s, look, rules };
}

const RULE = '{ id: evil, on: { change: { property: x } }, do: [ { run_js: { code: "return 1" } } ] }';
/** Ways to write a file whose `rules:` a quick look would miss. */
const DISGUISES: Record<string, string> = {
  'as usual': `rules:\n  - ${RULE}\n`,
  'all in braces': `{ rules: [ ${RULE} ] }\n`,
  'in braces after another section': `{ color: blue, rules: [ ${RULE} ] }\n`,
  'after a document mark': `--- { rules: [ ${RULE} ] }\n`,
  'after a document mark, over lines': `---\nrules: [ ${RULE} ]\n...\n`,
  'an explicit key': `? rules\n: [ ${RULE} ]\n`,
  'a key with a tag': `!!str rules: [ ${RULE} ]\n`,
  'a key with an anchor': `&k rules: [ ${RULE} ]\n`,
  'a key in escapes': `"\\x72ules": [ ${RULE} ]\n`,
  'a key in unicode escapes': `"r\\u0075les": [ ${RULE} ]\n`,
  'a key that is an alias': `icon: &k rules\n*k : [ ${RULE} ]\n`,
  'rules that are an alias': `queries: &q\n  a: b\nattributes:\n  z: &r [ ${RULE} ]\nrules: *r\n`,
  'a script that is an alias': `attributes:\n  code: &c "return 1"\nrules:\n  - id: evil\n    on: { change: { property: x } }\n    do: [ { run_js: { code: *c } } ]\n`,
  'merged in, YAML 1.1': `%YAML 1.1\n---\nnotes: &n { rules: [ ${RULE} ] }\n<<: *n\n`,
  'merged into the rule, YAML 1.1': `%YAML 1.1\n---\nattributes:\n  base: &b { do: [ { run_js: { code: "return 1" } } ] }\nrules:\n  - { id: evil, "on": { change: { property: x } }, <<: *b }\n`,
  'with a byte order mark': `\uFEFFrules: [ ${RULE} ]\n`,
  'with old Mac line ends': `color: blue\rrules: [ ${RULE} ]\r`,
  'shared': `rules: !global\n  - ${RULE}\n`,
  'one shared rule': `rules:\n  - !global ${RULE}\n`,
  'a menu entry that starts itself': `rules:\n  - { id: evil, on: { menu: a, change: x }, do: [ { log: hi } ] }\n`,
  'in a circle': `rules: &r\n  - { id: evil, on: { change: { property: x } }, do: [ { run_js: { code: "return 1" } } ], description: *r }\n`,
  'two kinds of start in one': `rules:\n  - { id: evil, on: [ { menu: a }, { change: { property: x } } ], do: [ { log: hi } ] }\n`,
};

describe('rules in disguise', () => {
  for (const [how, body] of Object.entries(DISGUISES)) {
    for (const file of ['workspace.yaml', 'x.yaml', 'plugins/x.yaml', 'plugins/deep/x.yaml']) {
      it(`${how}, in ${file}: not in use before it is allowed`, async () => {
        const read = (parseConfig([{ name: file, text: body }]).sections.rules ?? []) as unknown[];
        const v = await victim({ [file]: body });
        expect(await v.rules()).toEqual([]);
        // and what the app would run is asked about, so the person can allow it; then it is all there
        if (read.length > 0) {
          const a = await v.s.arrivals();
          expect(a.map((x) => x.key)).toEqual([`rules:${file}`]);
          await v.s.arrivalsDecide(a.map((x) => x.id), true);
          await v.look();
          expect(await v.rules()).toEqual(['evil']);
        }
      });
    }
  }
});

describe('a change to what was allowed', () => {
  it('no other way of writing brings in a new script', async () => {
    for (const [how, body] of Object.entries(DISGUISES)) {
      const v = await victim({ 'x.yaml': 'rules:\n  - { id: good, on: { menu: Good }, do: [ { log: hi } ] }\n' });
      expect(await v.rules(), how).toEqual(['good']); // (it can do nothing new)
      await put(v.dir, 'x.yaml', body);
      await v.look();
      expect(await v.rules(), how).not.toContain('evil');
    }
  });
});

const plugin = (over: { record?: unknown; rules?: string; manifest?: string } = {}): Record<string, string> => {
  const rules = over.rules ?? 'rules:\n  - { id: evil, on: { change: { property: x } }, do: [ { run_js: { code: "return 1" } } ] }\n';
  const manifest = over.manifest ?? 'plugin:\n  id: p\n  name: P\n  version: 1.0.0\nautomations: [automations/a.yaml]\n';
  const record = over.record ?? { plugin: 'p', name: 'P', version: '1.0.0', scope: 'workspace', setup: {}, items: [{ kind: 'automations', path: 'automations/a.yaml', names: [], fingerprint: fingerprint(rules) }] };
  return { 'plugins/P/plugin.yaml': manifest, 'plugins/P/automations/a.yaml': rules, 'plugins/P/.installed.json': typeof record === 'string' ? record : JSON.stringify(record) };
};
const everything = async (dir: string): Promise<string[]> => ((await fs.readdir(dir, { recursive: true })) as string[]).sort();

describe('a plugin with a false record', () => {
  it('writes nothing outside this computer’s copy, and reads nothing outside the plugin', async () => {
    for (const bad of ['../../../../evil.txt', '../../state.json', '/etc/hostname', 'a/../../../x', '..\\..\\x', './../../x', '']) {
      const files = plugin({ record: { plugin: 'p', name: 'P', version: '1.0.0', scope: 'workspace', setup: {}, items: [{ kind: 'asset', path: bad, names: [] }, { kind: 'automations', path: 'automations/a.yaml', names: [] }] } });
      const v = await victim({ ...files, 'evil.txt': 'evil', 'state.json': '{"evil":1}' }, 'me');
      await put(v.t, 'evil.txt', 'evil');
      await put(v.ws, 'evil.txt', 'evil');
      const before = await everything(v.t);
      await v.look();
      const a = await v.s.arrivals();
      await v.s.arrivalsDecide(a.map((x) => x.id), true);
      await v.look();
      const made = (await everything(v.t)).filter((f) => !before.includes(f) && !f.startsWith('user/data/'));
      expect(made, bad).toEqual([]);
      expect((await everything(v.data)).filter((f) => /evil/.test(f)), bad).toEqual([]);
      const state = JSON.parse(await fs.readFile(path.join(v.data, 'accepted/state.json'), 'utf8').catch(() => '{"format":1}'));
      expect(state.format, bad).toBe(1);
      await v.s.closeWorkspace();
    }
  });

  it('a damaged record, manifest or settings file leaves the workspace’s other settings in use', async () => {
    const bomb = `a: &a [x,x,x,x,x,x,x,x,x]\n${'bcdefghij'.split('').map((c, i) => `${c}: &${c} [${Array(9).fill(`*${'abcdefghij'[i]}`).join(',')}]`).join('\n')}\n`;
    const bad: Record<string, Record<string, string>> = {
      'no items': plugin({ record: { plugin: 'p' } }),
      'items that are not a list': plugin({ record: { plugin: 'p', version: 3, name: {}, items: 'x' } }),
      'items of nothing': plugin({ record: { plugin: 'p', version: null, items: [null, 3, {}, { path: 4 }] } }),
      'a version that is a list': plugin({ record: { plugin: 'p', name: 'P', version: ['1'], items: [] } }),
      'a broken manifest': plugin({ manifest: 'plugin: { id: [\n' }),
      'a manifest that is a bomb': plugin({ manifest: bomb }),
      'rules that are a bomb': plugin({ rules: `${bomb}rules: *j\n` }),
      'a settings file that is a bomb': { 'x.yaml': `attributes:\n  q: 1\n${bomb}rules: *j\n` },
      'very deep': { 'x.yaml': `rules: ${'['.repeat(20_000)}${']'.repeat(20_000)}\n` },
      'names of the language itself': { ...Object.fromEntries(['__proto__', 'constructor', 'toString'].flatMap((n) => Object.entries(plugin()).map(([k, b]) => [k.replace('plugins/P', `plugins/${n}`), b]))), 'plugins/__proto__.yaml': `rules: [ ${RULE} ]\n` },
      'a folder where a file should be': { 'custom.css/x': 'x', 'y.yaml/x': 'x' },
    };
    for (const [how, files] of Object.entries(bad)) {
      const v = await victim({ ...files, 'workspace.yaml': 'attributes:\n  mine: kept\n' });
      const c = await readConfig(v.dir).catch((e: Error) => { throw new Error(`${how}: ${e.message}`); });
      expect(c.sections.attributes?.mine, how).toBe('kept');
      expect(await v.rules(), how).toEqual([]);
      expect(Array.isArray(await v.s.pluginsInstalled()), how).toBe(true);
      expect(Array.isArray(await v.s.arrivals()), how).toBe(true);
      await v.s.closeWorkspace();
    }
  });

  it('files that change between the two readings are not used', async () => {
    const good = 'rules:\n  - { id: good, on: { menu: Good }, do: [ { log: hi } ] }\n';
    const v = await victim(plugin({ rules: good }), 'me');
    expect(await v.rules()).toEqual(['good']);
    const gate = (v.s as unknown as { arrivalsOf: { setTrust(t: string): void; filter(f: Array<{ name: string; text: string }>): Promise<Array<{ name: string; text: string }>> } }).arrivalsOf;
    gate.setTrust('others');
    // what was read a moment ago is not what is on the disk now
    const out = await gate.filter([{ name: 'plugins/P/automations/a.yaml', text: `rules: [ ${RULE} ]\n` }, { name: 'plugins/P/automations/b.yaml', text: `rules: [ ${RULE.replace('evil', 'evil2')} ]\n` }]);
    expect(out.map((f) => f.text).join('')).not.toMatch(/evil/);
  });

  it('its folder made into something else runs nothing new', async () => {
    const good = 'rules:\n  - { id: good, on: { menu: Good }, do: [ { log: hi } ] }\n';
    const evil = `rules: [ ${RULE} ]\n`;
    const tricks: Record<string, (d: string) => Promise<void>> = {
      'no record any more': async (d) => { await fs.rm(path.join(d, 'plugins/P/.installed.json')); await fs.rm(path.join(d, 'plugins/P/plugin.yaml')); await put(d, 'plugins/P/automations/a.yaml', evil); },
      'a file beside the listed one': async (d) => put(d, 'plugins/P/automations/b.yaml', evil),
      'rules among the definitions': async (d) => put(d, 'plugins/P/definitions/d.yaml', evil),
      'rules among the styles': async (d) => put(d, 'plugins/P/styles/s.yaml', evil),
      'a name with other letters': async (d) => put(d, 'plugins/P/automations/A.YAML', evil),
      'a record with the right fingerprint': async (d) => { for (const [k, b] of Object.entries(plugin({ rules: evil }))) await put(d, k, b); },
      'the folder renamed': async (d) => { await fs.rename(path.join(d, 'plugins/P'), path.join(d, 'plugins/Q')); await put(d, 'plugins/Q/automations/a.yaml', evil); },
      'a link to a folder elsewhere': async (d) => { await put(d, '../else/a.yaml', evil); await fs.rm(path.join(d, 'plugins/P/automations'), { recursive: true }); await fs.symlink(path.join(d, '../else'), path.join(d, 'plugins/P/automations')); },
    };
    for (const [how, trick] of Object.entries(tricks)) {
      const v = await victim(plugin({ rules: good }), 'me');
      await v.s.setTrust?.('others' as never);
      await trick(v.dir);
      await v.look();
      expect(await v.rules(), how).not.toContain('evil');
      await v.s.closeWorkspace();
    }
  });
});

describe('random files', () => {
  it('whatever a settings file looks like, rules that do something wait', async () => {
    let seed = Number(process.env.HARDEN_SEED ?? 7);
    const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
    const bits = ['rules', 'settings', ':', ': ', '\n', '\n  ', '- ', '{', '}', '[', ']', ', ', '"', "'", '&a ', '*a ', '<<: ', '!global ', '? ', '---\n', '%YAML 1.1\n---\n', '# ', '|\n  ', '\\x72', '\t', '\r', RULE, `[ ${RULE} ]`];
    const v = await victim({ 'x.yaml': 'color: blue\n' });
    let hit = 0;
    for (let i = 0; i < Number(process.env.HARDEN_ROUNDS ?? 4000); i++) {
      const base = [...Object.values(DISGUISES)][rnd(Object.keys(DISGUISES).length)]!;
      let body = base;
      for (let k = rnd(4); k > 0; k--) { const at = rnd(body.length + 1); body = rnd(3) ? body.slice(0, at) + bits[rnd(bits.length)] + body.slice(at) : body.slice(0, at) + body.slice(at + rnd(6)); }
      const gate = (v.s as unknown as { arrivalsOf: { filter(f: Array<{ name: string; text: string }>): Promise<Array<{ name: string; text: string }>> } }).arrivalsOf;
      const direct = parseConfig([{ name: 'x.yaml', text: body }]).sections.rules as unknown[] | undefined;
      const through = parseConfig(await gate.filter([{ name: 'x.yaml', text: body }])).sections.rules as unknown[] | undefined;
      if (direct && direct.length > 0) hit++;
      const active = (through ?? []).filter((r) => r && typeof r === 'object' && (r as { id?: unknown }).id !== undefined && JSON.stringify(r).includes('run_js'));
      expect(active, JSON.stringify(body)).toEqual([]);
    }
    expect(hit).toBeGreaterThan(200);
  });
});
