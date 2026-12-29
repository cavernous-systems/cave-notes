import { CanvasView, boundsOf, drawHtml, drawSvg, type Canvas, type LinkNode, type PictureData, type SvgDrawing } from '@cave-notes/ui-canvas';
import type { Controller } from '../controller';
import { drawMermaidOnce } from '../diagrams/mermaid';
import { createCanvasHost } from './host';

/**
 * A canvas as a file: it is drawn once more, off screen, at 100% with every card filled in (the one on the screen only fills in
 * what is near), and that drawing is written as SVG or HTML. PNG and JPEG are made from the SVG, so all of them look the same.
 */

export type Theme = 'light' | 'dark';
export interface CanvasDrawing {
  /** `background: false` leaves the ground of the canvas see-through (the cards stay solid, so they can be read on anything) */
  svg(background: boolean): SvgDrawing;
  html(background: boolean): string;
  /** pictures of the canvas that could not be read */
  missing: number;
  destroy(): void;
}

/** More pixels than this in one direction, or altogether, a browser cannot draw (or not without running out of memory). */
const MOST_SIDE = 16000;
const MOST_PIXELS = 100_000_000;
/** The scale a drawing can really be made at. */
export const possibleScale = (d: { width: number; height: number }, wanted: number): number => Math.min(wanted, MOST_SIDE / d.width, MOST_SIDE / d.height, Math.sqrt(MOST_PIXELS / (d.width * d.height)));

/** The app's colours in a theme, whichever is on: read off with the theme switched for a moment (nothing is painted in between). */
function themeVars(theme: Theme): Array<[string, string]> {
  const root = document.documentElement;
  const was = root.dataset.theme;
  try {
    root.dataset.theme = theme;
    const out: Array<[string, string]> = [];
    root.computedStyleMap().forEach((v, k) => { if (k.startsWith('--')) out.push([k, v.toString()]); });
    return out;
  } finally {
    if (was === undefined) delete root.dataset.theme;
    else root.dataset.theme = was;
  }
}

const loaded = (src: string): Promise<HTMLImageElement | null> => new Promise((done) => {
  const img = new Image();
  img.onload = () => done(img);
  img.onerror = () => done(null);
  img.src = src;
});

function onSurface(img: HTMLImageElement, width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(width));
  c.height = Math.max(1, Math.round(height));
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return [c, ctx];
}

/**
 * A picture to put in the file. One that is much larger than it is shown is made smaller (`shown`: the longest side it has on the
 * canvas; 3 times that is kept, for print), and one of a kind that drawing programs do not read becomes a PNG.
 */
async function pictureOf(ctl: Controller, url: string, shown: number): Promise<PictureData | null> {
  const data = url.startsWith('data:') ? url : await ctl.pictureData(url);
  const img = data ? await loaded(data) : null;
  if (!data || !img) return null;
  const [width, height] = [img.naturalWidth || 300, img.naturalHeight || 150];
  if (/^data:image\/svg/.test(data)) return { data, width, height };
  const k = shown > 0 ? Math.min(1, (shown * 3) / Math.max(width, height)) : 1;
  const jpeg = /^data:image\/jpeg/.test(data);
  if ((jpeg || /^data:image\/png/.test(data)) && (k > 0.8 || data.length < 300_000)) return { data, width, height };
  const [c] = onSurface(img, width * k, height * k);
  return { data: jpeg ? c.toDataURL('image/jpeg', 0.9) : c.toDataURL('image/png'), width, height };
}

export async function drawCanvas(ctl: Controller, canvas: Canvas, theme: Theme, title: string): Promise<CanvasDrawing> {
  const stage = document.createElement('div');
  stage.className = 'cm-canvas-wrap';
  stage.setAttribute('aria-hidden', 'true');
  stage.inert = true;
  const all = boundsOf([...canvas.nodes, ...canvas.edges.flatMap((e) => [[e.fromX, e.fromY], [e.toX, e.toY]].flatMap(([x, y]) => (typeof x === 'number' && typeof y === 'number' ? [{ x, y, width: 0, height: 0 }] : [])))]) ?? { x: 0, y: 0, width: 1, height: 1 };
  for (const [k, v] of themeVars(theme)) stage.style.setProperty(k, v);
  Object.assign(stage.style, { position: 'fixed', left: '-100000px', top: '0', width: `${all.width + 200}px`, height: `${all.height + 200}px`, colorScheme: theme, color: 'var(--window-fg)', pointerEvents: 'none', contain: 'layout style' });
  document.body.append(stage);
  const work: Array<Promise<unknown>> = [];
  const host = createCanvasHost(ctl, { later: (p) => work.push(p), diagram: (el, source) => work.push(drawMermaidOnce(el, source, theme === 'dark')) });
  const { pref: _pref, ...plain } = host;
  const view = new CanvasView(stage, { ...plain, onChange: () => {} }, canvas, { readOnly: true, zoomBar: false });
  const destroy = (): void => { view.destroy(); stage.remove(); };
  try {
    view.setViewport({ x: 100 - all.x, y: 100 - all.y, zoom: 1 });
    // a page that was read can hold a diagram, which is drawn after that
    for (let done = 0; done < work.length; ) { done = work.length; await Promise.allSettled(work); }
    await document.fonts.ready;
    const root = view.root;
    // no room for scroll bars: they would push the text aside in a file that has none
    for (const el of root.querySelectorAll<HTMLElement>('.cv-body, .cv-page-preview')) el.style.setProperty('scrollbar-width', 'none');
    // the address a link card goes to
    for (const n of canvas.nodes) if (n.type === 'link' && /^https?:/i.test((n as LinkNode).url)) root.querySelector<HTMLElement>(`[data-node="${CSS.escape(n.id)}"]`)!.dataset.exportUrl = (n as LinkNode).url;

    const wanted = new Map<string, number>(); // address → the longest side it is shown at
    const want = (src: string | null, el: Element): void => {
      const r = el.getBoundingClientRect();
      if (src) wanted.set(src, Math.max(wanted.get(src) ?? 0, r.width, r.height));
    };
    const pictures = new Map<string, PictureData>();
    const images = [...root.querySelectorAll('img')];
    // a picture has its size only once it is there
    await Promise.all(images.map((img) => (img.complete ? null : new Promise((done) => { img.onload = img.onerror = done; setTimeout(done, 15000); }))));
    for (const img of images) want(img.getAttribute('src'), img);
    const tiled = new Set<string>();
    for (const el of root.querySelectorAll<HTMLElement>('[data-node][data-image]')) {
      const src = /^url\("?(.*?)"?\)$/.exec(el.style.getPropertyValue('--cv-img'))?.[1]?.replace(/\\(.)/g, '$1') ?? null;
      want(src, el);
      if (src && el.style.getPropertyValue('--cv-img-repeat') === 'repeat') tiled.add(src);
    }
    let missing = 0;
    for (const [src, shown] of wanted) {
      const p = await pictureOf(ctl, src, tiled.has(src) ? 0 : shown);
      if (p) pictures.set(src, p);
      else missing++;
    }
    const ground = getComputedStyle(root).backgroundColor;
    // a card is a see-through tint of the ground: without the ground, each card is given a piece of it of its own
    const look = (background: boolean): { background: string | null; under: string | null } => (background ? { background: ground, under: null } : { background: null, under: ground });
    const svg = (background: boolean): SvgDrawing => drawSvg(root, { ...look(background), pictures, title });
    return { svg, html: (background) => drawHtml(root, { ...look(background), bounds: svg(background), pictures, title }), missing, destroy };
  } catch (e) {
    destroy();
    throw e;
  }
}

export const svgAddress = (svg: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** The pixels of a drawing: a PNG, or a JPEG (which has no see-through parts: they would be black, so give it a background). */
export async function rasterize(d: SvgDrawing, kind: 'png' | 'jpg', scale: number): Promise<Uint8Array> {
  const img = await loaded(svgAddress(d.svg));
  if (!img) throw new Error('The canvas could not be drawn as a picture.');
  const k = possibleScale(d, scale);
  const [c] = onSurface(img, d.width * k, d.height * k);
  const blob = await new Promise<Blob | null>((done) => c.toBlob(done, kind === 'png' ? 'image/png' : 'image/jpeg', 0.92));
  if (!blob) throw new Error('The picture is too large to make. Choose a smaller size.');
  return new Uint8Array(await blob.arrayBuffer());
}
