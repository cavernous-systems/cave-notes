import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import type { Controller } from '../controller';
import { type DrawerPane, drawerPane } from '../layout';
import { Icon } from './icons';
import { IndexBars } from './IndexBars';
import { MenuItem, Popover } from './Overlays';
import { AddButton, drawerPanes } from './PhoneMenu';
import { Links, Outline } from './RightSidebar';
import { FindPane, PreviewPane } from './RecordPanes';
import { SearchPanel } from './SearchPanel';
import { TreeView } from './TreeView';

/** The less common things about the page list: other kinds of files, what is hidden from it, and what was deleted. */
function ListMenu({ ctl }: { ctl: Controller }): JSX.Element {
  const [open, setOpen] = useState(false);
  const config = !!ctl.activeConfig.value;
  const docs = ctl.activeDocs.value;
  const run = (fn: () => void) => (): void => { setOpen(false); fn(); };
  return (
    <div class="menu-anchor">
      <button class={`icon-button ${open ? 'active' : ''}`} title="More for this list" aria-label="More for this list" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="3" cy="8" r="1.5" fill="currentColor" /><circle cx="8" cy="8" r="1.5" fill="currentColor" /><circle cx="13" cy="8" r="1.5" fill="currentColor" /></svg>
      </button>
      <Popover open={open} onClose={() => setOpen(false)}>
        {!docs && <MenuItem icon="canvas" label="New canvas…" onClick={run(() => void ctl.newCanvas())} />}
        {!docs && <MenuItem icon="table" label="New view…" onClick={run(() => void ctl.newViewFile())} />}
        {!docs && ctl.caps.softKeyboard && <MenuItem icon="trash" label="Recently deleted…" onClick={run(() => void ctl.openRecentlyDeleted())} />}
        {!config && (
          <>
            <div class="menu-separator" />
            <MenuItem icon="templates" label={ctl.showTemplates.value ? 'Hide unlisted files and templates' : 'Show unlisted files and templates'} onClick={run(() => ctl.toggleTemplates())} />
            <MenuItem icon="folder" label="Open workspace config folder" onClick={run(() => void ctl.openConfigFolder())} />
            <MenuItem icon="star" label="Workspace preferences…" onClick={run(() => ctl.openWorkspacePreferences())} />
          </>
        )}
      </Popover>
    </div>
  );
}

/** The list of pages, or the search in its place, with the button for a new page over it. */
export function PagesPane({ ctl, rootKey, onClose }: { ctl: Controller; rootKey: string; /** none when the list fills the screen */ onClose?: () => void }): JSX.Element {
  const searching = ctl.searchOpen.value;
  return (
    <div class="phone-pages">
      <div class="drawer-head">
        <strong>{searching ? 'Search' : 'All pages'}</strong>
        {!searching && <ListMenu ctl={ctl} />}
        {(onClose || searching) && (
          <button class="icon-button" aria-label={searching ? 'Close search' : 'Close'} title="Close" onClick={() => { if (searching) ctl.showFiles(); onClose?.(); }}>
            <Icon name="close" size={16} />
          </button>
        )}
      </div>
      {searching ? <SearchPanel ctl={ctl} /> : <TreeView key={rootKey} ctl={ctl} />}
      <IndexBars ctl={ctl} />
      {!searching && <AddButton ctl={ctl} />}
    </div>
  );
}

const TITLES: Record<Exclude<DrawerPane, 'pages'>, string> = { outline: 'Contents', links: 'Links', preview: 'Preview', find: 'Find' };

/**
 * The one overlay a narrow window (a phone) has for what is a sidebar on a wide one. It shows one thing at a time: the pages
 * (from the button in the top bar), or the contents or links of the open page or the records of its views (from the More menu).
 */
export function MobileDrawer({ ctl, rootKey }: { ctl: Controller; rootKey: string }): JSX.Element {
  const has = drawerPanes(ctl);
  const want = drawerPane.value;
  const pane: DrawerPane = want === 'outline' ? (has.outline ? want : 'pages') : want === 'links' ? (has.links ? want : 'pages') : want === 'preview' || want === 'find' ? (has.records ? want : 'pages') : 'pages';
  const close = (): void => {
    if (ctl.settings.value.showLeft) ctl.toggleLeft();
  };
  /** after what was tapped has had its effect, the drawer goes (unless the tap only changed something inside it) */
  const closeAfter = (e: Event): void => {
    if ((e.target as HTMLElement).closest('button, a, [role="menuitem"]')) setTimeout(close, 0);
  };
  if (pane === 'pages') {
    return (
      <div class="mobile-drawer">
        <PagesPane ctl={ctl} rootKey={rootKey} onClose={close} />
      </div>
    );
  }
  return (
    <div class="mobile-drawer">
      <div class="drawer-head">
        <strong>{pane === 'outline' && has.canvas ? 'Objects' : TITLES[pane]}</strong>
        <button class="icon-button" aria-label="Close" title="Close" onClick={close}>
          <Icon name="close" size={16} />
        </button>
      </div>
      <div class="right-body drawer-body" onClick={pane === 'outline' || pane === 'links' ? closeAfter : undefined}>
        {pane === 'outline' ? <Outline ctl={ctl} /> : pane === 'links' ? <Links ctl={ctl} /> : pane === 'preview' ? <PreviewPane ctl={ctl} /> : <FindPane ctl={ctl} />}
      </div>
    </div>
  );
}
