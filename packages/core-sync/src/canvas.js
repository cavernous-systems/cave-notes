/**
 * Three-way merge of a canvas (JSON Canvas), object by object and property by property: two people can move, add and change
 * cards at the same time, and the result is always a canvas again (conflict markers would break the file).
 *
 * Where both changed the same property of the same card, the side saved later wins and the other value is reported. A card
 * deleted on one side stays if the other side changed it, or drew a new line to it: nothing somebody worked on disappears.
 */
import { compareStrings } from './diff.js';

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const same = (a, b) => canon(a) === canon(b);
/** JSON with sorted keys, to compare values whatever order their keys are in. */
function canon(x) {
  if (Array.isArray(x)) return `[${x.map(canon).join(',')}]`;
  if (isObj(x)) return `{${Object.keys(x).sort(compareStrings).map((k) => `${JSON.stringify(k)}:${canon(x[k])}`).join(',')}}`;
  return x === undefined ? 'undefined' : JSON.stringify(x);
}

/** A canvas as { nodes, edges, rest }, or null when the text is not one. Empty text is an empty canvas. */
export function readCanvas(text) {
  if (text.replace(/^\uFEFF/, '').trim() === '') return { nodes: [], edges: [], rest: {} };
  let j;
  try {
    j = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
  if (!isObj(j)) return null;
  const { nodes = [], edges = [], ...rest } = j;
  const ok = (list) => Array.isArray(list) && list.every((x) => isObj(x) && typeof x.id === 'string') && new Set(list.map((x) => x.id)).size === list.length;
  return ok(nodes) && ok(edges) ? { nodes, edges, rest } : null;
}

/** As Obsidian and Cave Notes write a canvas: one line for each card and line, so a change is a small one in the file. */
export function writeCanvas({ nodes, edges, rest }) {
  const list = (name, items) => (items.length === 0 ? `\t${JSON.stringify(name)}:[]` : `\t${JSON.stringify(name)}:[\n${items.map((x) => `\t\t${JSON.stringify(x)}`).join(',\n')}\n\t]`);
  const more = Object.entries(rest).map(([k, v]) => `\t${JSON.stringify(k)}:${JSON.stringify(v)}`);
  return `{\n${[list('nodes', nodes), list('edges', edges), ...more].join(',\n')}\n}`;
}

/** A canvas as plain lines, one for each card, each line and the rest, however the file was laid out: what `pickBase` compares. */
export function canvasLines(text) {
  const c = readCanvas(text);
  return c && [...c.nodes.map((x) => `N${canon(x)}\n`), ...c.edges.map((x) => `E${canon(x)}\n`), `R${canon(c.rest)}\n`].join('');
}
export function fromCanvasLines(text) {
  const of = (k) => text.split('\n').filter((l) => l[0] === k).map((l) => JSON.parse(l.slice(1)));
  return writeCanvas({ nodes: of('N'), edges: of('E'), rest: of('R')[0] ?? {} });
}

/** Merge two objects that grew out of `base`, key by key. `win` is the side saved later. */
function mergeObject(base, win, other, note) {
  const out = {};
  for (const k of new Set([...Object.keys(win), ...Object.keys(other)])) {
    const [b, w, o] = [base?.[k], win[k], other[k]];
    let v;
    if (same(w, o) || (base && same(o, b))) v = w;
    else if (base && same(w, b)) v = o;
    else {
      v = w === undefined ? o : w;
      if (w !== undefined && o !== undefined) note(k, w, o);
    }
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function mergeList(base, win, other, note, needed = () => false) {
  const [B, W, O] = [base, win, other].map((l) => new Map(l.map((x) => [x.id, x])));
  const out = [];
  const take = (id) => {
    const [b, w, o] = [B.get(id), W.get(id), O.get(id)];
    if (w && o) out.push(mergeObject(b, w, o, (k, a, c) => note(w, k, a, c)));
    else {
      const left = w ?? o;
      // gone on one side: it goes, unless the other side changed it or still needs it
      if (!b || !same(b, left) || needed(id)) out.push(left);
    }
  };
  for (const x of win) take(x.id);
  for (const x of other) if (!W.has(x.id)) take(x.id);
  return out;
}

/** What a card is called in a message: its text, file or label. */
const nameOf = (x) => String(x.text ?? x.label ?? x.file ?? x.url ?? 'a line').replace(/\s+/g, ' ').trim().slice(0, 40) || 'a card';

/**
 * @returns {{ text: string, clashes: Array<{ what: string, key: string, kept: unknown, other: unknown }> } | null} null when either side is not a canvas
 */
export function mergeCanvas({ base, newer, older }) {
  const [b, w, o] = [readCanvas(base) ?? { nodes: [], edges: [], rest: {} }, readCanvas(newer), readCanvas(older)];
  if (!w || !o) return null;
  const clashes = [];
  const quiet = new Set(['x', 'y', 'width', 'height']); // where a card was put is not worth a question
  const note = (item, key, kept, other) => {
    if (!quiet.has(key)) clashes.push({ what: nameOf(item), key, kept, other });
  };
  const edges = mergeList(b.edges, w.edges, o.edges, note);
  const known = new Set(b.edges.map((e) => canon(e)));
  const wanted = new Set(edges.filter((e) => !known.has(canon(e))).flatMap((e) => [e.fromNode, e.toNode]));
  const nodes = mergeList(b.nodes, w.nodes, o.nodes, note, (id) => wanted.has(id));
  const ids = new Set(nodes.map((n) => n.id));
  const rest = mergeObject(b.rest, w.rest, o.rest, () => {});
  return { text: writeCanvas({ nodes, edges: edges.filter((e) => ids.has(e.fromNode) && ids.has(e.toNode)), rest }), clashes };
}
