import test from 'node:test';
import assert from 'node:assert/strict';
import { conflictOriginal, isConflictName, mergeDocuments } from '../src/index.js';

const node = (id, o = {}) => ({ id, type: 'text', text: id, x: 0, y: 0, width: 250, height: 60, ...o });
const canvas = (nodes, edges = []) => {
  const l = (n, xs) => (xs.length ? `\t"${n}":[\n${xs.map((x) => `\t\t${JSON.stringify(x)}`).join(',\n')}\n\t]` : `\t"${n}":[]`);
  return `{\n${l('nodes', nodes)},\n${l('edges', edges)}\n}`;
};
/** merged both ways round: two computers must write the same file */
const merge = (path, base, a, b) => {
  const x = mergeDocuments({ path, base, local: a, remote: b, localTime: 1, remoteTime: 2 });
  const y = mergeDocuments({ path, base, local: b, remote: a, localTime: 2, remoteTime: 1 });
  assert.deepEqual(x, y);
  return x;
};
const read = (m) => JSON.parse(m.text.replace(/^---[\s\S]*?\n---\n/, ''));

test('canvas: the same card moved twice is still a canvas, at the later place, and nobody is asked', () => {
  const m = merge('A.canvas', canvas([node('a')]), canvas([node('a', { x: 100 })]), canvas([node('a', { x: 200 })]));
  assert.equal(read(m).nodes[0].x, 200);
  assert.equal(m.conflicts, 0);
  assert.deepEqual(m.clashes, []);
});

test('canvas: one moves a card, the other rewrites it; both add cards', () => {
  const m = merge('A.canvas', canvas([node('a')]), canvas([node('a', { x: 50 }), node('p')]), canvas([node('a', { text: 'new' }), node('q')]));
  const j = read(m);
  assert.deepEqual([j.nodes[0].x, j.nodes[0].text], [50, 'new']);
  assert.deepEqual(j.nodes.map((n) => n.id).sort(), ['a', 'p', 'q']);
});

test('canvas: the same text changed twice keeps the later and tells of the other', () => {
  const m = merge('A.canvas', canvas([node('a')]), canvas([node('a', { text: 'mine' })]), canvas([node('a', { text: 'theirs' })]));
  assert.equal(read(m).nodes[0].text, 'theirs');
  assert.deepEqual(m.clashes, [{ what: 'theirs', key: 'text', kept: 'theirs', other: 'mine' }]);
  assert.equal(m.lost.length, 1);
});

test('canvas: a deleted card goes, unless the other side changed it or drew a line to it', () => {
  const e = (id, f, t) => ({ id, fromNode: f, toNode: t });
  const base = canvas([node('a'), node('b'), node('c')], [e('1', 'a', 'b')]);
  assert.deepEqual(read(merge('A.canvas', base, canvas([node('a'), node('c')]), base.replace('"text":"c"', '"text":"cc"'))).nodes.map((n) => n.id), ['a', 'c']);
  assert.equal(read(merge('A.canvas', base, canvas([node('a'), node('c')]), base.replace('"text":"b"', '"text":"bb"'))).nodes.length, 3);
  const drew = read(merge('A.canvas', base, canvas([node('a'), node('b')], [e('1', 'a', 'b')]), canvas([node('a'), node('b'), node('c')], [e('1', 'a', 'b'), e('2', 'a', 'c')])));
  assert.equal(drew.nodes.length, 3);
  assert.equal(drew.edges.length, 2);
});

test('canvas: properties above it are merged too, and an unknown base loses nothing', () => {
  const h = (s) => `---\n${s}\n---\n`;
  const m = merge('A.canvas', h('order: 1\nstatus: a') + canvas([node('a')]), h('order: 2\nstatus: a') + canvas([node('a'), node('p')]), h('order: 1\nstatus: b') + canvas([node('a'), node('q')]));
  assert.match(m.text, /^---\norder: 2\nstatus: b\n---\n\{/);
  assert.equal(read(m).nodes.length, 3);
  assert.equal(read(merge('A.canvas', 'garbage', canvas([node('a')]), canvas([node('b')]))).nodes.length, 2);
});

test('csv: other rows, other cells, new rows; the rest keeps its bytes', () => {
  const base = 'title,group,n\r\n"A, x",one,1\r\nB,one,2\r\n';
  const m = merge('b.csv', base, 'title,group,n\r\n"A, x",two,1\r\nB,one,2\r\nC,,\r\n', 'title,group,n\r\n"A, x",one,9\r\nB,one,2\r\n');
  assert.equal(m.text, 'title,group,n\r\n"A, x",two,9\r\nB,one,2\r\nC,,\r\n');
  assert.equal(m.conflicts, 0);
});

test('csv: both add a row, and the same cell clashes', () => {
  const m = merge('b.csv', 'title,n\nA,1\n', 'title,n\nA,2\nB,1\n', 'title,n\nA,3\nC,1\n');
  assert.ok(m.text.includes('B,1') && m.text.includes('C,1'));
  const k = merge('b.csv', 'title,n\nA,1\nZ,1\n', 'title,n\nA,2\nZ,1\n', 'title,n\nA,3\nZ,1\n');
  assert.equal(k.text, 'title,n\nA,3\nZ,1\n');
  assert.deepEqual(k.clashes, [{ what: 'A', key: 'n', kept: '3', other: '2' }]);
  assert.equal(merge('b.csv', 'title,n\nA,1', 'title,n\nA,1\nB,2', 'title,n\nA,1\nC,3').text.split('\n').length, 4);
});

test('a property both changed is reported, one that only one changed is not', () => {
  const m = merge('P.md', '---\ndue: 1\nstatus: a\n---\nx\n', '---\ndue: 2\nstatus: b\n---\nx\n', '---\ndue: 3\nstatus: a\n---\nx\n');
  assert.match(m.text, /due: 3\n/);
  assert.deepEqual(m.clashes, [{ what: null, key: 'due', kept: '3', other: '2' }]);
});

test('conflict copies of other sync tools', () => {
  const is = {
    'd/A.sync-conflict-20261229-101010-ABCDEFG.md': 'd/A.md',
    'A (conflicted copy 2026-12-29 101010).md': 'A.md',
    "x/A (Ann's conflicted copy 2026-12-29).md": 'x/A.md',
    "A (Ann's conflicted copy 2026-12-29 (1)).canvas": 'A.canvas',
    'A (conflicted copy from Ann 2026-12-29 101010).csv': 'A.csv',
    'A_conflict-20261229-101010.md': 'A.md',
    'A.sync-conflict-20261229-101010-ABCDEFG.sync-conflict-20261229-101011-ABCDEFG.md': 'A.md',
  };
  for (const [k, v] of Object.entries(is)) assert.equal(conflictOriginal(k), v, k);
  for (const n of ['Feelings (conflicted).md', 'On a conflicted copy (2026).md', 'A (1).md', 'A conflicted copy.md']) assert.equal(isConflictName(n), false, n);
});

test('CSV: rows are told apart by their first column where the two sides differ in number, or no earlier version is known', () => {
  const run = (base, a, b) => {
    const go = (local, remote, lt, rt) => mergeDocuments({ base, local, remote, localTime: lt, remoteTime: rt, path: 'd.csv' });
    const r = go(a, b, 2, 1);
    assert.deepEqual(go(b, a, 1, 2), r, 'the same on both computers');
    return r;
  };
  const h = 'name,state\n';
  assert.equal(run(`${h}y,todo\n`, `${h}x,done\ny,todo\n`, `${h}x,todo\ny,todo\nz,todo\n`).text, `${h}x,done\ny,todo\nz,todo\n`);
  const none = run(h, `${h}x,done\ny,todo\n`, `${h}x,todo\ny,todo\nz,todo\n`);
  assert.equal(none.text, `${h}x,done\ny,todo\nz,todo\n`);
  assert.deepEqual(none.clashes, [{ what: 'x', key: 'state', kept: 'done', other: 'todo' }]);
  assert.equal(run(`${h}x,1\ny,1\n`, `${h}x,2\ny,1\n`, `${h}y,2\nw,1\nv,1\n`).text, `${h}x,2\ny,2\nw,1\nv,1\n`, 'a changed row stays though the other side took it out');
  assert.equal(run(`${h}x,1\n`, `${h}p,1\n`, `${h}q,1\n`).text, `${h}q,1\np,1\n`, 'two new rows are not mixed into one');
});

test('a property is never written twice, whatever earlier version is known', () => {
  const page = (front) => `---\n${front}---\n# T\n`;
  const run = (base, a, b) => {
    const go = (local, remote, lt, rt) => mergeDocuments({ base, local, remote, localTime: lt, remoteTime: rt, path: 'a.md' });
    const r = go(a, b, 2, 1);
    assert.deepEqual(go(b, a, 1, 2), r, 'the same on both computers');
    return r;
  };
  const one = run(page(''), page('assignee: Ann\nstate: a\n'), page('assignee: Bo\nstate: a\n'));
  assert.equal(one.text, page('assignee: Ann\nstate: a\n'));
  assert.deepEqual(one.clashes, [{ what: null, key: 'assignee', kept: 'Ann', other: 'Bo' }]);
  assert.equal(one.lost.length, 1);
  const two = run('# T\n', page('tags:\n  - x\n  - y\nstate: a\n'), page('state: a\ntags:\n  - z\n'));
  assert.equal((two.text.match(/^tags:/gm) ?? []).length, 1);
  assert.equal((two.text.match(/^state:/gm) ?? []).length, 1);
  assert.match(two.text, /tags:\n {2}- x\n {2}- y\n/);
  assert.equal(two.clashes.find((c) => c.key === 'tags').other, '- z');
  // (and additions of different properties still all stay)
  assert.equal(run(page('a: 1\n'), page('a: 1\nb: 2\n'), page('a: 1\nc: 3\n')).text.split('\n').length, 7);
});
