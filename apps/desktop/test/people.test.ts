import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanName } from '@cave-notes/service/people';
import { normalizeSettings, portableSettings } from '@cave-notes/service/settings';
import { WorkspaceService } from '@cave-notes/service/service';

const open: WorkspaceService[] = [];
async function computer(ws: string, file?: string): Promise<{ s: WorkspaceService; merged: Array<{ clashes?: unknown[] }> }> {
  const merged: Array<{ clashes?: unknown[] }> = [];
  const s = new WorkspaceService((e, p) => { if (e === 'sync:merged') merged.push(p as never); }, { workers: 0, watchDebounceMs: 40 } as never);
  open.push(s);
  await s.openWorkspace(ws, { dataDir: await fs.mkdtemp(path.join(os.tmpdir(), 'cn-data-')), ...(file ? { file } : {}) } as never);
  await new Promise((r) => setTimeout(r, 300)); // the watcher starts
  return { s, merged };
}
const folder = async (files: Record<string, string>): Promise<string> => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cn-ppl-'));
  for (const [f, t] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(dir, f)), { recursive: true });
    await fs.writeFile(path.join(dir, f), t);
  }
  return dir;
};
const gone = async (f: string): Promise<void> => {
  for (let i = 0; i < 150; i++) {
    if (!(await fs.stat(f).catch(() => null))) return;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`${path.basename(f)} was not merged`);
};
afterEach(async () => {
  for (const s of open.splice(0)) await s.closeWorkspace();
});

describe('people of a workspace', () => {
  it('one file each, so that two who join at once both stay', async () => {
    const dir = await folder({ 'A.md': '# A\n' });
    const [a, b] = [await computer(dir), await computer(dir)];
    await Promise.all([a.s.addPerson({ name: 'Lynn Martin', color: '#3584e4' }), b.s.addPerson({ name: 'Ann', color: 'nonsense' })]);
    expect((await a.s.listPeople()).map((p) => p.name)).toEqual(['Ann', 'Lynn Martin']);
    expect((await fs.readdir(path.join(dir, '.cave-notes', 'people'))).length).toBe(2);
    await b.s.addPerson({ name: 'lynn martin', color: '#ff7800' }); // the same person, not a third one
    expect((await b.s.listPeople()).length).toBe(2);
    expect((await a.s.removePerson('Ann')).map((p) => p.name)).toEqual(['lynn martin']);
  });
  it('a file opened on its own has none, and writes nothing beside it', async () => {
    const dir = await folder({ 'A.md': '# A\n' });
    const { s } = await computer(dir, path.join(dir, 'A.md'));
    expect(await s.addPerson({ name: 'Ann', color: '#3584e4' })).toEqual([]);
    expect(await fs.readdir(dir)).toEqual(['A.md']);
  });
  it('a name cannot break a comment, a filter or a file', () => {
    expect(cleanName('  Ann, "the <<}: boss"\n ')).toBe('Ann the boss');
    expect(cleanName('../../x')).toBe('../../x'); // (a name, never a path: the file is named from its letters)
  });
  it('who writes here stays on this computer', () => {
    const v = normalizeSettings({ people: [{ name: 'Ann' }, { name: 'ann' }, { name: '' }], me: 'Ann' } as never);
    expect([v.people.length, v.me]).toEqual([1, 'Ann']);
    expect(normalizeSettings({ me: 'Gone' } as never).me).toBe('');
    expect(Object.keys(portableSettings(v)).filter((k) => ['people', 'me', 'askWho'].includes(k))).toEqual([]);
  });
  it('remembers folders of a Windows computer', () => {
    expect(normalizeSettings({ found: ['C:\\Users\\a', 'C:/Users/b', '\\\\srv\\share', '/home/c', 'x/y'] } as never).found).toEqual(['C:\\Users\\a', 'C:/Users/b', '\\\\srv\\share', '/home/c']);
  });
});

describe('copies a sync tool made because two people changed a file', () => {
  const card = (id: string, x: number, text: string): object => ({ id, type: 'text', x, y: 0, width: 200, height: 80, text });
  const canvas = (...n: object[]): string => JSON.stringify({ nodes: n, edges: [] }, null, '\t');
  it('a canvas and a CSV file are merged piece by piece', async () => {
    const base = { 'B.canvas': canvas(card('a', 0, 'one'), card('b', 300, 'two')), 'D.csv': 'name,state\nx,todo\ny,todo\n', 'A.md': '# A\n' };
    const dir = await folder(base);
    const { s } = await computer(dir);
    await s.readPage('B.canvas');
    await s.setSyncOptions({ conflictMerge: 'auto' });
    await s.queryData({ source: 'D.csv', page: null }, '');
    await fs.writeFile(path.join(dir, 'B.canvas'), canvas(card('a', 50, 'one'), card('b', 300, 'two')));
    await fs.writeFile(path.join(dir, 'D.csv'), 'name,state\nx,done\ny,todo\n');
    const [c1, c2] = ['B (conflicted copy 2026-12-29 101500).canvas', 'D.sync-conflict-20261229-101500-ABCDEFG.csv'].map((f) => path.join(dir, f));
    await fs.writeFile(c1!, canvas(card('a', 0, 'one'), card('b', 300, 'TWO'), card('c', 600, 'three')));
    await fs.writeFile(c2!, 'name,state\nx,todo\ny,done\nz,todo\n');
    await gone(c1!);
    await gone(c2!);
    const doc = JSON.parse(await fs.readFile(path.join(dir, 'B.canvas'), 'utf8')) as { nodes: Array<{ id: string; x: number; text: string }> };
    expect(doc.nodes.map((n) => `${n.id} ${n.x} ${n.text}`)).toEqual(['a 50 one', 'b 300 TWO', 'c 600 three']);
    expect(await fs.readFile(path.join(dir, 'D.csv'), 'utf8')).toBe('name,state\nx,done\ny,done\nz,todo\n');
  });
  it('the same file in two workspaces: each merges its own, and they agree', async () => {
    const base = '---\nstate: a\n---\n# T\n\nHello {==a==}{>>@A, 2026-12-29 10:00: why<<} there.\n';
    const mine = base.replace('why<<}', 'why<<}{>>@B, 2026-12-29 10:01: because<<}');
    const theirs = base.replace('why<<}', 'why<<}{>>@C, 2026-12-29 10:02: dunno<<}').replace('state: a', 'state: b');
    const texts: string[] = [];
    for (const [at, now, other] of [['Shared/T.md', mine, theirs], ['Work/Team/T.md', theirs, mine]] as const) {
      const dir = await folder({ [at]: base, 'Mine.md': '# Mine\n' });
      const { s } = await computer(dir);
      await s.setSyncOptions({ conflictMerge: 'auto' });
      await s.readPage(at);
      await fs.writeFile(path.join(dir, at), now);
      const copy = path.join(dir, at.replace('T.md', 'T.sync-conflict-20261229-101500-ABCDEFG.md'));
      await fs.writeFile(copy, other);
      await gone(copy);
      texts.push(await fs.readFile(path.join(dir, at), 'utf8'));
    }
    expect(texts[0]).toBe(texts[1]);
    expect(texts[0]).toContain('state: b');
    expect(texts[0]).toContain('because<<}{>>@C');
  });
});
