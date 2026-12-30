/**
 * Who has which page open now: one small file for each person and computer, `.cave-notes/open/<name>-<computer>.yaml`, there while
 * somebody is at work and taken away afterwards. It travels with the sync program, so it is some seconds to a minute behind: a
 * hint to talk to each other, not a lock.
 */
import YAML from 'yaml';
import { fs, path } from '@cave-notes/platform';
import type { OpenPage } from './api';
import { cleanName, personSlug } from './people';

export const OPEN_DIR = '.cave-notes/open';
/** Said again this often while the page stays open, and not believed any more after three times that. */
const AGAIN = 120_000;
const FRESH = 3 * AGAIN;
/** Going from page to page is written at most this often. */
const SOONEST = 10_000;

export class Presence {
  private me = '';
  private device = '';
  private page: string | null = null;
  /** what the file says, and when it was written */
  private said: { page: string; at: number } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private others = new Map<string, { by: string; page: string; at: string; heard: number }>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly o: { root: string; soonestMs?: number }) {}

  private run<T>(fn: () => Promise<T>): Promise<T> {
    const r = this.queue.then(fn, fn);
    this.queue = r.catch(() => undefined);
    return r;
  }
  private get dir(): string {
    return path.join(this.o.root, ...OPEN_DIR.split('/'));
  }
  private get own(): string {
    return `${personSlug(this.me)}-${this.device}.yaml`;
  }

  setWriter(name: string, device: string): Promise<void> {
    return this.run(async () => {
      if (name === this.me && device === this.device) return;
      await this.takeAway();
      this.me = name;
      this.device = device;
      this.page = null; // (the window says it again)
    });
  }

  private async takeAway(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    // a file a crash left behind goes too
    if (this.me && this.device) await fs.rm(path.join(this.dir, this.own), { force: true }).catch(() => undefined);
    this.said = null;
  }

  /** The page the person has in front; null when they left or have not touched anything for a while. */
  set(page: string | null): Promise<void> {
    return this.run(async () => {
      if (!this.me) return;
      this.page = page;
      if (page === null) {
        if (this.said) await this.takeAway();
        return;
      }
      await this.say();
    });
  }

  private async say(): Promise<void> {
    if (!this.me || this.page === null) return;
    const since = this.said ? Date.now() - this.said.at : Infinity;
    if (this.said?.page === this.page && since < AGAIN) return;
    const soonest = this.o.soonestMs ?? SOONEST;
    if (since < soonest) {
      this.timer ??= setTimeout(() => {
        this.timer = null;
        void this.run(() => this.say());
      }, soonest - since);
      (this.timer as { unref?: () => void }).unref?.();
      return;
    }
    const now = Date.now();
    this.said = { page: this.page, at: now };
    try {
      await fs.mkdir(this.dir, { recursive: true });
      await fs.writeFile(path.join(this.dir, this.own), YAML.stringify({ by: this.me, page: this.page, at: new Date(now).toISOString() }));
    } catch {
      /* a folder that cannot be written */
    }
  }

  /** Read what the others say. */
  refresh(): Promise<void> {
    return this.run(async () => {
      const names = ((await fs.readdir(this.dir).catch(() => [])) as string[]).filter((n) => /\.yaml$/i.test(n) && !/conflict/i.test(n)).slice(0, 200);
      const next: typeof this.others = new Map();
      for (const n of names) {
        if (this.me && n === this.own) continue;
        const raw = await fs.readFile(path.join(this.dir, n), 'utf8').then((t) => YAML.parse(String(t)) as { by?: unknown; page?: unknown; at?: unknown } | null).catch(() => null); // (null: half a file)
        const by = cleanName(raw?.by);
        const at = Date.parse(String(raw?.at));
        if (!by || typeof raw?.page !== 'string' || !Number.isFinite(at)) {
          const old = this.others.get(n);
          if (old) next.set(n, old);
          continue;
        }
        const old = this.others.get(n);
        // The other computer's clock may be off: once the file has changed while we looked, it is as old as that, whatever it says.
        const heard = old ? (old.at === String(raw.at) ? old.heard : Date.now()) : Math.min(at, Date.now());
        next.set(n, { by, page: raw.page, at: String(raw.at), heard });
      }
      this.others = next;
    });
  }

  list(): OpenPage[] {
    const out = new Map<string, OpenPage>();
    for (const x of this.others.values()) {
      if (Date.now() - x.heard > FRESH) continue;
      const mine = this.me !== '' && x.by.toLowerCase() === this.me.toLowerCase();
      out.set(`${x.by.toLowerCase()}\n${x.page}`, { by: x.by, page: x.page, mine });
    }
    return [...out.values()].sort((a, b) => a.by.localeCompare(b.by));
  }

  stop(): Promise<void> {
    return this.run(() => this.takeAway());
  }
}
