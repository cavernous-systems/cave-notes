import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commentHead, isResolved, readComment } from '../src/comments.js';

test('who wrote a comment is read back from its first words', () => {
  const head = commentHead('Lynn Martin', new Date(2026, 11, 9, 7, 5));
  assert.equal(head, '@Lynn Martin, 2026-12-09 07:05: ');
  assert.deepEqual(readComment(`${head}Is this right?`), { author: 'Lynn Martin', date: '2026-12-09 07:05', text: 'Is this right?' });
  assert.deepEqual(readComment('@Ann, 2026-12-09: ok').author, 'Ann');
  assert.equal(commentHead(''), '');
});
test('an ordinary comment stays as it is', () => {
  for (const s of ['why?', '@Ann please look', 'Ann, 2026-12-09: x', '@Ann, tomorrow: x', '']) assert.deepEqual(readComment(s), { author: null, date: null, text: s });
});
test('resolved', () => {
  assert.ok(isResolved('✓'));
  assert.ok(isResolved('@Ann, 2026-12-09 07:05: ✓ done'));
  assert.ok(!isResolved('done ✓'));
});

test('threads of a page: replies, resolved ones, and nothing out of code or front matter', async () => {
  const { threadsIn } = await import('../src/comments.js');
  const text = '---\na: "{>>no<<}"\n---\n# T\n\nA {==b==}{>>one<<}{>>@Ann, 2026-12-01: two<<} c {==only==}\n\n```\n{>>code<<}\n```\n\n`{>>code<<}` d {>>x<<}{>>✓<<}\n\n> ~~~\n> {>>q<<}\n> ~~~\n\n{>>last<<}\n\n````\n{>>unclosed<<}\n';
  const t = threadsIn(text);
  assert.deepEqual(t.map((x) => [x.text, x.line, x.resolved, x.comments.map((c) => c.text)]), [['b', 6, false, ['one', 'two']], ['', 12, true, ['x', '✓']], ['', 18, false, ['last']]]);
});
test('who is called', async () => {
  const { mentionsIn } = await import('../src/comments.js');
  const names = ['Ann', 'Ann Lee', 'Zoë'];
  assert.deepEqual(mentionsIn('@ann, and @Zoë!', names), ['Ann', 'Zoë']);
  assert.deepEqual(mentionsIn('@Ann Lee', names), ['Ann Lee']);
  assert.deepEqual(mentionsIn('@Annie, me@ann.org, Ann', names), []);
});
