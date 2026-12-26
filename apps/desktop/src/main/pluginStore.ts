/**
 * The plugin store: a repository of plugins the makers of Cave Notes have looked at (github.com/cavernous-systems/cave-notes-plugins).
 * Its `index.json` lists them with the fingerprint (SHA-256) of each package; a package is used only when it matches. Everything
 * read here is checked before the window gets it, and nothing is installed: the window goes through the same review as for a file.
 */
import { createHash } from 'node:crypto';
import { compareVersions, parsePackage } from '@cave-notes/service/plugins';
import type { StorePlugin } from '@cave-notes/service/api';
import { readPluginBytes } from './pluginSource';

export const STORE_URL = 'https://raw.githubusercontent.com/cavernous-systems/cave-notes-plugins/main/';
const INDEX_LIMIT = 5 * 1024 * 1024;
const PACKAGE_LIMIT = 25 * 1024 * 1024;
const KEEP_MS = 5 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

type Fetch = (url: string) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }>;
type Entry = StorePlugin & { file: string; sha256: string };
type Files = { ok: true; files: Record<string, Uint8Array>; label: string } | { ok: false; error: string };

const isMap = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim().slice(0, max) : null);

/** One entry of the list, or null when it is not one this app can use. */
export function readEntry(v: unknown, appVersion: string): Entry | null {
  if (!isMap(v)) return null;
  const id = str(v.id, 64);
  const name = str(v.name, 100);
  const version = str(v.version, 40);
  const file = str(v.file, 200);
  const sha256 = str(v.sha256, 64);
  if (!id || !/^[a-z0-9][a-z0-9-]*$/.test(id) || !name || !version || !sha256 || !/^[0-9a-f]{64}$/.test(sha256)) return null;
  if (!file || !/^dist\/[a-z0-9][A-Za-z0-9.-]*\.cnplugin$/.test(file) || file.includes('..')) return null;
  const min = str(v.minAppVersion, 40);
  const homepage = str(v.homepage, 300);
  const icon = str(v.icon, 60_000);
  return {
    id, name, version, file, sha256,
    description: str(v.description, 1000) ?? '',
    author: str(v.author, 100),
    homepage: homepage && /^https:\/\//.test(homepage) ? homepage : null,
    minAppVersion: min,
    updated: str(v.updated, 10),
    readme: str(v.readme, 40_000),
    icon: icon && /^data:image\/(svg\+xml|png);base64,[A-Za-z0-9+/=]+$/.test(icon) ? icon : null,
    abilities: (Array.isArray(v.abilities) ? v.abilities : []).filter(isMap).map((a) => ({ text: str(a.text, 300) ?? '', warn: a.warn === true })).filter((a) => a.text !== '').slice(0, 20),
    ...(min && compareVersions(appVersion, min) < 0 ? { tooNew: true } : {}),
  };
}

export class PluginStore {
  private last: { at: number; entries: Entry[] } | null = null;
  constructor(private readonly d: { fetch: Fetch; appVersion: string; url?: string; now?: () => number }) {}

  private get base(): string {
    const u = this.d.url || STORE_URL;
    return u.endsWith('/') ? u : `${u}/`;
  }

  private async get(rel: string, limit: number): Promise<Uint8Array> {
    let r;
    try {
      r = await this.d.fetch(new URL(rel, this.base).toString());
    } catch {
      throw new Error('The plugin store could not be reached. Check the internet connection and try again.');
    }
    if (!r.ok) throw new Error(r.status === 404 ? rel === 'index.json' ? 'The plugin store could not be found. It may not be open yet; try again later.' : 'The plugin store does not have this file at the moment. Try again in a few minutes.' : `The plugin store answered with an error (${r.status}). Try again later.`);
    const data = new Uint8Array(await r.arrayBuffer());
    if (data.length > limit) throw new Error('What the plugin store sent is too large.');
    return data;
  }

  private async entries(keep = KEEP_MS): Promise<Entry[]> {
    const now = (this.d.now ?? Date.now)();
    if (this.last && now - this.last.at < keep) return this.last.entries;
    let doc: unknown;
    const data = await this.get('index.json', INDEX_LIMIT);
    try {
      doc = JSON.parse(new TextDecoder().decode(data));
    } catch {
      throw new Error('The plugin store’s list could not be read.');
    }
    if (!isMap(doc) || !Array.isArray(doc.plugins)) throw new Error('The plugin store’s list could not be read.');
    if (doc.format !== 1) throw new Error('The plugin store’s list is for a newer version of Cave Notes. Update the app to use it.');
    const entries = doc.plugins.map((p) => readEntry(p, this.d.appVersion)).filter((e): e is Entry => e !== null).sort((a, b) => a.name.localeCompare(b.name));
    this.last = { at: now, entries };
    return entries;
  }

  /** `daily`: a list from the last 24 hours will do (for updates that come by themselves). */
  async list(daily = false): Promise<{ ok: true; plugins: StorePlugin[] } | { ok: false; error: string }> {
    try {
      return { ok: true, plugins: (await this.entries(daily ? DAY_MS : KEEP_MS)).map(({ file: _f, sha256: _s, ...p }) => p) };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  async package(id: string): Promise<Files> {
    try {
      const e = (await this.entries()).find((x) => x.id === id);
      if (!e) return { ok: false, error: 'This plugin is no longer in the store.' };
      if (e.tooNew) return { ok: false, error: `“${e.name}” needs Cave Notes ${e.minAppVersion} or newer.` };
      const data = await this.get(e.file, PACKAGE_LIMIT);
      if (createHash('sha256').update(data).digest('hex') !== e.sha256) {
        this.last = null;
        return { ok: false, error: `The download of “${e.name}” is not the file the store lists, so it was not used. Try again in a few minutes.` };
      }
      const files = readPluginBytes(data);
      const parsed = parsePackage(files);
      if (!parsed.ok) return { ok: false, error: parsed.errors.join('\n') };
      if (parsed.plugin.manifest.id !== e.id || parsed.plugin.manifest.version !== e.version) return { ok: false, error: `The store’s list and the package of “${e.name}” do not agree, so it was not used.` };
      return { ok: true, files, label: e.name };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }
}
