import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ChangeLog } from '@cave-notes/service/changes';
import { WorkspaceService } from '@cave-notes/service/service';

const open: WorkspaceService[] = [];
const tmp = (n: string): Promise<string> => fs.mkdtemp(path.join(os.tmpdir(), n));
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** A computer with this folder open (both use one folder: a sync program that is very fast). */
async function computer(ws: string, me: string, data?: string): Promise<WorkspaceService> {
  const s = new WorkspaceService(() => undefined, { workers: 0, watchDebounceMs: 30, changesMs: 30 } as never);
  open.push(s);
  await s.openWorkspace(ws, { dataDir: data ?? (await tmp('cn-data-')), me } as never);
  await sleep(350);
  return s;
}
const until = async <T>(fn: () => Promise<T>, ok: (v: T) => boolean): Promise<T> => {
  let v = await fn();
  for (let i = 0; i < 250 && !ok(v); i++) { await sleep(30); v = await fn(); }
  return v;
};
const lines = async (s: WorkspaceService): Promise<string[]> => (await s.pageChanges()).map((c) => `${c.page} ${c.by}${c.mine ? ' mine' : ''}${c.unread ? ' new' : ''}`);
const save = async (s: WorkspaceService, page: string, text: string): Promise<void> => {
  const r = await s.writePage(page, text, (await s.readPage(page)).hash ?? null);
  expect(r.ok).toBe(true);
};
const team = async (): Promise<string> => {
  const ws = await tmp('cn-chg-');
  await fs.writeFile(path.join(ws, 'A.md'), '# A\n');
  await fs.writeFile(path.join(ws, 'B.md'), '# B\n');
  return ws;
};
const files = (ws: string): Promise<string[]> => fs.readdir(path.join(ws, '.cave-notes', 'changes')).then((l) => l.filter((f) => !f.includes('.cave-tmp-')), () => []);
afterEach(async () => { for (const s of open.splice(0)) await s.closeWorkspace(); });

describe('what the others changed', () => {
  it('is new until it was on screen, for each person', async () => {
    const ws = await team();
    const [a, l] = [await computer(ws, 'Ann'), await computer(ws, 'Lynn')];
    await a.addPerson({ name: 'Ann', color: '#3584e4' });
    await l.addPerson({ name: 'Lynn', color: '#ff7800' });
    await sleep(200);
    await save(a, 'A.md', '# A\n\nmore\n');
    expect(await until(() => lines(l), (v) => v.length === 1)).toEqual(['A.md Ann new']);
    expect(await lines(a)).toEqual(['A.md Ann mine']);
    await l.markChangesSeen(['A.md']);
    expect(await lines(l)).toEqual(['A.md Ann']);
    await sleep(20);
    await save(a, 'A.md', '# A\n\nmore and more\n');
    expect(await until(() => lines(l), (v) => v[0]?.endsWith('new') ?? false)).toEqual(['A.md Ann new']);
    await l.markChangesSeen(null);
    expect(await lines(l)).toEqual(['A.md Ann']);
    // somebody else at the same computer has not seen it
    await l.addPerson({ name: 'Zed', color: '#33d17a' });
    await l.setMe('Zed');
    expect(await lines(l)).toEqual(['A.md Ann']); // (what was there before the first time is no news)
    await sleep(20);
    await save(a, 'B.md', '# B\n\nx\n');
    await until(() => lines(l), (v) => v.length === 2);
    await l.markChangesSeen(['B.md']);
    await l.setMe('Lynn');
    expect(await lines(l)).toEqual(['B.md Ann new', 'A.md Ann']);
  }, 20_000);

  it('nothing is written for somebody who is not on the list, or by automations and saves that change nothing', async () => {
    const ws = await team();
    const s = await computer(ws, 'Ann');
    await save(s, 'A.md', '# A\n\nx\n');
    await sleep(200);
    expect(await files(ws)).toEqual([]);
    await s.addPerson({ name: 'Ann', color: '#3584e4' });
    await save(s, 'A.md', '# A\n\nx\n');
    await s.writePage('B.md', '# B\n\nrule\n', null, { quiet: true });
    await sleep(200);
    expect(await files(ws)).toEqual([]);
    await save(s, 'A.md', '# A\n\ny\n');
    expect((await until(() => files(ws), (v) => v.length > 0)).join()).toMatch(/^ann-\w{4}-[a-f0-9]{10}\.yaml$/);
  }, 20_000);

  it('is there after closing at once, follows a renamed page, and forgets a deleted one', async () => {
    const ws = await team();
    const data = await tmp('cn-data-');
    const s = await computer(ws, 'Ann', data);
    await s.addPerson({ name: 'Ann', color: '#3584e4' });
    await save(s, 'A.md', '# A\n\nx\n');
    await s.closeWorkspace();
    expect((await files(ws)).length).toBe(1);
    const again = await computer(ws, 'Ann', data);
    expect(await lines(again)).toEqual(['A.md Ann mine']);
    await again.applyPlan(await again.planMove('A.md', null, 'New name'));
    expect(await lines(again)).toEqual(['New name.md Ann mine']);
    await sleep(500); // (the watcher has to know the new file before it can miss it)
    await fs.rm(path.join(ws, 'New name.md'));
    expect(await until(() => lines(again), (v) => v.length === 0)).toEqual([]);
  }, 20_000);

  it('stays new while the page itself has not arrived, and does not trust what a file says', async () => {
    const root = await tmp('cn-log-');
    const dataDir = await tmp('cn-data-');
    const dir = path.join(root, '.cave-notes', 'changes');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(root, 'A.md'), 'old');
    const old = new Date(Date.now() - 3_600_000);
    await fs.utimes(path.join(root, 'A.md'), old, old);
    const log = new ChangeLog({ root, dataDir, exists: () => true, changed: () => undefined });
    await log.setWriter('Lynn');
    const now = new Date().toISOString();
    await fs.writeFile(path.join(dir, 'ann-1.yaml'), `by: Ann\npages:\n  A.md: ${now}\n  ../../etc/passwd: ${now}\n  /etc/x: ${now}\n  "C:\\\\x": ${now}\n  F.md: 2999-01-01T00:00:00Z\n  G.md: soon\n`);
    await fs.writeFile(path.join(dir, 'half.yaml'), 'by: Bo\npages: {');
    await log.refresh();
    expect(log.list().map((c) => c.page)).toEqual(['A.md']);
    await log.markSeen(['A.md']);
    expect(log.list()[0]!.unread).toBe(true);
    await fs.writeFile(path.join(root, 'A.md'), 'new');
    await log.markSeen(['A.md']);
    expect(log.list()[0]!.unread).toBe(false);
  });
});
