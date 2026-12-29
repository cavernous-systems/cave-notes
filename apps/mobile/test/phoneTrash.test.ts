import { afterEach, beforeEach, expect, it } from 'vitest';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createPluginFs } from '../src/pluginFs';
import { PhoneTrash } from '../src/phoneTrash';
import { AndroidSettings } from '../src/androidSettings';
import { createFakePlugin } from './fakePlugin';

let tmp = '';
let ws = '';
let trash: PhoneTrash;
const has = (p: string): Promise<boolean> => fsp.stat(p).then(() => true, () => false);
const fs = createPluginFs(createFakePlugin());

beforeEach(async () => {
  tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'cave-trash-'));
  ws = `${tmp}/Notes`;
  await fsp.mkdir(`${ws}/Garden`, { recursive: true });
  await fsp.writeFile(`${ws}/Garden.md`, 'garden');
  await fsp.writeFile(`${ws}/Garden/Seeds.md`, 'seeds');
  trash = new PhoneTrash(fs, `${tmp}/app/trash`);
});
afterEach(() => fsp.rm(tmp, { recursive: true, force: true }));

it('puts a page back with its sub-pages, and forgets the deletion', async () => {
  const paths = [`${ws}/Garden.md`, `${ws}/Garden`];
  await trash.put(paths);
  expect(await has(`${ws}/Garden.md`)).toBe(false);
  expect((await trash.restorePaths(paths)).sort()).toEqual([...paths].sort());
  expect(await fsp.readFile(`${ws}/Garden/Seeds.md`, 'utf8')).toBe('seeds');
  expect(await fsp.readdir(`${tmp}/app/trash`)).toEqual([]);
});

it('lists what was deleted from this workspace only, newest first', async () => {
  await trash.put([`${ws}/Garden/Seeds.md`]);
  await trash.put([`${ws}/Garden.md`]);
  const list = await trash.list(ws);
  expect(list.map((i) => [i.name, i.folder])).toEqual([['Garden.md', ''], ['Seeds.md', 'Garden']]);
  expect(Number.isNaN(Date.parse(list[0]!.when))).toBe(false);
  expect(await trash.list(`${tmp}/Other`)).toEqual([]);
});

it('never writes over a page that has the name now, and keeps the deleted one', async () => {
  await trash.put([`${ws}/Garden.md`]);
  await fsp.writeFile(`${ws}/Garden.md`, 'new');
  const [item] = await trash.list(ws);
  expect(await trash.restore(item!.id, ws)).toEqual([]);
  expect(await fsp.readFile(`${ws}/Garden.md`, 'utf8')).toBe('new');
  expect(await trash.list(ws)).toHaveLength(1);
});

it('undo takes the newest of two deletions of the same page', async () => {
  await trash.put([`${ws}/Garden.md`]);
  await fsp.writeFile(`${ws}/Garden.md`, 'second');
  await trash.put([`${ws}/Garden.md`]);
  await trash.restorePaths([`${ws}/Garden.md`]);
  expect(await fsp.readFile(`${ws}/Garden.md`, 'utf8')).toBe('second');
});

it('puts back what older versions deleted (no note of where it was) at the top of the workspace', async () => {
  const old = `${tmp}/app/trash/2026-12-01T10-00-00-000Z`;
  await fsp.mkdir(old, { recursive: true });
  await fsp.writeFile(`${old}/Lost.md`, 'lost');
  const [item] = await trash.list(ws);
  expect(item).toMatchObject({ name: 'Lost.md', folder: null, when: '2026-12-01T10:00:00.000Z' });
  await trash.restore(item!.id, ws);
  expect(await fsp.readFile(`${ws}/Lost.md`, 'utf8')).toBe('lost');
});

it('shows the setup screen on a first run, not to someone who has settings; the page list starts closed', async () => {
  const file = `${tmp}/settings.json`;
  const first = new AndroidSettings(fs, file);
  await first.load();
  expect(first.get().setupDone).toBe(false);
  expect(first.get().newPageDefault).toBe('top');
  await fsp.writeFile(file, JSON.stringify({ recent: ['/x'], showLeft: true, newPageDefault: 'nested' }));
  const later = new AndroidSettings(fs, file);
  await later.load();
  expect(later.get()).toMatchObject({ setupDone: true, showLeft: false, newPageDefault: 'nested' });
});
