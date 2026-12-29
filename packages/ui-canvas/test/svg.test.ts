// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { dashes, escapeXml, polygonPoints, radius, readColor } from '../src/svg';

describe('a canvas as SVG', () => {
  it('writes colours the way every SVG program reads them', () => {
    expect(readColor('rgb(53, 132, 228)')).toEqual({ hex: '#3584e4', alpha: 1 });
    expect(readColor('rgba(255, 255, 255, 0.07)')).toEqual({ hex: '#ffffff', alpha: 0.07 });
    expect(readColor('color(srgb 0.5 0 1 / 0.25)')).toEqual({ hex: '#8000ff', alpha: 0.25 });
    expect(readColor('transparent')?.alpha).toBe(0);
    expect(readColor('var(--x)')).toBeNull();
  });
  it('puts the corners of a shape in its box', () => {
    expect(polygonPoints('polygon(50% 0px, 100% 50%, 50% 100%, 0px 50%)', { x: 10, y: 20, width: 200, height: 100 })).toBe('110,20 210,70 110,120 10,70');
    expect(polygonPoints('none', { x: 0, y: 0, width: 1, height: 1 })).toBeNull();
  });
  it('rounds corners as a browser does', () => {
    expect(radius('8px', { width: 100, height: 50 })).toEqual([8, 8]);
    expect(radius('50%', { width: 100, height: 50 })).toEqual([50, 25]);
    expect(radius('9999px', { width: 100, height: 50 })).toEqual([25, 25]);
  });
  it('draws dashed and dotted borders', () => {
    expect(dashes('solid', 2)).toBe('');
    expect(dashes('dashed', 2)).toContain('stroke-dasharray="6 4"');
    expect(dashes('dotted', 4)).toContain('stroke-linecap="round"');
  });
  it('writes any text safely', () => {
    expect(escapeXml('a <b> & "c"\u0000\u0008')).toBe('a &lt;b&gt; &amp; &quot;c&quot;');
  });
});
