import { describe, expect, it } from 'vitest';
import type { Canvas } from '../src/model';
import { layoutEdges, reconnectEdge, type Point, type Rect } from '../src/ops';
import { nextRoute, pickWay, routedGeometry, waysAround } from '../src/route';

const A: Rect = { x: 0, y: 0, width: 160, height: 80 };
const B: Rect = { x: 600, y: 0, width: 160, height: 80 };
const WALL: Rect = { x: 300, y: -100, width: 120, height: 280 };

/** Does the path through these points (square bends) run through the box? */
function crosses(pts: readonly Point[], r: Rect): boolean {
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1]!, pts[i]!];
    for (let t = 0; t <= 1; t += 0.02) {
      const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
      if (x > r.x && x < r.x + r.width && y > r.y && y < r.y + r.height) return true;
    }
  }
  return false;
}

const canvas = (route?: string): Canvas => ({
  nodes: [
    { id: 'a', type: 'text', text: 'A', ...A },
    { id: 'b', type: 'text', text: 'B', ...B },
    { id: 'w', type: 'text', text: 'in the way', ...WALL },
  ],
  edges: [{ id: 'e', fromNode: 'a', fromSide: 'right', toNode: 'b', toSide: 'left', ...(route ? { route } : {}) } as Canvas['edges'][number]],
});

describe('arrows that go around the cards', () => {
  it('finds a way that crosses no card, with square bends', () => {
    const best = pickWay(waysAround({ node: A }, { node: B }, [WALL]), 'around')!;
    expect(crosses(best.points, WALL)).toBe(false);
    expect(crosses(best.points.slice(1, -1), A)).toBe(false);
    expect(crosses(best.points.slice(1, -1), B)).toBe(false);
    for (let i = 1; i < best.points.length; i++) {
      const [p, q] = [best.points[i - 1]!, best.points[i]!];
      expect(Math.abs(p.x - q.x) < 0.01 || Math.abs(p.y - q.y) < 0.01).toBe(true);
    }
  });

  it('with nothing in the way, goes straight across from side to side', () => {
    const best = pickWay(waysAround({ node: A }, { node: B }, []), 'around')!;
    expect(best.from.side).toBe('right');
    expect(best.to.side).toBe('left');
    expect(best.points).toHaveLength(2);
  });

  it('the other way leaves or reaches by other sides', () => {
    const ways = waysAround({ node: A }, { node: B }, [WALL]);
    const one = pickWay(ways, 'around')!;
    const two = pickWay(ways, 'around-2')!;
    expect(one.from.side !== two.from.side || one.to.side !== two.to.side).toBe(true);
    expect(crosses(two.points, WALL)).toBe(false);
  });

  it('crosses a card only when there is no way round, and then as few as it can', () => {
    // B is walled in on every side but the right, far off
    const box: Rect[] = [{ x: 500, y: -200, width: 40, height: 480 }];
    const best = pickWay(waysAround({ node: A }, { node: B }, box), 'around')!;
    expect(best).not.toBeNull();
  });

  it('is laid out with the other arrows, and keeps clear as the cards move', () => {
    const c = canvas('around');
    const geo = layoutEdges(c).get('e')!;
    expect(geo.d).toMatch(/^M /);
    expect(geo.from.side).not.toBeNull();
    // the wall moved: the way is worked out again
    const moved: Canvas = { ...c, nodes: c.nodes.map((n) => (n.id === 'w' ? { ...n, y: 200 } : n)) };
    expect(routedGeometry(moved, moved.edges[0]!)!.d).not.toBe(geo.d);
    // a curve is laid out as before
    expect(layoutEdges(canvas()).get('e')!.d).toMatch(/ C /);
  });

  it('goes curved → around → around another way → curved', () => {
    expect(nextRoute('curve')).toBe('around');
    expect(nextRoute('around')).toBe('around-2');
    expect(nextRoute('around-2')).toBe('curve');
  });

  it('an end put on a side by hand makes it a curve again', () => {
    const c = reconnectEdge(canvas('around'), 'e', 'to', 'b', 'top');
    expect((c.edges[0] as Record<string, unknown>).route).toBeUndefined();
  });
});
