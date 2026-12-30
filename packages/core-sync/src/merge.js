import { canvasLines, fromCanvasLines, mergeCanvas } from './canvas.js';
import { mergeCsv } from './csv.js';
import { compareStrings, hunks, matchPairs, merge3, sameTokens } from './diff.js';

const TOKEN = /\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu;
export const tokenize = (s) => s.match(TOKEN) ?? [];
export const splitLines = (s) => (s === '' ? [] : s.split(/(?<=\n)/));

const FRONTMATTER = /^---[ \t]*\r?\n(?:[\s\S]*?\r?\n)??(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

/** Split a page into its frontmatter block (with its fences, or '') and the rest. */
export function splitFrontmatter(text) {
  const m = FRONTMATTER.exec(text);
  return m ? { front: m[0], body: text.slice(m[0].length) } : { front: '', body: text };
}

export const CONFLICT_OPEN = '<<<<<<< conflict: both versions kept';
export const CONFLICT_MID = '=======';
export const CONFLICT_CLOSE = '>>>>>>> end of conflict';

const withNewline = (s) => (s === '' || s.endsWith('\n') ? s : `${s}\n`);

/**
 * Merge three texts. Lines first; where both sides changed the same lines, the words inside are merged;
 * what still clashes goes to `onConflict(base, a, b)`, which returns the text to use.
 */
function mergeText(base, a, b, onConflict) {
  const chunks = merge3(splitLines(base), splitLines(a), splitLines(b));
  let out = '';
  let conflicts = 0;
  // A line without its newline is the last line of the side it came from; when the merge puts something after it, it
  // gets one, or two lines would run together into one (both sides adding a line at the end of such a page).
  const add = (piece) => {
    if (piece === '') return;
    if (out !== '' && !out.endsWith('\n')) out += '\n';
    out += piece;
  };
  for (const c of chunks) {
    if (c.ok) {
      for (const l of c.ok) add(l);
      continue;
    }
    const [cb, ca, cn] = [c.conflict.base.join(''), c.conflict.a.join(''), c.conflict.b.join('')];
    const fine = merge3(tokenize(cb), tokenize(ca), tokenize(cn));
    if (fine.every((x) => x.ok)) add(fine.map((x) => x.ok.join('')).join(''));
    else {
      conflicts++;
      add(onConflict(cb, ca, cn));
    }
  }
  return { text: out, conflicts };
}

/** The properties in a stretch of the header that both sides set differently (`key: value` lines; `kept` is the side that wins). */
function headerClashes(base, kept, other) {
  const read = (text) => {
    const out = new Map();
    let key = null;
    for (const line of text.split(/\r?\n/)) {
      const m = /^([^\s#:][^:]*?)\s*:(?:\s+(.*))?$/.exec(line);
      if (m) out.set((key = m[1]), (m[2] ?? '').trim());
      else if (key !== null && /^\s*(-|\S)/.test(line) && !/^(---|\.\.\.)\s*$/.test(line)) out.set(key, `${out.get(key)}\n${line.trim()}`);
      if (/^(---|\.\.\.)\s*$/.test(line)) key = null;
    }
    return out;
  };
  const [b, k, o] = [read(base), read(kept), read(other)];
  const out = [];
  for (const [key, v] of k) if (o.has(key) && o.get(key) !== v && o.get(key) !== b.get(key) && v !== b.get(key)) out.push({ what: null, key, kept: v, other: o.get(key) });
  return out;
}

const KEY_LINE = /^(?:"([^"]+)"|'([^']+)'|([^\s#:\-][^:]*?))\s*:(?:\s|$)/;
/** A header as blocks: each property with the lines that belong to it (key null: the fences, and what stands before the first). */
function headerBlocks(front) {
  const out = [{ key: null, text: '' }];
  for (const line of splitLines(front)) {
    const m = KEY_LINE.exec(line);
    if (m) out.push({ key: m[1] ?? m[2] ?? m[3], text: line });
    else if (/^(---|\.\.\.)\s*$/.test(line)) out.push({ key: null, text: line });
    else out[out.length - 1].text += line;
  }
  return out;
}
const keysOf = (blocks) => blocks.filter((b) => b.key !== null).map((b) => b.key);

/**
 * A merged header must not name a property twice (that makes all of it unreadable). It happens when both sides wrote a property
 * that the known earlier version does not have: line by line those are two additions. Such a property is taken from the side
 * saved later, whole. Null when the header is fine, or was double already on one of the sides.
 */
function withoutDoubles(front, newer, older) {
  const blocks = headerBlocks(front);
  const keys = keysOf(blocks);
  const [n, o] = [headerBlocks(newer), headerBlocks(older)];
  if ([keysOf(n), keysOf(o)].some((k) => new Set(k).size < k.length) || new Set(keys).size === keys.length) return null;
  const doubled = new Set(keys.filter((k, i) => keys.indexOf(k) !== i));
  const pick = (list, k) => list.find((b) => b.key === k);
  const value = (b) => b.text.slice(b.text.indexOf(':') + 1).trim().split(/\r?\n/).map((l) => l.trim()).join('\n');
  const done = new Set();
  const clashes = [];
  let text = '';
  for (const b of blocks) {
    if (b.key === null || !doubled.has(b.key)) {
      text += b.text;
      continue;
    }
    if (done.has(b.key)) continue;
    done.add(b.key);
    const [kept, other] = [pick(n, b.key) ?? b, pick(o, b.key)];
    text += withNewline(kept.text);
    if (other && value(other) !== value(kept)) clashes.push({ what: null, key: b.key, kept: value(kept), other: value(other) });
  }
  return { text, clashes };
}

/**
 * Merge two versions of a page that both grew out of `base`.
 *
 * - Pure function of its inputs, symmetric in `local` and `remote` (apart from the `*Time` tie-break, which
 *   is the same on every device because file times travel with the file).
 * - Frontmatter never gets conflict markers (that would break it): a clash there goes to the side saved
 *   later, and the other side's text is reported in `lost` so the caller can keep it in the history.
 * - In the body a clash keeps both versions between marker lines.
 * - A canvas (`path` ends in .canvas) is merged card by card and a CSV file cell by cell: neither ever gets marker lines.
 *
 * `clashes` says which properties (of the page, a card, or a row) both sides set to different values: what was kept, and what
 * the other side had.
 *
 * @returns {{ text: string, conflicts: number, lost: string[], clashes: Array<{ what: string | null, key: string, kept: string, other: string }> }}
 */
export function mergeDocuments({ base, local, remote, localTime = 0, remoteTime = 0, path = '' }) {
  const whole = (text) => ({ text, conflicts: 0, lost: [], clashes: [] });
  if (local === remote) return whole(local);
  if (base === local) return whole(remote);
  if (base === remote) return whole(local);

  const [B, L, R] = [splitFrontmatter(base), splitFrontmatter(local), splitFrontmatter(remote)];
  const lost = [];

  const localNewer = localTime !== remoteTime ? localTime > remoteTime : compareStrings(local, remote) > 0;
  const sides = (l, r) => (localNewer ? { newer: l, older: r } : { newer: r, older: l });
  if (/\.(csv|tsv)$/i.test(path)) {
    const m = mergeCsv({ base, ...sides(local, remote) });
    return { text: m.text, conflicts: 0, lost: m.clashes.length > 0 ? [localNewer ? remote : local] : [], clashes: m.clashes };
  }
  const clashes = [];
  const front = mergeText(B.front, L.front, R.front, (_b, a, b) => {
    lost.push(localNewer ? b : a);
    clashes.push(...headerClashes(_b, localNewer ? a : b, localNewer ? b : a));
    return localNewer ? a : b;
  });
  const single = withoutDoubles(front.text, localNewer ? L.front : R.front, localNewer ? R.front : L.front);
  if (single) {
    front.text = single.text;
    lost.push(localNewer ? R.front : L.front);
    for (const c of single.clashes) if (!clashes.some((x) => x.what === null && x.key === c.key)) clashes.push(c);
  }
  if (/\.canvas$/i.test(path)) {
    const m = mergeCanvas({ base: B.body, ...sides(L.body, R.body) });
    if (m) {
      const said = m.clashes.map((c) => ({ what: c.what, key: c.key, kept: String(c.kept), other: String(c.other) }));
      return { text: front.text + m.text, conflicts: 0, lost: m.clashes.length > 0 ? [...lost, localNewer ? remote : local] : lost, clashes: [...clashes, ...said] };
    }
  }

  let conflicts = 0;
  const body = mergeText(B.body, L.body, R.body, (_b, a, b) => {
    conflicts++;
    const [x, y] = compareStrings(a, b) <= 0 ? [a, b] : [b, a];
    return `${CONFLICT_OPEN}\n${withNewline(x)}${CONFLICT_MID}\n${withNewline(y)}${CONFLICT_CLOSE}\n`;
  });
  return { text: front.text + body.text, conflicts, lost, clashes };
}

/** How many lines differ between two texts (a rough distance). */
export function lineDistance(x, y) {
  let n = 0;
  for (const h of hunks(splitLines(x), splitLines(y))) n += Math.max(h.aEnd - h.aStart, h.bEnd - h.bStart);
  return n;
}

/** The lines two texts have in common, in order (a stand-in base when no real common ancestor is known). */
export function commonLines(x, y) {
  const a = splitLines(x);
  return matchPairs(a, splitLines(y)).map(([i]) => a[i]).join('');
}

/** Lines added and removed between two texts. */
function changedLines(x, y) {
  let gone = 0;
  let added = 0;
  for (const h of hunks(splitLines(x), splitLines(y))) {
    gone += h.aEnd - h.aStart;
    added += h.bEnd - h.bStart;
  }
  // lines that went are known to have been taken out or edited, so they hardly speak against a version: a line that both sides
  // edited is what the common version is needed for (without it, the line would be there twice)
  return added + gone / 1000;
}

/** A line that two people hardly write alike by chance, so that finding it says where a text came from. */
const telling = (l) => (l.match(/[\p{L}\p{N}]/gu) ?? []).length >= 8;

/**
 * Choose what two diverged versions are compared with, from texts seen earlier (newest first; the two themselves too, when they
 * are among them: that a version was once the page here is what tells who has seen what).
 *
 * A line of an earlier version that one side does not have was either deleted there or never seen there: the version may be
 * later than the point where the two went apart. Taking it for deleted when it was not loses somebody's words without a sign,
 * so a line counts as deleted by a side only when that side has a line that was written after it, in a version that still had
 * it (or, for what the oldest version has, when the side has most of the oldest version). Lines without that proof are taken out
 * of the version, which makes them additions of the side that has them. Of what is left of each version, the closest to both
 * sides is used; with nothing close, the lines the two sides share, which keeps everything from both.
 * A canvas (by its `path`) is compared card by card.
 * `root: false`: the oldest text is not known to be from before the two went apart (it says nothing about deletions then).
 */
export function pickBase(candidates, a, b, { root = true, path = '' } = {}) {
  if (/\.canvas$/i.test(path)) {
    const [x, y, ...earlier] = [a, b, ...candidates].map(canvasLines);
    if (x === null || y === null) return '';
    return fromCanvasLines(pickBase(earlier.filter((t) => t !== null), x, y, { root: root && earlier[earlier.length - 1] != null }));
  }
  const bare = (t) => splitLines(t).map((l) => l.trimEnd());
  const versions = candidates.map((text) => ({ text, all: new Set(bare(text)), body: new Set(bare(splitFrontmatter(text).body).filter((l) => l !== '')), fresh: [], first: new Set() }));
  // what each version was the first to have
  const [seen, seenBody] = [new Set(), new Set()];
  for (const v of [...versions].reverse()) {
    // (the oldest is judged by most of its lines, so short ones count too)
    v.fresh = [...v.body].filter((l) => !seenBody.has(l) && (v === versions[versions.length - 1] || telling(l)));
    v.first = new Set([...v.all].filter((l) => !seen.has(l)));
    for (const l of v.body) seenBody.add(l);
    for (const l of v.all) seen.add(l);
  }
  const last = versions[versions.length - 1];
  // one of the two themselves is a branch and not the trunk
  const oldest = root && last && last.text !== a && last.text !== b ? last : null;
  const sides = [a, b].map((t) => {
    const lines = new Set(bare(t));
    const knew = versions.filter((v) => {
      const n = v.fresh.filter((l) => lines.has(l)).length;
      return n > 0 && (v !== last || n * 2 >= v.fresh.length);
    });
    return { lines, deleted: (l) => knew.some((v) => v.all.has(l) && (v === oldest || !v.first.has(l))) };
  });
  const sure = (l) => l === '' || sides.every((s) => s.lines.has(l) || s.deleted(l));

  const shared = commonLines(a, b);
  let best = { text: shared, score: changedLines(shared, a) + changedLines(shared, b) + 0.5 }; // (a version seen before is better than none)
  for (const v of versions) {
    const lines = splitLines(v.text);
    const stays = lines.map((l) => sure(l.trimEnd()));
    // an empty line goes with the line it stood under (or, at the top, over)
    lines.forEach((l, i) => { if (l.trimEnd() === '') stays[i] = i > 0 ? stays[i - 1] : stays[1] ?? true; });
    const kept = lines.filter((_, i) => stays[i]);
    const text = kept.join('');
    const score = changedLines(text, a) + changedLines(text, b) + (lines.length - kept.length);
    if (score < best.score) best = { text, score };
  }
  return best.text;
}

export { sameTokens };

/**
 * The edits that turn `from` into `to`, as [{ from, to, insert }] with offsets into `from` (ascending, not
 * overlapping): changed lines found by diff, then trimmed to the characters that really differ. Applied to an
 * editor they leave the cursor and undo history alone wherever the text did not change.
 */
export function textChanges(from, to) {
  if (from === to) return [];
  const a = splitLines(from);
  const b = splitLines(to);
  const starts = [0];
  for (const l of a) starts.push(starts[starts.length - 1] + l.length);
  const bStarts = [0];
  for (const l of b) bStarts.push(bStarts[bStarts.length - 1] + l.length);
  const out = [];
  for (const h of hunks(a, b)) {
    let f = starts[h.aStart];
    let t = starts[h.aEnd];
    let ins = to.slice(bStarts[h.bStart], bStarts[h.bEnd]);
    let head = 0;
    const old = from.slice(f, t);
    while (head < old.length && head < ins.length && old[head] === ins[head]) head++;
    let tail = 0;
    while (tail < old.length - head && tail < ins.length - head && old[old.length - 1 - tail] === ins[ins.length - 1 - tail]) tail++;
    f += head;
    t -= tail;
    ins = ins.slice(head, ins.length - tail);
    out.push({ from: f, to: t, insert: ins });
  }
  return out;
}
