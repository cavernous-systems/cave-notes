import { afterEach, beforeEach, describe as suite, expect, it, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { canIndentListItems, canOutdentListItems, closeFormatMenu, NoteEditor } from '../src/index';
import { curlyApostrophesBefore } from '../src/smartQuotes';
import { listSupport } from '../src/lists';
import { markdownSupport } from '../src/index';

function make(text: string, opts: Partial<ConstructorParameters<typeof NoteEditor>[0]> = {}): NoteEditor {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const ed = new NoteEditor({ parent: el, ...opts });
  const a = text.indexOf('‸');
  const b = text.lastIndexOf('‸');
  ed.load(text.replaceAll('‸', ''));
  if (a >= 0) ed.view.dispatch({ selection: a === b ? { anchor: a } : { anchor: a, head: b - 1 } });
  return ed;
}

const pointer = (ed: NoteEditor, type: string): void => {
  const e = new Event('pointerdown', { bubbles: true });
  Object.defineProperty(e, 'pointerType', { value: type });
  ed.view.contentDOM.dispatchEvent(e);
};
const menu = (): HTMLElement | null => document.querySelector('.cm-format-menu');
const button = (label: string): HTMLElement | null => document.querySelector(`.cm-format-menu [aria-label="${label}"]`);

beforeEach(() => {
  document.body.innerHTML = '';
  document.hasFocus = () => true;
});
afterEach(() => {
  closeFormatMenu();
  vi.useRealTimers();
});

suite('can indent / can outdent', () => {
  const state = (doc: string, at: number): EditorState => EditorState.create({ doc, selection: { anchor: at }, extensions: [markdownSupport(), listSupport()] });
  it('indent needs an item above to nest under; outdent needs a nested item', () => {
    const doc = '- a\n- b\n  - c\n';
    expect(canIndentListItems(state(doc, 1))).toBe(true); // first item of the list moves in by itself
    expect(canOutdentListItems(state(doc, 1))).toBe(false); // but is not indented yet
    expect(canIndentListItems(state(doc, 6))).toBe(true); // b can go under a
    expect(canOutdentListItems(state(doc, 6))).toBe(false); // b is top level
    expect(canOutdentListItems(state(doc, 13))).toBe(true); // c is nested
    expect(canIndentListItems(state('just text', 3))).toBe(false);
    expect(canOutdentListItems(state('just text', 3))).toBe(false);
  });
});

suite('touch selection menu', () => {
  it('a long press (contextmenu after a touch) is left to the system, so the word gets selected', () => {
    const ed = make('hello ‸world');
    pointer(ed, 'touch');
    const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 });
    ed.view.contentDOM.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    expect(menu()).toBeNull();
  });

  it('a right click with a mouse still opens the floating menu', () => {
    const ed = make('hello ‸world');
    pointer(ed, 'mouse');
    const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 });
    ed.view.contentDOM.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(menu()).not.toBeNull();
    expect(menu()!.classList.contains('cm-format-dock')).toBe(false);
    expect(button('Indent list item')).not.toBeNull(); // the right-click menu has Indent and Outdent too
    expect(button('Select all text')).not.toBeNull();
  });

  it('after a touch selection settles, the menu docks along the bottom with Indent and Outdent', () => {
    vi.useFakeTimers();
    const ed = make('- a\n- b\n  - c\n');
    ed.view.focus();
    pointer(ed, 'touch');
    ed.view.dispatch({ selection: { anchor: 6, head: 7 } }); // "b"
    expect(menu()).toBeNull(); // not yet: the handles may still be moving
    vi.advanceTimersByTime(400);
    expect(menu()).not.toBeNull();
    expect(menu()!.classList.contains('cm-format-dock')).toBe(true);
    expect(button('Indent list item')!.getAttribute('aria-disabled')).toBe('false');
    expect(button('Outdent list item')!.getAttribute('aria-disabled')).toBe('true');
  });

  it('Indent nests the selected item under the one above, Outdent undoes it', () => {
    vi.useFakeTimers();
    const ed = make('- a\n- b\n');
    ed.view.focus();
    pointer(ed, 'touch');
    ed.view.dispatch({ selection: { anchor: 6, head: 7 } });
    vi.advanceTimersByTime(400);
    button('Indent list item')!.click();
    expect(ed.text()).toBe('- a\n  - b\n');
    vi.advanceTimersByTime(400);
    expect(button('Outdent list item')!.getAttribute('aria-disabled')).toBe('false');
    button('Outdent list item')!.click();
    expect(ed.text()).toBe('- a\n- b\n');
  });

    it('a disabled Indent button does nothing', () => {
    vi.useFakeTimers();
    const ed = make('   - a\n   - b\n'); // already as far in as a top-level list goes
    ed.view.focus();
    pointer(ed, 'touch');
    ed.view.dispatch({ selection: { anchor: 5, head: 6 } }); // first item
    vi.advanceTimersByTime(400);
    button('Indent list item')!.click();
    expect(ed.text()).toBe('   - a\n   - b\n');
  });

  it('the docked menu stays while the editor has the focus, selection or not, and goes when it loses it', () => {
    vi.useFakeTimers();
    const ed = make('hello world');
    ed.view.focus();
    pointer(ed, 'touch');
    ed.view.dispatch({ selection: { anchor: 0, head: 5 } });
    vi.advanceTimersByTime(400);
    expect(menu()).not.toBeNull();
    ed.view.dispatch({ selection: { anchor: 3 } });
    vi.advanceTimersByTime(400);
    expect(menu()).not.toBeNull();
    ed.view.contentDOM.blur();
    ed.view.dispatch({ selection: { anchor: 4 } });
    // a focus lost for an instant (a tap in the text) does not take the menu away: only one that stays lost does
    expect(menu()).not.toBeNull();
    vi.advanceTimersByTime(600);
    expect(menu()).toBeNull();
  });

  it('a tap that drops the focus for an instant and gives it back keeps the docked menu in place', () => {
    vi.useFakeTimers();
    const ed = make('hello world');
    ed.view.focus();
    pointer(ed, 'touch');
    ed.view.dispatch({ selection: { anchor: 0, head: 5 } });
    vi.advanceTimersByTime(400);
    const before = menu();
    expect(before).not.toBeNull();
    ed.view.contentDOM.blur();
    ed.view.dispatch({ selection: { anchor: 4 } });
    vi.advanceTimersByTime(100);
    ed.view.focus();
    ed.view.dispatch({ selection: { anchor: 6 } });
    vi.advanceTimersByTime(700);
    expect(menu()).not.toBeNull();
  });

  it('a mouse selection does not bring up the docked menu', () => {
    vi.useFakeTimers();
    const ed = make('hello world');
    ed.view.focus();
    pointer(ed, 'mouse');
    ed.view.dispatch({ selection: { anchor: 0, head: 5 } });
    vi.advanceTimersByTime(400);
    expect(menu()).toBeNull();
  });
});

suite('apostrophes from the keyboard autocorrect', () => {
  const st = (doc: string, at = doc.length): EditorState => EditorState.create({ doc, selection: { anchor: at }, extensions: [markdownSupport()] });
  const fixed = (doc: string, at?: number): string => {
    const s = st(doc, at);
    const spec = curlyApostrophesBefore(s);
    return spec ? s.update(spec).state.doc.toString() : doc;
  };

  it('curls an apostrophe between letters in the word before the cursor', () => {
    expect(fixed("it's")).toBe('it\u2019s');
    expect(fixed("say don't")).toBe('say don\u2019t');
    expect(fixed("it's ")).toBe('it\u2019s '); // one trailing space
    expect(fixed("they're, we're")).toBe("they're, we\u2019re"); // only the last word
  });

  it('leaves alone what is not an apostrophe between letters', () => {
    expect(fixed("'tis")).toBe("'tis");
    expect(fixed("rock 'n'")).toBe("rock 'n'");
    expect(fixed("cats'")).toBe("cats'");
    expect(fixed('plain words')).toBe('plain words');
    expect(fixed("1'2")).toBe("1'2"); // digits are not letters
  });

  it('leaves code alone', () => {
    expect(fixed("`it's`", 5)).toBe("`it's`");
    expect(fixed("```\nit's", 8)).toBe("```\nit's");
  });

  it('after a keyboard commit (composition) the word gets its curly apostrophe', () => {
    vi.useFakeTimers();
    const ed = make('say ‸');
    ed.view.dispatch({ changes: { from: 4, insert: "it's" }, selection: { anchor: 8 }, userEvent: 'input.type.compose' });
    vi.advanceTimersByTime(10);
    expect(ed.text()).toBe('say it\u2019s');
  });

  it('pasted text is not rewritten', () => {
    vi.useFakeTimers();
    const ed = make('say ‸');
    ed.view.dispatch({ changes: { from: 4, insert: "it's" }, selection: { anchor: 8 }, userEvent: 'input.paste' });
    vi.advanceTimersByTime(10);
    expect(ed.text()).toBe("say it's");
  });

  it('does nothing when smart quotes are off', () => {
    vi.useFakeTimers();
    const ed = make('say ‸', { smartQuotes: false });
    ed.view.dispatch({ changes: { from: 4, insert: "it's" }, selection: { anchor: 8 }, userEvent: 'input.type.compose' });
    vi.advanceTimersByTime(10);
    expect(ed.text()).toBe("say it's");
  });
});

suite('touch: a selected word brings its synonyms', () => {
  it('shows none: the list would cover the text being edited', () => {
    vi.useFakeTimers();
    const ed = make('a big house', { thesaurus: { synonyms: (w) => (w === 'big' ? ['large', 'great'] : null) } });
    ed.view.focus();
    pointer(ed, 'touch');
    ed.view.dispatch({ selection: { anchor: 2, head: 5 } }); // "big"
    vi.advanceTimersByTime(400);
    const items = [...document.querySelectorAll('.cm-synonym-list .cm-synonym')] as HTMLElement[];
    expect(items).toEqual([]);
    expect(menu()).not.toBeNull();
  });

  it('shows none when the selection is more than the one word', () => {
    vi.useFakeTimers();
    const ed = make('a big house', { thesaurus: { synonyms: (w) => (w === 'big' ? ['large'] : null) } });
    ed.view.focus();
    pointer(ed, 'touch');
    ed.view.dispatch({ selection: { anchor: 2, head: 11 } });
    vi.advanceTimersByTime(400);
    expect(document.querySelector('.cm-synonym-list')).toBeNull();
    expect(menu()).not.toBeNull();
  });
});

suite('touch: select all', () => {
  it('the docked menu has a Select all text that selects the whole page', () => {
    vi.useFakeTimers();
    const ed = make('first line\nsecond line\nthird line');
    ed.view.focus();
    pointer(ed, 'touch');
    ed.view.dispatch({ selection: { anchor: 0, head: 5 } });
    vi.advanceTimersByTime(400);
    const btn = [...document.querySelectorAll('.cm-format-dock .cm-format-btn')].find((b) => (b as HTMLElement).title === 'Select all text') as HTMLElement;
    expect(btn).toBeTruthy();
    btn.click();
    expect(ed.view.state.selection.main).toMatchObject({ from: 0, to: ed.text().length });
  });
});

suite('tasks and properties on a touch screen', () => {
  const touch = (onProperties = (): void => undefined): Partial<ConstructorParameters<typeof NoteEditor>[0]> => ({ touch: { onProperties } });
  const boxes = (ed: NoteEditor): number => {
    ed.view.focus();
    ed.view.dispatch({ selection: ed.view.state.selection }); // the marker shows only in an editor with the focus
    return ed.view.contentDOM.querySelectorAll('.cm-task-checkbox').length;
  };

  it('keeps the checkbox while its text is edited; with a mouse the marker shows', () => {
    expect(boxes(make('- [ ] Milk‸\n- [x] Eggs', touch()))).toBe(2);
    expect(boxes(make('- [ ] Milk‸\n- [x] Eggs'))).toBe(1);
  });

  it('shows the marker with the cursor in it, and keeps the box of an empty task', () => {
    expect(boxes(make('- [‸ ] Milk', touch()))).toBe(0);
    expect(boxes(make('- [x] Eggs\n- [ ] ‸', touch()))).toBe(2);
  });

  it('opens the properties as fields instead of their YAML', () => {
    const open = vi.fn();
    const ed = make('---\ndone: false\n---\n# Page‸', touch(open));
    ed.view.contentDOM.querySelector('.cm-properties-wrap')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(ed.view.contentDOM.querySelector('.cm-properties-wrap')).not.toBeNull();
  });
});

suite('links on a touch screen', () => {
  const setup = (touch: boolean) => {
    const open = vi.fn();
    const ed = make('See [[Garden]] now.\n\nLast‸', { ...(touch ? { touch: { onProperties: () => undefined } } : {}), onOpenLink: open });
    ed.view.posAtCoords = (() => 7) as never; // (nothing is laid out here: say that the press is on the link)
    const press = (): void => void ed.view.contentDOM.querySelector('.cm-wikilink')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    return { open, ed, press };
  };

  it('a tap follows a link while reading', () => {
    const { open, press } = setup(true);
    press();
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0]![0]).toMatchObject({ target: 'Garden' });
  });

  it('a tap goes into the link while typing', () => {
    const { open, ed, press } = setup(true);
    ed.view.focus();
    press();
    expect(open).not.toHaveBeenCalled();
  });

  it('with a mouse a plain click never follows it', () => {
    const { open, press } = setup(false);
    press();
    expect(open).not.toHaveBeenCalled();
  });
});

suite('the panels of the touch toolbar', () => {
  it('have a name under every tool', () => {
    vi.useFakeTimers();
    const ed = make('first line\nsecond line\nthird line');
    ed.view.focus();
    pointer(ed, 'touch');
    ed.view.dispatch({ selection: { anchor: 0, head: 5 } });
    vi.advanceTimersByTime(400);
    const labels = [...document.querySelectorAll('.cm-dock-panel .cm-dock-label')].map((l) => l.textContent);
    expect(labels).toEqual(expect.arrayContaining(['Bold', 'Heading', 'Checklist', 'Table', 'Database', 'All text']));
  });
});

suite('a table cell on a touch screen', () => {
  const TABLE = '| A | B |\n| --- | --- |\n| one | two |';
  const setup = (type: string) => {
    const ed = make(`Words‸\n\n${TABLE}\n\nend`);
    const cell = (r: number, c: number): HTMLElement => ed.view.dom.querySelector<HTMLElement>(`[data-r="${r}"][data-c="${c}"]`)!;
    const enter = (r: number, c: number): void => {
      const e = new MouseEvent('pointerdown', { bubbles: true, button: 0 });
      Object.defineProperty(e, 'pointerType', { value: type });
      cell(r, c).dispatchEvent(e);
      document.dispatchEvent(new Event('pointerup'));
      cell(r, c).tabIndex = 0;
      cell(r, c).focus();
    };
    return { ed, cell, enter };
  };
  const bar = (): HTMLElement | null => document.querySelector('.cm-cell-dock');
  const press = (name: string): void => bar()!.querySelector<HTMLElement>(`[aria-label="${name}"]`)!.click();

  it('has a toolbar of its own; with a mouse there is none', () => {
    setup('mouse').enter(1, 0);
    expect(bar()).toBeNull();
    setup('touch').enter(1, 0);
    expect([...bar()!.querySelectorAll('.cm-dock-name')].map((n) => n.textContent)).toEqual(['Undo', 'Previous', 'Next', 'Row', 'Column', 'Done']);
  });

  it('Undo takes back what was typed in the cell, and the cell does not write it again', () => {
    const { ed, cell, enter } = setup('touch');
    const before = ed.text();
    enter(1, 0);
    cell(1, 0).textContent = 'changed';
    cell(1, 0).dispatchEvent(new Event('input', { bubbles: true }));
    expect(ed.text()).toContain('changed');
    press('Undo');
    expect(ed.text()).toBe(before);
    expect(cell(1, 0).textContent).toBe('one');
  });

  it('Next at the last cell adds a row; Done leaves the table', () => {
    const { ed, enter } = setup('touch');
    enter(1, 1);
    press('Next cell');
    expect(ed.view.dom.querySelectorAll('[data-r="2"]').length).toBe(2);
    enter(1, 1);
    press('Done');
    expect(ed.view.dom.contains(document.activeElement)).toBe(false);
  });
});
