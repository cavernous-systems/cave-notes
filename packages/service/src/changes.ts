/**
 * Which pages the people of a workspace changed, and which of those the person writing has not seen yet.
 *
 *  - Each person writes one file per computer, `.cave-notes/changes/<name>-<computer>.yaml`, so that no two computers ever
 *    write the same file. It holds the page and the time of its last change, no text.
 *  - What somebody has seen is kept in the app's data folder on this computer (`seen/`), for each person who writes on it.
 *
 * Only somebody who is on the list of the workspace (people.ts) writes such a file.
 */
import YAML from 'yaml';
import { fs, path, randomHex, sha1 } from '@cave-notes/platform';
import type { PageChange } from './api';
import { cleanName, personSlug } from './people';

export const CHANGES_DIR = '.cave-notes/changes';
const MAX_PAGES = 300;
const MAX_AGE = 90 * 86_400_000;
const DAY = 86_400_000;
/** A page whose file is this much older than the change it is listed with has not arrived here yet. */
const NOT_HERE_YET = 120_000;

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
const goodPage = (p: string): boolean => p !== '' && p.length < 1000 && !/^[\\/]|^[a-z]:|(^|[\\/])\.\.?([\\/]|$)|\0/i.test(p);

interface Log {
  by: string;
  pages: Map<string, number>;
}

function readLog(text: string, now: number): Log | null {
  let raw: unknown;
  try {
    raw = YAML.parse(text);
  } catch {
    return null; // (half a file: the sync program is still at it)
  }
  const { by, pages } = (raw ?? {}) as { by?: unknown; pages?: unknown };
  const name = cleanName(by);
  if (!name || !pages || typeof pages !== 'object') return null;
  const out = new Map<string, number>();
  for (const [p, at] of Object.entries(pages as Record<string, unknown>).slice(0, MAX_PAGES * 2)) {
    const t = Date.parse(String(at));
    if (goodPage(p) && Number.isFinite(t) && t < now + DAY) out.set(p, t);
  }
  return { by: name, pages: out };
}

export class ChangeLog {
  private me = '';
  private own = new Map<string, number>();
  private others: Log[] = [];
  private seen: Map<string, number> | null = null;
  private device = '';
  private timer: ReturnType<typeof setTimeout> | null = null;
  private wrote = 0;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly o: { root: string; dataDir: string; exists: (page: string) => boolean; changed: () => void; firstMs?: number; everyMs?: number }) {}

  private run<T>(fn: () => Promise<T>): Promise<T> {
    const r = this.queue.then(fn, fn);
    this.queue = r.catch(() => undefined);
    return r;
  }
  private get dir(): string {
    return path.join(this.o.root, ...CHANGES_DIR.split('/'));
  }
  private get ownFile(): string {
    return `${personSlug(this.me)}-${this.device}.yaml`;
  }
  private get seenFile(): string {
    return path.join(this.o.dataDir, 'seen', `${sha1(this.me.toLowerCase()).slice(0, 16)}.json`);
  }

  /** Who writes from now on: '' while it is nobody on the list of the workspace (then nothing is noted). */
  setWriter(name: string): Promise<void> {
    return this.run(async () => {
      if (name === this.me) return;
      await this.write();
      this.me = name;
      this.own = new Map();
      this.seen = null;
      await this.load();
    }).then(() => this.o.changed());
  }

  /** The files changed (or may have). */
  refresh(): Promise<void> {
    return this.run(() => this.load()).then(() => this.o.changed());
  }

  private async load(): Promise<void> {
    if (!this.device) {
      const file = path.join(this.o.dataDir, 'automation-device-id'); // the same name of this computer as the automations use
      const have = String(await fs.readFile(file, 'utf8').catch(() => '')).trim();
      this.device = /^[a-f0-9]{8,32}$/.test(have) ? have : randomHex(5);
      if (!have) await fs.writeFile(file, `${this.device}\n`).catch(() => undefined);
    }
    const names = ((await fs.readdir(this.dir).catch(() => [])) as string[]).filter((n) => /\.yaml$/i.test(n) && !/conflict|\.cave-tmp-/i.test(n)).slice(0, 200);
    const now = Date.now();
    const others: Log[] = [];
    for (const n of names) {
      const text = await fs.readFile(path.join(this.dir, n), 'utf8').catch(() => null);
      const l = typeof text === 'string' ? readLog(text, now) : null;
      if (!l) continue;
      if (this.me && n === this.ownFile) {
        for (const [p, t] of l.pages) if ((this.own.get(p) ?? 0) < t) this.own.set(p, t);
      } else others.push(l);
    }
    this.others = others;
    if (!this.seen && this.me) {
      const raw = await fs.readFile(this.seenFile, 'utf8').then((t) => JSON.parse(String(t)) as Record<string, number>, () => null);
      if (raw) this.seen = new Map(Object.entries(raw).filter(([, t]) => typeof t === 'number'));
      else {
        // the first time here: what was changed before is not news
        this.seen = new Map();
        for (const l of others) for (const [p, t] of l.pages) this.seen.set(p, Math.max(t, this.seen.get(p) ?? 0));
        await this.saveSeen();
      }
    }
  }

  private async saveSeen(): Promise<void> {
    if (!this.seen || !this.me) return;
    const listed = new Set(this.others.flatMap((l) => [...l.pages.keys()]));
    // (a log that is just being replaced is missing for a moment, so what was seen lately stays)
    const keep = [...this.seen].filter(([p, t]) => listed.has(p) || t > Date.now() - MAX_AGE);
    await fs.mkdir(path.dirname(this.seenFile), { recursive: true });
    await fs.writeFile(this.seenFile, JSON.stringify(Object.fromEntries(keep))).catch(() => undefined);
  }

  /** The person changed a page. The file is written a little later, and not more than once a minute, to give a sync program little to do. */
  note(page: string): void {
    if (!this.me) return;
    this.own.set(page, Date.now());
    this.plan();
  }
  private plan(): void {
    if (this.timer) return;
    const wait = Math.max(this.o.firstMs ?? 4000, this.wrote + (this.o.everyMs ?? 60_000) - Date.now());
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.run(() => this.write(true)).then(() => this.o.changed());
    }, wait);
    (this.timer as { unref?: () => void }).unref?.();
  }

  private async write(due = false): Promise<void> {
    if (!due) {
      if (!this.timer) return;
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.me || !this.device) return;
    const pages = [...this.own].filter(([p, t]) => t > Date.now() - MAX_AGE && (t > Date.now() - DAY || this.o.exists(p))).sort((a, b) => b[1] - a[1]).slice(0, MAX_PAGES);
    this.own = new Map(pages);
    this.wrote = Date.now();
    const text = YAML.stringify({ by: this.me, pages: Object.fromEntries(pages.map(([p, t]) => [p, new Date(t).toISOString()])) });
    try {
      await fs.mkdir(this.dir, { recursive: true });
      const tmp = path.join(this.dir, `${this.ownFile}.cave-tmp-${randomHex(3)}`);
      await fs.writeFile(tmp, text);
      await fs.rename(tmp, path.join(this.dir, this.ownFile));
    } catch {
      /* a folder that cannot be written: the others just do not see it */
    }
  }

  /** Pages the person moved keep their place in the list. */
  moved(moves: Array<{ from: string; to: string }>): void {
    if (!this.me) return;
    let any = false;
    for (const { from, to } of moves) {
      const t = this.own.get(from);
      const s = this.seen?.get(from);
      if (s !== undefined) this.seen!.set(to, s);
      if (t === undefined) continue;
      this.own.delete(from);
      this.own.set(to, t);
      any = true;
    }
    if (any) this.plan();
  }

  /** The name of this computer in the names of such files ('' until they were read once). */
  get computer(): string {
    return this.device;
  }

  /** Newest first; one line for each page and person. */
  list(): PageChange[] {
    const all = new Map<string, PageChange>();
    const add = (page: string, by: string, at: number): void => {
      const k = `${by.toLowerCase()}\n${page}`;
      if ((all.get(k)?.at ?? 0) >= at || !this.o.exists(page)) return;
      const mine = this.me !== '' && same(by, this.me);
      all.set(k, { page, by, at, mine, unread: !mine && this.seen !== null && at > (this.seen.get(page) ?? 0) });
    };
    for (const [p, t] of this.own) add(p, this.me, t);
    for (const l of this.others) for (const [p, t] of l.pages) add(p, l.by, t);
    return [...all.values()].sort((a, b) => b.at - a.at || (a.page < b.page ? -1 : 1));
  }

  /** The person has these pages on screen (null: all of them are no news any more). */
  markSeen(pages: string[] | null): Promise<void> {
    return this.run(async () => {
      if (!this.seen) return false;
      let any = false;
      for (const c of this.list()) {
        if (!c.unread || (pages && !pages.includes(c.page))) continue;
        if (pages) {
          // the list can arrive before the page does: then the person is looking at the old text, and it stays news
          const st = await fs.stat(path.join(this.o.root, ...c.page.split('/'))).catch(() => null);
          if (st && st.mtimeMs + NOT_HERE_YET < c.at) continue;
        }
        if ((this.seen.get(c.page) ?? 0) < c.at) this.seen.set(c.page, c.at);
        any = true;
      }
      if (any) await this.saveSeen();
      return any;
    }).then((any) => { if (any) this.o.changed(); });
  }

  /** Before the workspace closes: what was not written yet is. */
  stop(): Promise<void> {
    return this.run(() => this.write());
  }
}
