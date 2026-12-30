/**
 * Paths on Windows. The main process and the workers use them as Windows writes them (`C:\Notes\A.md`); the windows of the app
 * were written for `/` and get them with that (`C:/Notes/A.md`), which Windows understands as well. The two meet only here, at the
 * door between them, so nothing on either side has to think of it. On other systems nothing is changed.
 */
const ABS_WIN = /^(?:[A-Za-z]:\\|\\\\[^\\/])[^\n\r]*$/;
const ABS_SLASH = /^(?:[A-Za-z]:\/|\/\/[^\\/])[^\n\r]*$/;

/** What a worker answers with is mostly text of notes, which must stay as it is: only these fields of it are paths on disk. */
const PATH_KEYS = new Set(['root', 'workspaceRoot', 'absPath', 'abs', 'dir', 'folder', 'dataDir', 'target']);

const out = (s: string): string => (s.length < 1000 && ABS_WIN.test(s) ? s.replace(/\\/g, '/') : s);
const back = (s: string): string => (s.length < 1000 && ABS_SLASH.test(s) ? s.replace(/\//g, '\\') : s);

function map(v: unknown, f: (s: string) => string, only: Set<string> | null, inKey: boolean, depth = 0): unknown {
  if (typeof v === 'string') return only === null || inKey ? f(v) : v;
  if (v === null || typeof v !== 'object' || depth > 8 || ArrayBuffer.isView(v) || v instanceof ArrayBuffer || v instanceof Date) return v;
  if (Array.isArray(v)) return v.map((x) => map(x, f, only, inKey, depth + 1));
  const o: Record<string, unknown> = {};
  // the names of fields too: settings keep some things by the folder of a workspace
  for (const [k, x] of Object.entries(v)) o[only === null ? f(k) : k] = map(x, f, only, only?.has(k) ?? false, depth + 1);
  return o;
}

/** Everything the main process tells a window. */
export const toWindow = (v: unknown, platform: string = process.platform): unknown => (platform === 'win32' ? map(v, out, null, false) : v);
/** What a worker tells a window: only fields known to be paths on disk. `whole`: the answer itself is one. */
export const workerToWindow = (v: unknown, whole = false, platform: string = process.platform): unknown => (platform === 'win32' ? map(v, out, PATH_KEYS, whole) : v);
/** What a window tells the main process. */
export const fromWindowPaths = <T>(v: T, platform: string = process.platform): T => (platform === 'win32' ? (map(v, back, null, false) as T) : v);
