import { describe, expect, it } from 'vitest';
import { fromWindowPaths, toWindow, workerToWindow } from '../src/main/win-paths';

describe('paths between the app and its windows on Windows', () => {
  const settings = { recent: ['C:\\Users\\Ann\\Notes', '\\\\server\\share\\N'], workspaceTrust: { 'C:\\Users\\Ann\\Notes': 'mine' }, dictionary: ['and\\or'], n: 1, x: null };
  it('go out with / and come back as they were', () => {
    const o = toWindow(settings, 'win32') as typeof settings;
    expect(o.recent).toEqual(['C:/Users/Ann/Notes', '//server/share/N']);
    expect(o.workspaceTrust).toEqual({ 'C:/Users/Ann/Notes': 'mine' });
    expect(o.dictionary).toEqual(['and\\or']);
    expect(fromWindowPaths(o, 'win32')).toEqual(settings);
  });
  it('leave the text of notes alone, and web addresses', () => {
    const page = { path: 'A/B.md', text: 'C:\\Temp', absPath: 'C:\\N\\A.md', rows: [{ root: 'D:\\X', title: 'C:\\x' }] };
    expect(workerToWindow(page, false, 'win32')).toEqual({ path: 'A/B.md', text: 'C:\\Temp', absPath: 'C:/N/A.md', rows: [{ root: 'D:/X', title: 'C:\\x' }] });
    expect(fromWindowPaths('https://a.b/c', 'win32')).toBe('https://a.b/c');
    expect(fromWindowPaths('A/B.md', 'win32')).toBe('A/B.md');
  });
  it('change nothing on Linux', () => {
    expect(toWindow(settings, 'linux')).toBe(settings);
  });
});
