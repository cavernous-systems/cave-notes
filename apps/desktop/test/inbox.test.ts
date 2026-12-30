import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { threadsIn } from '@cave-notes/core-md/comments';
import { waitingFor } from '@cave-notes/service/inbox';
import { Presence } from '@cave-notes/service/presence';
import { WorkspaceService } from '@cave-notes/service/service';

const open: WorkspaceService[] = [];
const tmp = (n: string): Promise<string> => fs.mkdtemp(path.join(os.tmpdir(), n));
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
afterEach(async () => { for (const s of open.splice(0)) await s.closeWorkspace(); });

describe('what waits for somebody', () => {
  const c = (by: string, min: string, text: string): string => `{>>@${by}, 2026-12-30 10:${min}: ${text}<<}`;
  const wait = (me: string, text: string): string[] => waitingFor(me, ['Ann', 'Ann Lee', 'Lynn'], 'P.md', threadsIn(text)).map((i) => `${i.by}: ${i.text}${i.called ? ' (called)' : ''}`);
  it('a call by name, until it is answered or resolved', () => {
    const asked = `x ${c('Ann', '01', 'is it, @lynn?')}`;
    expect(wait('Lynn', asked)).toEqual(['Ann: is it, @lynn? (called)']);
    expect(wait('Ann', asked)).toEqual([]);
    expect(wait('Lynn', asked + c('Lynn', '02', 'yes'))).toEqual([]);
    expect(wait('Lynn', asked + c('Ann', '02', '✓'))).toEqual([]);
    expect(wait('', asked)).toEqual([]);
  });
  it('an answer to what one said; not a talk of others', () => {
    const talk = `x ${c('Lynn', '01', 'why?')}${c('Ann', '02', 'so')}`;
    expect(wait('Lynn', talk)).toEqual(['Ann: so']);
    expect(wait('Ann Lee', talk)).toEqual([]);
    expect(wait('Ann', `x ${c('Lynn', '01', 'ask @Ann Lee')}`)).toEqual([]);
    expect(wait('Lynn', `x ${c('Lynn', '01', 'I, @Lynn, wonder')}`)).toEqual([]);
  });
  it('through the service: read marks stay, and edits are followed', async () => {
    const ws = await tmp('cn-inbox-');
    const data = await tmp('cn-data-');
    await fs.writeFile(path.join(ws, 'A.md'), `# A\n\n${c('Ann', '01', '@Lynn look')}\n`);
    await fs.writeFile(path.join(ws, 'B.md'), '# B\n\n`{>>@Lynn<<}`\n');
    const start = async (): Promise<WorkspaceService> => {
      const s = new WorkspaceService(() => undefined, { workers: 0, watchDebounceMs: 30, changesMs: 30 } as never);
      open.push(s);
      await s.openWorkspace(ws, { dataDir: data, me: 'Lynn' } as never);
      await sleep(500);
      return s;
    };
    const s = await start();
    const list = await s.inbox();
    expect(list.map((i) => [i.page, i.by, i.line, i.unread])).toEqual([['A.md', 'Ann', 3, true]]);
    await s.markInboxSeen([list[0]!.key]);
    expect((await s.inbox())[0]!.unread).toBe(false);
    const b = await s.readPage('B.md');
    await s.writePage('B.md', `# B\n\n${c('Ann', '09', 'here too, @Lynn')}\n`, b.hash ?? null);
    expect((await s.inbox()).map((i) => [i.page, i.unread])).toEqual([['B.md', true], ['A.md', false]]);
    await s.closeWorkspace();
    const again = await start();
    expect((await again.inbox()).map((i) => [i.page, i.unread])).toEqual([['B.md', true], ['A.md', false]]);
    await again.setMe('Ann');
    expect(await again.inbox()).toEqual([]);
  }, 20_000);
});

describe('who has which page open', () => {
  it('is seen on the other computer, and goes when they leave', async () => {
    const root = await tmp('cn-open-');
    const [a, l, l2] = [new Presence({ root, soonestMs: 30 }), new Presence({ root, soonestMs: 30 }), new Presence({ root, soonestMs: 30 })];
    await a.setWriter('Ann', 'aaaaaaaaaa');
    await l.setWriter('Lynn', 'bbbbbbbbbb');
    await l2.setWriter('Lynn', 'cccccccccc');
    await a.set('A.md');
    await l2.set('B.md');
    await l.refresh();
    expect(l.list()).toEqual([{ by: 'Ann', page: 'A.md', mine: false }, { by: 'Lynn', page: 'B.md', mine: true }]);
    await a.set('C.md'); // (soon after: written a moment later)
    await sleep(120);
    await l.refresh();
    expect(l.list()[0]!.page).toBe('C.md');
    await a.stop();
    await l2.set(null);
    await l.refresh();
    expect(l.list()).toEqual([]);
    expect(await fs.readdir(path.join(root, '.cave-notes', 'open'))).toEqual([]);
  });
  it('is not believed when it is old, but a clock that is wrong does not matter', async () => {
    const root = await tmp('cn-open-');
    const dir = path.join(root, '.cave-notes', 'open');
    await fs.mkdir(dir, { recursive: true });
    const say = (min: number): Promise<void> => fs.writeFile(path.join(dir, 'ann-1.yaml'), `by: Ann\npage: A.md\nat: ${new Date(Date.now() + min * 60_000).toISOString()}\n`);
    const l = new Presence({ root });
    await say(-60);
    await l.refresh();
    expect(l.list()).toEqual([]);
    await say(-58); // it changed while we looked: Ann is there, an hour behind
    await l.refresh();
    expect(l.list()).toHaveLength(1);
  });
  it('nobody on the list writes nothing', async () => {
    const root = await tmp('cn-open-');
    const p = new Presence({ root });
    await p.set('A.md');
    expect(await fs.readdir(root)).toEqual([]);
  });
});
