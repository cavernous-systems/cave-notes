// @vitest-environment jsdom
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MessageChannel } from 'node:worker_threads';
import { createRequire } from 'node:module';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { startWebWorker } from '@cave-notes/service/web-worker-core';

// The shared window, started through the Android deps exactly as boot.tsx does, against a stand-in for the phone's storage
// (the plugin over a temporary folder) and the service running behind a message channel. It catches the startup calls the
// window makes that this platform does not answer.

const h = vi.hoisted(() => ({ plugin: null as unknown, wasm: null as Uint8Array | null }));
vi.mock('@capacitor/core', () => ({
  registerPlugin: () => new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => ((h.plugin as Record<string, (...x: unknown[]) => unknown>)[k] as (...x: unknown[]) => unknown)(...a) }),
  Capacitor: { convertFileSrc: (u: string) => u.replace('file://', 'https://localhost/_capacitor_file_') },
}));
vi.mock('@capacitor/app', () => ({ App: { addListener: async () => ({ remove: () => undefined }), exitApp: async () => undefined, minimizeApp: async () => undefined } }));

const require = createRequire(import.meta.url);
let tmp = '';
let ws = '';

class FakeWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  private port: import('node:worker_threads').MessagePort;
  private stop: () => void;
  constructor() {
    const ch = new MessageChannel();
    this.stop = startWebWorker(ch.port2 as never, { initSqlite: () => sqlite3InitModule(), snapshotEveryMs: 600_000 });
    this.port = ch.port1;
    this.port.onmessage = (e: { data: unknown }) => this.onmessage?.(e);
  }
  postMessage(m: unknown): void {
    this.port.postMessage(m);
  }
  addEventListener(): void {}
  terminate(): void {
    this.stop();
    this.port.close();
  }
}

beforeAll(async () => {
  tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'cave-boot-'));
  ws = `${tmp}/Notes`;
  await fsp.mkdir(`${ws}/.cave-notes`, { recursive: true });
  await fsp.mkdir(`${ws}/Projects`, { recursive: true });
  await fsp.writeFile(`${ws}/Home.md`, '# Home\nWelcome to the notes. See [[Projects]].\n');
  await fsp.writeFile(`${ws}/Projects.md`, '# Projects\nThe alpha project runs quickly.\n');
  await fsp.writeFile(`${ws}/Projects/Alpha.md`, '# Alpha\nDetails about alpha.\n');
  const { createFakePlugin } = await import('./fakePlugin');
  h.plugin = createFakePlugin({ files: `${tmp}/app-files`, cache: `${tmp}/app-cache` });
  h.wasm = new Uint8Array(await fsp.readFile(require.resolve('@sqlite.org/sqlite-wasm/sqlite3.wasm')));
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('fetch', async () => ({ arrayBuffer: async () => h.wasm!.buffer.slice(h.wasm!.byteOffset, h.wasm!.byteOffset + h.wasm!.byteLength) }));
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterAll(async () => {
  await fsp.rm(tmp, { recursive: true, force: true }).catch(() => undefined); // a worker may still be saving its index
});

describe('the shared window on the Android deps', () => {
  it('starts, opens a workspace through the service, shows its pages, and finds text', async () => {
    const { createAndroidDeps } = await import('../src/androidApp');
    const { Controller } = await import('../../desktop/src/renderer/controller');
    const { deps: real } = await createAndroidDeps();
    // note every platform call that was answered "not available on this device"
    const unsupported = new Set<string>();
    const deps = {
      ...real,
      main: new Proxy(real.main, {
        get: (target, k: string) => async (...a: unknown[]) => {
          try {
            return await (target as never as Record<string, (...x: unknown[]) => Promise<unknown>>)[k]!(...a);
          } catch (e) {
            if ((e as { code?: string }).code === 'UNSUPPORTED') unsupported.add(k);
            throw e;
          }
        },
      }),
    };
    const errors: string[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => errors.push(a.map(String).join(' '));
    try {
      const ctl = new Controller(deps);
      await ctl.init();
      await ctl.openFolder(ws);
      await vi.waitFor(() => expect(ctl.tabs.value.length).toBe(1), { timeout: 15_000 });
      const settings = await deps.main.getSettings();
      expect(settings.recent).toContain(ws);
      // the page tree came through the worker
      const api = deps.wsFor(ws);
      expect((await api.listChildren(null)).map((i) => i.path).sort()).toEqual(['Home.md', 'Projects.md']);
      await vi.waitFor(async () => expect((await api.search('alpha')).results.length).toBeGreaterThan(0), { timeout: 15_000 });
      // an image path in a page turns into an address the WebView can load
      const url = (ctl as unknown as { assetUrlFor(p: string, href: string): string | null }).assetUrlFor('Projects/Alpha.md', '../pic one.png');
      expect(url).toBe(`https://localhost/_capacitor_file_${ws}/pic%20one.png`);
      await ctl.openPage('Projects/Alpha.md');
      await vi.waitFor(() => expect(ctl.current.value?.path).toBe('Projects/Alpha.md'), { timeout: 10_000 });
      // what the window asked of the platform and was told "not here" is listed, so a startup call that matters cannot hide
      console.log('UNSUPPORTED CALLS:', JSON.stringify([...unsupported]));
      console.log('CONSOLE ERRORS:', JSON.stringify(errors.slice(0, 5)));
      expect([...unsupported]).toEqual([]);
    } finally {
      console.error = orig;
    }
  }, 60_000);

  it('installs from the plugin store, updates, goes back, and says that scripts do not run here', async () => {
    const { createHash, webcrypto } = await import('node:crypto');
    const { zipFiles } = await import('../../desktop/src/main/zip');
    const { DecompressionStream: Inflate } = await import('node:stream/web');
    const { Blob: NodeBlob } = await import('node:buffer');
    // (jsdom has none of these; the WebView does)
    if (!globalThis.crypto?.subtle) vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('DecompressionStream', Inflate);
    vi.stubGlobal('Blob', NodeBlob);
    const files: Record<string, Buffer> = {};
    const entries: unknown[] = [];
    const offer = (id: string, version: string, action: string, needs: string[] = []): void => {
      const data = zipFiles([
        { name: 'plugin.yaml', data: Buffer.from(`plugin:\n  id: ${id}\n  name: ${id}\n  version: ${version}\n  description: Does ${id}.\n  scopes: [app, workspace]\nautomations: [automations/a.yaml]\n`) },
        { name: 'automations/a.yaml', data: Buffer.from(`rules:\n  - id: ${id}\n    on: { menu: "${id}" }\n    do:\n      - ${action}\n`) },
      ]);
      const file = `dist/${id}-${version}.cnplugin`;
      files[file] = data;
      const at = entries.findIndex((e) => (e as { id: string }).id === id);
      if (at >= 0) entries.splice(at, 1);
      entries.push({ id, name: id, version, description: 'x', file, sha256: createHash('sha256').update(data).digest('hex'), needs, changes: [{ version, text: `- New in ${version}.` }] });
    };
    const shout = (to: string): string => `transform_text: { steps: [ { regex: { find: "hello", replace: "${to}" } } ] }`;
    offer('shout', '1.0.0', shout('HELLO'));
    offer('script', '1.0.0', 'run_js: { code: "return text" }', ['javascript']);
    const plain = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string) => {
      if (!String(url).includes('cave-notes-plugins')) return plain(url);
      const rel = String(url).split('/main/')[1]!;
      const body = rel === 'index.json' ? Buffer.from(JSON.stringify({ format: 1, plugins: entries })) : files[rel];
      return { ok: !!body, status: body ? 200 : 404, arrayBuffer: async () => new Uint8Array(body ?? []).buffer };
    });
    const { createAndroidDeps } = await import('../src/androidApp');
    const { Controller } = await import('../../desktop/src/renderer/controller');
    const { deps } = await createAndroidDeps();
    const ctl = new Controller(deps);
    await ctl.init();
    await ctl.openFolder(ws);
    await vi.waitFor(() => expect(ctl.workspace.value?.root).toBe(ws), { timeout: 15_000 });
    const api = deps.wsFor(ws);
    const say = async (id: string): Promise<{ text: string; status: string; detail: string }> => (await api.automationPlugin(id, 'Home.md', 'hello', false, {}, 0)) as never;
    expect(ctl.settings.value.pluginUpdates).toBe(false);

    await ctl.loadStore();
    expect(ctl.storeError.value).toBeNull();
    expect(ctl.storeList.value!.map((p) => [p.id, ctl.lacksFor(p)])).toEqual([['script', true], ['shout', false]]);
    expect(await ctl.installFromStore('shout')).toBeNull();
    expect(ctl.installedPlugins.value.map((p) => [p.id, p.where, p.version])).toEqual([['shout', 'app', '1.0.0']]);
    expect((await say('shout')).text).toBe('HELLO');

    // a new version comes by itself once that is switched on
    offer('shout', '1.1.0', shout('HELLO!'));
    ctl.setPreferences({ pluginUpdates: true });
    const real = Date.now;
    Date.now = () => real() + 25 * 3600_000;
    try {
      await ctl.pluginTick();
    } finally {
      Date.now = real;
    }
    expect(ctl.installedPlugins.value.map((p) => [p.version, p.previous])).toEqual([['1.1.0', '1.0.0']]);
    expect(ctl.settings.value.pluginNews[0]).toMatchObject({ id: 'shout', from: '1.0.0', to: '1.1.0', changes: '**1.1.0**\n\n- New in 1.1.0.' });
    expect((await say('shout')).text).toBe('HELLO!');
    await ctl.goBackPlugin(ctl.installedPlugins.value[0]!);
    expect((await say('shout')).text).toBe('HELLO');
    expect(ctl.installedPlugins.value[0]!.hold).toEqual(['1.1.0']);
    expect(await ctl.movePlugin(ctl.installedPlugins.value[0]!)).toBe('workspace/shout');
    await ctl.switchPlugin(ctl.installedPlugins.value[0]!, false);
    expect((await api.automationPlugins()).map((p) => p.id)).toEqual([]);

    // one with a script, as it comes with a synced workspace: it says at once that it cannot run
    const d = `${ws}/.cave-notes/plugins`;
    await fsp.mkdir(d, { recursive: true });
    await fsp.writeFile(`${d}/s.yaml`, 'rules:\n  - id: s\n    on: { menu: S }\n    do: [ { run_js: { code: "return text" } } ]\n');
    await api.rescan();
    // it came from elsewhere, and nobody has said yet who changes this workspace: it waits
    await ctl.refreshArrivals();
    expect(ctl.arrivals.value.map((x) => [x.key, x.newKinds])).toEqual([['rules:plugins/s.yaml', ['runs-js']]]);
    expect((await api.automationPlugins()).map((p) => p.id)).toEqual([]);
    await ctl.setTrust('me');
    await vi.waitFor(async () => expect((await api.automationPlugins()).map((p) => p.id)).toEqual(['s']), { timeout: 10_000 });
    const r = await say('s');
    expect([r.status, r.detail]).toEqual(['failed', expect.stringContaining('do not run on a phone')]);
  }, 60_000);
});
