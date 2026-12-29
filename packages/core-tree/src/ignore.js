// `.caveignore`: files, folders and workspaces Cave Notes should pretend are not there.
//
// A `.caveignore` file can sit in any folder. Its lines are patterns (the same idea as `.gitignore`), read relative to the
// folder that holds the file. The lines are read in order and, for any path, the LAST line that matches it decides:
//
//   # a comment               blank lines and lines starting with # do nothing
//   build                     a file or folder called "build", at any depth below this folder
//   *.psd                     `*` stands for any characters inside one name; `?` for one character
//   *.{md,txt}                {a,b} stands for either: all of those that end in .md or .txt
//   drafts/                   a trailing slash: folders only (`folder:drafts` says the same)
//   file:*                    `file:` at the start: files only (so `file:*` is every file, and no folder)
//   /archive                  a leading slash (or any slash in the middle): counted from this folder only
//   X/docs/.cave-notes        with `*` for X: one folder level, so the `.cave-notes` of any `docs` one level down
//   (two stars, slash) old    two stars cross folder levels: any "old" anywhere
//   !keep.md                  a line starting with ! brings back what an earlier line ignored (a `!` line can be
//                             followed by `file:` or `folder:` too)
//   *@notes                   `@notes` stands for the endings of every file the app opens itself: the note types of the
//                             workspace, .canvas and .view (in small or capital letters). `\@notes` is the text itself.
//
// So to hide everything in a folder but what the app opens, and keep its folders: `file:attachments/**`, then
// `!file:attachments/**/*@notes`.
//
// A folder that matches is ignored with everything in it, unless a later `!` line brings something in it back. So to keep
// only the notes of a folder: `attachments/**` (ignore everything in it), `!attachments/**/` (but not its folders, so the
// notes in them can be reached), `!attachments/**/*.{md,txt}` (and bring back the notes).
// A pattern that matches a `.cave-notes` folder only says that folder does not make a workspace: the folder around it
// stays an ordinary folder.
//
// The open workspace's own `.cave-notes` can never be ignored, and a scan for workspaces drops a line that would hide every
// workspace it finds (see `scanForWorkspaces`).
import { fs as fsp, path } from '@cave-notes/platform';
import { noteExtensions } from './paths.js';

export const IGNORE_FILE = '.caveignore';

/** Line numbers of the whole-computer file start here, so they never meet those of a `.caveignore` in a folder. */
export const GLOBAL_BASE = 1_000_000;

/** The rules of the whole-computer file's text, read again only when the text is different. */
let lastGlobal = { text: null, rules: [] };
function globalRules(get) {
  const text = get ? get() : null;
  if (!text) return [];
  if (lastGlobal.text !== text) lastGlobal = { text, rules: parseIgnore(text, { global: true }) };
  return lastGlobal.rules;
}

/** The path of a folder as the whole-computer file sees it: from the top of the disk, with `/`, ending with a slash. */
const absPrefixOf = (root) => path.resolve(root).split(path.sep).filter(Boolean).join('/') + '/';

/**
 * The most alternatives `{a,b}` groups may expand to in one line; a line past it is skipped, like a line that is not valid.
 */
const MAX_ALTERNATIVES = 256;

/**
 * A glob as a list of steps: `{ lit }`, `{ one }` (`?`), `{ star }` (`*`), `{ any }` (`**`), `{ dirs }` (`**` + `/`: any number
 * of folders, also none), `{ cls }` (`[...]`, tested one character at a time) and `{ alts }` (`{a,b}`: a list of steps for each).
 * With it, how many alternatives the groups make together. Null when the line cannot be read (a class that is not valid, too
 * many alternatives).
 */
function globSteps(glob) {
  const steps = [];
  let count = 1;
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        if (glob[i + 2] === '/') {
          steps.push({ dirs: true });
          i += 2;
        } else {
          steps.push({ any: true });
          i += 1;
        }
      } else steps.push({ star: true });
    } else if (c === '?') steps.push({ one: true });
    else if (c === '[') {
      const end = glob.indexOf(']', i + 2);
      if (end === -1) steps.push({ lit: '[' });
      else {
        const body = glob.slice(i + 1, end).replace(/^!/, '^').replace(/\\/g, '\\\\');
        let cls;
        try {
          cls = new RegExp(`^[${body}]$`, 'u');
        } catch {
          return null;
        }
        steps.push({ cls });
        i = end;
      }
    } else if (c === '{') {
      const end = glob.indexOf('}', i + 1);
      if (end === -1) steps.push({ lit: '{' });
      else {
        const alts = glob.slice(i + 1, end).split(',').map(globSteps);
        if (alts.some((p) => p === null)) return null;
        count *= alts.reduce((n, p) => n + p.count, 0);
        if (count > MAX_ALTERNATIVES) return null;
        steps.push({ alts: alts.map((p) => p.steps) });
        i = end;
      }
    } else if (c === '\\' && i + 1 < glob.length) {
      steps.push({ lit: glob[i + 1] });
      i += 1;
    } else steps.push({ lit: c });
  }
  return { steps, count };
}

/**
 * The steps as numbered states (a small automaton). The alternatives of a group are ways through it that come together again
 * after it, so groups one after the other add up and do not multiply: `{a,b,c}{a,b,c}{a,b,c}` is 9 states and not 27 lines.
 * State 0 is the end of the line; `to` is the state after a step.
 */
function automaton(steps) {
  const states = [{ end: true }];
  const add = (state) => states.push(state) - 1;
  const build = (list, to) => {
    let at = to;
    for (let i = list.length - 1; i >= 0; i--) {
      const st = list[i];
      if (st.alts) at = add({ ways: [...new Set(st.alts.map((a) => build(a, at)))] });
      else if (st.dirs) at = add({ dirs: true, to: at, inside: add({ inside: true, to: at }) });
      else at = add({ ...st, to: at });
    }
    return at;
  };
  const start = build(steps, 0);
  return { states, start };
}

/**
 * Whether `text` matches, by walking every way through the states at once. The time grows with the length of the text times
 * the length of the line, whatever the line is: a regular expression built from a line such as `**a**a**a**a**c` can take
 * minutes on a long path, and a `.caveignore` may come from anywhere a workspace is synced from.
 * `anywhere`: the match may also start just after any `/` (a line without a slash in it names a file or folder at any depth).
 */
function matches({ states, start }, text, anywhere) {
  const seen = new Int32Array(states.length).fill(-1); // the place in the text a state was last reached at
  let now = [];
  let next = [];
  /** Reach a state, and all that can be reached from it without a character. */
  const reach = (list, first, k) => {
    const stack = [first];
    while (stack.length > 0) {
      const s = stack.pop();
      if (seen[s] === k) continue;
      seen[s] = k;
      const st = states[s];
      if (st.ways) {
        stack.push(...st.ways);
        continue;
      }
      list.push(s);
      if (st.star || st.any || st.dirs) stack.push(st.to);
    }
  };
  reach(now, start, 0);
  for (let k = 0; k < text.length; k++) {
    const c = text[k];
    next.length = 0;
    for (const s of now) {
      const st = states[s];
      if (st.end) continue;
      if (st.lit !== undefined) {
        if (c === st.lit) reach(next, st.to, k + 1);
      } else if (st.any) reach(next, s, k + 1);
      else if (st.dirs || st.inside) {
        reach(next, st.dirs ? st.inside : s, k + 1);
        if (c === '/') reach(next, st.to, k + 1);
      } else if (c !== '/') {
        if (st.star) reach(next, s, k + 1);
        else if (st.one || st.cls.test(c)) reach(next, st.to, k + 1);
      }
    }
    if (anywhere && c === '/') reach(next, start, k + 1);
    [now, next] = [next, now];
    if (now.length === 0) {
      // nothing goes on from here: on to the next name, when the match may start there
      const slash = anywhere ? text.indexOf('/', k + 1) : -1;
      if (slash < 0) return false;
      k = slash - 1;
    }
  }
  return seen[0] === text.length;
}

/** A matcher for one line's glob, with the `test(text)` of a regular expression. Null when the line cannot be read. */
function globMatcher(glob, anchored) {
  const read = globSteps(glob);
  if (read === null) return null;
  const auto = automaton(read.steps);
  return { source: glob, test: (text) => matches(auto, text, !anchored) };
}

/** `@notes` in a line (not after a backslash, and not the start of a longer word). */
const NOTES_WORD = /(?<!\\)@notes(?![A-Za-z0-9_])/;
const NOTES_WORD_ALL = new RegExp(NOTES_WORD.source, 'g');

/** The endings `@notes` stands for: the note types now in force, .canvas and .view, each in small and in capital letters. */
export function appExtensions() {
  const out = [];
  for (const e of [...noteExtensions(), '.canvas', '.view']) for (const v of [e.toLowerCase(), e.toUpperCase()]) if (!out.includes(v)) out.push(v);
  return out;
}

/**
 * A matcher for a line, with `@notes` put in as `{.md,.MD,.canvas,...}`. The note types of a workspace can change while
 * its rules are kept, so a line with `@notes` is made again whenever they do.
 */
function lineMatcher(glob, anchored) {
  if (!NOTES_WORD.test(glob)) return globMatcher(glob, anchored);
  let key = null;
  let m = null;
  const now = () => {
    const exts = appExtensions();
    const k = exts.join(',');
    if (k !== key) {
      key = k;
      m = globMatcher(glob.replace(NOTES_WORD_ALL, `{${k}}`), anchored);
    }
    return m;
  };
  if (!now()) return null;
  return { source: glob, test: (text) => now()?.test(text) ?? false };
}

/**
 * Read the text of one `.caveignore` file.
 * @returns {Array<{ line: string, number: number, negate: boolean, dirOnly: boolean, fileOnly: boolean, re: RegExp }>}
 */
export function parseIgnore(text, options = {}) {
  const rules = [];
  const lines = String(text ?? '').replace(/^\uFEFF/, '').split(/\r?\n/);
  lines.forEach((raw, i) => {
    let line = raw.replace(/(?<!\\)\s+$/, '');
    if (!line || line.startsWith('#')) return;
    const negate = line.startsWith('!');
    if (negate) line = line.slice(1);
    let dirOnly = false;
    let fileOnly = false;
    const kindPrefix = /^(file|folder):/i.exec(line);
    if (kindPrefix) {
      if (kindPrefix[1].toLowerCase() === 'file') fileOnly = true;
      else dirOnly = true;
      line = line.slice(kindPrefix[0].length);
    }
    if (line.endsWith('/')) {
      dirOnly = true;
      line = line.replace(/\/+$/, '');
    }
    if (!line) return;
    // in the file for the whole computer only a leading slash anchors a line (to an absolute path); a line with a slash in
    // the middle, such as `*/docs/.cave-notes`, matches wherever it fits
    const anchored = line.startsWith('/') || (!options.global && line.slice(0, -1).includes('/'));
    line = line.replace(/^\/+/, '');
    if (!line) return;
    const re = lineMatcher(line, anchored);
    if (!re) return; // a pattern that is not valid is skipped
    rules.push({ line: raw.trim(), number: (options.global ? GLOBAL_BASE : 0) + i + 1, negate, dirOnly, fileOnly, re, ...(options.global ? { global: true } : {}) });
  });
  return rules;
}

/**
 * The decision of a set of ignore files about one path.
 * Each step of the path (`a`, `a/b`, `a/b/c.md`) is judged by the last line that matches it; a step no line matches takes the
 * decision of the step before it. So a folder ignored by one line takes everything in it with it, and a later `!` line that
 * matches something inside brings it back.
 * @param {(dirRel: string) => Array<ReturnType<typeof parseIgnore>[number]> | null} rulesFor  the rules of the `.caveignore` in a folder
 * @param {string} rel   path relative to the root, with `/`
 * @param {boolean} isDir  whether `rel` is a folder
 * @param {Set<string>} [off]  lines (as "folder:number") that are switched off
 * @param {string} [absPrefix]  where `rel` starts on the disk (`home/me/notes/`), for the lines of the whole-computer file
 * @returns {{ ignored: boolean, by: string | null, reinclude: boolean }}  `by` names the line that ignores it, as "folder:number";
 *   `reinclude` says that some `!` line is in force, so something inside an ignored folder may still be wanted
 */
export function decide(rulesFor, rel, isDir, off, absPrefix = '') {
  const parts = rel.split('/');
  let ignored = false;
  let by = null;
  let reinclude = false;
  for (let n = 1; n <= parts.length; n++) {
    const stepIsDir = n < parts.length || isDir;
    let hit = null;
    let hitNegated = false;
    // ignore files from the root down to the folder that holds this step; a deeper file (or a later line) wins
    for (let d = 0; d < n; d++) {
      const dirRel = parts.slice(0, d).join('/');
      const rules = rulesFor(dirRel);
      if (!rules || rules.length === 0) continue;
      const sub = parts.slice(d, n).join('/');
      for (const r of rules) {
        if (off?.has(`${dirRel}:${r.number}`)) continue;
        if (r.negate) reinclude = true;
        if (r.dirOnly && !stepIsDir) continue;
        if (r.fileOnly && stepIsDir) continue;
        if (r.re.test(r.global ? absPrefix + sub : sub)) {
          hit = `${dirRel}:${r.number}`;
          hitNegated = r.negate;
        }
      }
    }
    if (hit) {
      ignored = !hitNegated;
      by = hitNegated ? null : hit;
    }
  }
  return { ignored, by, reinclude };
}

/**
 * Ignore rules of a folder tree, read from disk when first needed and kept until `reset()`.
 * @param {string} root  absolute folder
 * @param {object} [options]
 * @param {Set<string>} [options.off]  lines to leave out, as "folder:number"
 * @param {object} [options.fs]  file system overrides
 */
export function createIgnore(root, options = {}) {
  const fs = { ...fsp, ...(options.fs ?? {}) };
  const off = options.off ?? new Set();
  const cache = new Map(); // dirRel -> rules | null
  const abs = (dirRel) => (dirRel === '' ? root : path.join(root, ...dirRel.split('/')));
  const prefix = absPrefixOf(root);
  // the whole-computer file comes first, so a `.caveignore` in the folder itself can bring back what it ignores
  const rulesOf = (dirRel) => {
    const own = cache.get(dirRel) ?? null;
    if (dirRel !== '') return own;
    const g = globalRules(options.global);
    return g.length === 0 ? own : [...g, ...(own ?? [])];
  };

  async function load(dirRel) {
    if (cache.has(dirRel)) return cache.get(dirRel);
    let rules = null;
    try {
      const text = await fs.readFile(path.join(abs(dirRel), IGNORE_FILE), 'utf8');
      rules = parseIgnore(text);
    } catch {
      rules = null; // no file, or not readable: nothing is ignored
    }
    cache.set(dirRel, rules);
    return rules;
  }

  /** Whether `rel` (a path under the root) is ignored. */
  async function check(rel, isDir = false) {
    const clean = String(rel).replace(/^\/+|\/+$/g, '');
    if (!clean) return { ignored: false, by: null, reinclude: false };
    const parts = clean.split('/');
    for (let d = 0; d < parts.length; d++) await load(parts.slice(0, d).join('/'));
    return decide(rulesOf, clean, isDir, off, prefix);
  }

  return {
    /** @returns {Promise<boolean>} */
    isIgnored: async (rel, isDir = false) => (await check(rel, isDir)).ignored,
    /** Whether a walk can leave this folder out altogether: it is ignored and no `!` line could bring anything in it back. */
    skipDir: async (rel) => {
      const r = await check(rel, true);
      return r.ignored && !r.reinclude;
    },
    check,
    /** Forget what was read (a `.caveignore` changed). */
    reset: () => cache.clear(),
    /** Every line of the ignore files read so far, as "folder:number" -> text. */
    lines: () => {
      const out = new Map();
      for (const [dirRel, rules] of cache) for (const r of rules ?? []) out.set(`${dirRel}:${r.number}`, r.line);
      for (const r of globalRules(options.global)) out.set(`:${r.number}`, r.line);
      return out;
    },
  };
}

/** The same, for code that cannot wait (the file watcher decides inside a callback). Reads with the given sync function. */
export function createIgnoreSync(root, readFileSync, options = {}) {
  const off = options.off ?? new Set();
  const cache = new Map();
  const abs = (dirRel) => (dirRel === '' ? root : path.join(root, ...dirRel.split('/')));
  const prefix = absPrefixOf(root);
  const load = (dirRel) => {
    if (dirRel === '') {
      const own = loadOwn('');
      const g = globalRules(options.global);
      return g.length === 0 ? own : [...g, ...(own ?? [])];
    }
    return loadOwn(dirRel);
  };
  const loadOwn = (dirRel) => {
    if (cache.has(dirRel)) return cache.get(dirRel);
    let rules = null;
    try {
      rules = parseIgnore(readFileSync(path.join(abs(dirRel), IGNORE_FILE), 'utf8'));
    } catch {
      rules = null;
    }
    cache.set(dirRel, rules);
    return rules;
  };
  return {
    isIgnored(rel, isDir = false) {
      const clean = String(rel).replace(/^\/+|\/+$/g, '');
      if (!clean) return false;
      return decide(load, clean, isDir, off, prefix).ignored;
    },
    skipDir(rel) {
      const clean = String(rel).replace(/^\/+|\/+$/g, '');
      if (!clean) return false;
      const r = decide(load, clean, true, off, prefix);
      return r.ignored && !r.reinclude;
    },
    reset: () => cache.clear(),
  };
}
