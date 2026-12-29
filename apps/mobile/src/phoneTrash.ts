// The phone's own trash. Android has none for these folders, so what is deleted is moved to the app's private folder: one folder
// for each deletion, and beside it a small file that says where the things came from, so that they can be put back.
import type { TrashItem } from '@cave-notes/service/api';
import type { createPluginFs } from './pluginFs';

type Fs = ReturnType<typeof createPluginFs>;

const base = (p: string): string => p.replace(/^.*\//, '');

export class PhoneTrash {
  constructor(
    private readonly fs: Fs,
    private readonly dir: string,
  ) {}

  private exists(p: string): Promise<boolean> {
    return this.fs.stat(p).then(() => true, () => false);
  }

  /** Where the things of a deletion came from; null for one made before this was written down. */
  private async origins(id: string): Promise<string[] | null> {
    try {
      const v = JSON.parse((await this.fs.readFile(`${this.dir}/${id}.json`, 'utf8')) as string) as { paths?: unknown };
      return Array.isArray(v.paths) ? v.paths.filter((p): p is string => typeof p === 'string') : null;
    } catch {
      return null;
    }
  }

  /** The deletions, newest first (their names are times, so they sort). */
  private async ids(): Promise<string[]> {
    const names = (await this.fs.readdir(this.dir).catch(() => [])) as string[];
    return names.filter((n) => !n.endsWith('.json')).sort().reverse();
  }

  async put(paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    let id = stamp;
    for (let n = 2; await this.exists(`${this.dir}/${id}`); n++) id = `${stamp}_${n}`;
    await this.fs.mkdir(`${this.dir}/${id}`, { recursive: true });
    // written before anything is moved: whatever happens next, it is known where these belong
    await this.fs.writeFile(`${this.dir}/${id}.json`, JSON.stringify({ paths }));
    for (const p of paths) {
      await this.fs.cp(p, `${this.dir}/${id}/${base(p)}`, { recursive: true });
      await this.fs.rm(p, { recursive: true, force: true });
    }
  }

  /** What can be put back into this workspace, newest first. */
  async list(root: string): Promise<TrashItem[]> {
    const out: TrashItem[] = [];
    for (const id of await this.ids()) {
      const kept = ((await this.fs.readdir(`${this.dir}/${id}`).catch(() => [])) as string[]).sort();
      if (kept.length === 0) continue;
      const from = await this.origins(id);
      if (from && !from.some((p) => p.startsWith(`${root}/`))) continue; // another workspace's
      const first = from?.find((p) => kept.includes(base(p))) ?? kept.find((n) => n.includes('.')) ?? kept[0]!;
      const when = id.replace(/^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d+)Z.*$/, '$1T$2:$3:$4.$5Z');
      out.push({ id, name: base(first), folder: from ? first.slice(root.length + 1).split('/').slice(0, -1).join('/') : null, when });
    }
    return out;
  }

  /** Put one deletion back; only what is not in the way of something newer. `root` takes what has no known place. Gives the paths put back. */
  async restore(id: string, root: string, only?: string[]): Promise<string[]> {
    if (!/^[\w-]+$/.test(id)) return [];
    const from = await this.origins(id);
    const back: string[] = [];
    for (const name of (await this.fs.readdir(`${this.dir}/${id}`).catch(() => [])) as string[]) {
      const dest = from?.find((p) => base(p) === name) ?? `${root}/${name}`;
      if ((only && !only.includes(dest)) || (await this.exists(dest))) continue;
      await this.fs.mkdir(dest.replace(/\/[^/]*$/, ''), { recursive: true });
      await this.fs.cp(`${this.dir}/${id}/${name}`, dest, { recursive: true });
      await this.fs.rm(`${this.dir}/${id}/${name}`, { recursive: true, force: true });
      back.push(dest);
    }
    const left = (await this.fs.readdir(`${this.dir}/${id}`).catch(() => [])) as string[];
    if (left.length === 0) {
      await this.fs.rm(`${this.dir}/${id}`, { recursive: true, force: true });
      await this.fs.rm(`${this.dir}/${id}.json`, { force: true });
    }
    return back;
  }

  /** Undo: put these paths back from the newest deletion that has each of them. */
  async restorePaths(paths: string[]): Promise<string[]> {
    const back: string[] = [];
    const wanted = new Set(paths);
    for (const id of await this.ids()) {
      if (wanted.size === 0) break;
      const mine = ((await this.origins(id)) ?? []).filter((p) => wanted.has(p));
      if (mine.length === 0) continue;
      for (const p of mine) wanted.delete(p);
      back.push(...(await this.restore(id, '', mine)));
    }
    return back;
  }
}
