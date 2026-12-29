import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Controller } from '../controller';
import { DialogHost, PermissionHost, Switch } from './Dialogs';
import { EditorPane } from './EditorPane';
import { narrow, sidebarFit, viewportWidth } from '../layout';
import { HeaderBar } from './HeaderBar';
import { MobileDrawer } from './MobileDrawer';
import { IndexBars } from './IndexBars';
import { Icon } from './icons';
import { BusyHost } from './BusyHost';
import { FileMenuHost, PageMenuHost } from './PageMenu';
import { StatusPage, Toasts } from './Overlays';
import { RightSidebar } from './RightSidebar';
import { SearchPanel } from './SearchPanel';
import { watchScrollShadows } from '../scrollShadows';
import { SidebarToolbar } from './SidebarToolbar';
import { TreeView } from './TreeView';

function Resizer({ ctl, side }: { ctl: Controller; side: 'left' | 'right' }): JSX.Element {
  const drag = useRef<{ x: number; w: number } | null>(null);
  const clamp = (v: number): number => Math.max(200, Math.min(520, v));
  return (
    <div
      class="resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label={side === 'left' ? 'Resize page sidebar' : 'Resize outline sidebar'}
      onPointerDown={(e) => {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        const s = ctl.settings.value;
        drag.current = { x: e.clientX, w: side === 'left' ? s.leftWidth : s.rightWidth };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const delta = side === 'left' ? e.clientX - d.x : d.x - e.clientX;
        const s = ctl.settings.value;
        ctl.settings.value = { ...s, ...(side === 'left' ? { leftWidth: clamp(d.w + delta) } : { rightWidth: clamp(d.w + delta) }) };
      }}
      onPointerUp={() => {
        drag.current = null;
        const s = ctl.settings.value;
        ctl.setWidths(s.leftWidth, s.rightWidth);
      }}
      onKeyDown={(e) => {
        const s = ctl.settings.value;
        const step = e.key === 'ArrowLeft' ? -16 : e.key === 'ArrowRight' ? 16 : 0;
        if (!step) return;
        e.preventDefault();
        const d = side === 'left' ? step : -step;
        ctl.setWidths(side === 'left' ? clamp(s.leftWidth + d) : s.leftWidth, side === 'right' ? clamp(s.rightWidth + d) : s.rightWidth);
      }}
    />
  );
}

/** The home screen of a new installation: what the app may do by itself. Nothing is changed until Done; leaving it keeps it all off, except updates of the app. */
function Setup({ ctl }: { ctl: Controller }): JSX.Element {
  const [a, setA] = useState({ appUpdates: true, pluginUpdates: false, js: false, programs: false });
  const set = (k: keyof typeof a) => (v: boolean): void => setA({ ...a, [k]: v });
  return (
    <div class="welcome">
      <div class="status-page setup">
        <Icon name="cave" size={72} class="status-icon" />
        <h1>Welcome to Cave Notes</h1>
        <p>{ctl.caps.softKeyboard ? 'Two quick choices. You can change them later in Preferences.' : 'Choose what it may do by itself. You can change all of this later in Preferences.'}</p>
        <section>
          <h3 class="look-h">Updates</h3>
          {ctl.caps.appUpdates && <Switch label={ctl.caps.windows ? 'Update Cave Notes automatically' : 'Look for new versions of Cave Notes'} hint={ctl.caps.windows ? 'Looks for a new version about once a day.' : 'About once a day. You download and install it yourself.'} checked={a.appUpdates} onChange={set('appUpdates')} />}
          <Switch label="Update plugins automatically" hint="Looks in the plugin store once a day. An update that wants to do something new asks you first." checked={a.pluginUpdates} onChange={set('pluginUpdates')} />
        </section>
        {(ctl.caps.scriptRules || ctl.caps.shell) && <section>
          <h3 class="look-h">Permissions for plugins and automations</h3>
          {ctl.caps.scriptRules && <Switch label="Run JavaScript" hint="Some plugins need it. Scripts can change the page they work on, and nothing else." checked={a.js} onChange={set('js')} />}
          {ctl.caps.shell && <Switch label="Run programs on this computer" hint="Few plugins need it. Each program still asks you first." checked={a.programs} onChange={set('programs')} />}
        </section>}
        <div class="dialog-actions">
          <button type="button" class="pill-button large" onClick={() => void ctl.finishSetup(null)}>Skip</button>
          <button type="button" class="pill-button suggested large" onClick={() => void ctl.finishSetup(a)}>Done</button>
        </div>
      </div>
    </div>
  );
}

function Welcome({ ctl }: { ctl: Controller }): JSX.Element {
  const recent = ctl.workspaceChoices();
  const phone = ctl.caps.softKeyboard;
  return (
    <div class="welcome">
      <StatusPage icon="cave" title="Cave Notes" description={phone ? 'Where should your notes be kept? Start a new notebook, or open a folder that has notes in it already.' : 'Notes as pages in folders. Open a folder to use as your workspace; every page is a Markdown file and every sub-page lives in a folder of the same name.'}>
        {phone && <button class="pill-button suggested large" onClick={() => ctl.newNotebook()}>Start a new notebook</button>}
        <button class={`pill-button large ${phone ? '' : 'suggested'}`} onClick={() => void ctl.chooseWorkspace()}>
          {phone ? 'Open a folder…' : 'Open Folder…'}
        </button>
        {recent.length > 0 && (
          <div class="recent">
            <h3>{phone ? 'Your notebooks and folders' : 'Workspaces'}</h3>
            <div class="recent-list">
              {recent.map((r) => (
                <div key={r} class="recent-item">
                  <button class="recent-row" onClick={() => void ctl.openWorkspace(r)}>
                    <Icon name="cave" />
                    <span class="recent-name">{r.split('/').pop() || r}</span>
                    <span class="recent-path">{r}</span>
                  </button>
                  <button class="icon-button small recent-remove" title="Remove from list" aria-label={`Remove ${r.split('/').pop() || r} from the list`} onClick={() => ctl.removeFromList(r)}>
                    <Icon name="close" size={14} />
                  </button>
                  <button class="icon-button small recent-remove" title="Stop using this folder as a workspace…" aria-label={`Stop using ${r.split('/').pop() || r} as a workspace`} onClick={() => void ctl.removeWorkspace(r)}>
                    <Icon name="trash" size={14} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </StatusPage>
    </div>
  );
}

export function App({ ctl }: { ctl: Controller }): JSX.Element {
  const ws = ctl.workspace.value;
  const s = ctl.settings.value;
  const isNarrow = narrow.value;
  // as columns, only the sidebars that leave the page room; as drawers (a phone) they all stay
  const fit = sidebarFit(viewportWidth.value, s.showLeft, s.showRight, s.leftWidth, s.rightWidth);
  // (with no page open a narrow window shows the page list itself, in place of the page: see EditorPane)
  const showLeft = isNarrow ? s.showLeft && !!ctl.current.value : fit.left;
  // (a narrow window has no right sidebar: its outline and links are panes of the one drawer)
  const showRight = isNarrow ? false : fit.right;

  useEffect(() => watchScrollShadows(), []);
  // a workspace was opened instead of answering the setup screen: that is leaving it
  useEffect(() => {
    if (ws && !ws.docs && !s.setupDone) void ctl.finishSetup(null);
  }, [ws?.root, s.setupDone]);
  // what came with the workspace by sync and waits for the person
  useEffect(() => void ctl.refreshArrivals(true), [ws?.root]);
  // plugin updates that come by themselves (when they are on): soon after a workspace opens, then hourly to see if a day has passed
  useEffect(() => {
    const first = setTimeout(() => void ctl.pluginTick(), 5000);
    const every = setInterval(() => void ctl.pluginTick(), 60 * 60_000);
    return () => { clearTimeout(first); clearInterval(every); };
  }, [ws?.root]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void ctl.flush();
      }
      // Ctrl+F finds in the page wherever the keyboard is; inside the editor itself its own key does it
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f' && !(e.target as HTMLElement)?.closest?.('.cm-editor, .modal, [role=dialog]') && ctl.findInPage()) {
        e.preventDefault();
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        ctl.openSearch();
      }
      if (e.altKey && !mod && !e.shiftKey && e.code === 'KeyZ') {
        e.preventDefault();
        ctl.toggleWrapCode();
      }
      // Alt+1 … Alt+8 show the first … eighth tab, Alt+9 the last one, as in a browser
      if (e.altKey && !mod && !e.shiftKey && /^Digit[1-9]$/.test(e.code)) {
        e.preventDefault();
        ctl.selectTabNumber(Number(e.code.slice(5)));
      }
      if (e.altKey && !mod && e.code === 'KeyW') {
        e.preventDefault();
        ctl.altSwitchStep(e.shiftKey ? -1 : 1);
      }
      if (e.key === 'F6' && !e.altKey && !mod) {
        e.preventDefault();
        ctl.toggleTreeEditorFocus();
      }
      if (e.ctrlKey && e.key === 'Tab') {
        e.preventDefault();
        ctl.cycleTab(e.shiftKey ? -1 : 1);
      }
      if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !(e.target as HTMLElement)?.closest?.('input, textarea')) {
        e.preventDefault();
        void ctl.stepHistory(e.key === 'ArrowLeft' ? -1 : 1);
      }
      if (e.key === 'F2' && !(e.target as HTMLElement)?.closest?.('.tree') && ctl.tree.selected) {
        e.preventDefault();
        void ctl.renamePage(ctl.tree.selected);
      }
    };
    // Alt+W keeps cycling while Alt is held; letting go of Alt settles on the tab it reached
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.key === 'Alt') ctl.altSwitchEnd();
    };
    const onBlur = (): void => ctl.altSwitchEnd();
    // the extra mouse buttons: back and forward, as in a browser
    const onMouse = (e: MouseEvent): void => {
      if (e.button === 3 || e.button === 4) {
        e.preventDefault();
        void ctl.stepHistory(e.button === 3 ? -1 : 1);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('mouseup', onMouse);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('mouseup', onMouse);
    };
  }, [ctl]);

  return (
    <div class="window">
      <HeaderBar ctl={ctl} />
      {ctl.quick.value ? (
        <div class="panes">
          <main class="content">
            <EditorPane ctl={ctl} />
          </main>
        </div>
      ) : !ws ? (
        ctl.caps.pluginStore && !s.setupDone ? <Setup ctl={ctl} /> : <Welcome ctl={ctl} />
      ) : (
        <div class="panes">
          {isNarrow && showLeft && !ctl.activeSingle.value && <div class="scrim" onClick={() => ctl.toggleLeft()} />}
          {showLeft && !ctl.activeSingle.value && (
            <>
              <aside
                class={`sidebar left ${isNarrow ? 'drawer' : ''}`}
                tabIndex={-1}
                onKeyDown={(e) => {
                  // typing anywhere in the pages pane (not only in the tree itself) opens the tree's find box
                  const t = e.target as HTMLElement;
                  if (e.defaultPrevented || ctl.searchOpen.value || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || e.key === ' ') return;
                  if (t.closest('input, textarea, select, [contenteditable=true], button')) return;
                  e.preventDefault();
                  ctl.openTreeFind(e.key);
                }}
                style={isNarrow ? undefined : { width: `${s.leftWidth}px` }} aria-label={isNarrow ? 'Pages' : 'Pages'}>
                {isNarrow ? (
                  <MobileDrawer ctl={ctl} rootKey={ws.root} />
                ) : (
                  <>
                    <SidebarToolbar ctl={ctl} />
                    {ctl.searchOpen.value ? <SearchPanel ctl={ctl} /> : <TreeView key={ws.root} ctl={ctl} />}
                    <IndexBars ctl={ctl} />
                  </>
                )}
              </aside>
              {!isNarrow && <Resizer ctl={ctl} side="left" />}
            </>
          )}
          <main class="content">
            <EditorPane ctl={ctl} />
          </main>
          {showRight && (
            <>
              {!isNarrow && <Resizer ctl={ctl} side="right" />}
              <aside class={`sidebar right ${isNarrow ? 'drawer' : ''}`} style={isNarrow ? undefined : { width: `${s.rightWidth}px` }} aria-label="Outline and links">
                <RightSidebar ctl={ctl} />
              </aside>
            </>
          )}
        </div>
      )}
      <PageMenuHost ctl={ctl} />
      <BusyHost ctl={ctl} />
      <FileMenuHost ctl={ctl} />
      <Toasts ctl={ctl} />
      <DialogHost ctl={ctl} />
      <PermissionHost ctl={ctl} />
    </div>
  );
}
