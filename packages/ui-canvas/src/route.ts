import type { Canvas, CanvasEdge, CanvasNode, Side } from './model';
import { SIDES } from './model';
import { anchor, type EdgeGeometry, type Point, type Rect } from './ops';

/**
 * The way an arrow runs (a field `route`):
 * - `curve` (no field): the curve between the sides it is joined at, as always;
 * - `around`: square bends around the cards, the way that crosses the fewest (none, if it can), leaving and reaching its cards
 *   by whichever sides make that way best;
 * - `around-2`: the best other way round, by other sides.
 * The way round is worked out again whenever the cards move, so it keeps clear of them.
 */
export const ROUTES = ['curve', 'around', 'around-2'] as const;
export type Route = (typeof ROUTES)[number];

export const routeOf = (e: Record<string, unknown>): Route => (e.route === 'around' || e.route === 'around-2' ? e.route : 'curve');

/** The route after this one, in the order a click goes through them. */
export const nextRoute = (r: Route): Route => ROUTES[(ROUTES.indexOf(r) + 1) % ROUTES.length]!;

export const ROUTE_NAMES: Readonly<Record<Route, string>> = { curve: 'curved', around: 'around the cards', 'around-2': 'around the cards, another way' };

/** How far a way round keeps from the cards, and how far an arrow leaves its card straight before it turns. */
const CLEAR = 16;
const STUB = 24;
/** What a bend costs, against length; what running through a card costs, per unit of length and each time. */
const BEND = 40;
const THROUGH = 30;
const ENTER = 600;
/** How far around its ends a way round looks for cards (and may run). */
const REACH = 400;

const OUT: Record<Side, Point> = { top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
// directions as numbers: 0 right, 1 down, 2 left, 3 up
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];
const DIR_OF: Record<Side, number> = { right: 0, bottom: 1, left: 2, top: 3 };

/** One end of an arrow: on a card (it may leave by any side), or at a point of the canvas. */
export type RouteEnd = { node: Rect } | { at: Point };

interface Start {
  side: Side | null;
  anchor: Point;
  /** where it is once clear of its card */
  stub: Point;
  /** the way it heads at the stub, leaving (null: a free point, any way) */
  dir: number | null;
}

function startsOf(end: RouteEnd): Start[] {
  if ('at' in end) return [{ side: null, anchor: end.at, stub: end.at, dir: null }];
  return SIDES.map((side) => {
    const a = anchor(end.node, side);
    return { side, anchor: a, stub: { x: a.x + OUT[side].x * STUB, y: a.y + OUT[side].y * STUB }, dir: DIR_OF[side] };
  });
}

/** A heap of [cost, state], least first. */
class Heap {
  private c: number[] = [];
  private s: number[] = [];
  get size(): number {
    return this.c.length;
  }
  push(cost: number, state: number): void {
    const { c, s } = this;
    let i = c.length;
    c.push(cost);
    s.push(state);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (c[p]! <= cost) break;
      c[i] = c[p]!;
      s[i] = s[p]!;
      i = p;
    }
    c[i] = cost;
    s[i] = state;
  }
  pop(): [number, number] {
    const { c, s } = this;
    const top: [number, number] = [c[0]!, s[0]!];
    const lc = c.pop()!;
    const ls = s.pop()!;
    if (c.length > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= c.length) break;
        const r = l + 1;
        const m = r < c.length && c[r]! < c[l]! ? r : l;
        if (c[m]! >= lc) break;
        c[i] = c[m]!;
        s[i] = s[m]!;
        i = m;
      }
      c[i] = lc;
      s[i] = ls;
    }
    return top;
  }
}

const uniqSorted = (v: number[]): number[] => [...new Set(v.map((x) => Math.round(x * 100) / 100))].sort((a, b) => a - b);

interface Way {
  from: Start;
  to: Start;
  cost: number;
  points: Point[];
}

/**
 * The ways an arrow can run between its two ends with square bends, best first: one for each pair of sides it may leave and
 * reach its cards by. Cards in the way are crossed only where there is no way round (each crossing costs much more than any
 * length), and of ways that cross nothing the shortest, with the fewest bends, comes first.
 */
export function waysAround(from: RouteEnd, to: RouteEnd, others: readonly Rect[]): Way[] {
  const froms = startsOf(from);
  const tos = startsOf(to);
  const ends = [...froms, ...tos];
  // the cards near enough to matter (the arrow's own cards too: it should not run back through them)
  const xs0 = ends.map((s) => s.stub.x);
  const ys0 = ends.map((s) => s.stub.y);
  const area = { x: Math.min(...xs0) - REACH, y: Math.min(...ys0) - REACH, x2: Math.max(...xs0) + REACH, y2: Math.max(...ys0) + REACH };
  const own = [from, to].flatMap((e) => ('node' in e ? [e.node] : []));
  const blocks = [...own, ...others]
    .filter((r) => r.x < area.x2 && r.x + r.width > area.x && r.y < area.y2 && r.y + r.height > area.y)
    .map((r) => ({ x: r.x - CLEAR, y: r.y - CLEAR, x2: r.x + r.width + CLEAR, y2: r.y + r.height + CLEAR }));
  // the lines a way may run along: the edges of the cleared space around each card, the ends, and the middles between
  let xs = uniqSorted([...xs0, ...blocks.flatMap((b) => [b.x, b.x2])]);
  let ys = uniqSorted([...ys0, ...blocks.flatMap((b) => [b.y, b.y2])]);
  const between = (v: number[]): number[] => v.slice(1).map((x, i) => (x + v[i]!) / 2);
  xs = uniqSorted([...xs, ...between(xs)]);
  ys = uniqSorted([...ys, ...between(ys)]);
  const W = xs.length;
  const H = ys.length;
  const inside = (x: number, y: number): number => {
    let n = 0;
    for (const b of blocks) if (x > b.x + 0.01 && x < b.x2 - 0.01 && y > b.y + 0.01 && y < b.y2 - 0.01) n++;
    return n;
  };
  // what each step costs, to the right (from column i) and down (from row j)
  const stepCost = (x1: number, y1: number, x2: number, y2: number): number => {
    const len = Math.abs(x2 - x1) + Math.abs(y2 - y1);
    const n = inside((x1 + x2) / 2, (y1 + y2) / 2);
    return n === 0 ? len : len * (1 + THROUGH * n);
  };
  const right = new Float64Array(W * H);
  const down = new Float64Array(W * H);
  const crossed = new Uint8Array(W * H);
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      crossed[k] = inside(xs[i]!, ys[j]!) > 0 ? 1 : 0;
      if (i + 1 < W) right[k] = stepCost(xs[i]!, ys[j]!, xs[i + 1]!, ys[j]!);
      if (j + 1 < H) down[k] = stepCost(xs[i]!, ys[j]!, xs[i]!, ys[j + 1]!);
    }
  const idx = (p: Point): number => {
    const i = xs.indexOf(Math.round(p.x * 100) / 100);
    const j = ys.indexOf(Math.round(p.y * 100) / 100);
    return i < 0 || j < 0 ? -1 : j * W + i;
  };
  const ways: Way[] = [];
  for (const f of froms) {
    const s0 = idx(f.stub);
    if (s0 < 0) continue;
    // states: a point and the way it was reached
    const dist = new Float64Array(W * H * 4).fill(Infinity);
    const prev = new Int32Array(W * H * 4).fill(-1);
    const heap = new Heap();
    for (let d = 0; d < 4; d++) {
      // leaving a side: straight on, or turning (it cannot go back into its card)
      if (f.dir !== null && d === (f.dir + 2) % 4) continue;
      const c = f.dir === null || d === f.dir ? 0 : BEND;
      dist[s0 * 4 + d] = c;
      heap.push(c, s0 * 4 + d);
    }
    while (heap.size > 0) {
      const [c, st] = heap.pop();
      if (c > dist[st]!) continue;
      const k = st >> 2;
      const d = st & 3;
      const i = k % W;
      const j = (k - i) / W;
      for (let nd = 0; nd < 4; nd++) {
        if (nd === (d + 2) % 4) continue;
        const ni = i + DX[nd]!;
        const nj = j + DY[nd]!;
        if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
        const nk = nj * W + ni;
        const step = nd === 0 ? right[k]! : nd === 2 ? right[nk]! : nd === 1 ? down[k]! : down[nk]!;
        const enter = crossed[nk]! && !crossed[k]! ? ENTER : 0;
        const nc = c + step + enter + (nd === d ? 0 : BEND);
        const ns = nk * 4 + nd;
        if (nc < dist[ns]!) {
          dist[ns] = nc;
          prev[ns] = st;
          heap.push(nc, ns);
        }
      }
    }
    for (const t of tos) {
      const g = idx(t.stub);
      if (g < 0) continue;
      // reaching a side: heading into it, or turning to it at the stub
      let best = -1;
      let bestCost = Infinity;
      for (let d = 0; d < 4; d++) {
        const into = t.dir === null ? d : (t.dir + 2) % 4;
        if (t.dir !== null && d === t.dir) continue;
        const c = dist[g * 4 + d]! + (d === into ? 0 : BEND);
        if (c < bestCost) { bestCost = c; best = g * 4 + d; }
      }
      if (best < 0 || !Number.isFinite(bestCost)) continue;
      const pts: Point[] = [];
      for (let st = best; st >= 0; st = prev[st]!) {
        const k = st >> 2;
        const i = k % W;
        pts.push({ x: xs[i]!, y: ys[(k - i) / W]! });
      }
      pts.reverse();
      ways.push({ from: f, to: t, cost: bestCost, points: simplify([f.anchor, ...pts, t.anchor]) });
    }
  }
  return ways.sort((a, b) => a.cost - b.cost);
}

/** Without repeated points, and without points in the middle of a straight run. */
function simplify(pts: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - p.x) < 0.01 && Math.abs(last.y - p.y) < 0.01) continue;
    const before = out[out.length - 2];
    if (before && last && ((Math.abs(before.x - last.x) < 0.01 && Math.abs(last.x - p.x) < 0.01) || (Math.abs(before.y - last.y) < 0.01 && Math.abs(last.y - p.y) < 0.01))) out.pop();
    out.push(p);
  }
  return out;
}

/** The path through these points, its corners rounded. */
export function roundedPath(pts: readonly Point[], radius = 12): string {
  if (pts.length === 0) return '';
  let d = `M ${pts[0]!.x} ${pts[0]!.y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1]!, pts[i]!, pts[i + 1]!];
    const l1 = Math.hypot(b.x - a.x, b.y - a.y);
    const l2 = Math.hypot(c.x - b.x, c.y - b.y);
    const r = Math.min(radius, l1 / 2, l2 / 2);
    if (r <= 0.01) { d += ` L ${b.x} ${b.y}`; continue; }
    const p = { x: b.x + ((a.x - b.x) / l1) * r, y: b.y + ((a.y - b.y) / l1) * r };
    const q = { x: b.x + ((c.x - b.x) / l2) * r, y: b.y + ((c.y - b.y) / l2) * r };
    d += ` L ${p.x} ${p.y} Q ${b.x} ${b.y} ${q.x} ${q.y}`;
  }
  const z = pts[pts.length - 1]!;
  return `${d} L ${z.x} ${z.y}`;
}

/** The point halfway along these points. */
function halfway(pts: readonly Point[]): Point {
  const lens = pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i]!.x, p.y - pts[i]!.y));
  let left = lens.reduce((t, l) => t + l, 0) / 2;
  for (let i = 0; i < lens.length; i++) {
    if (left <= lens[i]! && lens[i]! > 0) {
      const t = left / lens[i]!;
      return { x: pts[i]!.x + (pts[i + 1]!.x - pts[i]!.x) * t, y: pts[i]!.y + (pts[i + 1]!.y - pts[i]!.y) * t };
    }
    left -= lens[i]!;
  }
  return pts[0] ?? { x: 0, y: 0 };
}

/** Two ways are the same when they leave and reach by the same sides. */
const sameSides = (a: Way, b: Way): boolean => a.from.side === b.from.side && a.to.side === b.to.side;

/** The way a routed arrow takes: the best (`around`), or the best that leaves or reaches by other sides (`around-2`). */
export function pickWay(ways: readonly Way[], route: Route): Way | null {
  const best = ways[0];
  if (!best || route !== 'around-2') return best ?? null;
  // another way: by other sides at both ends if there is one, else at one
  const both = ways.find((w) => w.from.side !== best.from.side && w.to.side !== best.to.side && w.cost < best.cost * 3 + ENTER);
  return both ?? ways.find((w) => !sameSides(w, best)) ?? best;
}

const cache = new Map<string, EdgeGeometry | null>();

/** Where an arrow set to go around the cards runs (null when it is not, or an end has nowhere to be). */
export function routedGeometry(canvas: Canvas, e: CanvasEdge): EdgeGeometry | null {
  const route = routeOf(e as unknown as Record<string, unknown>);
  if (route === 'curve') return null;
  const endOf = (end: 'from' | 'to'): (RouteEnd & { id?: string }) | null => {
    const id = end === 'from' ? e.fromNode : e.toNode;
    if (typeof id === 'string') {
      const n = canvas.nodes.find((x) => x.id === id);
      return n ? { node: n, id } : null;
    }
    const x = end === 'from' ? e.fromX : e.toX;
    const y = end === 'from' ? e.fromY : e.toY;
    return typeof x === 'number' && typeof y === 'number' ? { at: { x, y } } : null;
  };
  const a = endOf('from');
  const b = endOf('to');
  if (!a || !b) return null;
  // cards only: a group is a frame around cards, and an arrow may cross into it
  const others = canvas.nodes.filter((n: CanvasNode) => n.type !== 'group' && n.id !== a.id && n.id !== b.id);
  const box = (r: RouteEnd): string => ('node' in r ? `${r.node.x},${r.node.y},${r.node.width},${r.node.height}` : `${r.at.x},${r.at.y}`);
  const key = `${route}|${box(a)}|${box(b)}|${others.map((n) => `${n.x},${n.y},${n.width},${n.height}`).join(';')}`;
  if (cache.has(key)) return cache.get(key)!;
  const way = pickWay(waysAround(a, b, others), route);
  const geo: EdgeGeometry | null = way
    ? { from: { ...way.from.anchor, side: way.from.side }, to: { ...way.to.anchor, side: way.to.side }, d: roundedPath(way.points), mid: halfway(way.points) }
    : null;
  if (cache.size > 400) cache.delete(cache.keys().next().value as string);
  cache.set(key, geo);
  return geo;
}
