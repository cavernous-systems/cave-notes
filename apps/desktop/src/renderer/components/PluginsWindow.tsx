/**
 * The Plugins window. Installed: every plugin once, with one switch. Browse: the store, with one button. Automations: every rule
 * of the workspace, whatever brought it. A plugin has a page of its own (from Installed or from Browse) with what it does and
 * what can be done with it.
 */
import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { InstalledPluginInfo, StorePlugin } from '../../shared/api';
import { newerVersion, type Controller, type PluginsTab } from '../controller';
import { renderMini } from '../views/embedHost';
import { Modal, Switch } from './Dialogs';
import { Icon, WorkspaceIcon, isIconName } from './icons';

const keyOf = (p: InstalledPluginInfo): string => `${p.where}/${p.folder}`;
const matches = (q: string, ...hay: Array<string | null | undefined>): boolean => {
  const text = hay.join(' ').toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => text.includes(w));
};
const usesJs = (p: InstalledPluginInfo): boolean => p.can.some((c) => c.kind === 'runs-js');
/** What the plugin runs that this device cannot (a phone runs no scripts and no programs). */
const cannotRun = (ctl: Controller, p: InstalledPluginInfo): boolean => (usesJs(p) && !ctl.caps.scriptRules) || (p.can.some((c) => c.kind === 'runs-shell') && !ctl.caps.shell);

/** What is new in some versions, newest first. */
const changesText = (list: StorePlugin['changes']): string => list.map((c) => `**${c.version}**\n\n${c.text}`).join('\n\n');
function Changes({ title, text }: { title: string; text: string }): JSX.Element {
  return (
    <>
      <h3 class="look-h">{title}</h3>
      <Readme text={text} />
    </>
  );
}

function PluginIcon({ icon, image, size = 36, off = false }: { icon?: string | null; image?: string | null; size?: number; off?: boolean }): JSX.Element {
  if (image) return <img class={`store-icon ${off ? 'off' : ''}`} src={image} alt="" width={size} height={size} />;
  const inner = Math.round(size * 0.55);
  return (
    <span class={`store-icon ${off ? 'off' : ''}`} style={{ width: `${size}px`, height: `${size}px` }}>
      {isIconName(icon) ? <WorkspaceIcon name={icon} size={inner} /> : <Icon name="puzzle" size={inner} />}
    </span>
  );
}

function OnOff({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }): JSX.Element {
  return <input type="checkbox" role="switch" class="switch" aria-label={label} title={checked ? 'On' : 'Off'} checked={checked} onChange={(e) => onChange((e.currentTarget as HTMLInputElement).checked)} />;
}

/** What the plugin does, in a few words: where to find it, or that it works by itself. */
function whereText(p: InstalledPluginInfo): string | null {
  const menu = p.rules.filter((r) => r.menu).map((r) => r.label);
  if (menu.length > 0) return `In the Plugins menu: ${menu.join(', ')}`;
  return p.rules.some((r) => r.auto) ? 'Works by itself' : null;
}

function Tag({ ctl, p }: { ctl: Controller; p: InstalledPluginInfo }): JSX.Element | null {
  const news = ctl.settings.value.pluginNews.find((n) => n.id === p.id && n.to === p.version);
  if (cannotRun(ctl, p)) return <span class="store-badge">Works on a computer</span>;
  if (ctl.updateOf(p)) return <span class="store-badge new">Update</span>;
  if (p.copyOf) return <span class="store-badge">Yours</span>;
  if (p.edited) return <span class="store-badge">Changed by you</span>;
  if (news && Date.now() - news.at < 3 * 86400_000) return <span class="store-badge good">Updated</span>;
  return null;
}

function Readme({ text }: { text: string }): JSX.Element {
  return <div class="store-readme" ref={(el) => el?.replaceChildren(renderMini(text.replace(/^\s*# .*\n+/, '')))} />;
}

/** The tabs, and the body of the one in front. */
export function PluginsWindow({ ctl, tab: first, show }: { ctl: Controller; tab: PluginsTab; show?: string | undefined }): JSX.Element {
  const [tab, setTab] = useState<PluginsTab>(first);
  const [open, setOpen] = useState<string | null>(show ?? null);
  const close = (): void => { ctl.dialog.value = null; };
  useEffect(() => { setTab(first); setOpen(show ?? null); }, [first, show]);
  useEffect(() => {
    if (tab === 'browse' && ctl.storeList.value === null) void ctl.loadStore();
  }, [tab]);
  const tabs: Array<[PluginsTab, string]> = [['installed', 'Installed'], ...(ctl.caps.pluginStore ? [['browse', 'Browse'] as [PluginsTab, string]] : []), ['automations', 'Automations']];
  const go = (t: PluginsTab): void => { setTab(t); setOpen(null); };
  const inst = tab === 'installed' && open ? ctl.installedPlugins.value.find((p) => keyOf(p) === open) : undefined;
  const offer = tab === 'browse' && open ? ctl.storeList.value?.find((p) => p.id === open) : undefined;
  return (
    <Modal title="Plugins" wide fixed onClose={close}>
      <div class="window-tabs" role="tablist" aria-label="Plugins">
        {tabs.map(([t, label]) => (
          <button
            key={t} type="button" role="tab" aria-selected={tab === t} tabIndex={tab === t ? 0 : -1} class={tab === t ? 'on' : ''} onClick={() => go(t)}
            onKeyDown={(e) => {
              const i = tabs.findIndex(([x]) => x === tab) + (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0);
              if ((e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') || !tabs[i]) return;
              go(tabs[i]![0]);
              ((e.currentTarget as HTMLElement).parentElement?.children[i] as HTMLElement | undefined)?.focus();
            }}
          >
            {label}
            {t === 'installed' && ctl.updatesWaiting.value.size > 0 && <span class="dot" aria-label="needs you" />}
          </button>
        ))}
      </div>
      <div class="plugins-body" role="tabpanel">
        {inst ? <InstalledPage key={open} ctl={ctl} p={inst} back={() => setOpen(null)} show={setOpen} />
          : offer ? <StorePage key={open} ctl={ctl} p={offer} back={() => setOpen(null)} />
          : tab === 'installed' ? <Installed ctl={ctl} show={setOpen} browse={() => go('browse')} />
          : tab === 'browse' ? <Browse ctl={ctl} show={setOpen} />
          : <Automations ctl={ctl} />}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- Installed

function Installed({ ctl, show, browse }: { ctl: Controller; show: (key: string) => void; browse: () => void }): JSX.Element {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const all = ctl.installedPlugins.value;
  const s = ctl.settings.value;
  const shown = all.filter((p) => matches(q, p.name, p.description, ...p.rules.map((r) => r.label)));
  const updates = all.filter((p) => { const u = ctl.updateOf(p); return u && !u.tooNew; });
  const waiting = all.filter((p) => ctl.updatesWaiting.value.has(keyOf(p)));
  const check = async (): Promise<void> => {
    setBusy(true);
    setNote(null);
    await ctl.loadStore();
    setNote(ctl.storeError.value ?? (all.some((p) => ctl.updateOf(p)) ? null : 'Everything is up to date.'));
    setBusy(false);
  };
  const updateAll = async (): Promise<void> => {
    setBusy(true);
    const wrong = await ctl.updateAllPlugins();
    setNote(wrong.length > 0 ? wrong.join(' ') : null);
    setBusy(false);
  };
  const row = (p: InstalledPluginInfo): JSX.Element => (
    <li key={keyOf(p)} class={`plugin-card ${p.off ? 'off' : ''}`}>
      <button type="button" class="plugin-card-main" onClick={() => show(keyOf(p))}>
        <PluginIcon icon={p.rules.find((r) => r.icon)?.icon ?? null} image={p.icon} off={p.off} />
        <span class="pref-text">
          <span class="pref-label">{p.name} <Tag ctl={ctl} p={p} /></span>
          <span class="pref-hint">{p.description}</span>
        </span>
      </button>
      {usesJs(p) && !p.off && ctl.caps.scriptRules && !s.automationJs && <button type="button" class="pill-button small" title="This plugin runs JavaScript, which is off" onClick={() => void ctl.allowJs()}>Allow JavaScript</button>}
      {p.hasSettings && <button type="button" class="icon-button small" title="Settings" aria-label={`Settings of ${p.name}`} onClick={() => ctl.openPreferences(`plugin:${p.folder}`, p.where)}><Icon name="settings" size={16} /></button>}
      <OnOff label={p.name} checked={!p.off} onChange={(on) => void ctl.switchPlugin(p, on)} />
    </li>
  );
  const group = (title: string, list: InstalledPluginInfo[]): JSX.Element | null => (list.length === 0 ? null : (
    <section class="plugin-group">
      <h3 class="look-h">{title}</h3>
      <ul class="plugin-list cards">{list.map(row)}</ul>
    </section>
  ));
  if (all.length === 0) {
    return (
      <div class="plugins-empty">
        <Icon name="puzzle" size={56} />
        <h3>No plugins yet</h3>
        <p class="pref-hint">Plugins add things Cave Notes can do.</p>
        <div class="dialog-actions">
          {ctl.caps.pluginStore && <button type="button" class="pill-button suggested" onClick={browse}>Browse plugins</button>}
          {ctl.caps.windows && <button type="button" class="pill-button" onClick={() => ctl.openImport('plugin')}>Add from file…</button>}
        </div>
      </div>
    );
  }
  return (
    <>
      <div class="plugins-top">
        <input class="plugin-search" type="search" placeholder="Search installed plugins" aria-label="Search installed plugins" value={q} onInput={(e) => setQ((e.currentTarget as HTMLInputElement).value)} autoFocus />
        {ctl.caps.pluginStore && (updates.length > waiting.length
          ? <button type="button" class="pill-button suggested" disabled={busy} onClick={() => void updateAll()}>{busy ? 'Updating…' : updates.length === 1 ? 'Update 1' : `Update ${updates.length}`}</button>
          : <button type="button" class="pill-button" disabled={busy} onClick={() => void check()}>{busy ? 'Looking…' : 'Check for updates'}</button>)}
      </div>
      {note && <p class="pref-hint" role="status">{note}</p>}
      <div class="plugins-scroll">
        {waiting.map((p) => (
          <div key={keyOf(p)} class="plugin-ask" role="status">
            <Icon name="info" size={20} />
            <span class="pref-text">
              <span class="pref-label">The update of {p.name} needs your OK</span>
              <span class="pref-hint">{ctl.updatesWaiting.value.get(keyOf(p))}</span>
            </span>
            <button type="button" class="pill-button" onClick={() => void ctl.updateNow(p)}>Look at it</button>
          </div>
        ))}
        {group('In every workspace', shown.filter((p) => p.where === 'app'))}
        {group('Only in this workspace', shown.filter((p) => p.where === 'workspace'))}
        {shown.length === 0 && <p class="pref-hint">No plugin matches.</p>}
      </div>
      {ctl.caps.pluginStore && (
        <div class="plugins-foot">
          <Switch label="Update plugins automatically" hint="Looks in the plugin store once a day. An update that wants to do something new asks you first." checked={s.pluginUpdates} onChange={(on) => { ctl.setPreferences({ pluginUpdates: on }); if (on) void ctl.pluginTick(); }} />
        </div>
      )}
    </>
  );
}

function Page({ back, head, children, actions }: { back: () => void; head: JSX.Element; children: ComponentChildren; actions: ComponentChildren }): JSX.Element {
  return (
    <>
      <div class="store-head">
        <button type="button" class="icon-button" title="Back" aria-label="Back" onClick={back}><Icon name="back" /></button>
        {head}
      </div>
      <div class="plugins-scroll store-body">{children}</div>
      <div class="dialog-actions">{actions}</div>
    </>
  );
}

/** The picture of what a plugin does. */
const Preview = ({ src, name }: { src: string | null | undefined; name: string }): JSX.Element | null => (src ? <div class="plugin-preview"><img src={src} alt={`What ${name} does`} /></div> : null);

function InstalledPage({ ctl, p, back, show }: { ctl: Controller; p: InstalledPluginInfo; back: () => void; show: (key: string) => void }): JSX.Element {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const u = ctl.updateOf(p);
  const inStore = ctl.storeList.value?.find((x) => x.id === (p.copyOf ?? p.id));
  const news = ctl.settings.value.pluginNews.find((n) => n.id === p.id && n.to === p.version);
  const can = p.can.filter((c) => c.kind !== 'content-only');
  const where = whereText(p);
  const canTry = !p.off && (p.rules.some((r) => r.menu) || p.hasSettings);
  const run = async (fn: () => Promise<string | null | void>, go = false): Promise<void> => {
    setBusy(true);
    const r = await fn();
    setBusy(false);
    if (go && typeof r === 'string') show(r);
  };
  return (
    <Page
      back={back}
      head={(
        <>
          <PluginIcon size={48} icon={p.rules.find((r) => r.icon)?.icon ?? null} image={p.icon} off={p.off} />
          <span class="pref-text">
            <span class="plugin-title">{p.name} <Tag ctl={ctl} p={p} /></span>
            <span class="pref-hint">Version {p.version}{p.author ? ` · by ${p.author}` : ''}{news ? ` · updated from ${news.from} on ${new Date(news.at).toLocaleDateString()}` : ''}</span>
          </span>
          <OnOff label={p.name} checked={!p.off} onChange={(on) => void ctl.switchPlugin(p, on)} />
        </>
      )}
      actions={(
        <>
          {u && !u.tooNew && <button type="button" class="pill-button suggested" disabled={busy} onClick={() => void run(async () => setError(await ctl.updateNow(p)))}>{busy ? 'Updating…' : `Update to ${u.version}`}</button>}
          {canTry && <button type="button" class={`pill-button ${u ? '' : 'suggested'}`} onClick={() => ctl.tryPlugin(p)}>{p.rules.some((r) => r.menu) ? 'Try it' : 'Settings'}</button>}
          <button type="button" class="pill-button" onClick={() => void ctl.removePlugin(p.folder, p.where)}>Remove</button>
        </>
      )}
    >
      <p>{p.description}</p>
      {error && <p class="pref-error" role="alert">{error}</p>}
      {u?.tooNew && <p class="pref-hint">Version {u.version} needs Cave Notes {u.minAppVersion} or newer.</p>}
      {where && <p class="pref-hint">{where}</p>}
      <Preview src={inStore?.preview} name={p.name} />
      {u && u.changes.length > 0 && <Changes title="What is new" text={changesText(u.changes.filter((c) => newerVersion(c.version, p.version)))} />}
      {usesJs(p) && ctl.caps.scriptRules && !ctl.settings.value.automationJs && (
        <div class="plugin-ask">
          <Icon name="info" size={20} />
          <span class="pref-text"><span class="pref-label">It needs JavaScript, which is off</span><span class="pref-hint">Scripts run in a sandbox: they can change the page they work on, and nothing else.</span></span>
          <button type="button" class="pill-button" onClick={() => void ctl.allowJs()}>Allow</button>
        </div>
      )}
      {p.readme && <Readme text={p.readme} />}
      {!u && news?.changes && <Changes title="What changed in the last update" text={news.changes} />}
      {can.length > 0 && (
        <>
          <h3 class="look-h">What it can do</h3>
          <ul class="import-list">{can.map((c, i) => <li key={i}><span class={`import-path ${c.warn ? 'pref-error' : ''}`}>{c.text}</span></li>)}</ul>
        </>
      )}
      <h3 class="look-h">Options</h3>
      <div class="plugin-options">
        {p.movable && (
          <label class="pref-row">
            <span class="pref-text"><span class="pref-label">Use it in</span></span>
            <select value={p.where} disabled={busy} onChange={() => void run(() => ctl.movePlugin(p), true)}>
              <option value="app">Every workspace</option>
              <option value="workspace">Only this workspace</option>
            </select>
          </label>
        )}
        {p.copyOf ? (
          <div class="pref-row">
            <span class="pref-text"><span class="pref-label">This copy is yours</span><span class="pref-hint">Updates never change it.</span></span>
            {ctl.caps.windows && <button type="button" class="pill-button" onClick={() => void ctl.openPluginFiles(p)}>Open its files</button>}
          </div>
        ) : ctl.caps.windows && (
          <div class="pref-row">
            <span class="pref-text">
              <span class="pref-label">{p.edited ? 'You changed its files' : 'Change how it works'}</span>
              <span class="pref-hint">{p.edited ? 'An update keeps your version as a copy of your own.' : 'Makes a copy of your own to edit. It is used in place of this one, and updates never change it.'}</span>
            </span>
            <button type="button" class="pill-button" disabled={busy} onClick={() => void run(() => ctl.copyPlugin(p), true)}>Make my own copy</button>
          </div>
        )}
        {p.previous && newerVersion(p.version, p.previous) && (
          <div class="pref-row">
            <span class="pref-text"><span class="pref-label">Not working as it did?</span><span class="pref-hint">Version {p.previous} was kept.</span></span>
            <button type="button" class="pill-button" disabled={busy} onClick={() => void run(() => ctl.goBackPlugin(p))}>Go back to {p.previous}</button>
          </div>
        )}
      </div>
    </Page>
  );
}

// ---------------------------------------------------------------- Browse

/** The one button a plugin of the store has: Install, then Try it (or that it is there). */
function StoreButton({ ctl, p, onError, big }: { ctl: Controller; p: StorePlugin; onError: (m: string | null) => void; big?: boolean }): JSX.Element {
  const [busy, setBusy] = useState(false);
  const have = ctl.installedPlugins.value.find((i) => i.id === p.id);
  const ready = !!ctl.workspace.value && !ctl.workspace.value.docs;
  const cls = `pill-button ${big ? 'suggested' : 'small'}`;
  const run = async (fn: () => Promise<string | null>): Promise<void> => {
    setBusy(true);
    onError(null);
    onError(await fn());
    setBusy(false);
  };
  if (p.tooNew) return <span class="store-badge">Needs Cave Notes {p.minAppVersion}</span>;
  if (!have && ctl.lacksFor(p)) return <span class="store-badge" title="It runs scripts or programs, which a phone does not allow">Computers only</span>;
  if (!have) return <button type="button" class={cls} aria-label={`Install ${p.name}`} disabled={busy || !ready} title={ready ? undefined : 'Open a workspace or a file first'} onClick={() => void run(() => ctl.installFromStore(p.id))}>{busy ? 'Installing…' : 'Install'}</button>;
  if (ctl.updateOf(have)) return <button type="button" class={cls} aria-label={`Update ${p.name}`} disabled={busy} onClick={() => void run(() => ctl.updateNow(have))}>{busy ? 'Updating…' : 'Update'}</button>;
  if (!have.off && have.rules.some((r) => r.menu)) return <button type="button" class={`pill-button ${big ? '' : 'small'}`} aria-label={`Try ${p.name}`} onClick={() => ctl.tryPlugin(have)}>Try it</button>;
  return <span class="store-badge">Installed</span>;
}

function Browse({ ctl, show }: { ctl: Controller; show: (id: string) => void }): JSX.Element {
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const list = ctl.storeList.value;
  const hits = (list ?? []).filter((p) => matches(q, p.name, p.description, p.author, p.readme));
  const wrong = error ?? (list === null ? ctl.storeError.value : null);
  return (
    <>
      <div class="plugins-top">
        <input class="plugin-search" type="search" placeholder="Search the plugin store" aria-label="Search the plugin store" value={q} onInput={(e) => setQ((e.currentTarget as HTMLInputElement).value)} autoFocus />
        {ctl.caps.windows && <button type="button" class="pill-button" onClick={() => ctl.openImport('plugin')}>Add from file…</button>}
      </div>
      {wrong && <p class="pref-error" role="alert">{wrong} {list === null && <button type="button" class="pill-button small" onClick={() => void ctl.loadStore()}>Try again</button>}</p>}
      <div class="plugins-scroll" aria-busy={list === null && !wrong}>
        {list === null && !wrong && <p class="pref-hint">Getting the list…</p>}
        {list !== null && hits.length === 0 && <p class="pref-hint">{list.length === 0 ? 'There are no plugins in the store yet.' : 'No plugin matches.'}</p>}
        <ul class="plugin-list cards">
          {hits.map((p) => (
            <li key={p.id} class="plugin-card">
              <button type="button" class="plugin-card-main" onClick={() => show(p.id)}>
                <PluginIcon image={p.icon} icon={ctl.installedPlugins.value.find((i) => i.id === p.id)?.rules.find((r) => r.icon)?.icon ?? null} />
                <span class="pref-text">
                  <span class="pref-label">{p.name}</span>
                  <span class="pref-hint">{p.description}</span>
                </span>
              </button>
              <StoreButton ctl={ctl} p={p} onError={setError} />
            </li>
          ))}
        </ul>
      </div>
      <p class="pref-hint plugins-foot">Each of these was looked at by the makers of Cave Notes before it was listed.</p>
    </>
  );
}

function StorePage({ ctl, p, back }: { ctl: Controller; p: StorePlugin; back: () => void }): JSX.Element {
  const [error, setError] = useState<string | null>(null);
  return (
    <Page
      back={back}
      head={(
        <>
          <PluginIcon size={48} image={p.icon} />
          <span class="pref-text">
            <span class="plugin-title">{p.name}</span>
            <span class="pref-hint">Version {p.version}{p.author ? ` · by ${p.author}` : ''}{p.updated ? ` · ${p.updated}` : ''}</span>
          </span>
        </>
      )}
      actions={(
        <>
          {p.homepage && <button type="button" class="pill-button" onClick={() => ctl.openUrl(p.homepage!)}>Web page</button>}
          <StoreButton ctl={ctl} p={p} onError={setError} big />
        </>
      )}
    >
      {error && <p class="pref-error" role="alert">{error}</p>}
      <p>{p.description}</p>
      <Preview src={p.preview} name={p.name} />
      {p.readme && <Readme text={p.readme} />}
      {p.changes.length > 0 && <Changes title="What is new" text={changesText(p.changes.slice(0, 3))} />}
      {p.abilities.length > 0 && (
        <>
          <h3 class="look-h">What it can do</h3>
          <ul class="import-list">{p.abilities.map((a, i) => <li key={i}><span class={`import-path ${a.warn ? 'pref-error' : ''}`}>{a.text}</span></li>)}</ul>
        </>
      )}
    </Page>
  );
}

// ---------------------------------------------------------------- Automations

/** What starts a rule, in words (trigger kinds as the engine names them). */
const TRIGGER_WORDS: Record<string, string> = {
  schedule: 'on a schedule',
  at: 'at a date or time',
  change: 'when a property changes',
  created: 'when a page is created',
  deleted: 'when a page is deleted',
  match: 'when a page starts to match',
  page: 'when a page is changed',
  query: 'when a search’s results change',
  plugin: 'from the Plugins menu',
  button: 'from a button in a page',
  manual: 'only when run by hand',
};

/** The groups of the Automations tab, in order; a rule goes in the first group one of its triggers belongs to. */
const RULE_GROUPS: Array<{ title: string; kinds: string[] }> = [
  { title: 'On a schedule or at a time', kinds: ['schedule', 'at'] },
  { title: 'When pages change', kinds: ['change', 'created', 'deleted', 'match', 'page', 'query'] },
  { title: 'From a button', kinds: ['button'] },
  { title: 'Plugins', kinds: ['plugin'] },
  { title: 'Other', kinds: [] },
];

function Automations({ ctl }: { ctl: Controller }): JSX.Element {
  const [q, setQ] = useState('');
  const st = ctl.automationRules.value;
  const rules = st?.rules ?? [];
  const here = st?.device.name ?? '';
  const shown = rules.filter((r) => matches(q, r.name, r.id));
  const offered = ctl.plugins.value.filter((p) => p.pending && matches(q, p.label, p.id));
  const muted = ctl.mutedToastsHere();
  /** the installed plugin a rule came with */
  const from = (id: string): string | null => ctl.installedPlugins.value.find((p) => !p.off && p.rules.some((r) => r.id === id))?.name ?? null;
  const groupOf = (r: (typeof rules)[number]): number => {
    const i = RULE_GROUPS.findIndex((g) => r.triggers.some((t) => g.kinds.includes(t)));
    return i < 0 ? RULE_GROUPS.length - 1 : i;
  };
  const hintOf = (r: (typeof rules)[number]): string => {
    const parts: string[] = [];
    const when = [...new Set(r.triggers.map((t) => TRIGGER_WORDS[t] ?? t))];
    parts.push(when.length > 0 ? `Runs ${when.join(', ')}` : 'Has no trigger');
    if (r.usesShell) parts.push('runs programs');
    if (r.device && r.device.toLowerCase() !== here.toLowerCase()) parts.push(`only on “${r.device}”`);
    if (!r.enabled) parts.push('switched off in its settings file (enabled: false)');
    const plugin = from(r.id);
    parts.push(plugin ? `from the plugin “${plugin}”` : r.id);
    return parts.join(' · ');
  };
  return (
    <>
      <div class="plugins-top">
        <input class="plugin-search" type="search" placeholder="Search automations" aria-label="Search automations" value={q} onInput={(e) => setQ((e.currentTarget as HTMLInputElement).value)} autoFocus />
      </div>
      <p class="pref-hint">The rules of this workspace, yours and those of its plugins. A switch here is for this computer: your other computers keep running the rule.</p>
      <div class="plugins-scroll">
        {(st === null || !st.enabled) && <p class="pref-hint">{st === null ? 'Open a workspace to see its automations.' : 'This workspace has no automations.'}</p>}
        {RULE_GROUPS.map((g, i) => {
          const list = shown.filter((r) => groupOf(r) === i);
          if (list.length === 0) return null;
          return (
            <section key={g.title} class="plugin-group">
              <h3 class="look-h">{g.title}</h3>
              <ul class="plugin-list">
                {list.map((r) => {
                  const own = ctl.pluginOfRule(r);
                  return (
                    <li key={r.id} class="plugin-row">
                      <span class="plugin-body">
                        <Switch label={r.name && r.name !== r.id ? r.name : (own?.label ?? r.id)} hint={hintOf(r)} checked={r.enabled && !ctl.isRuleOff(r)} disabled={!r.enabled} onChange={(on) => void ctl.setRuleOff(r, !on)} />
                      </span>
                      {own && !from(r.id) && <button type="button" class="pill-button small" onClick={() => void ctl.uninstallPlugin(own)}>Delete</button>}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
        {offered.length > 0 && (
          <section class="plugin-group">
            <h3 class="look-h">Offered by other workspaces</h3>
            <ul class="plugin-list">
              {offered.map((p) => (
                <li key={p.id} class="plugin-row">
                  <span class="pref-text"><span class="pref-label">{p.label}</span><span class="pref-hint">From “{p.pending!.name}”. Not used in this workspace.</span></span>
                  <button type="button" class="pill-button small" onClick={() => void ctl.runPlugin(p)}>Use here…</button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {q !== '' && shown.length + offered.length === 0 && <p class="pref-hint">No automation matches.</p>}
        {muted.length > 0 && (
          <section class="plugin-group">
            <h3 class="look-h">Hidden messages</h3>
            <ul class="plugin-list">
              {muted.map((m) => (
                <li key={m.key} class="plugin-row">
                  <span class="pref-text"><span class="pref-label">{m.rule}</span><span class="pref-hint">{m.status === 'failed' ? 'Messages that it failed' : 'Messages that it ran'}</span></span>
                  <button type="button" class="pill-button small" onClick={() => ctl.unmuteToasts([m.key])}>Show again</button>
                </li>
              ))}
            </ul>
            {muted.length > 1 && <button type="button" class="pill-button small" onClick={() => ctl.unmuteToasts(muted.map((m) => m.key))}>Show all again</button>}
          </section>
        )}
      </div>
    </>
  );
}
