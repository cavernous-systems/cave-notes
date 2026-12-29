import { describe, expect, it } from 'vitest';
import { resized } from '../src/view';

const box = { x: 100, y: 100, width: 200, height: 100 };

describe('resizing with Shift (shape) and Ctrl (middle)', () => {
  it('Shift on a corner keeps the shape, led by the axis that moved more', () => {
    expect(resized(box, 'se', 100, 10)).toEqual({ x: 100, y: 100, width: 300, height: 110 });
    expect(resized(box, 'se', 100, 10, 0, { ratio: true })).toEqual({ x: 100, y: 100, width: 300, height: 150 });
    expect(resized(box, 'se', 10, 100, 0, { ratio: true })).toEqual({ x: 100, y: 100, width: 400, height: 200 });
    // the corner opposite stays
    expect(resized(box, 'nw', -100, 0, 0, { ratio: true })).toEqual({ x: 0, y: 50, width: 300, height: 150 });
  });

  it('Shift on a side grows the other way too, about its middle', () => {
    expect(resized(box, 'e', 200, 0, 0, { ratio: true })).toEqual({ x: 100, y: 50, width: 400, height: 200 });
    expect(resized(box, 's', 0, 50, 0, { ratio: true })).toEqual({ x: 50, y: 100, width: 300, height: 150 });
  });

  it('Ctrl keeps the middle where it is', () => {
    expect(resized(box, 'e', 50, 0, 0, { center: true })).toEqual({ x: 50, y: 100, width: 300, height: 100 });
    expect(resized(box, 'se', 50, 20, 0, { center: true })).toEqual({ x: 50, y: 80, width: 300, height: 140 });
    expect(resized(box, 'se', 100, 0, 0, { ratio: true, center: true })).toEqual({ x: 0, y: 50, width: 400, height: 200 });
  });

  it('snaps the dragged side to the grid', () => {
    // dragged 37 to the right: the right side lands on 340 (a step of 20)
    expect(resized(box, 'e', 37, 0, 20, { center: true })).toEqual({ x: 60, y: 100, width: 280, height: 100 });
    const r = resized(box, 'se', 37, 0, 20, { ratio: true });
    expect(r.x + r.width).toBe(340);
    expect(r.width / r.height).toBeCloseTo(2);
  });

  it('never makes it smaller than a grid step', () => {
    const r = resized(box, 'se', -500, -500, 20, { ratio: true });
    expect(Math.min(r.width, r.height)).toBeGreaterThanOrEqual(20);
    expect(r.width / r.height).toBeCloseTo(2);
    const c = resized(box, 'e', -500, 0, 20, { center: true });
    expect(c.width).toBe(20);
    expect(c.x + c.width / 2).toBe(200);
  });
});
