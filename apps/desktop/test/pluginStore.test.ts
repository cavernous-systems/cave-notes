import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PluginStore, readEntry } from '../src/main/pluginStore';
import { zipFiles } from '../src/main/zip';

const pkg = (version = '1.0.0', id = 'one'): Buffer => zipFiles([
  { name: 'plugin.yaml', data: Buffer.from(`plugin:\n  id: ${id}\n  name: One\n  version: ${version}\n  description: Does one thing.\nautomations: [automations/a.yaml]\n`) },
  { name: 'automations/a.yaml', data: Buffer.from('rules:\n  - id: a\n    on: { plugin: "A" }\n    do: [ { log: "x" } ]\n') },
]);
const entry = (data: Buffer, over: Record<string, unknown> = {}) => ({ id: 'one', name: 'One', version: '1.0.0', description: 'Does one thing.', file: 'dist/one-1.0.0.cnplugin', sha256: createHash('sha256').update(data).digest('hex'), abilities: [{ text: 'Runs programs', warn: true }], ...over });
function store(files: Record<string, unknown>) {
  const asked: string[] = [];
  const s = new PluginStore({
    appVersion: '0.40.0-beta.3', url: 'https://store.test/x',
    fetch: async (url) => {
      asked.push(url);
      const f = files[url.replace('https://store.test/x/', '')];
      const data = f === undefined ? Buffer.alloc(0) : Buffer.isBuffer(f) ? f : Buffer.from(JSON.stringify(f));
      return { ok: f !== undefined, status: f === undefined ? 404 : 200, arrayBuffer: async () => new Uint8Array(data).buffer as ArrayBuffer };
    },
  });
  return { s, asked };
}

describe('the plugin store', () => {
  it('lists plugins, and hands over a package that is what the list says', async () => {
    const data = pkg();
    const { s, asked } = store({ 'index.json': { format: 1, plugins: [entry(data), { id: '../bad' }] }, 'dist/one-1.0.0.cnplugin': data });
    const l = await s.list();
    expect(l.ok && l.plugins.map((p) => [p.id, p.abilities[0]!.warn, 'sha256' in p])).toEqual([['one', true, false]]);
    const r = await s.package('one');
    expect(r.ok && Object.keys(r.files).sort()).toEqual(['automations/a.yaml', 'plugin.yaml']);
    expect(asked).toEqual(['https://store.test/x/index.json', 'https://store.test/x/dist/one-1.0.0.cnplugin']); // the list is asked for once
  });
  it('refuses a package that is not the listed one, or says it is another plugin', async () => {
    const other = await store({ 'index.json': { format: 1, plugins: [entry(pkg())] }, 'dist/one-1.0.0.cnplugin': pkg('9.9.9') }).s.package('one');
    expect(!other.ok && other.error).toMatch(/not the file the store lists/);
    const wrong = pkg('1.0.0', 'two');
    const r = await store({ 'index.json': { format: 1, plugins: [entry(wrong)] }, 'dist/one-1.0.0.cnplugin': wrong }).s.package('one');
    expect(!r.ok && r.error).toMatch(/do not agree/);
  });
  it('says so when the app is too old, the store is away, or the list is of a later kind', async () => {
    const data = pkg();
    const old = store({ 'index.json': { format: 1, plugins: [entry(data, { minAppVersion: '0.41.0' })] } }).s;
    const l = await old.list();
    expect(l.ok && l.plugins[0]!.tooNew).toBe(true);
    expect(await old.package('one')).toMatchObject({ ok: false, error: expect.stringMatching(/needs Cave Notes 0.41.0/) });
    expect(await store({}).s.list()).toMatchObject({ ok: false });
    expect(await store({ 'index.json': { format: 2, plugins: [] } }).s.list()).toMatchObject({ ok: false, error: expect.stringMatching(/Update the app/) });
  });
  it('takes only what it expects from an entry', () => {
    const e = entry(pkg());
    for (const bad of [{ file: 'dist/../../x.cnplugin' }, { file: 'https://evil.test/x.cnplugin' }, { sha256: 'x' }, { id: 'A B' }]) expect(readEntry({ ...e, ...bad }, '1.0.0')).toBeNull();
    expect(readEntry({ ...e, icon: 'https://evil.test/i.png', homepage: 'javascript:alert(1)' }, '1.0.0')).toMatchObject({ icon: null, homepage: null });
  });
  it('takes pictures only as images of a reasonable size, and what is new', () => {
    const img = `data:image/svg+xml;base64,${Buffer.from('<svg/>').toString('base64')}`;
    const e = readEntry(entry(pkg(), { icon: img, preview: img, changes: [{ version: '1.0.0', text: '- First.' }, { version: '', text: 'x' }], needs: ['javascript', 'magic'] }), '0.40.0')!;
    expect([e.icon, e.preview, e.changes, e.needs]).toEqual([img, img, [{ version: '1.0.0', text: '- First.' }], ['javascript']]);
    const bad = readEntry(entry(pkg(), { icon: 'https://x.test/a.png', preview: `data:image/png;base64,${'A'.repeat(300_000)}` }), '0.40.0')!;
    expect([bad.icon, bad.preview, bad.changes, bad.needs]).toEqual([null, null, [], []]);
  });
});
