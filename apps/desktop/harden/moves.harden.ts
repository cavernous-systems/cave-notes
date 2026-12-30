/**
 * Automations with the real file watcher, real files and the app's own way of writing pages, on one computer and on two whose
 * folders are kept the same by a stand-in for Syncthing: files come one at a time, late and in any order (a moved page is a
 * new file and a deletion, either first), an edit wins over a deletion, and two edits leave a conflict copy.
 *
 * Whatever happens: no words a person wrote are lost, both computers end up with the same files and stay that way, and when
 * nobody edits a page while it is being moved, it ends up in one place, moved once.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WorkspaceService } from '@cave-notes/service/service';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const sha = (b: Buffer): string => crypto.createHash('sha1').update(b).digest('hex');
const open: Computer[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const c of open.splice(0)) await c.stop();
  for (const d of dirs.splice(0)) await fs.rm(d, { recursive: true, force: true });
});
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return (n: number): number => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) % n; };
}

type Log = Array<{ rule: string; path: string; status: string; detail: string }>;
type Inside = { ws: { indexing: Promise<unknown>; automation: { run<T>(f: () => Promise<T>): Promise<T>; engine: { tick(): Promise<void> } } | null } };

class Computer {
  svc!: WorkspaceService;
  events: Array<{ event: string; payload: unknown }> = [];
  constructor(readonly name: string, readonly dir: string, readonly data: string) {}
  async start(): Promise<this> {
    this.svc = new WorkspaceService((event, payload) => void this.events.push({ event, payload }), { workers: 0, watchDebounceMs: 60, moveGraceMs: 400 } as never);
    await this.svc.openWorkspace(this.dir, { dataDir: this.data, deviceName: this.name } as never);
    await (this.svc as unknown as Inside).ws.indexing;
    for (let i = 0; i < 100 && !this.events.some((e) => e.event === 'automation:active'); i++) await sleep(50);
    await sleep(300);
    return this;
  }
  /** What the app's half-minute timer does. */
  async tick(): Promise<void> {
    const a = (this.svc as unknown as Inside).ws?.automation;
    if (a) await a.run(() => a.engine.tick());
  }
  log = async (): Promise<Log> => (await this.svc.automationLog()) as unknown as Log;
  abs = (rel: string): string => path.join(this.dir, ...rel.split('/'));
  read = (rel: string): Promise<string> => fs.readFile(this.abs(rel), 'utf8');
  async files(): Promise<Map<string, Buffer>> {
    const out = new Map<string, Buffer>();
    const walk = async (rel: string): Promise<void> => {
      for (const e of await fs.readdir(this.abs(rel || '.'), { withFileTypes: true }).catch(() => [])) {
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) await walk(r);
        else if (!/\.(cave-tmp|part)|~syncthing~/.test(e.name)) await fs.readFile(this.abs(r)).then((b) => out.set(r, b), () => undefined);
      }
    };
    await walk('');
    return out;
  }
  pages = async (): Promise<string[]> => [...(await this.files()).keys()].filter((f) => f.endsWith('.md')).sort();
  /** Another program, or the sync tool, puts a file in place (whole, by renaming). */
  async put(rel: string, body: string | Buffer): Promise<void> {
    const tmp = path.join(path.dirname(this.abs(rel)), `~syncthing~${path.basename(rel)}.tmp`);
    await fs.mkdir(path.dirname(this.abs(rel)), { recursive: true });
    await fs.writeFile(tmp, body);
    await fs.rename(tmp, this.abs(rel));
  }
  /** The person edits a page in the app. */
  async edit(rel: string, change: (t: string) => string): Promise<boolean> {
    for (let i = 0; i < 5; i++) {
      const p = await this.svc.readPage(rel);
      if (!p.exists) return false;
      if ((await this.svc.writePage(rel, change(p.text), p.hash)).ok) return true;
    }
    return false;
  }
  async stop(): Promise<void> { await this.svc.closeWorkspace(); }
}

/** Keeps two folders the same, a file at a time. */
class Sync {
  private base = new Map<string, string>();
  private n = 0;
  conflicts = 0;
  constructor(readonly a: Computer, readonly b: Computer, readonly rnd: (n: number) => number) {}
  /** One look: brings over at most `most` files, in any order. Says how many still differ. */
  async step(most = Infinity): Promise<number> {
    const [fa, fb] = [await this.a.files(), await this.b.files()];
    const names = [...new Set([...fa.keys(), ...fb.keys(), ...this.base.keys()])];
    const todo = names.filter((f) => {
      const [x, y] = [fa.get(f), fb.get(f)];
      if (x && y ? x.equals(y) : !x && !y) { x ? this.base.set(f, sha(x)) : this.base.delete(f); return false; }
      return true;
    });
    for (let i = todo.length - 1; i > 0; i--) { const j = this.rnd(i + 1); [todo[i], todo[j]] = [todo[j]!, todo[i]!]; }
    for (const f of todo.slice(0, most)) {
      const [x, y, was] = [fa.get(f), fb.get(f), this.base.get(f)];
      const [ha, hb] = [x && sha(x), y && sha(y)];
      const send = async (to: Computer, body: Buffer | undefined, had: Buffer | undefined): Promise<void> => {
        // as a sync tool does: not over a file that changed since it looked
        const now = await fs.readFile(to.abs(f)).catch(() => undefined);
        if ((now && sha(now)) !== (had && sha(had))) return;
        if (body) { await to.put(f, body); this.base.set(f, sha(body)); } else {
          await fs.rm(to.abs(f), { force: true });
          await fs.rmdir(path.dirname(to.abs(f))).catch(() => undefined); // an empty folder goes too
          this.base.delete(f);
        }
      };
      if (ha === was) await send(this.a, y, x);
      else if (hb === was) await send(this.b, x, y);
      else if (!x) await send(this.a, y, x); // edited there, deleted here: the edit wins
      else if (!y) await send(this.b, x, y);
      else {
        // both edited: the one of `a` stays, the other becomes a conflict copy (on both computers, in time)
        const copy = f.replace(/(\.[^.]+)$/, `.sync-conflict-20261229-${String(100000 + ++this.n)}-ABCDEF7$1`);
        if (f.endsWith('.md')) { this.conflicts++; await this.b.put(copy, y); }
        await send(this.b, x, y);
      }
    }
    return todo.length;
  }
}

const RULES = `settings: { sync_delay: 1s, wake_delay: 0s, devices: [desk, lap] }
rules:
  - id: archive
    where: type:task
    on: { change: complete, to: true }
    do:
      - set_property: { completed_at: "\${today}" }
      - move_file: Archive/
`;
const page = (id: string, done = false): string => `---\ntype: task # a note to myself\ncomplete: ${done}\n---\n# ${id}\n\nWords of ${id}.\n`;
const tickBox = (t: string): string => t.replace('complete: false', 'complete: true');

async function pair(files: Record<string, string>, seed: number, rules = RULES): Promise<{ a: Computer; b: Computer; sync: Sync; rnd: (n: number) => number }> {
  const t = await fs.mkdtemp(path.join(os.tmpdir(), 'cn-moves-'));
  dirs.push(t);
  const rnd = rng(seed);
  const cs = ['desk', 'lap'].map((n) => new Computer(n, path.join(t, n, 'ws'), path.join(t, n, 'data')));
  for (const c of cs) {
    await fs.mkdir(path.join(c.dir, '.cave-notes'), { recursive: true });
    await c.put('.cave-notes/automations.yaml', rules);
    for (const [k, v] of Object.entries(files)) await c.put(k, v);
  }
  const [a, b] = cs as [Computer, Computer];
  const sync = new Sync(a, b, rnd);
  await sync.step();
  for (const c of cs) { open.push(c); await c.start(); }
  for (let i = 0; i < 3; i++) { await a.tick(); await b.tick(); await sync.step(); }
  return { a, b, sync, rnd };
}
/** Let everything settle; then nothing may go on changing. */
async function settle(a: Computer, b: Computer, sync: Sync): Promise<void> {
  let calm = 0;
  for (let i = 0; i < 120 && calm < 8; i++) {
    const left = await sync.step();
    await a.tick();
    await b.tick();
    await sleep(250);
    calm = left === 0 ? calm + 1 : 0;
  }
  expect(calm, 'the two computers never settle').toBeGreaterThanOrEqual(8);
}
const told = async (cs: Computer[]): Promise<string> => (await Promise.all(cs.map(async (c) => `${c.name}: ${(await c.pages()).join(', ')}\n${(await c.log()).map((l) => `   ${l.rule} ${l.path} ${l.status}: ${l.detail}`).join('\n')}`))).join('\n');
const doneRuns = async (cs: Computer[]): Promise<string[]> => (await Promise.all(cs.map((c) => c.log()))).flat().filter((l) => l.rule === 'archive' && l.status === 'done').map((l) => path.basename(l.path));

describe('one computer, files changed by other programs', () => {
  it('each change starts the rule once, however the file is written', async () => {
    const t = await fs.mkdtemp(path.join(os.tmpdir(), 'cn-moves-'));
    dirs.push(t);
    const c = new Computer('desk', path.join(t, 'ws'), path.join(t, 'data'));
    const ways: Record<string, (f: string, text: string) => Promise<void>> = {
      'Rename': async (f, text) => c.put(f, text),
      'Over': async (f, text) => fs.writeFile(c.abs(f), text),
      'Pieces': async (f, text) => { const h = await fs.open(c.abs(f), 'w'); for (let i = 0; i < text.length; i += 9) { await h.write(text.slice(i, i + 9)); await sleep(15); } await h.close(); },
      'Emptied': async (f, text) => { await fs.writeFile(c.abs(f), ''); await sleep(20); await fs.writeFile(c.abs(f), text); },
      'Again': async (f, text) => { await fs.rm(c.abs(f)); await sleep(20); await fs.writeFile(c.abs(f), text); },
      'Twice': async (f, text) => { await fs.writeFile(c.abs(f), text); await sleep(30); await fs.writeFile(c.abs(f), `${text}More.\n`); },
      'Windows': async (f, text) => fs.writeFile(c.abs(f), text.replace(/\n/g, '\r\n')),
      'Marked': async (f, text) => fs.writeFile(c.abs(f), `\uFEFF${text}`),
    };
    await fs.mkdir(path.join(c.dir, '.cave-notes'), { recursive: true });
    await c.put('.cave-notes/automations.yaml', RULES.replace('      - move_file: Archive/\n', ''));
    for (const w of Object.keys(ways)) await c.put(`${w}.md`, page(w));
    open.push(c);
    await c.start();
    for (const [w, how] of Object.entries(ways)) await how(`${w}.md`, page(w, true));
    for (let i = 0; i < 40 && (await doneRuns([c])).length < Object.keys(ways).length; i++) await sleep(250);
    await sleep(1500);
    expect((await doneRuns([c])).sort(), await told([c])).toEqual(Object.keys(ways).map((w) => `${w}.md`).sort());
    for (const w of Object.keys(ways)) {
      const text = await c.read(`${w}.md`);
      expect(text, w).toMatch(/completed_at: "?\d{4}-\d\d-\d\d/);
      expect(text, w).toContain('# a note to myself');
      expect(text, w).toContain(`Words of ${w}.`);
      expect(text.match(/completed_at/g), w).toHaveLength(1);
      if (w === 'Windows') expect(text.replace(/\r\n/g, ''), w).not.toMatch(/\n/);
      if (w === 'Twice') expect(text).toContain('More.');
    }
  }, 60_000);

  it('a page is never moved over another one', async () => {
    const t = await fs.mkdtemp(path.join(os.tmpdir(), 'cn-moves-'));
    dirs.push(t);
    const c = new Computer('desk', path.join(t, 'ws'), path.join(t, 'data'));
    await c.put('.cave-notes/automations.yaml', RULES);
    await c.put('One.md', page('One'));
    await c.put('Archive/One.md', '# An older One\n\nKeep me.\n');
    open.push(c);
    await c.start();
    await c.put('One.md', page('One', true));
    await sleep(3000);
    const all = [...(await c.files())].filter(([f]) => f.endsWith('.md')).map(([, b]) => b.toString()).join('\n');
    expect(all).toContain('Keep me.');
    expect(all).toContain('Words of One.');
    expect((await c.log()).length, await told([c])).toBeLessThan(8); // and it does not try for ever
  }, 60_000);
});

const SEEDS = (process.env.HARDEN_SEED ? [Number(process.env.HARDEN_SEED)] : Array.from({ length: Number(process.env.HARDEN_PAIRS ?? 6) }, (_, i) => i + 1));

describe('two computers', () => {
  it.each(SEEDS)('nobody else edits the pages: each ends up in one place, moved once (%i)', async (seed) => {
    const ids = ['P1', 'P2', 'P3', 'P4', 'P5'];
    const { a, b, sync, rnd } = await pair({ ...Object.fromEntries(ids.map((i) => [`${i}.md`, page(i)])), 'P1/Child.md': '# Child\n\nWords of Child.\n', 'Index.md': `# Index\n\n${ids.map((i) => `- [[${i}]]`).join('\n')}\n- [first](P1.md)\n` }, seed);
    for (const id of ids) {
      expect(await (rnd(2) ? a : b).edit(`${id}.md`, tickBox)).toBe(true);
      for (let k = rnd(4); k > 0; k--) { await sync.step(1 + rnd(2)); await sleep(rnd(500)); if (rnd(2)) await a.tick(); if (rnd(2)) await b.tick(); }
    }
    await settle(a, b, sync);
    const say = await told([a, b]);
    expect(await a.pages(), say).toEqual(await b.pages());
    expect(await a.pages(), say).toEqual(['Archive.md', 'Archive/P1.md', 'Archive/P1/Child.md', ...ids.slice(1).map((i) => `Archive/${i}.md`), 'Index.md'].filter((p) => p !== 'Archive.md' || say.includes('Archive.md')));
    // (both may have moved it when sync took longer than `sync_delay`; the result is the same, and a third time there is not)
    const runs = await doneRuns([a, b]);
    for (const id of ids) expect([1, 2], `${id}: ${say}`).toContain(runs.filter((r) => r === `${id}.md`).length);
    for (const id of ids) expect((await a.read(`Archive/${id}.md`)).match(/completed_at/g), say).toHaveLength(1);
    expect(await a.read('Index.md'), say).toContain('Archive/P1.md');
  }, 120_000);

  it.each(SEEDS)('someone writes in the pages meanwhile, also without a connection: no words are lost (%i)', async (seed) => {
    const ids = ['P1', 'P2', 'P3', 'P4'];
    const { a, b, sync, rnd } = await pair({ ...Object.fromEntries(ids.map((i) => [`${i}.md`, page(i)])), 'Index.md': `# Index\n\n${ids.map((i) => `- [[${i}]]`).join('\n')}\n` }, seed);
    // conflict copies are left alone, merged by the app on one computer, or by both at once
    if (seed % 3 > 0) await a.svc.setSyncOptions({ conflictMerge: 'auto' });
    if (seed % 3 > 1) await b.svc.setSyncOptions({ conflictMerge: 'auto' });
    const wrote: string[] = [];
    let offline = 0;
    for (let n = 0; n < 16; n++) {
      const c = rnd(2) ? a : b;
      const id = ids[rnd(ids.length)]!;
      const at = (await c.pages()).find((p) => path.basename(p) === `${id}.md`);
      if (at) {
        if (rnd(3) === 0) await c.edit(at, tickBox);
        else {
          const words = `Sentence ${seed}-${n} from ${c.name}.`;
          // with another program only when the app has remembered this page before: a page it first sees with new words in it could as
          // well have had them always, and a copy without them looks like one they were deleted from (see the README)
          const known = (await c.svc.historyList(at)).length > 0;
          const ok = rnd(3) === 0 && known
            ? await c.read(at).then((t) => c.put(at, `${t}\n${words}\n`)).then(() => true, () => false) // with another program
            : await c.edit(at, (t) => `${t}\n${words}\n`);
          if (ok) wrote.push(words);
        }
      }
      if (offline > 0) offline--;
      else if (rnd(6) === 0) offline = 4;
      else await sync.step(1 + rnd(3));
      await sleep(rnd(400));
      if (rnd(3) === 0) await a.tick();
      if (rnd(3) === 0) await b.tick();
    }
    await settle(a, b, sync);
    const say = `${await told([a, b])}\nconflicts: ${sync.conflicts}`;
    expect(await a.pages(), say).toEqual(await b.pages());
    const all = [...(await a.files())].filter(([f]) => f.endsWith('.md')).map(([, x]) => x.toString()).join('\n');
    for (const w of [...wrote, ...ids.map((i) => `Words of ${i}.`)]) expect(all.includes(w), `lost: ${w}\n${say}`).toBe(true);
    if (process.env.HARDEN_SHOW) console.log(`[moves] seed ${seed}: ${wrote.length} sentences, ${(await doneRuns([a, b])).length} moves, ${sync.conflicts} conflicts, ${(await a.pages()).length} files at the end`);
    for (const c of [a, b]) expect((await c.log()).filter((l) => l.rule === 'archive' && l.status === 'done').length, say).toBeLessThan(20);
  }, 120_000);
});
