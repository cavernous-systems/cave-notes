// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { signal } from '@preact/signals';

vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {} }));
const { goBack } = await import('../src/back');

const make = () => {
  const ctl = {
    dialog: signal<unknown>(null), tabSwitcherOpen: signal(false), settings: signal({ showLeft: false }), current: signal<unknown>({ path: 'A.md' }), searchOpen: signal(false), canGoBack: signal(false),
    closeDialog: vi.fn(() => { ctl.dialog.value = null; }), toggleLeft: vi.fn(() => { ctl.settings.value = { showLeft: false }; }), showFiles: vi.fn(() => { ctl.searchOpen.value = false; }), stepHistory: vi.fn(() => { ctl.canGoBack.value = false; }),
  };
  return ctl;
};
const back = (c: ReturnType<typeof make>): boolean => goBack(c as never);
afterEach(() => { document.body.innerHTML = ''; });

it('closes one thing at a time, then goes back a page, then leaves', () => {
  const c = make();
  c.dialog.value = {};
  c.tabSwitcherOpen.value = true;
  c.settings.value = { showLeft: true };
  c.canGoBack.value = true;
  expect(back(c)).toBe(true);
  expect(c.dialog.value).toBeNull();
  expect(c.tabSwitcherOpen.value).toBe(true);
  back(c);
  expect(c.tabSwitcherOpen.value).toBe(false);
  expect(c.toggleLeft).not.toHaveBeenCalled();
  back(c);
  expect(c.toggleLeft).toHaveBeenCalled();
  expect(c.stepHistory).not.toHaveBeenCalled();
  expect(back(c)).toBe(true);
  expect(c.stepHistory).toHaveBeenCalledWith(-1);
  expect(back(c)).toBe(false);
});

it('closes an open menu with Escape, and goes from the search to the list when no page is open', () => {
  const c = make();
  document.body.innerHTML = '<div class="popover"></div>';
  const esc = vi.fn((e: KeyboardEvent) => { if (e.key === 'Escape') document.body.innerHTML = ''; });
  document.addEventListener('keydown', esc, { once: true });
  expect(back(c)).toBe(true);
  expect(esc).toHaveBeenCalled();
  c.current.value = null;
  c.searchOpen.value = true;
  expect(back(c)).toBe(true);
  expect(c.showFiles).toHaveBeenCalled();
  expect(back(c)).toBe(false);
});
