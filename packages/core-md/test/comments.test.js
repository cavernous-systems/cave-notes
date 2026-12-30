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
