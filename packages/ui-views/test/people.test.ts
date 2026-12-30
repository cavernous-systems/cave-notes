import { afterEach, describe, expect, it } from 'vitest';
import { newPageDefaults, readViewSchema, resolveQuery, schemaDefFor, setQueryPerson, withPeople, withViewSchema } from '../src/index';

afterEach(() => setQueryPerson(''));
describe('person properties', () => {
  it('get the people as their choices, in a view’s own schema too', () => {
    const { defs, problems } = readViewSchema({ who: 'person', reviewers: { type: 'people' }, state: { type: 'select', values: ['a'] } });
    expect(problems).toEqual([]);
    const keys = withPeople(withViewSchema([] as Array<{ key: string; type: string; pages: number; values?: string[] }>, defs), ['Ann', 'Lynn']);
    expect(keys.map((k) => [k.key, k.values])).toEqual([['who', ['Ann', 'Lynn']], ['reviewers', ['Ann', 'Lynn']], ['state', ['a']]]);
    expect(schemaDefFor('person' as never, [])).toEqual({ type: 'person' });
  });
});
describe('$me', () => {
  it('is whoever writes on this computer', () => {
    setQueryPerson('Lynn Martin');
    const q = resolveQuery({ query: 'assignee:$me -reviewers:$me cost' } as never, { page: 'A.md' });
    expect(q).toBe('assignee:"Lynn Martin" -reviewers:"Lynn Martin" cost');
    expect(newPageDefaults(q).attrs).toEqual({ assignee: 'Lynn Martin' });
  });
  it('never becomes a value of a new page while nobody said who writes', () => {
    expect(newPageDefaults(resolveQuery({ query: 'assignee:$me status:todo' } as never, { page: null })).attrs).toEqual({ status: 'todo' });
  });
});
