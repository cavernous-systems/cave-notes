import { describe, expect, it } from 'vitest';
import { cardColumnsOf, parseViewSet, sourceToPages, viewFileConfig, viewFileText } from '../src/index';

const to: Record<string, string | null> = { name: 'title', 'release date': 'release_date', release_date: 'release_date', shelf: 'shelf', pages: 'length', secret: null };
const rename = (c: string): string | null => to[c.toLowerCase()] ?? null;
const all = ['release_date', 'shelf', 'length'];
const views = (s: string) => { const r = parseViewSet(s); if (!r.ok) throw new Error(r.error); return r.set.views; };

describe('a view of a data file made to show pages', () => {
  it('keeps filters, sorting and looks, under the names the properties have', () => {
    const src = 'views:\n  - name: All # mine\n    type: gallery\n    source: books.csv\n    titleColumn: Name\n    query: pages:>400 -shelf:Poetry (name:Em OR release_date.year:1850) word\n    sort: -Release Date,Secret\n    group: Shelf\n    formats: { pages: number, secret: url }\n    footer: { pages: sum }\n    colors:\n      - { when: "pages:>900", color: red }\n  - name: Other\n    source: else.csv\n  - name: Few\n    type: list\n    source: books.csv\n    columns: [Name, Pages, Secret]\n    query: "!All shelf:x"\n';
    const out = sourceToPages(src, 0, '$this', rename, all);
    const v = views(out);
    expect(v[0]).toMatchObject({ type: 'gallery', query: 'under:$this length:>400 -shelf:Poetry ( title:Em OR release_date.year:1850 ) word', sort: '-release_date', group: 'shelf', columns: ['title', ...all], cardColumns: all, formats: { length: 'number' }, footer: { length: 'sum' }, colors: [{ when: 'length:>900', color: 'red' }] });
    expect(v[0]).not.toHaveProperty('source');
    expect(v[0]).not.toHaveProperty('titleColumn');
    expect(v[1]).toMatchObject({ source: 'else.csv' });
    expect(v[2]).toMatchObject({ columns: ['title', 'length'] });
    expect(v[2]!.query).toContain('shelf:x');
    expect(out).toContain('# mine');
    expect(out).toMatch(/query: !All under:\$this shelf:x/);
  });
  it('quotes a place with spaces, and leaves a view of pages alone', () => {
    expect(views(sourceToPages('source: a.csv\n', 0, 'My Lists/Books', rename, all))[0]!.query).toBe('under:"My Lists/Books"');
    expect(sourceToPages('query: under:$this\n', 0, '$this', rename, all)).toBe('query: under:$this\n');
  });
  it('an OR stays inside the place of the notes', () => {
    expect(views(sourceToPages('source: a.csv\nquery: shelf:x OR shelf:y\n', 0, '$this', rename, all))[0]!.query).toBe('under:$this ( shelf:x OR shelf:y )');
  });
  it('a new view file has its look and formats', () => {
    expect(views(viewFileConfig(viewFileText('a.csv', { type: 'gallery', formats: { 'in %': 'percent' } })).config)[0]).toMatchObject({ type: 'gallery', source: 'a.csv', formats: { 'in %': 'percent' } });
  });
  it('a card starts with three properties, never the title', () => {
    expect(cardColumnsOf(['title', 'a', 'b', 'c', 'd'])).toEqual(['a', 'b', 'c']);
    expect(parseViewSet('type: gallery\nquery: x\ncardColumns: [a, b]')).toMatchObject({ ok: true, set: { views: [{ cardColumns: ['a', 'b'] }] } });
  });
});
