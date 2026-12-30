import test from 'node:test';
import assert from 'node:assert/strict';
import { patientFs } from '../src/win-retry.js';

const failing = (times, code) => {
  let n = 0;
  return { constants: { R_OK: 4 }, calls: () => n, rename: async () => { if (n++ < times) throw Object.assign(new Error(code), { code }); return 'done'; } };
};
test('a file that is busy for a moment is waited for', async () => {
  const f = failing(3, 'EPERM');
  assert.equal(await patientFs(f, { sleep: async () => {} }).rename('a', 'b'), 'done');
  assert.equal(f.calls(), 4);
});
test('not for ever, and not for other errors', async () => {
  const f = failing(99, 'EBUSY');
  await assert.rejects(patientFs(f, { waits: [1, 1], sleep: async () => {} }).rename('a', 'b'), { code: 'EBUSY' });
  assert.equal(f.calls(), 3);
  const g = failing(1, 'ENOENT');
  await assert.rejects(patientFs(g).rename('a', 'b'), { code: 'ENOENT' });
  assert.equal(g.calls(), 1);
});
