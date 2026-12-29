/**
 * A canvas as a drawing of its own: what a `CanvasView` has drawn, read off the screen and written as SVG. Cards, borders,
 * arrows and pictures become shapes, and every line of text becomes text at the place it has on the screen, so the file looks the
 * same in a browser and can be changed in a drawing program (no HTML inside, which those do not show).
 *
 * The view has to be laid out (in the document, not `display: none`), at 100%, with every card near its window (cards far
 * outside it are not filled in).
 */

export interface PictureData { /** a `data:` address */ data: string; width: number; height: number }
export interface SvgDrawing {
  svg: string;
  width: number;
  height: number;
  /** where the drawing starts on the canvas */
  x: number;
  y: number;
  /** how many cards have more in them than shows (it is cut off here, where the canvas scrolls) */
  cut: number;
}

type Box = { x: number; y: number; width: number; height: number };

export const escapeXml = (s: string): string =>
  // eslint-disable-next-line no-control-regex
  s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (n: number): string => String(Math.round(n * 100) / 100);

/** A computed colour as `#rrggbb` and how opaque it is; null when it cannot be read. Drawing programs do not know `rgba()` or `color()`. */
export function readColor(css: string): { hex: string; alpha: number } | null {
  const hex = (r: number, g: number, b: number): string => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
  const alphaOf = (s: string | undefined): number => (s === undefined ? 1 : Math.max(0, Math.min(1, s.endsWith('%') ? parseFloat(s) / 100 : parseFloat(s))));
  const c = css.trim();
  let m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(c);
  if (m) return { hex: hex(+m[1]!, +m[2]!, +m[3]!), alpha: alphaOf(m[4]) };
  m = /^color\(srgb\s+([\d.e+-]+)\s+([\d.e+-]+)\s+([\d.e+-]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/.exec(c);
  if (m) return { hex: hex(+m[1]! * 255, +m[2]! * 255, +m[3]! * 255), alpha: alphaOf(m[4]) };
  m = /^#([0-9a-f]{6})$/i.exec(c);
  if (m) return { hex: c.toLowerCase(), alpha: 1 };
  return c === 'transparent' ? { hex: '#000000', alpha: 0 } : null;
}

/** `fill="#…" fill-opacity="…"` (or stroke); `none` when nothing would be seen. */
function paint(kind: 'fill' | 'stroke', css: string): string {
  const c = readColor(css);
  if (!c || c.alpha === 0) return `${kind}="none"`;
  return `${kind}="${c.hex}"${c.alpha < 1 ? ` ${kind}-opacity="${num(c.alpha)}"` : ''}`;
}
const seen = (css: string): boolean => (readColor(css)?.alpha ?? 0) > 0;

/** The points of a computed `polygon(50% 0px, …)` in a box. */
export function polygonPoints(clip: string, b: Box): string | null {
  const m = /^polygon\((.*)\)$/.exec(clip.trim());
  if (!m) return null;
  const at = (v: string, size: number): number => (v.endsWith('%') ? (parseFloat(v) / 100) * size : parseFloat(v));
  return m[1]!.split(',').map((p) => {
    const [x, y] = p.trim().split(/\s+/);
    return `${num(b.x + at(x!, b.width))},${num(b.y + at(y!, b.height))}`;
  }).join(' ');
}

/** The dashes of a CSS border, as a line of SVG has them. */
export const dashes = (style: string, w: number): string =>
  style === 'dashed' ? ` stroke-dasharray="${num(w * (w < 3 ? 3 : 2))} ${num(w * 2)}"` : style === 'dotted' ? ` stroke-dasharray="0 ${num(w * 2)}" stroke-linecap="round"` : '';

interface Line { chars: Array<{ c: string; left: number; right: number }>; top: number; height: number }

class Writer {
  readonly defs: string[] = [];
  readonly out: string[] = [];
  cut = 0;
  private ids = 0;
  private readonly markers = new Map<string, string>();
  private readonly measure = document.createElement('canvas').getContext('2d');
  private x0 = Infinity;
  private y0 = Infinity;
  private x1 = -Infinity;
  private y1 = -Infinity;

  constructor(private readonly origin: { x: number; y: number }, private readonly pictures: ReadonlyMap<string, PictureData>, private readonly prefix = '') {}

  /** The drawing must hold this. */
  reach(b: Box, out = 0): void {
    this.x0 = Math.min(this.x0, b.x - out);
    this.y0 = Math.min(this.y0, b.y - out);
    this.x1 = Math.max(this.x1, b.x + b.width + out);
    this.y1 = Math.max(this.y1, b.y + b.height + out);
  }
  bounds(pad: number): Box {
    if (this.x0 > this.x1) return { x: 0, y: 0, width: 1, height: 1 };
    const [x, y] = [Math.floor(this.x0 - pad), Math.floor(this.y0 - pad)];
    return { x, y, width: Math.ceil(this.x1 + pad) - x, height: Math.ceil(this.y1 + pad) - y };
  }

  private id(kind: string): string {
    return `${this.prefix}${kind}${++this.ids}`;
  }
  /** Where something on the screen is on the canvas. */
  box(r: DOMRect): Box {
    return { x: r.left - this.origin.x, y: r.top - this.origin.y, width: r.width, height: r.height };
  }
  private clip(shape: string): string {
    const id = this.id('c');
    this.defs.push(`<clipPath id="${id}">${shape}</clipPath>`);
    return `clip-path="url(#${id})"`;
  }

  // ---- arrows

  /** An arrowhead in a colour. Each end has its own: `context-stroke` and `auto-start-reverse` are only known to browsers. */
  private marker(css: string, end: 'start' | 'end'): string {
    const key = `${end} ${css}`;
    let id = this.markers.get(key);
    if (!id) {
      this.markers.set(key, (id = this.id('a')));
      const d = end === 'end' ? 'M 0 0 L 10 5 L 0 10 z' : 'M 10 0 L 0 5 L 10 10 z';
      this.defs.push(`<marker id="${id}" viewBox="0 0 10 10" refX="${end === 'end' ? 9 : 1}" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="${d}" ${paint('fill', css)}/></marker>`);
    }
    return `marker-${end}="url(#${id})"`;
  }

  edges(layer: Element): void {
    for (const g of layer.querySelectorAll<SVGGElement>('.cv-edge')) {
      const line = g.querySelector<SVGPathElement>('.cv-edge-line');
      if (line) {
        const cs = getComputedStyle(line);
        const w = parseFloat(cs.strokeWidth) || 2;
        const dash = line.getAttribute('stroke-dasharray');
        const b = line.getBBox();
        this.reach(b, line.hasAttribute('marker-end') || line.hasAttribute('marker-start') ? w * 4 : w / 2);
        this.out.push(`<path d="${escapeXml(line.getAttribute('d') ?? '')}" fill="none" ${paint('stroke', cs.stroke)} stroke-width="${num(w)}"${dash ? ` stroke-dasharray="${escapeXml(dash)}"` : ''}${line.getAttribute('stroke-linecap') ? ' stroke-linecap="round"' : ''}${line.hasAttribute('marker-start') ? ` ${this.marker(cs.stroke, 'start')}` : ''}${line.hasAttribute('marker-end') ? ` ${this.marker(cs.stroke, 'end')}` : ''}/>`);
      }
      const label = g.querySelector<SVGTextElement>('.cv-edge-label');
      if (label) {
        const cs = getComputedStyle(label);
        const b = this.box(label.getBoundingClientRect());
        this.reach(b, 4);
        this.out.push(`<text x="${num(b.x + b.width / 2)}" y="${num(this.baseline(b.y, b.height, cs))}" text-anchor="middle" ${this.font(cs)} ${paint('fill', cs.fill)} ${paint('stroke', cs.stroke)} stroke-width="6" stroke-linejoin="round" style="paint-order:stroke">${escapeXml(label.textContent ?? '')}</text>`);
      }
    }
  }

  // ---- cards

  /** A card's shape: its fill, the picture behind it and its border; `under` is a solid colour to lay beneath it. */
  shape(el: HTMLElement, under: string | null): void {
    const cs = getComputedStyle(el);
    const b = this.box(el.getBoundingClientRect());
    this.reach(b);
    if (el.classList.contains('cv-shape-poly')) {
      // drawn as on the screen: the polygon in the border's colour, and a smaller one on it
      const outer = polygonPoints(cs.clipPath, b);
      const before = getComputedStyle(el, '::before');
      const inset = parseFloat(before.top) || 0;
      const ib = { x: b.x + inset, y: b.y + inset, width: Math.max(0, b.width - 2 * inset), height: Math.max(0, b.height - 2 * inset) };
      const inner = polygonPoints(before.clipPath === 'none' ? cs.clipPath : before.clipPath, ib);
      if (outer && under) this.out.push(`<polygon points="${outer}" ${paint('fill', under)}/>`);
      if (outer && inset > 0) this.out.push(`<polygon points="${outer}" ${paint('fill', cs.backgroundColor)}/>`);
      if (inner) {
        this.out.push(`<polygon points="${inner}" ${paint('fill', before.backgroundColor)}/>`);
        this.behind(before, ib, `<polygon points="${inner}"/>`);
      }
      return;
    }
    const [rx, ry] = radius(cs.borderTopLeftRadius, b);
    if (under) this.out.push(`<rect ${rect(b, rx, ry)} ${paint('fill', under)}/>`);
    this.out.push(`<rect ${rect(b, rx, ry)} ${paint('fill', cs.backgroundColor)}/>`);
    this.behind(cs, b, `<rect ${rect(b, rx, ry)}/>`);
    const w = parseFloat(cs.borderTopWidth) || 0;
    if (w > 0 && cs.borderTopStyle !== 'none') {
      const ib = { x: b.x + w / 2, y: b.y + w / 2, width: Math.max(0, b.width - w), height: Math.max(0, b.height - w) };
      this.out.push(`<rect ${rect(ib, Math.max(0, rx - w / 2), Math.max(0, ry - w / 2))} fill="none" ${paint('stroke', cs.borderTopColor)} stroke-width="${num(w)}"${dashes(cs.borderTopStyle, w)}/>`);
    }
  }

  /** The picture behind a card, cut to its shape. */
  private behind(cs: CSSStyleDeclaration, b: Box, shape: string): void {
    const src = /^url\("?(.*?)"?\)$/.exec(cs.backgroundImage)?.[1];
    const pic = src ? this.pictures.get(src.replace(/\\(.)/g, '$1')) : undefined;
    if (!pic) return;
    if (cs.backgroundRepeat === 'repeat') {
      const id = this.id('p');
      // tiles go out from the middle of the card
      const [x, y] = [b.x + (b.width - pic.width) / 2, b.y + (b.height - pic.height) / 2];
      this.defs.push(`<pattern id="${id}" patternUnits="userSpaceOnUse" x="${num(x)}" y="${num(y)}" width="${num(pic.width)}" height="${num(pic.height)}"><image width="${num(pic.width)}" height="${num(pic.height)}" xlink:href="${escapeXml(pic.data)}"/></pattern>`);
      this.out.push(shape.replace('/>', ` fill="url(#${id})"/>`));
      return;
    }
    this.out.push(`<g ${this.clip(shape)}><image ${rect(b)} preserveAspectRatio="xMidYMid ${cs.backgroundSize === 'contain' ? 'meet' : 'slice'}" xlink:href="${escapeXml(pic.data)}"/></g>`);
  }

  /** What is in a card: boxes, pictures, diagrams and text, in the order they are written. */
  content(el: HTMLElement): void {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || el.matches('.cv-expand, .cv-handle, .cv-port')) return;
    if (el instanceof HTMLImageElement) return this.picture(el, cs);
    const opacity = parseFloat(cs.opacity);
    if (opacity === 0) return;
    let ends = '';
    const open = (tag: string, end: string): void => { this.out.push(tag); ends = end + ends; };
    if (opacity < 1) open(`<g opacity="${num(opacity)}">`, '</g>');
    this.boxes(el, cs);
    const cut = (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1);
    if (cut) {
      const b = this.box(el.getBoundingClientRect());
      const [rx, ry] = radius(cs.borderTopLeftRadius, b);
      open(`<g ${this.clip(`<rect ${rect(b, rx, ry)}/>`)}>`, '</g>');
      if (el.scrollHeight > el.clientHeight + 4 && el.matches('.cv-body, .cv-page-preview')) this.cut++;
    }
    const url = el.dataset.url;
    if (url && /^https?:/i.test(url)) open(`<a xlink:href="${escapeXml(url)}" target="_blank">`, '</a>');
    if (cs.display === 'list-item' && cs.listStyleType !== 'none') this.bullet(el, cs);
    for (const child of el.childNodes) {
      if (child instanceof Text) this.text(child, el, cs);
      else if (child instanceof HTMLElement) this.content(child);
      else if (child instanceof SVGSVGElement) this.drawing(child);
    }
    if (ends) this.out.push(ends);
  }

  private boxes(el: HTMLElement, cs: CSSStyleDeclaration): void {
    const sides = (['Top', 'Right', 'Bottom', 'Left'] as const).map((s) => ({ w: cs[`border${s}Style`] === 'none' ? 0 : parseFloat(cs[`border${s}Width`]) || 0, color: cs[`border${s}Color`], style: cs[`border${s}Style`] }));
    const bordered = sides.some((s) => s.w > 0 && seen(s.color));
    if (!seen(cs.backgroundColor) && !bordered) return;
    // words in a line can be broken over several boxes
    for (const r of cs.display === 'inline' ? el.getClientRects() : [el.getBoundingClientRect()]) {
      const b = this.box(r);
      if (b.width === 0 || b.height === 0) continue;
      const [rx, ry] = radius(cs.borderTopLeftRadius, b);
      if (seen(cs.backgroundColor)) {
        // a tab: round at the top only
        const tab = rx > 0 && cs.borderBottomLeftRadius === '0px';
        const shape = tab ? `path d="M ${num(b.x)} ${num(b.y + b.height)} v ${num(ry - b.height)} q 0 ${num(-ry)} ${num(rx)} ${num(-ry)} h ${num(b.width - 2 * rx)} q ${num(rx)} 0 ${num(rx)} ${num(ry)} v ${num(b.height - ry)} z"` : `rect ${rect(b, rx, ry)}`;
        this.out.push(`<${shape} ${paint('fill', cs.backgroundColor)}/>`);
      }
      if (!bordered) continue;
      const [t, ri, bo, l] = sides as [typeof sides[0], typeof sides[0], typeof sides[0], typeof sides[0]];
      if (sides.every((s) => s.w === t.w && s.color === t.color && s.style === t.style)) {
        this.out.push(`<rect ${rect({ x: b.x + t.w / 2, y: b.y + t.w / 2, width: Math.max(0, b.width - t.w), height: Math.max(0, b.height - t.w) }, Math.max(0, rx - t.w / 2), Math.max(0, ry - t.w / 2))} fill="none" ${paint('stroke', t.color)} stroke-width="${num(t.w)}"${dashes(t.style, t.w)}/>`);
        continue;
      }
      const line = (s: typeof t, x1: number, y1: number, x2: number, y2: number): void => {
        if (s.w > 0 && seen(s.color)) this.out.push(`<path d="M ${num(x1)} ${num(y1)} L ${num(x2)} ${num(y2)}" fill="none" ${paint('stroke', s.color)} stroke-width="${num(s.w)}"${dashes(s.style, s.w)}/>`);
      };
      line(t, b.x, b.y + t.w / 2, b.x + b.width, b.y + t.w / 2);
      line(ri, b.x + b.width - ri.w / 2, b.y, b.x + b.width - ri.w / 2, b.y + b.height);
      line(bo, b.x, b.y + b.height - bo.w / 2, b.x + b.width, b.y + b.height - bo.w / 2);
      line(l, b.x + l.w / 2, b.y, b.x + l.w / 2, b.y + b.height);
    }
  }

  private picture(img: HTMLImageElement, cs: CSSStyleDeclaration): void {
    const pic = this.pictures.get(img.getAttribute('src') ?? '');
    const b = this.box(img.getBoundingClientRect());
    if (!pic) {
      // its name stands in for it, as on the screen
      if (img.alt) this.out.push(`<text x="${num(b.x)}" y="${num(b.y + parseFloat(cs.fontSize))}" ${this.font(cs)} ${paint('fill', cs.color)}>${escapeXml(img.alt)}</text>`);
      return;
    }
    if (b.width === 0 || b.height === 0) return;
    const [rx, ry] = radius(cs.borderTopLeftRadius, b);
    const how = cs.objectFit === 'contain' || cs.objectFit === 'scale-down' ? 'xMidYMid meet' : cs.objectFit === 'cover' ? 'xMidYMid slice' : 'none';
    const image = `<image ${rect(b)} preserveAspectRatio="${how}" xlink:href="${escapeXml(pic.data)}">${img.alt ? `<title>${escapeXml(img.alt)}</title>` : ''}</image>`;
    this.out.push(rx > 0 || how.endsWith('slice') ? `<g ${this.clip(`<rect ${rect(b, rx, ry)}/>`)}>${image}</g>` : image);
  }

  /** A diagram that is SVG already goes in as it is. */
  private drawing(svg: SVGSVGElement): void {
    const b = this.box(svg.getBoundingClientRect());
    if (b.width === 0 || b.height === 0) return;
    const copy = svg.cloneNode(true) as SVGSVGElement;
    if (!copy.hasAttribute('viewBox')) copy.setAttribute('viewBox', `0 0 ${num(b.width)} ${num(b.height)}`);
    for (const k of ['style', 'class']) copy.removeAttribute(k);
    for (const [k, v] of Object.entries(b)) copy.setAttribute(k, num(v));
    this.out.push(new XMLSerializer().serializeToString(copy));
  }

  private bullet(el: HTMLElement, cs: CSSStyleDeclaration): void {
    const range = document.createRange();
    range.selectNodeContents(el);
    const first = range.getClientRects()[0];
    if (!first) return;
    const size = parseFloat(cs.fontSize);
    const at = this.box(first);
    const left = this.box(el.getBoundingClientRect()).x;
    this.out.push(`<circle cx="${num((cs.listStylePosition === 'inside' ? at.x : left) - size * 0.68)}" cy="${num(at.y + at.height / 2 + size * 0.04)}" r="${num(size * 0.18)}" ${paint('fill', cs.color)}/>`);
  }

  // ---- text

  private font(cs: CSSStyleDeclaration): string {
    return `font-family="${escapeXml(cs.fontFamily)}" font-size="${num(parseFloat(cs.fontSize))}"${cs.fontWeight !== '400' ? ` font-weight="${cs.fontWeight}"` : ''}${cs.fontStyle !== 'normal' ? ` font-style="${cs.fontStyle}"` : ''}`;
  }

  /** The line the letters stand on, from the top and the height of the box around them. */
  private baseline(top: number, height: number, cs: CSSStyleDeclaration): number {
    const size = parseFloat(cs.fontSize);
    let [up, down] = [size * 0.93, size * 0.24];
    if (this.measure) {
      this.measure.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const m = this.measure.measureText('x');
      if (m.fontBoundingBoxAscent > 0) [up, down] = [m.fontBoundingBoxAscent, m.fontBoundingBoxDescent];
    }
    return top + (height - up - down) / 2 + up;
  }

  /** The lines a piece of text is broken into, with the place of each letter. */
  private lines(node: Text): Line[] {
    const lines: Line[] = [];
    const range = document.createRange();
    const text = node.data;
    for (let i = 0; i < text.length; ) {
      const n = (text.codePointAt(i) ?? 0) > 0xffff ? 2 : 1;
      range.setStart(node, i);
      range.setEnd(node, i + n);
      const c = text.slice(i, i + n);
      i += n;
      const rects = range.getClientRects();
      const r = rects[rects.length - 1]; // (at a break, the end of the line before comes first)
      let line = lines[lines.length - 1];
      if (!r || r.width === 0) {
        // the parts of one sign (an accent, a family of emoji) have one box between them; spaces at the end of a line have none
        if (line && !/\s/.test(c)) line.chars.push({ c, left: line.chars[line.chars.length - 1]!.right, right: line.chars[line.chars.length - 1]!.right });
        continue;
      }
      const b = this.box(r);
      if (!line || Math.abs(line.top - b.y) > 2) lines.push((line = { chars: [], top: b.y, height: b.height }));
      line.chars.push({ c: /\s/.test(c) ? ' ' : c, left: b.x, right: b.x + b.width });
    }
    return lines;
  }

  private text(node: Text, parent: HTMLElement, cs: CSSStyleDeclaration): void {
    if (node.data.trim() === '') return;
    let lines = this.lines(node);
    // text the screen ends with an ellipsis
    const box = this.box(parent.getBoundingClientRect());
    const ellipsis = (line: Line | undefined, right: number): void => {
      if (!line) return;
      const w = parseFloat(cs.fontSize) * 0.9;
      while (line.chars.length > 0 && line.chars[line.chars.length - 1]!.right + w > right) line.chars.pop();
      const end = line.chars[line.chars.length - 1]?.right ?? box.x;
      line.chars.push({ c: '…', left: end, right: end + w });
    };
    if (cs.textOverflow === 'ellipsis' && parent.scrollWidth > parent.clientWidth) ellipsis(lines[0], box.x + box.width - (parseFloat(cs.paddingRight) || 0));
    else if (cs.webkitLineClamp !== 'none' && cs.webkitLineClamp !== '') {
      const kept = lines.filter((l) => l.top + l.height / 2 < box.y + box.height);
      if (kept.length < lines.length) ellipsis(kept[kept.length - 1], box.x + box.width);
      lines = kept;
    }
    let deco = '';
    for (let e: HTMLElement | null = parent; e && !e.classList.contains('cv-body'); e = e.parentElement) {
      const d = getComputedStyle(e).textDecorationLine;
      if (d && d !== 'none') { deco = ` text-decoration="${d}"`; break; }
    }
    // the soft halo that keeps text readable on a picture
    const halo = cs.textShadow !== 'none' ? /(?:rgba?|color)\([^)]*\)/.exec(cs.textShadow)?.[0] : undefined;
    const rtl = cs.direction === 'rtl';
    const upper = cs.textTransform === 'uppercase';
    for (const l of lines) {
      while (l.chars[l.chars.length - 1]?.c === ' ') l.chars.pop();
      const raw = l.chars.map((x) => x.c).join('');
      if (raw.trim() === '') continue;
      const left = Math.min(...l.chars.map((x) => x.left));
      const right = Math.max(...l.chars.map((x) => x.right));
      // the width it had keeps it in its place where another font has to stand in
      this.out.push(`<text x="${num(rtl ? right : left)}" y="${num(this.baseline(l.top, l.height, cs))}" textLength="${num(right - left)}" lengthAdjust="spacingAndGlyphs"${rtl ? ' direction="rtl"' : ''} ${this.font(cs)} ${paint('fill', cs.color)}${deco}${halo ? ` ${paint('stroke', halo)} stroke-width="4" stroke-linejoin="round" style="paint-order:stroke"` : ''} xml:space="preserve">${escapeXml(upper ? raw.toUpperCase() : raw)}</text>`);
    }
  }
}

const rect = (b: Box, rx = 0, ry = 0): string => `x="${num(b.x)}" y="${num(b.y)}" width="${num(b.width)}" height="${num(b.height)}"${rx > 0 && ry > 0 ? ` rx="${num(rx)}" ry="${num(ry)}"` : ''}`;

/** A computed corner radius (`8px`, `50%`, or more than fits) as the browser draws it. */
export function radius(css: string, b: { width: number; height: number }): [number, number] {
  const [h, v = h] = css.split(' ');
  const px = (s: string, size: number): number => (s.endsWith('%') ? (parseFloat(s) / 100) * size : parseFloat(s)) || 0;
  const [rx, ry] = [px(h!, b.width), px(v!, b.height)];
  const k = Math.min(1, rx > 0 ? b.width / (2 * rx) : 1, ry > 0 ? b.height / (2 * ry) : 1);
  return [rx * k, ry * k];
}

/**
 * The SVG of what a canvas view has drawn. `pictures` are the files behind the addresses it shows; one that is missing is left out.
 * `background` is a computed colour, or null for none; `under` is laid beneath each card (not the groups) then, so that they can be read on anything.
 */
export function drawSvg(root: HTMLElement, opts: { pictures: ReadonlyMap<string, PictureData>; background: string | null; under?: string | null; padding?: number; title?: string }): SvgDrawing {
  const world = root.querySelector<HTMLElement>('.cv-world')!;
  const at = world.getBoundingClientRect();
  const w = new Writer({ x: at.left, y: at.top }, opts.pictures);
  const z = (e: Element): number => parseInt((e as HTMLElement).style.zIndex || '0', 10) || 0;
  for (const el of [...world.children].sort((a, b) => z(a) - z(b))) {
    if (el.classList.contains('cv-edges')) w.edges(el);
    else if (el.classList.contains('cv-group-tabs')) {
      for (const label of el.querySelectorAll<HTMLElement>('.cv-group-label')) {
        if (!label.textContent) continue;
        w.reach(w.box(label.getBoundingClientRect()));
        w.content(label);
      }
    } else if (el instanceof HTMLElement && el.dataset.node !== undefined) {
      const url = el.dataset.exportUrl;
      if (url) w.out.push(`<a xlink:href="${escapeXml(url)}" target="_blank">`);
      const shape = el.querySelector<HTMLElement>(':scope > .cv-shape');
      const body = el.querySelector<HTMLElement>(':scope > .cv-body');
      if (shape) w.shape(shape, el.classList.contains('cv-group') ? null : opts.under ?? null);
      if (body) w.content(body);
      if (url) w.out.push('</a>');
    }
  }
  const b = w.bounds(opts.padding ?? 24);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${b.width}" height="${b.height}" viewBox="${b.x} ${b.y} ${b.width} ${b.height}">${opts.title ? `<title>${escapeXml(opts.title)}</title>` : ''}<defs>${w.defs.join('')}</defs>${opts.background ? `<rect ${rect(b)} ${paint('fill', opts.background)}/>` : ''}\n${w.out.join('\n')}\n</svg>\n`;
  return { svg, width: b.width, height: b.height, x: b.x, y: b.y, cut: w.cut };
}

/** The arrows of one layer of a view alone, as the inside of an `<svg>`; `prefix` keeps its names apart from another layer's. */
export function drawEdges(layer: Element, world: Element, prefix: string): string {
  const at = world.getBoundingClientRect();
  const w = new Writer({ x: at.left, y: at.top }, new Map(), prefix);
  w.edges(layer);
  return `<defs>${w.defs.join('')}</defs>${w.out.join('')}`;
}
