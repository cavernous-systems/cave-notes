import { test } from 'node:test';
import assert from 'node:assert/strict';
import { World, FakeWorkspace, makeEngine } from './helpers.js';

test('newer_version puts versions in order, and app.version is the running app', async () => {
  const world = new World();
  const ws = new FakeWorkspace(world, { 'P.md': '---\nkind: v\n---\n' });
  const list = ['0.9.1', '0.40.0-beta.2', '0.40.0-beta.10', '0.40.0-rc.1', '0.40.0', '0.40.1-beta.1'];
  const checks = list.flatMap((a, i) => list.map((b, j) => [a, b, i > j]));
  const props = checks.map(([a, b], i) => `          c${i}: "\${newer_version('${a}', '${b}')}"`).join('\n');
  const { engine } = await makeEngine(world, ws, `
rules:
  - id: v
    where: kind:v
    on: { match: true, existing: true }
    do:
      - set_property:
          app: "\${app.version}"
          empty: "\${newer_version(app.version, this.nothing)}"
          same: "\${newer_version(app.version, app.version)}"
${props}
`, { appVersion: '0.40.0-beta.2' });
  world.advance(60_000);
  await engine.tick();
  const f = ws.front('P.md');
  assert.deepEqual([f.app, f.empty, f.same], ['0.40.0-beta.2', true, false]);
  checks.forEach(([a, b, want], i) => assert.equal(f[`c${i}`], want, `${a} > ${b}`));
});
