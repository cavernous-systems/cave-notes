import { afterEach, describe, expect, it } from 'vitest';
import { annotationsOf, insertComment, NoteEditor, setCommentWriter, threadsOf, toggleComment } from '../src/index';

const make = (text: string): NoteEditor => {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const ed = new NoteEditor({ parent: el });
  ed.load(text);
  return ed;
};
const as = (name: string, unnamed?: () => void): void => setCommentWriter({ name: () => name, ...(unnamed ? { unnamed } : {}) });
const plain = (s: string): string => s.replace(/\d{4}-\d\d-\d\d \d\d:\d\d/g, 'WHEN');
afterEach(() => as(''));

describe('comments with names', () => {
  it('a new comment starts with who writes it, and the cursor is after that', () => {
    as('Lynn Martin');
    const ed = make('One two');
    ed.view.dispatch({ selection: { anchor: 4, head: 7 } });
    insertComment(ed.view);
    expect(plain(ed.text())).toBe('One {==two==}{>>@Lynn Martin, WHEN: <<}');
    expect(ed.state.selection.main.head).toBe(ed.text().length - 3);
  });
  it('without a name it is an ordinary comment, and that is told', () => {
    let told = 0;
    as('', () => told++);
    const ed = make('x');
    insertComment(ed.view);
    expect(ed.text()).toBe('{>><<}x');
    expect(told).toBe(1);
  });
  it('replies follow the comment, and are one thread', () => {
    as('Ann');
    const ed = make('A {==b==}{>>why<<} c {>>alone<<} d {==e==} {>>not a reply<<}');
    const from = threadsOf(ed.state)[0]!.from;
    ed.replyTo(from, 'because\n\nof <<} this');
    expect(plain(ed.text())).toBe('A {==b==}{>>why<<}{>>@Ann, WHEN: because of << } this<<} c {>>alone<<} d {==e==} {>>not a reply<<}');
    const t = threadsOf(ed.state);
    expect(t.map((x) => [x.text, x.comments.map((c) => c.author)])).toEqual([['b', [null, 'Ann']], ['', [null]], ['e', []], ['', [null]]]);
  });
  it('resolving adds a line of its own, and opening again takes it away', () => {
    as('Ann');
    const start = 'A {==b==}{>>why<<} c';
    const ed = make(start);
    ed.resolveThread(2, true);
    expect(plain(ed.text())).toBe('A {==b==}{>>why<<}{>>@Ann, WHEN: ✓<<} c');
    expect(threadsOf(ed.state)[0]!.resolved).toBe(true);
    ed.resolveThread(2, false);
    expect(ed.text()).toBe(start);
  });
  it('opening again keeps the words of a comment that said ✓ and more', () => {
    const ed = make('{>>a<<}{>>@Ann, 2026-12-01 10:00: ✓ fixed it<<}');
    ed.resolveThread(0, false);
    expect(ed.text()).toBe('{>>a<<}{>>@Ann, 2026-12-01 10:00: fixed it<<}');
  });
  it('a reply in a table does not end the cell', () => {
    as('Ann');
    const ed = make('| a | b |\n| - | - |\n| x{>>q<<} | y |\n');
    ed.replyTo(threadsOf(ed.state)[0]!.from, 'this | that');
    expect(plain(ed.text())).toContain('| x{>>q<<}{>>@Ann, WHEN: this \\| that<<} | y |');
  });
  it('one bubble for a thread, and the key does not delete a conversation', () => {
    const text = 'A {==b==}{>>why<<}{>>@Ann, 2026-12-01 10:00: so<<} c';
    const ed = make(text);
    expect(document.querySelectorAll('.cm-critic-bubble').length).toBeGreaterThan(0);
    expect(ed.view.dom.querySelectorAll('.cm-critic-bubble')).toHaveLength(1);
    expect(ed.view.dom.querySelector<HTMLElement>('.cm-critic-bubble')!.title).toBe('why\n\nAnn, 2026-12-01 10:00: so');
    ed.view.dispatch({ selection: { anchor: 14 } });
    toggleComment(ed.view);
    expect(ed.text()).toBe(text);
    ed.removeThread(2);
    expect(ed.text()).toBe('A b c');
    expect(annotationsOf(ed.state)).toEqual([]);
  });
});
