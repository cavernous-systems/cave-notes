import { CANVAS_CSS } from './style';
import { drawEdges, escapeXml, type PictureData } from './svg';

/**
 * A canvas as a web page that stands alone: the cards as they are on the screen, with text that can be selected and searched,
 * links that work, and cards that scroll when there is more in them than fits. It needs nothing from anywhere: pictures are
 * inside it, and its one script only zooms (without it the page is shown at its own size).
 */

/** What is said of each element in a card, when it is not what its parent says already. */
const INHERITED = ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'text-align', 'white-space', 'list-style-type', 'overflow-wrap', 'word-break'];
const OWN: Array<[string, string]> = [['background-color', 'rgba(0, 0, 0, 0)'], ['border-radius', '0px'], ['border-top', ''], ['border-right', ''], ['border-bottom', ''], ['border-left', ''], ['text-decoration-line', 'none'], ['opacity', '1']];

function inlineLook(from: Element, to: HTMLElement): void {
  const cs = getComputedStyle(from);
  const up = getComputedStyle(from.parentElement!);
  for (const p of INHERITED) if (cs.getPropertyValue(p) !== up.getPropertyValue(p) || /^(CODE|PRE|H[1-6]|STRONG|EM|A)$/.test(from.tagName)) to.style.setProperty(p, cs.getPropertyValue(p));
  for (const [p, none] of OWN) {
    const v = cs.getPropertyValue(p);
    if (v !== none && !/^0px |\bnone\b/.test(v)) to.style.setProperty(p, v);
  }
  // (the browser's own margins differ from the app's)
  to.style.setProperty('margin', cs.margin);
  to.style.setProperty('padding', cs.padding);
}

/** A tag of its own for something that was clicked in the app. */
function linked(el: HTMLElement, url: string): void {
  const a = el.ownerDocument.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.style.cssText = `color:inherit;${el.style.cssText};text-decoration:underline`;
  a.append(...el.childNodes);
  el.replaceWith(a);
}

const PAGE_CSS = `
html, body { margin: 0; height: 100%; }
#view { height: 100%; overflow: auto; display: flex; }
#size { position: relative; flex: none; margin: auto; }
.cv-root { transform-origin: 0 0; overflow: visible; min-height: 0; cursor: auto; user-select: text; -webkit-user-select: text; touch-action: auto; background: none; }
.cv-root:active { cursor: auto; }
.cv-text .cv-body, .cv-group-label { cursor: auto; }
.cv-body img { height: auto; }
#zoom { position: fixed; right: 12px; bottom: 12px; display: flex; gap: 4px; }
#zoom[hidden] { display: none; }
#zoom button { min-width: 32px; height: 32px; border: 1px solid rgba(128,128,128,.5); border-radius: 8px; background: #fff; color: #222; font: 14px sans-serif; cursor: pointer; }
@media print { #zoom { display: none; } #view { overflow: visible; } }`;

const SCRIPT = `(function(){var v=document.getElementById('view'),s=document.getElementById('size'),r=s.firstElementChild,b=document.getElementById('zoom'),w=+s.dataset.w,h=+s.dataset.h,k=1;
function to(n,x,y){n=Math.max(.1,Math.min(4,n));if(x==null){x=v.clientWidth/2;y=v.clientHeight/2}var px=(v.scrollLeft+x)/k,py=(v.scrollTop+y)/k;k=n;s.style.width=w*k+'px';s.style.height=h*k+'px';r.style.transform='scale('+k+')';v.scrollLeft=px*k-x;v.scrollTop=py*k-y;b.children[1].textContent=Math.round(k*100)+'%'}
function fit(){to(Math.min(1,v.clientWidth/w,v.clientHeight/h))}
b.children[0].onclick=function(){to(k/1.25)};b.children[1].onclick=function(){to(1)};b.children[2].onclick=function(){to(k*1.25)};b.children[3].onclick=fit;
v.addEventListener('wheel',function(e){if(e.ctrlKey||e.metaKey){e.preventDefault();to(k*Math.exp(-e.deltaY/300),e.clientX,e.clientY)}},{passive:false});
b.hidden=false;fit()})()`;

export function drawHtml(root: HTMLElement, opts: { pictures: ReadonlyMap<string, PictureData>; background: string | null; under?: string | null; title: string; bounds: { x: number; y: number; width: number; height: number } }): string {
  const world = root.querySelector<HTMLElement>('.cv-world')!;
  const copy = world.cloneNode(true) as HTMLElement;
  // the same elements, in the same order, in both
  const [from, to] = [[...world.querySelectorAll('.cv-body *, .cv-group-label')], [...copy.querySelectorAll<HTMLElement>('.cv-body *, .cv-group-label')]];
  from.forEach((el, i) => { if (el instanceof HTMLElement && !el.closest('svg')) inlineLook(el, to[i]!); });

  const picture = (src: string): string | null => opts.pictures.get(src)?.data ?? null;
  for (const img of copy.querySelectorAll('img')) {
    const data = picture(img.getAttribute('src') ?? '');
    if (data) img.src = data;
    else img.removeAttribute('src');
  }
  [...copy.children].forEach((el, i) => {
    if (el.classList.contains('cv-edges')) {
      el.innerHTML = drawEdges(world.children[i]!, world, `e${i}`);
      return;
    }
    if (!(el instanceof HTMLElement) || el.dataset.node === undefined) return;
    const bg = /^url\("?(.*?)"?\)$/.exec(el.style.getPropertyValue('--cv-img'))?.[1];
    if (bg) {
      const data = picture(bg.replace(/\\(.)/g, '$1'));
      if (data) el.style.setProperty('--cv-img', `url("${data}")`);
      else el.style.removeProperty('--cv-img');
    }
    const shape = el.querySelector<HTMLElement>(':scope > .cv-shape');
    if (opts.under && shape && !el.classList.contains('cv-group')) {
      const under = shape.cloneNode() as HTMLElement;
      under.classList.add('cv-under');
      el.prepend(under);
    }
    const url = el.dataset.exportUrl;
    const title = el.querySelector<HTMLElement>('.cv-card-title');
    if (url && title) linked(title, url);
  });
  for (const el of copy.querySelectorAll<HTMLElement>('[data-url]')) if (/^https?:/i.test(el.dataset.url!)) linked(el, el.dataset.url!);
  // names the app uses, that say nothing here (and paths of the workspace)
  for (const el of copy.querySelectorAll<HTMLElement>('*')) {
    for (const k of ['data-node', 'data-tab', 'data-edge', 'data-wiki', 'data-md', 'data-url', 'data-export-url', 'title', 'tabindex', 'draggable']) if (!el.closest('svg')) el.removeAttribute(k);
  }
  for (const el of copy.querySelectorAll<HTMLElement>('.cv-body, .cv-page-preview')) el.style.removeProperty('scrollbar-width');
  const b = opts.bounds;
  copy.style.cssText = `transform:none;left:${-b.x}px;top:${-b.y}px`;

  // the colours of the theme it was drawn in
  const cs = getComputedStyle(root);
  const vars = new Set([...CANVAS_CSS.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]!).filter((v) => !/^--cv-(?!border|edge|card)/.test(v)));
  const look = [...vars].flatMap((v) => { const x = cs.getPropertyValue(v).trim(); return x ? [`${v}:${x}`] : []; });
  const css = `${CANVAS_CSS}${PAGE_CSS}\n.cv-root{${[...look, `color:${cs.color}`, `font-family:${cs.fontFamily}`, `font-size:${cs.fontSize}`, `line-height:${cs.lineHeight}`].join(';')}}\nbody{background:${opts.background ?? 'transparent'}}${opts.under ? `\n.cv-under{background:${opts.under} !important;border-color:transparent !important}.cv-under::before{content:none !important}` : ''}`;
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeXml(opts.title)}</title>
<style>${css.replace(/<\//g, '<\\/')}</style>
</head>
<body>
<div id="view"><div id="size" data-w="${b.width}" data-h="${b.height}" style="width:${b.width}px;height:${b.height}px"><div class="cv-root cv-readonly" style="width:${b.width}px;height:${b.height}px">${copy.outerHTML}</div></div></div>
<div id="zoom" hidden><button aria-label="Zoom out">−</button><button aria-label="Back to 100%">100%</button><button aria-label="Zoom in">+</button><button>Show all</button></div>
<script>${SCRIPT}</script>
</body>
</html>
`;
}
