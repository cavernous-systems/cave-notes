import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import type { Controller } from '../controller';
import { addAside, type DrawerPane, drawerPane } from '../layout';
import { Icon } from './icons';
import { MenuItem, Popover } from './Overlays';
import { PluginsMenu } from './PluginsMenu';
import { viewPanesApply } from './RecordPanes';

/** Which panes of the drawer have something in them for the open page. */
export function drawerPanes(ctl: Controller): { outline: boolean; links: boolean; records: boolean; canvas: boolean } {
  const path = ctl.current.value?.path ?? '';
  // a canvas has no headings: its outline lists the objects on it
  const canvas = !!ctl.canvasView.value && /\.canvas$/i.test(path);
  // Preview and Find are about a view: on a view file, or a page with views on it
  const viewFile = /\.view$/i.test(path);
  return {
    canvas,
    outline: !viewFile && (canvas || ctl.outline.value.length > 0),
    links: !viewFile && !ctl.activeConfig.value && ctl.links.value.filter((l) => !(l.kind === 'page' && l.target === '')).length + ctl.backlinks.value.length > 0,
    records: viewFile || viewPanesApply(ctl),
  };
}

/** Open the drawer at one of its panes. */
export function openDrawer(ctl: Controller, pane: DrawerPane): void {
  drawerPane.value = pane;
  if (pane !== 'pages') ctl.setRightTab(pane);
  if (!ctl.settings.value.showLeft) ctl.toggleLeft();
}

/**
 * The top bar's buttons in a narrow window: search, the page list, and one menu for everything that is needed less often.
 * What can be done with the open page comes first in it, then what is about the whole app.
 */
export function PhoneButtons({ ctl }: { ctl: Controller }): JSX.Element {
  // the plugins have a menu of their own, in the same place
  const [open, setOpen] = useState<'menu' | 'page' | null>(null);
  const asked = ctl.pluginsMenu.value !== null;
  const cur = ctl.current.value;
  const docs = ctl.activeDocs.value;
  const config = !!ctl.activeConfig.value;
  const waiting = ctl.waitingCount();
  const has = drawerPanes(ctl);
  const blocked = !ctl.indexFresh.value; // renaming and moving wait for the index, as in the page's own menu
  const s = ctl.settings.value;
  const page = cur?.exists ? cur.path : null;
  const close = (): void => { setOpen(null); ctl.pluginsMenu.value = null; };
  const run = (fn: () => void) => (): void => { close(); fn(); };
  const drawerOpen = s.showLeft && !!cur && drawerPane.value === 'pages';
  const listOpen = drawerOpen && !ctl.searchOpen.value;
  const searching = ctl.searchOpen.value && (drawerOpen || !cur);
  return (
    <>
      {(!config || docs) && (
        <button class={`icon-button ${searching ? 'active' : ''}`} title="Search" aria-label="Search" aria-pressed={searching} onClick={() => { if (cur) openDrawer(ctl, 'pages'); ctl.openSearch(); }}>
          <Icon name="search" />
        </button>
      )}
      {cur && (
        <button
          class={`icon-button ${listOpen ? 'active' : ''}`}
          title="All pages"
          aria-label="All pages"
          aria-pressed={listOpen}
          onClick={() => {
            if (listOpen) return ctl.toggleLeft();
            ctl.showFiles();
            openDrawer(ctl, 'pages');
          }}
        >
          <Icon name="list" />
        </button>
      )}
      <div class="menu-anchor">
        <button class={`icon-button ${open || asked ? 'active' : ''}`} title="More" aria-label="More" aria-haspopup="menu" aria-expanded={!!open || asked} onClick={() => { if (open || asked) return close(); if (s.showLeft) ctl.toggleLeft(); setOpen('menu'); }}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="3" r="1.5" fill="currentColor" /><circle cx="8" cy="8" r="1.5" fill="currentColor" /><circle cx="8" cy="13" r="1.5" fill="currentColor" /></svg>
          {waiting > 0 && <span class="dot" aria-hidden="true" />}
        </button>
        <Popover open={asked} onClose={close}>
          <PluginsMenu ctl={ctl} close={close} />
        </Popover>
        <Popover open={open === 'page' && !!page} onClose={close}>
          <div class="phone-menu">
            <MenuItem icon="back" label="Back" onClick={() => setOpen('menu')} />
            <div class="menu-separator" />
            {!docs && <MenuItem icon="tag" label="Properties…" onClick={run(() => { ctl.dialog.value = { kind: 'page-props', path: page! }; })} />}
            {!docs && <MenuItem icon="copy" label="Duplicate" onClick={run(() => void ctl.duplicatePages([page!]))} />}
            {!docs && <MenuItem icon="history" label="Earlier versions…" onClick={run(() => ctl.openHistory())} />}
            {ctl.canShowSource(page ?? '') && <MenuItem icon="code" label={ctl.sourceView.value ? 'Show as a page' : 'Show as Markdown'} onClick={run(() => ctl.toggleSourceView())} />}
            {ctl.slideMode.value && <MenuItem icon="presentation" label="Preview slides…" onClick={run(() => ctl.openPresentation(false))} />}
            {ctl.caps.exportDocuments && <MenuItem icon="file-down" label="Export page…" onClick={run(() => ctl.openExport())} />}
          </div>
        </Popover>
        <Popover open={open === 'menu'} onClose={close}>
          <div class="phone-menu">
            {page && (
              <>
                <div class="phone-text-size" role="group" aria-label="Text size">
                  <span>Text size</span>
                  <button class="icon-button" aria-label="Smaller text" disabled={ctl.zoom <= 0.5} onClick={() => ctl.zoomStep(-1)}>A−</button>
                  <button class="icon-button" aria-label={`Text size ${Math.round(ctl.zoom * 100)}%, back to 100%`} onClick={() => ctl.setZoom(1)}>{Math.round(ctl.zoom * 100)}%</button>
                  <button class="icon-button" aria-label="Larger text" disabled={ctl.zoom >= 3} onClick={() => ctl.zoomStep(1)}>A+</button>
                </div>
                {has.outline && <MenuItem icon="outline" label={has.canvas ? 'Objects' : 'Contents'} onClick={run(() => openDrawer(ctl, 'outline'))} />}
                {has.links && <MenuItem icon="link" label="Links" onClick={run(() => openDrawer(ctl, 'links'))} />}
                {has.records && <MenuItem icon="page" label="Preview a record" onClick={run(() => openDrawer(ctl, 'preview'))} />}
                {has.records && <MenuItem icon="search" label="Find in this view" onClick={run(() => openDrawer(ctl, 'find'))} />}
                {!docs && <MenuItem icon="rename" label="Rename…" disabled={blocked} onClick={run(() => void ctl.renamePage(page))} />}
                {!docs && <MenuItem icon="folder" label="Move to…" disabled={blocked} onClick={run(() => ctl.openTransfer([page], 'move'))} />}
                {(!docs || ctl.canShowSource(page)) && <MenuItem icon="page" label="More for this page…" onClick={() => setOpen('page')} />}
                {!docs && <MenuItem icon="trash" label="Delete" destructive onClick={run(() => void ctl.deletePage(page))} />}
                <div class="menu-separator" />
              </>
            )}
            <MenuItem icon="cave" label="Tabs and workspaces…" shortcut={ctl.tabs.value.length > 1 ? String(ctl.tabs.value.length) : undefined} onClick={run(() => { ctl.tabSwitcherOpen.value = true; })} />
            <MenuItem icon="history" label="History and undo…" onClick={run(() => ctl.openActivity())} />
            <MenuItem icon="zap" label="Plugins…" shortcut={waiting > 0 ? `${waiting} waiting` : undefined} onClick={() => { void ctl.refreshPlugins(); setOpen(null); ctl.pluginsMenu.value = ''; }} />
            <div class="menu-separator" />
            {(ctl.people.value.length > 0 || ctl.inbox.value.length > 0) && <MenuItem workspaceIcon="inbox" label="Inbox…" shortcut={ctl.inboxNew.value > 0 ? `${ctl.inboxNew.value} new` : undefined} onClick={run(() => ctl.openInbox())} />}
            {ctl.people.value.length > 0 && <MenuItem icon="history" label="Recent Changes…" shortcut={ctl.unread.value.size > 0 ? `${ctl.unread.value.size} new` : undefined} onClick={run(() => ctl.openChanges())} />}
            <MenuItem icon="rename" label={ctl.settings.value.me ? `Writing as ${ctl.settings.value.me}…` : 'People…'} onClick={run(() => ctl.openPeople())} />
            <MenuItem icon="menu" label="Preferences…" onClick={run(() => ctl.openPreferences())} />
            <MenuItem icon="help" label="Help" onClick={run(() => ctl.openHelp('docs'))} />
          </div>
        </Popover>
      </div>
    </>
  );
}

/** The round button over the page (and over the page list): a new page, from anywhere, in one tap. */
export function AddButton({ ctl, aside = false }: { ctl: Controller; /** it slides away while the page is scrolled down */ aside?: boolean }): JSX.Element | null {
  if (!ctl.workspace.value || ctl.activeDocs.value || ctl.activeSingle.value || ctl.typingMode()) return null;
  return (
    <button class={`phone-add ${aside && addAside.value ? 'aside' : ''}`} title="New page" aria-label="New page" onClick={() => void ctl.newPage()}>
      <Icon name="plus" size={24} />
    </button>
  );
}
