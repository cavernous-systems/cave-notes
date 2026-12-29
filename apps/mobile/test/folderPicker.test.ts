// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

const list = vi.fn();
const mkdir = vi.fn(async (_o: unknown) => undefined);
vi.mock('../src/caveFs', () => ({ CaveFs: { list: (o: unknown) => list(o), mkdir: (o: unknown) => mkdir(o) }, pluginBusy: () => '' }));
const { chooseFolder, folderAbove, folderNameProblem, placeName } = await import('../src/folderPicker');

it('names places the way a person knows them', () => {
  expect(placeName('/storage/emulated/0')).toBe('Phone storage');
  expect(placeName('/storage/emulated/0/Documents/My Notes')).toBe('Phone storage › Documents › My Notes');
  expect(placeName('/storage/1A2B-3C4D/Notes')).toBe('Card or drive › 1A2B-3C4D › Notes');
});

it('goes up past the folders that cannot be opened, to the drives', () => {
  expect(folderAbove('/storage/emulated/0/Documents')).toBe('/storage/emulated/0');
  expect(folderAbove('/storage/emulated/0')).toBe('/storage');
  expect(folderAbove('/storage')).toBeNull();
});

it('refuses names that cannot be a folder', () => {
  expect(folderNameProblem('My Notes')).toBeNull();
  for (const bad of ['', '  ', 'a/b', '../x', '.hidden', 'what?', 'end.']) expect(folderNameProblem(bad), bad).toBeTruthy();
});

it('does not take the whole phone storage, and makes a folder and goes into it', async () => {
  const have: Record<string, string[]> = { '/storage/emulated/0': ['Documents', '.hidden'], '/storage/emulated/0/Documents': ['Old'] };
  list.mockImplementation(async ({ path }: { path: string }) => ({ entries: (have[path] ?? []).map((name) => ({ name, isDir: true })) }));
  const got = chooseFolder(null);
  const q = <T extends HTMLElement>(s: string): T => document.querySelector(s) as T;
  await vi.waitFor(() => expect(q('#cp-path').textContent).toBe('Phone storage'));
  expect(q<HTMLButtonElement>('#cp-use').disabled).toBe(true);
  expect(q('#cp-list').textContent).toBe('Documents');
  q('#cp-list button').click();
  await vi.waitFor(() => expect(q('#cp-list').textContent).toBe('Old'));
  const make = (name: string): void => {
    q<HTMLInputElement>('#cp-name').value = name;
    q('#cp-form').dispatchEvent(new Event('submit', { cancelable: true }));
  };
  q('#cp-new').click();
  make('old');
  await vi.waitFor(() => expect(q('#cp-note').textContent).toMatch(/already/));
  expect(mkdir).not.toHaveBeenCalled();
  make('New');
  await vi.waitFor(() => expect(q('#cp-path').textContent).toBe('Phone storage › Documents › New'));
  expect(mkdir).toHaveBeenCalledWith({ path: '/storage/emulated/0/Documents/New' });
  q('#cp-use').click();
  expect(await got).toBe('/storage/emulated/0/Documents/New');
  expect(document.querySelector('.cave-picker')).toBeNull();
});
