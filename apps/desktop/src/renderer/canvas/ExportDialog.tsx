import { copyFragment } from '@cave-notes/ui-canvas';
import type { JSX } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Modal } from '../components/Dialogs';
import type { Controller, DialogSpec } from '../controller';
import { drawCanvas, possibleScale, rasterize, svgAddress, type CanvasDrawing } from './exportCanvas';

type Format = 'png' | 'jpg' | 'svg' | 'html';
interface Choices { format: Format; scale: number; colors: 'screen' | 'light' | 'dark'; background: boolean }
const KEY = 'cave-notes.canvas.export';
const FORMATS: Array<[Format, string]> = [['png', 'PNG picture (.png)'], ['jpg', 'JPG picture (.jpg)'], ['svg', 'SVG drawing (.svg)'], ['html', 'Web page (.html)']];
const ABOUT: Record<Format, string> = {
  png: 'For documents, chats and slides.',
  jpg: 'Smaller files when there are photos on the canvas.',
  svg: 'Stays sharp at any size, and can be changed in a drawing program such as Inkscape.',
  html: 'One file that opens in any browser, with text to select, links to follow and buttons to zoom.',
};

/** How it was exported last. */
function remembered(): Choices {
  const c: Choices = { format: 'png', scale: 2, colors: 'screen', background: true };
  try {
    const was = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Choices>;
    if (FORMATS.some(([f]) => f === was.format)) c.format = was.format!;
    if ([1, 2, 3, 4].includes(was.scale!)) c.scale = was.scale!;
    if (was.colors === 'light' || was.colors === 'dark') c.colors = was.colors;
    if (was.background === false) c.background = false;
  } catch { /* as if never exported */ }
  return c;
}

/** Export a canvas: the kind of file and how it looks, with a preview of the result. */
export function CanvasExportDialog({ ctl, d }: { ctl: Controller; d: Extract<DialogSpec, { kind: 'canvas-export' }> }): JSX.Element {
  const [c, setC] = useState(remembered);
  const picked = useMemo(() => copyFragment(d.canvas, d.selected), []);
  const some = picked.nodes.length + picked.edges.length > 0;
  const [only, setOnly] = useState(d.selection && some);
  const [drawing, setDrawing] = useState<CanvasDrawing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const theme = c.colors === 'screen' ? (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark') : c.colors;
  useEffect(() => {
    let live = true;
    let mine: CanvasDrawing | null = null;
    setDrawing(null);
    setError(null);
    drawCanvas(ctl, only ? { ...d.canvas, ...picked } : d.canvas, theme, d.title).then(
      (x) => { if (live) setDrawing((mine = x)); else x.destroy(); },
      (e: unknown) => live && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => { live = false; mine?.destroy(); };
  }, [theme, only]);

  const ground = c.background || c.format === 'jpg'; // JPEG has no see-through parts
  const svg = useMemo(() => drawing?.svg(ground) ?? null, [drawing, ground]);
  const pixels = (scale: number): string => {
    if (!svg) return '';
    const k = possibleScale(svg, scale);
    return ` (${Math.round(svg.width * k)} × ${Math.round(svg.height * k)})`;
  };
  const raster = c.format === 'png' || c.format === 'jpg';
  const smaller = raster && !!svg && possibleScale(svg, c.scale) < c.scale;
  const go = async (): Promise<void> => {
    if (!drawing || !svg) return;
    setBusy(true);
    setError(null);
    try {
      localStorage.setItem(KEY, JSON.stringify(c));
      const data = c.format === 'svg' ? svg.svg : c.format === 'html' ? drawing.html(ground) : await rasterize(svg, c.format, c.scale);
      if (await ctl.saveCanvas({ data, title: d.title, extension: c.format })) return; // (it says where, in a dialog of its own)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  const field = (label: string, control: JSX.Element): JSX.Element => <label class="pref-field"><span class="pref-label">{label}</span>{control}</label>;
  const valueOf = (e: Event): string => (e.currentTarget as HTMLSelectElement).value;
  const cards = (n: number): string => (n === 1 ? '1 card has' : `${n} cards have`);
  return (
    <Modal title="Export Canvas" onClose={() => ctl.closeDialog()} full>
      <div class="export-body">
        <div class="export-controls">
          {field('Format', (
            <select data-canvas-format aria-label="Format" value={c.format} onChange={(e) => setC({ ...c, format: valueOf(e) as Format })}>
              {FORMATS.map(([f, name]) => <option key={f} value={f}>{name}</option>)}
            </select>
          ))}
          <p class="pref-hint">{ABOUT[c.format]}</p>
          {raster && field('Size', (
            <select data-canvas-scale aria-label="Size" value={c.scale} onChange={(e) => setC({ ...c, scale: Number(valueOf(e)) })}>
              {([[1, 'Small'], [2, 'Normal'], [3, 'Large'], [4, 'Very large']] as const).map(([k, name]) => <option key={k} value={k}>{name}{pixels(k)}</option>)}
            </select>
          ))}
          {field('Colours', (
            <select data-canvas-colors aria-label="Colours" value={c.colors} onChange={(e) => setC({ ...c, colors: valueOf(e) as Choices['colors'] })}>
              <option value="screen">As on the screen</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          ))}
          <label class="csv-option"><input type="checkbox" data-canvas-background checked={ground} disabled={c.format === 'jpg'} onChange={(e) => setC({ ...c, background: (e.currentTarget as HTMLInputElement).checked })} /> Background{c.format === 'jpg' ? ' (JPG always has one)' : ''}</label>
          {some && <label class="csv-option"><input type="checkbox" data-canvas-selection checked={only} onChange={(e) => setOnly((e.currentTarget as HTMLInputElement).checked)} /> Only what is selected</label>}
          {smaller && <p class="pref-hint">This canvas is too big for that size, so the picture is made as large as it can be.</p>}
          {svg && svg.cut > 0 && <p class="pref-hint" data-canvas-cut>{cards(svg.cut)} more text than fits. {c.format === 'html' ? 'It can be scrolled in the web page.' : 'Only what shows is exported; make the card taller to include it all.'}</p>}
          {drawing && drawing.missing > 0 && <p class="pref-hint" data-canvas-missing>{drawing.missing === 1 ? 'A picture on this canvas could not be read.' : `${drawing.missing} pictures on this canvas could not be read.`}</p>}
          {error && <p class="field-error" role="alert">{error}</p>}
        </div>
        <div class={`export-preview canvas-preview ${ground ? '' : 'clear'}`}>
          {svg ? <img data-canvas-preview src={svgAddress(svg.svg)} alt="Preview of the exported canvas" /> : !error && <p class="pref-hint" role="status">Drawing the canvas…</p>}
        </div>
      </div>
      <div class="dialog-actions">
        <button class="pill-button" onClick={() => ctl.closeDialog()}>Cancel</button>
        <button class="pill-button suggested" data-canvas-export disabled={busy || !svg} onClick={() => void go()}>{busy ? 'Exporting…' : 'Export…'}</button>
      </div>
    </Modal>
  );
}
