/**
 * The inbox: open conversations in comments that wait for the person writing. Nothing is stored for it in the workspace: it is
 * read out of the comments themselves, so it is right on every computer that has the files. Only which lines the person has
 * looked at is kept, on this computer.
 *
 * A conversation is in it when, after the last thing the person said there, somebody else called them (`@Name`) or answered.
 * Answering or resolving it takes it out.
 */
import { type CommentThread, mentionsIn, threadsIn } from '@cave-notes/core-md/comments';
import { fs, path, sha1 } from '@cave-notes/platform';
import type { InboxItem } from './api';

const MAX_ITEMS = 300;
const same = (a: string | null, b: string): boolean => a !== null && a.toLowerCase() === b.toLowerCase();

export function waitingFor(me: string, names: string[], page: string, threads: CommentThread[]): Array<Omit<InboxItem, 'unread'>> {
  if (!me) return [];
  const out: Array<Omit<InboxItem, 'unread'>> = [];
  const all = names.some((n) => same(n, me)) ? names : [...names, me];
  for (const t of threads) {
    if (t.resolved) continue;
    const last = t.comments.map((c) => same(c.author, me)).lastIndexOf(true);
    const after = t.comments.slice(last + 1).filter((c) => c.text.trim() !== '');
    const called = after.filter((c) => mentionsIn(c.text, all).some((n) => same(n, me)));
    const c = called[called.length - 1] ?? (last >= 0 ? after[after.length - 1] : undefined);
    if (!c) continue;
    const text = c.text.replace(/\s+/g, ' ').trim();
    out.push({ key: sha1(`${page}\n${c.author ?? ''}\n${c.date ?? ''}\n${text}`).slice(0, 16), page, by: c.author, date: c.date, text, about: t.text.replace(/\s+/g, ' ').trim(), line: t.line, called: called.length > 0 });
  }
  return out;
}

export interface InboxSource {
  root: string;
  dataDir: string;
  /** every page with the hash of its text */
  pages: () => Array<{ path: string; hash: string }>;
  /** the pages whose text has `{>>`, as the index knows them */
  withComments: () => string[];
}

export class Inbox {
  private known: Map<string, { hash: string; threads: CommentThread[] }> | null = null;
  private seen = new Map<string, Set<string>>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly o: InboxSource) {}

  private run<T>(fn: () => Promise<T>): Promise<T> {
    const r = this.queue.then(fn, fn);
    this.queue = r.catch(() => undefined);
    return r;
  }

  /** Read the pages that changed since the last time; the first time only those that the index says have a comment. */
  private async look(): Promise<void> {
    const first = this.known === null;
    const has = first ? new Set(this.o.withComments()) : null;
    const known = (this.known ??= new Map());
    const pages = this.o.pages();
    const there = new Set<string>();
    for (const { path: p, hash } of pages) {
      there.add(p);
      if (known.get(p)?.hash === hash) continue;
      let threads: CommentThread[] = [];
      if ((!has || has.has(p)) && !/\.canvas$/i.test(p)) {
        const text = await fs.readFile(path.join(this.o.root, ...p.split('/')), 'utf8').catch(() => null);
        if (typeof text !== 'string') continue;
        threads = threadsIn(text);
      }
      known.set(p, { hash, threads });
    }
    for (const p of known.keys()) if (!there.has(p)) known.delete(p);
  }

  private file(me: string): string {
    return path.join(this.o.dataDir, 'seen', `${sha1(me.toLowerCase()).slice(0, 16)}-inbox.json`);
  }
  private async seenOf(me: string): Promise<Set<string>> {
    let s = this.seen.get(me);
    if (!s) {
      const raw = await fs.readFile(this.file(me), 'utf8').then((t) => JSON.parse(String(t)) as unknown, () => []);
      s = new Set(Array.isArray(raw) ? raw.filter((k): k is string => typeof k === 'string') : []);
      this.seen.set(me, s);
    }
    return s;
  }

  private async items(me: string, names: string[]): Promise<InboxItem[]> {
    if (!me) return [];
    await this.look();
    const seen = await this.seenOf(me);
    const out: InboxItem[] = [];
    for (const [p, { threads }] of this.known!) if (threads.length > 0) for (const i of waitingFor(me, names, p, threads)) out.push({ ...i, unread: !seen.has(i.key) });
    return out.sort((a, b) => (a.date === b.date ? (a.page < b.page ? -1 : 1) : (b.date ?? '') < (a.date ?? '') ? -1 : 1)).slice(0, MAX_ITEMS);
  }

  /** Newest first. */
  list(me: string, names: string[]): Promise<InboxItem[]> {
    return this.run(() => this.items(me, names));
  }

  markSeen(me: string, names: string[], keys: string[] | null): Promise<void> {
    return this.run(async () => {
      if (!me) return;
      const now = await this.items(me, names);
      const seen = await this.seenOf(me);
      const listed = new Set(now.map((i) => i.key));
      for (const k of keys ?? listed) if (listed.has(k)) seen.add(k);
      // what is answered or resolved need not be remembered
      for (const k of seen) if (!listed.has(k)) seen.delete(k);
      await fs.mkdir(path.dirname(this.file(me)), { recursive: true });
      await fs.writeFile(this.file(me), JSON.stringify([...seen])).catch(() => undefined);
    });
  }
}
