import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { PluginInfo } from '../../shared/api';
import type { Controller } from '../controller';
import { MenuItem } from './Overlays';

/** The words on a plugin's menu line. */
function pluginLabel(ctl: Controller, p: PluginInfo): string {
  return ctl.isPluginOff(p) ? `${p.label} (off: click to turn on)` : p.label;
}

/** Does the text of the search box match a plugin? Every word of it must be in the name. */
export function pluginMatches(p: PluginInfo, q: string): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = `${p.label} ${p.id}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

/**
 * The inside of the Plugins menu: a search box, the plugins of this workspace, a line, then the ones
 * installed for the whole app by name, and the ways into the Plugins window.
 */
export function PluginsMenu({ ctl, close }: { ctl: Controller; close: () => void }): JSX.Element {
  // opened from “Try it”: with the plugin's name in the search box
  const [q, setQ] = useState(ctl.pluginsMenu.peek() ?? '');
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => box.current?.focus(), []);
  // what another workspace offers is not installed here: it is in the Plugins window (Automations), not in this menu
  const all = ctl.plugins.value.filter((p) => !p.pending);
  const shown = all.filter((p) => pluginMatches(p, q));
  const mine = shown.filter((p) => p.origin !== 'default');
  const shipped = shown.filter((p) => p.origin === 'default');
  const run = (p: PluginInfo): void => {
    close();
    void ctl.runPlugin(p);
  };
  const item = (p: PluginInfo): JSX.Element => <MenuItem key={p.id} icon={ctl.isPluginOff(p) ? 'zap-off' : 'zap'} workspaceIcon={ctl.isPluginOff(p) ? null : (p.icon ?? null)} label={pluginLabel(ctl, p)} onClick={() => run(p)} />;
  if (!ctl.workspace.value || ctl.workspace.value.docs) {
    return (
      <div class="plugins-menu">
        <div class="plugin-none">Open a workspace or a file to use and add plugins.</div>
        <div class="menu-separator" />
        <MenuItem icon="folder" label="Open Folder…" onClick={() => { close(); void ctl.chooseWorkspace(); }} />
      </div>
    );
  }
  return (
    <div class="plugins-menu">
      <input
        ref={box}
        class="plugin-search"
        type="search"
        placeholder="Search plugins"
        aria-label="Search plugins"
        value={q}
        onInput={(e) => setQ((e.currentTarget as HTMLInputElement).value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && shown[0]) {
            e.preventDefault();
            run(shown[0]);
          } else if (e.key === 'Escape') {
            close();
          }
        }}
      />
      <div class="plugin-items" role="group" aria-label="Plugins">
        {mine.map(item)}
        {mine.length > 0 && shipped.length > 0 && <div class="menu-separator" />}
        {shipped.map(item)}
        {shown.length === 0 && <div class="plugin-none">{all.length === 0 ? (ctl.caps.pluginStore ? 'No plugins yet. Browse has some to start with.' : 'No plugins yet.') : 'No plugin matches.'}</div>}
      </div>
      <div class="menu-separator" />
      {ctl.updatesWaiting.value.size > 0 && <MenuItem icon="info" label="A plugin update needs your OK…" onClick={() => { close(); void ctl.openPlugins('installed'); }} />}
      {ctl.caps.pluginStore && <MenuItem icon="search" label="Browse plugins…" onClick={() => { close(); void ctl.openPlugins('browse'); }} />}
      <MenuItem icon="puzzle" label="Installed plugins…" onClick={() => { close(); void ctl.openPlugins('installed'); }} />
      {ctl.hasOwnWorkspace() && <MenuItem icon="zap" label="Automations…" onClick={() => { close(); void ctl.openPlugins('automations'); }} />}
    </div>
  );
}
