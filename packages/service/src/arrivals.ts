/**
 * What comes into a workspace's settings by sync, and when it is used on this computer.
 *
 * A synced folder can be written by another computer, or another person. So the parts of `.cave-notes` that do something
 * (plugins, the `rules:` and `settings:` of the workspace's own files, `custom.css`) are not used straight from the folder:
 * this computer keeps a copy of each as it last accepted it (in its own data folder, never in the workspace), and uses that.
 * The folder only offers something newer. Every reading of the settings goes through `filter` (see setConfigGate of core-index),
 * so there is no way round it.
 *
 * Whether an offer is taken depends on who changes the workspace, which the person says once for each workspace and computer:
 * `me` takes everything; `others` (and no answer yet) takes what can do nothing new and asks about the rest. What the person
 * does in the app on this computer is theirs and never asked about. Programs are not decided here: each command asks by itself.
 *
 * It also keeps a half-arrived sync from being used: a plugin whose files do not fit its record waits until it has been still
 * for a while. And a plugin that needs a newer Cave Notes stays at the version that works here.
 */
import YAML from 'yaml';
import { fs, path, sha1 } from '@cave-notes/platform';
import { setConfigGate } from '@cave-notes/core-index/config';
import { parseTagged } from '@cave-notes/core-index/global-tag';
import { log } from './log';
import { ACCEPTED_CSS, TYPED_FILE } from './accepted';
import { setHeld } from './held';
import { capabilitiesOf, compareVersions, fingerprint, listInstalled, PLUGIN_MANIFEST, PLUGIN_RECORD, type Capability, type InstalledPlugin, type PluginPackage } from './plugins';
import type { Arrival, WorkspaceTrust } from './api';

/** Files a sync tool leaves when two computers changed one file: never read as settings. */
export const isConflictCopy = (name: string): boolean => /\.sync-conflict-\d{8}-\d{6}|\(.*conflicted copy.*\)/i.test(name);

/** How long the files of a plugin have to be still before one that does not fit its record is taken as it is: changed by hand, or (with a new record) still arriving. */
export const SETTLE_MS = { edited: 20_000, arriving: 120_000 };

type ConfigFile = { name: string; text: string };
const POWERS = ['changes-pages', 'runs-on-its-own', 'runs-js', 'runs-shell', 'installs-automations'] as const;

/** What automations can do, for telling what is new in a later version of them. */
interface Powers {
  kinds: string[];
  /** a hash of each script and each program they hold */
  code: string[];
}
interface AcceptedUnit {
  sig: string;
  version?: string;
  powers: Powers;
}
interface State {
  format: 1;
  plugins: Record<string, AcceptedUnit>;
  /** the workspace's own files that hold rules: what was accepted of `rules:` and `settings:`, as text */
  own: Record<string, AcceptedUnit & { text: string }>;
  css: string | null;
  /** what the person said no to: the powers it asked for, or (when it asked for none) the version it was */
  refused: Record<string, { kinds: string[]; sig: string }>;
}
interface Offer extends Arrival {
  sig: string;
}

const enc = new TextEncoder();
const text = (b: Uint8Array): string => new TextDecoder().decode(b);
const TAGS = { customTags: [{ tag: '!global', collection: 'map' as const }, { tag: '!global', collection: 'seq' as const }] };
const isMap = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const table = <T,>(o?: Record<string, T>): Record<string, T> => Object.assign(Object.create(null) as Record<string, T>, o);
const readOrNull = async (p: string): Promise<Uint8Array | null> => {
  try {
    return (await fs.readFile(p)) as Uint8Array;
  } catch {
    return null;
  }
};

/** Every script and program in some actions, with a title for the person who looks at it. */
function codeIn(node: unknown, rule: string, out: Array<{ title: string; text: string }>): void {
  if (Array.isArray(node)) for (const x of node) codeIn(x, rule, out);
  else if (isMap(node)) for (const [k, v] of Object.entries(node)) {
    if (k === 'run_js') out.push({ title: `Script of “${rule}”`, text: isMap(v) ? String(v.code ?? '') : String(v) });
    else if (k === 'run_shell') out.push({ title: `Program of “${rule}”`, text: isMap(v) ? (Array.isArray(v.argv) ? v.argv.join(' ') : String(v.command ?? '')) : String(v) });
    else if (k === 'install_automations') out.push({ title: `Automations that “${rule}” adds`, text: isMap(v) ? String(v.content ?? JSON.stringify(v)) : String(v) });
    codeIn(v, rule, out);
  }
}

/** What some automation files can do. A file that cannot be read says nothing (and runs nothing); one that can be read but not looked through is taken for the worst. */
function powersOf(files: Map<string, Uint8Array>): { powers: Powers; can: Capability[]; code: Array<{ title: string; text: string }> } {
  const code: Array<{ title: string; text: string }> = [];
  const plain = new Map<string, Uint8Array>();
  let unclear = false;
  for (const [rel, data] of files) {
    // read by the very function the settings are read with, so that nothing can mean one thing here and another there
    const { value: v, error } = parseTagged(text(data));
    if (error) continue;
    const rules = isMap(v) && Array.isArray(v.rules) ? v.rules : [];
    try {
      const mine: typeof code = [];
      for (const r of rules) if (isMap(r)) codeIn(r.do ?? r.actions, String(r.name ?? r.id ?? 'a rule'), mine);
      plain.set(rel, enc.encode(JSON.stringify({ rules }))); // (JSON is YAML, and has no aliases)
      code.push(...mine);
    } catch {
      unclear = true;
    }
  }
  const can = capabilitiesOf({ manifest: { automations: [...plain.keys()], definitions: [] }, files: plain } as unknown as PluginPackage, 'workspace', {}).filter((c) => (POWERS as readonly string[]).includes(c.kind));
  if (unclear) can.push({ kind: 'unclear', text: 'Is written so that Cave Notes cannot tell what it does', warn: true } as unknown as Capability);
  return { powers: { kinds: can.map((c) => c.kind), code: [...new Set(code.map((c) => sha1(c.text.trim())))].sort() }, can, code };
}

const holdsRules = (v: unknown): boolean => isMap(v) && (Object.hasOwn(v, 'rules') || Object.hasOwn(v, 'settings'));

/**
 * The `rules:` and `settings:` of a settings file as text of their own, and the rest of the file. Null when the file cannot be
 * read (then nothing of it is used). Whether it has them is asked of the function the settings are read with, not of the text:
 * YAML has many ways to write a key. When the two cannot be told apart for certain, the whole file counts as rules.
 */
function splitOwn(body: string): { rules: string; rest: string } | null {
  const read = parseTagged(body);
  if (read.error) return null;
  if (!holdsRules(read.value)) return { rules: '', rest: body };
  const whole = { rules: body, rest: '' };
  try {
    const doc = YAML.parseDocument(body, TAGS);
    if (!YAML.isMap(doc.contents)) return whole;
    const all = doc.contents.items;
    const key = (p: YAML.Pair): string => String((p.key as { value?: unknown } | null)?.value ?? p.key);
    const ours = all.filter((p) => key(p) === 'rules' || key(p) === 'settings');
    doc.contents.items = ours;
    const rules = doc.toString({ lineWidth: 0 });
    doc.contents.items = all.filter((p) => !ours.includes(p));
    const rest = doc.contents.items.length > 0 ? doc.toString({ lineWidth: 0 }) : '';
    const [a, b] = [parseTagged(rules), parseTagged(rest)];
    const v = read.value as Record<string, unknown>;
    const same = !a.error && !b.error && !holdsRules(b.value) && isMap(a.value) && JSON.stringify([a.value.rules, a.value.settings]) === JSON.stringify([v.rules, v.settings]);
    return same ? { rules, rest } : whole;
  } catch {
    return whole; // an alias from one section into another
  }
}
/** The rest of a file with the rules that were accepted of it before. */
function joined(rest: string, rules: string | undefined): string {
  if (!rules) return rest;
  const both = `${rest}\n${rules}`;
  return parseTagged(both).error ? rules : both;
}

/** Record what was typed or saved in this app, for the workspace whose `.cave-notes` folder is open in a tab of its own. */
export async function noteTyped(typedFile: string, data: string): Promise<void> {
  try {
    await fs.mkdir(path.dirname(typedFile), { recursive: true });
    const old = (await fs.readFile(typedFile, 'utf8').catch(() => '')) as string;
    await fs.writeFile(typedFile, `${old.split('\n').filter(Boolean).slice(-300).join('\n')}\n${fingerprint(data)}\n`);
  } catch (e) {
    log.warn(`could not note a change made here: ${(e as Error).message}`);
  }
}

export class Arrivals {
  // (tables without a prototype: a folder can be called `constructor`)
  private st: State = { format: 1, plugins: table(), own: table(), css: null, refused: table() };
  private loaded: Promise<void> | null = null;
  /** nothing was accepted on this computer yet, and the workspace was in use here before there was such a thing: it is all taken as it is */
  private adopt = false;
  private mine = 0;
  /** what waited already when the person's own change began: that is not theirs, whatever they do meanwhile */
  private waitedBefore = new Set<string>();
  private allowed = new Set<string>();
  private verified = new Set<string>();
  private offers = new Map<string, Offer>();
  /** plugins that are not used from their folder now: the folder of the copy in use, or null */
  private held = new Map<string, string | null>();
  private seen = new Map<string, { sig: string; at: number }>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private closed = false;

  constructor(private readonly o: {
    /** the workspace's `.cave-notes` */
    dir: string;
    /** this computer's folder for what was accepted */
    store: string;
    trust: WorkspaceTrust | null;
    /** the workspace was open on this computer before */
    known: boolean;
    appVersion: string | null;
    /** what waits has changed */
    changed: () => void;
    /** look at the settings again (something that was still arriving has settled) */
    again: () => void;
    now?: () => number;
  }) {}

  start(): void {
    setConfigGate(this.o.dir, { filter: (files: ConfigFile[]) => this.filter(files), unused: (folder: string) => this.held.get(folder) === null });
    setHeld(this.o.dir, (folder) => (this.held.has(folder) ? { dir: this.held.get(folder)! } : null));
  }
  stop(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    setConfigGate(this.o.dir, null);
    setHeld(this.o.dir, null);
  }

  get trust(): WorkspaceTrust | null {
    return this.o.trust;
  }
  setTrust(trust: WorkspaceTrust | null): void {
    this.o.trust = trust;
  }

  /** What waits, for the person. */
  list(): Arrival[] {
    return [...this.offers.values()].map(({ sig: _s, ...a }) => a);
  }
  versionInUse(folder: string): { waiting: Arrival['why'] | null; version: string | null } {
    const a = this.offers.get(`plugin:${folder}`);
    return { waiting: a?.why ?? null, version: this.held.has(folder) ? (this.st.plugins[folder]?.version ?? null) : null };
  }

  /** The person's answer about some of what waits. It holds for exactly what they were shown: something that changed since asks again. */
  async decide(ids: string[], allow: boolean): Promise<void> {
    await this.load();
    for (const a of this.offers.values()) {
      if (!ids.includes(a.id)) continue;
      if (allow) this.allowed.add(`${a.key}#${a.sig}`);
      else this.st.refused[a.key] = { kinds: a.newKinds, sig: a.sig };
      if (allow) delete this.st.refused[a.key];
    }
    if (!allow) await this.save();
  }
  /** The files of this plugin are exactly what the store lists: they need no question of their own, unless they can do something new. */
  verify(folder: string): void {
    const a = this.offers.get(`plugin:${folder}`);
    if (a) this.verified.add(`${a.key}#${a.sig}`);
  }

  /** What `change` does to the settings is done by the person in this app: it is accepted as it is. */
  async own<T>(change: () => Promise<T>, look: () => Promise<unknown>): Promise<T> {
    if (this.mine === 0) {
      await look().catch(() => undefined);
      this.waitedBefore = new Set([...this.offers.values()].map((a) => `${a.key}#${a.sig}`));
    }
    this.mine++;
    try {
      return await change();
    } finally {
      await look().catch(() => undefined);
      this.mine--;
    }
  }

  private isOwn(key: string, sig: string): boolean {
    return this.mine > 0 && !this.waitedBefore.has(`${key}#${sig}`);
  }

  private load(): Promise<void> {
    return (this.loaded ??= (async () => {
      try {
        const v = JSON.parse((await fs.readFile(path.join(this.o.store, 'state.json'), 'utf8')) as string) as State;
        if (v?.format === 1) this.st = { format: 1, plugins: table(v.plugins), own: table(v.own), css: typeof v.css === 'string' ? v.css : null, refused: table(v.refused) };
      } catch (e) {
        // (only when there is nothing yet: a file that cannot be read is no reason to accept everything)
        this.adopt = this.o.known && (e as { code?: string }).code === 'ENOENT';
      }
    })());
  }
  private async save(): Promise<void> {
    await fs.mkdir(this.o.store, { recursive: true });
    const f = path.join(this.o.store, 'state.json');
    await fs.writeFile(`${f}.tmp`, JSON.stringify(this.st));
    await fs.rename(`${f}.tmp`, f);
  }

  /** The settings files as this computer uses them. */
  filter(files: ConfigFile[]): Promise<ConfigFile[]> {
    const run = this.queue.then(() => this.look(files));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async look(files: ConfigFile[]): Promise<ConfigFile[]> {
    await this.load();
    const before = JSON.stringify([this.list(), [...this.held]]);
    const all = this.o.trust === 'me' || this.adopt;
    const own = (key: string, sig: string): boolean => this.isOwn(key, sig);
    const typed = new Set(((await fs.readFile(path.join(this.o.store, TYPED_FILE), 'utf8').catch(() => '')) as string).split('\n').filter(Boolean));
    const offers = new Map<string, Offer>();
    const held = new Map<string, string | null>();
    let dirty = false;
    let wait = Infinity;
    const out: ConfigFile[] = [];
    const installed = await listInstalled(this.o.dir);
    const folders = new Map(installed.map((i) => [i.folder, i]));
    const folderOf = (name: string): string | null => {
      const m = /^plugins\/([^/]+)\/./.exec(name);
      return m && folders.has(m[1]!) ? m[1]! : null;
    };

    const plugins = new Map<string, ConfigFile[]>();
    for (const i of installed) {
      const r = await this.plugin(i, all, typed).catch((e: Error) => {
        // one plugin that cannot be looked at does not take the other settings with it
        log.warn(`the plugin in ${i.folder} could not be looked at: ${e.message}`);
        return { use: this.st.plugins[i.folder] ? path.join(this.o.store, 'plugins', i.folder) : null, dirty: false, wait: Infinity } as Awaited<ReturnType<Arrivals['plugin']>>;
      });
      dirty ||= r.dirty;
      wait = Math.min(wait, r.wait);
      if (r.offer) offers.set(r.offer.key, r.offer);
      if (r.use === 'folder') {
        // exactly the files that were looked at: one that changed since it was read is not used, and is looked at again
        const here = files.filter((f) => folderOf(f.name) === i.folder);
        const good = here.filter((f) => {
          const seen = r.files?.get(f.name.slice(`plugins/${i.folder}/`.length));
          return seen !== undefined && fingerprint(seen) === fingerprint(f.text);
        });
        if (good.length < here.length) wait = Math.min(wait, 500);
        plugins.set(i.folder, good);
        continue;
      }
      held.set(i.folder, r.use);
      const list: ConfigFile[] = [];
      // (switched off in the folder: nothing of it is among `files`, and nothing is taken from the copy)
      if (r.use && !(await fs.stat(path.join(this.o.dir, 'plugins', i.folder, '.off')).then(() => true, () => false))) {
        for (const part of ['automations', 'definitions', 'styles']) {
          for (const n of ((await fs.readdir(path.join(r.use, part)).catch(() => [])) as string[]).filter((x) => /\.ya?ml$/i.test(x) && !isConflictCopy(x)).sort()) {
            list.push({ name: `plugins/${i.folder}/${part}/${n}`, text: (await fs.readFile(path.join(r.use, part, n), 'utf8').catch(() => '')) as string });
          }
        }
      }
      plugins.set(i.folder, list);
    }

    const ownFiles = files.filter((f) => folderOf(f.name) === null);
    const accepted = (): Powers => {
      const p = Object.values(this.st.own).map((u) => u.powers);
      return { kinds: p.flatMap((x) => x.kinds), code: p.flatMap((x) => x.code) };
    };
    const ownText = new Map<string, string>();
    for (const f of ownFiles) {
      const cut = splitOwn(f.text);
      const have = this.st.own[f.name];
      // a file that cannot be read runs nothing, and its mistake is shown; what was accepted of it stays
      if (cut === null) {
        ownText.set(f.name, f.text);
        continue;
      }
      if (cut.rules === '') {
        if (have) {
          delete this.st.own[f.name];
          dirty = true;
        }
        ownText.set(f.name, f.text);
        continue;
      }
      const sig = fingerprint(cut.rules);
      if (have?.sig === sig) {
        ownText.set(f.name, f.text);
        continue;
      }
      const key = `rules:${f.name}`;
      const { powers, can, code } = powersOf(new Map([[f.name, enc.encode(cut.rules)]]));
      const was = accepted();
      const fresh = news(powers, can, was);
      const ok = all || own(key, sig) || typed.has(fingerprint(f.text)) || this.allowed.has(`${key}#${sig}`) || fresh.length === 0;
      if (ok) {
        this.st.own[f.name] = { sig, powers, text: cut.rules };
        delete this.st.refused[key];
        dirty = true;
        ownText.set(f.name, f.text);
        continue;
      }
      ownText.set(f.name, joined(cut.rest, have?.text));
      offers.set(key, this.offer({ key, sig, kind: 'rules', name: f.name, why: have ? 'changed' : 'new', fresh, code: code.filter((c) => !was.code.includes(sha1(c.text.trim()))) }));
    }
    // a file that is gone takes its accepted rules with it, except for a moment while everything is still arriving
    for (const n of Object.keys(this.st.own)) if (!ownFiles.some((f) => f.name === n)) {
      delete this.st.own[n];
      dirty = true;
    }

    const css = await readOrNull(path.join(this.o.dir, 'custom.css'));
    const cssSig = css ? fingerprint(css) : null;
    if (cssSig !== this.st.css) {
      // (an empty file, or one that only holds a comment, changes nothing)
      const blank = css === null || text(css).replace(/\/\*[\s\S]*?\*\//g, '').trim() === '';
      if (all || blank || own('css', cssSig!) || typed.has(cssSig!) || this.allowed.has(`css#${cssSig}`)) {
        this.st.css = cssSig;
        delete this.st.refused.css;
        dirty = true;
        await fs.mkdir(this.o.store, { recursive: true });
        if (css) await fs.writeFile(path.join(this.o.store, ACCEPTED_CSS), css);
        else await fs.rm(path.join(this.o.store, ACCEPTED_CSS), { force: true });
      } else offers.set('css', this.offer({ key: 'css', sig: cssSig!, kind: 'css', name: 'custom.css', why: this.st.css ? 'changed' : 'new', fresh: [], code: [{ title: 'custom.css', text: text(css!) }] }));
    }

    this.offers = offers;
    this.held = held;
    if (this.adopt || dirty) {
      this.adopt = false;
      await this.save().catch((e: Error) => log.warn(`what was accepted could not be kept: ${e.message}`));
    }
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (wait < Infinity && !this.closed) {
      this.timer = setTimeout(() => this.o.again(), wait + 50);
      (this.timer as { unref?: () => void }).unref?.();
    }

    // in the order they came: plugins and other files of the subfolders first, the main folder's last
    const done = new Set<string>();
    const put = (folder: string): void => {
      if (done.has(folder)) return;
      done.add(folder);
      out.push(...plugins.get(folder)!);
    };
    for (const f of files) {
      const folder = folderOf(f.name);
      if (folder) put(folder);
      else {
        if (!f.name.includes('/')) for (const x of plugins.keys()) put(x);
        out.push({ name: f.name, text: ownText.get(f.name)! });
      }
    }
    for (const x of plugins.keys()) put(x);
    if (JSON.stringify([this.list(), [...held]]) !== before && !this.closed) this.o.changed();
    return out;
  }

  private offer(a: { key: string; sig: string; kind: Arrival['kind']; name: string; why: Arrival['why']; fresh: Fresh[]; code: Array<{ title: string; text: string }>; version?: string; from?: string; checkable?: boolean }): Offer {
    const no = this.st.refused[a.key];
    const kinds = a.fresh.map((f) => f.kind);
    const refused = !!no && (kinds.length > 0 ? kinds.every((k) => no.kinds.includes(k)) : no.sig === a.sig);
    return {
      id: `${a.key}#${a.sig.slice(0, 12)}`, key: a.key, sig: a.sig, kind: a.kind, name: a.name, why: a.why, news: a.fresh.map((f) => ({ text: f.text, warn: f.warn })), newKinds: kinds,
      details: a.code.map((c) => ({ title: c.title, text: c.text.slice(0, 20_000) })), ask: a.why === 'new' || a.why === 'changed', refused,
      ...(a.version ? { version: a.version } : {}), ...(a.from ? { from: a.from } : {}), ...(a.checkable ? { checkable: true } : {}),
    };
  }

  /** One installed plugin: is its folder used, or the copy (null: there is none, it is not used yet)? */
  private async plugin(i: InstalledPlugin, all: boolean, typed: Set<string>): Promise<{ use: 'folder' | string | null; files?: Map<string, Uint8Array>; offer?: Offer; dirty: boolean; wait: number }> {
    const dir = path.join(this.o.dir, 'plugins', i.folder);
    const copy = path.join(this.o.store, 'plugins', i.folder);
    const have = this.st.plugins[i.folder];
    const files = new Map<string, Uint8Array>();
    const wanted = new Set([PLUGIN_MANIFEST, ...i.record.items.map((x) => x.path)]);
    for (const part of ['automations', 'definitions', 'styles']) {
      for (const n of (await fs.readdir(path.join(dir, part)).catch(() => [])) as string[]) if (/\.ya?ml$/i.test(n) && !n.startsWith('.') && !isConflictCopy(n)) wanted.add(`${part}/${n}`);
    }
    for (const rel of wanted) {
      const d = await readOrNull(path.join(dir, ...rel.split('/')));
      if (d) files.set(rel, d);
    }
    const sig = sha1([i.record.plugin, i.record.version, ...[...files].map(([rel, d]) => `${rel}:${fingerprint(d)}`).sort()].join('\n'));
    const kept = have ? copy : null;
    if (have?.sig === sig) {
      this.seen.delete(i.folder);
      return { use: 'folder', files, dirty: false, wait: Infinity };
    }
    const key = `plugin:${i.folder}`;
    const accept = async (powers: Powers): Promise<{ use: 'folder'; files: Map<string, Uint8Array>; dirty: true; wait: number }> => {
      this.seen.delete(i.folder);
      const tmp = `${copy}.tmp`;
      await fs.rm(tmp, { recursive: true, force: true });
      for (const [rel, d] of [...files, [PLUGIN_RECORD, enc.encode(JSON.stringify(i.record))] as const]) {
        const to = path.join(tmp, ...rel.split('/'));
        await fs.mkdir(path.dirname(to), { recursive: true });
        await fs.writeFile(to, d);
      }
      await fs.rm(copy, { recursive: true, force: true });
      await fs.rename(tmp, copy);
      this.st.plugins[i.folder] = { sig, version: i.record.version, powers };
      delete this.st.refused[key];
      return { use: 'folder', files, dirty: true, wait: Infinity };
    };
    const automations = new Map([...files].filter(([rel]) => rel.startsWith('automations/')));
    const { powers, can, code } = powersOf(automations);
    const base = { key, sig, kind: 'plugin' as const, name: i.record.name, version: i.record.version, ...(have?.version ? { from: have.version } : {}) };

    const manifest = files.get(PLUGIN_MANIFEST);
    const said = manifest ? (parseTagged(text(manifest)).value as { plugin?: { minAppVersion?: unknown } } | null | undefined) : null;
    const min = String(said?.plugin?.minAppVersion ?? '');
    if (min && this.o.appVersion && compareVersions(this.o.appVersion, min) < 0) return { use: kept, dirty: false, wait: Infinity, offer: this.offer({ ...base, why: 'tooNew', fresh: [{ kind: 'app', text: `It needs Cave Notes ${min} or newer.`, warn: false }], code: [] }) };

    const here = this.isOwn(key, sig) || this.adopt;
    const odd = i.record.items.filter((x) => !files.has(x.path) || (x.fingerprint !== undefined && fingerprint(files.get(x.path)!) !== x.fingerprint)).map((x) => x.path);
    const byHand = odd.length > 0 && odd.every((p) => files.has(p) && typed.has(fingerprint(files.get(p)!)));
    if ((odd.length > 0 || !manifest) && !here && !byHand) {
      const now = (this.o.now ?? Date.now)();
      const was = this.seen.get(i.folder);
      if (was?.sig !== sig) this.seen.set(i.folder, { sig, at: now });
      const left = (have && have.version === i.record.version ? SETTLE_MS.edited : SETTLE_MS.arriving) - (now - this.seen.get(i.folder)!.at);
      if (left > 0) return { use: kept, dirty: false, wait: left, offer: this.offer({ ...base, why: 'arriving', fresh: [], code: [] }) };
    }
    if (all || here || byHand || this.allowed.has(`${key}#${sig}`)) return accept(powers);
    const fresh = news(powers, can, have?.powers ?? { kinds: [], code: [] });
    const kinds = fresh.filter((f) => !f.again);
    // the very files the store lists were looked at there: only something it could not do before is worth a question
    if (kinds.length === 0 && this.verified.has(`${key}#${sig}`)) return accept(powers);
    // its automations and definitions are as they were: what changed (a template, a style, the readme) runs nothing
    if (have && (await this.sameParts(copy, files))) return accept(powers);
    return { use: kept, dirty: false, wait: Infinity, offer: this.offer({ ...base, why: have ? 'changed' : 'new', fresh, code: code.filter((c) => !have?.powers.code.includes(sha1(c.text.trim()))), checkable: kinds.length === 0 }) };
  }

  private async sameParts(copy: string, files: Map<string, Uint8Array>): Promise<boolean> {
    const part = /^(automations|definitions)\//;
    const names = [...files.keys()].filter((n) => part.test(n));
    let n = 0;
    for (const p of ['automations', 'definitions']) n += ((await fs.readdir(path.join(copy, p)).catch(() => [])) as string[]).length;
    if (n !== names.length) return false;
    for (const rel of names) {
      const old = await readOrNull(path.join(copy, ...rel.split('/')));
      if (!old || fingerprint(old) !== fingerprint(files.get(rel)!)) return false;
    }
    return true;
  }
}

interface Fresh {
  kind: string;
  text: string;
  warn: boolean;
  /** something it could do already, done with other code */
  again?: boolean;
}

/** What automations can do now that they could not before; and scripts or programs that are not the ones from before. */
function news(now: Powers, can: Capability[], was: Powers): Fresh[] {
  const out: Fresh[] = can.filter((c) => !was.kinds.includes(c.kind)).map((c) => ({ kind: c.kind, text: c.text, warn: c.warn === true }));
  if (now.code.some((c) => !was.code.includes(c))) {
    for (const [kind, what] of [['runs-js', 'Runs a changed script'], ['runs-shell', 'Runs a changed program'], ['installs-automations', 'Adds other automations than before']] as const) {
      if (now.kinds.includes(kind) && was.kinds.includes(kind)) out.push({ kind: `${kind}-changed`, text: what, warn: kind === 'runs-shell', again: true });
    }
  }
  return out;
}
