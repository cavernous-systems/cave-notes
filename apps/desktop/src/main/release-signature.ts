/**
 * Whether a release was made by the person who makes Cave Notes, and not only put where releases are kept. A checksum on GitHub
 * cannot tell: who can change the file there can change the checksum with it. So each release has a file that says what its
 * files are, signed with a key that is only on the computer releases are made on (scripts/signing); the app has the public half.
 *
 *   Cave_Notes-0.41.0.signed.json   { "signed": "cave-notes release 1\nversion 0.41.0\nfile <sha256> <size> <name>\n…", "signature": "<base64>" }
 *
 * The version is signed too, or an old release with a known fault could be offered again under a new number.
 */
import crypto from 'node:crypto';
import known from '../../../../scripts/signing/release-keys.json';

export const RELEASE_KEYS: readonly string[] = known.keys;

/** The repositories whose releases have to be signed: the project's own, also under the name it had before. */
const OFFICIAL = new Set(['cavernous-systems/cave-notes', 'elvishcraftsman/cave-notes']);

/** Whether an address is one of the project's own: of its releases in GitHub's API, or of a file of a release. */
export function isOfficial(url: string): boolean {
  const u = new URL(url);
  const parts = u.pathname.toLowerCase().split('/').filter(Boolean);
  if (u.hostname === 'api.github.com' && parts.shift() !== 'repos') return false;
  return /^(api\.|www\.)?github\.com$/.test(u.hostname) && OFFICIAL.has(`${parts[0]}/${parts[1]}`);
}

export const signedName = (version: string): string => `Cave_Notes-${version}.signed.json`;

/** What the signed file says of one file of a version, or in words why it does not count. */
export function checkRelease(doc: unknown, want: { version: string; name: string }, keys: readonly string[] = RELEASE_KEYS): { sha256: string; size: number } | { error: string } {
  const { signed, signature } = (doc && typeof doc === 'object' ? doc : {}) as { signed?: unknown; signature?: unknown };
  if (typeof signed !== 'string' || typeof signature !== 'string') return { error: 'its signature cannot be read' };
  const sig = Buffer.from(signature, 'base64');
  const fits = keys.some((k) => {
    try {
      return crypto.verify('sha512', Buffer.from(signed, 'utf8'), k, sig);
    } catch {
      return false;
    }
  });
  if (!fits) return { error: 'its signature is not that of the maker of Cave Notes' };
  const [kind, version, ...files] = signed.split('\n');
  if (kind !== 'cave-notes release 1') return { error: 'its signature is of a kind this version does not know' };
  if (version !== `version ${want.version}`) return { error: 'it is signed as another version' };
  for (const line of files) {
    const m = /^file ([0-9a-f]{64}) (\d{1,12}) (\S+)$/.exec(line);
    if (m && m[3] === want.name) return { sha256: m[1]!, size: Number(m[2]) };
  }
  return { error: 'its signature does not name this file' };
}
