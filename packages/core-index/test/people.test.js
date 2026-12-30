import test from 'node:test';
import assert from 'node:assert/strict';
import { openIndex, setMe } from '../src/index.js';
import { compileRecords } from '../src/records.js';
import { tmpRoot, ws } from './helpers.js';

test('person properties and $me', async (t) => {
  const root = await tmpRoot(t);
  const w = ws(root);
  await w.writeAll({
    '.cave-notes/schema.yaml': 'schema:\n  assignee: { type: person }\n  reviewers: { type: people }\n',
    'A.md': '---\nassignee: Lynn Martin\n---\n',
    'B.md': '---\nassignee: Ann\nreviewers: [lynn martin, Bo]\n---\n',
    'C.md': '---\nassignee: Somebody new\n---\n',
  });
  const ix = await openIndex(root, { dbPath: ':memory:' });
  await ix.reconcile();
  t.after(() => ix.close());
  t.after(() => setMe(''));
  const find = (q) => ix.search(q).results.map((r) => r.title).sort().join();
  assert.deepEqual(ix.schemaWarnings, []);
  assert.equal(find('assignee:$me'), '', 'nobody said who writes');
  assert.equal(find('-assignee:$me'), 'A,B,C');
  setMe('Lynn Martin');
  assert.equal(find('assignee:$me'), 'A');
  assert.equal(find('reviewers:$me'), 'B');
  assert.equal(find('assignee:$me,Ann'), 'A,B');
  const keys = Object.fromEntries(ix.attributeKeys().map((k) => [k.key, k]));
  assert.ok(keys.assignee.person && !keys.assignee.list && keys.reviewers.person && keys.reviewers.list);
  const c = compileRecords('who:$me', { nameOf: (k) => k });
  assert.ok(c.test({ title: '', attrs: { who: [{ type: 'string', text: 'Lynn Martin', num: null }] } }));
  assert.ok(!c.test({ title: '', attrs: { who: [{ type: 'string', text: 'Ann', num: null }] } }));
});
