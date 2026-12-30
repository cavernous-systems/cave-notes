// Signs the files of a release with the Android signing key, so that the app can tell a real update from one that someone else
// put on GitHub (checked in apps/desktop/src/main/release-signature.ts).
//
//   node sign-release.mjs check <repo>                              is the key here, and is it the one the app knows?
//   node sign-release.mjs sign <repo> <version> <out> <file>...     write <out>: what the files are, and the signature
//
// This folder works on its own, wherever it is copied: build.sh uses a copy when it builds an earlier version of the app.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = import.meta.dirname;
const die = (m) => {
  console.error(`Error: ${m}`);
  process.exit(1);
};
const known = JSON.parse(fs.readFileSync(process.env.CAVE_RELEASE_KEYS || path.join(here, 'release-keys.json'), 'utf8')).keys.map((k) => crypto.createPublicKey(k));

function java() {
  const dir = '/usr/lib/jvm';
  const jdk = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((n) => /^(java-21-openjdk|temurin-21)/.test(n)).map((n) => path.join(dir, n)).find((d) => fs.existsSync(path.join(d, 'bin/javac')));
  return jdk ? path.join(jdk, 'bin/java') : 'java';
}
function key(...args) {
  const r = spawnSync(java(), [path.join(here, 'ReleaseKey.java'), ...args], { encoding: 'utf8' });
  if (r.error) die('Java 21 is needed to use the signing key: sudo apt install openjdk-21-jdk-headless');
  if (r.status !== 0) die((r.stderr || '').split('\n').filter((l) => l && !l.startsWith('Picked up')).join('\n') || 'the signing key could not be used.');
  return r.stdout.trim();
}

const [what, repo, version, out, ...files] = process.argv.slice(2);
if (!repo || !['check', 'sign'].includes(what)) die('say: check <repo>, or: sign <repo> <version> <out> <file>...');
const android = path.join(path.resolve(repo), 'apps/mobile/android');

if (what === 'check') {
  const mine = crypto.createPublicKey(key('public', android));
  if (!known.some((k) => k.equals(mine))) die('the signing key on this computer is not the one Cave Notes knows, so nobody could install the update. See docs/developers/releasing.md.');
  console.log('The signing key is here, and it is the one Cave Notes knows.');
} else {
  if (!version || !out || files.length === 0) die('say: sign <repo> <version> <out> <file>...');
  const lines = files.map((f) => {
    const data = fs.readFileSync(f);
    const name = path.basename(f);
    if (/\s/.test(name)) die(`a file of a release cannot have a space in its name: ${name}`);
    return `file ${crypto.createHash('sha256').update(data).digest('hex')} ${data.length} ${name}`;
  });
  const signed = ['cave-notes release 1', `version ${version}`, ...lines, ''].join('\n');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cave-sign-'));
  let signature;
  try {
    fs.writeFileSync(path.join(tmp, 'release.txt'), signed);
    signature = key('sign', android, path.join(tmp, 'release.txt'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  if (!known.some((k) => crypto.verify('sha512', Buffer.from(signed), k, Buffer.from(signature, 'base64')))) die('the signature does not fit a key Cave Notes knows. Nothing was written.');
  fs.writeFileSync(out, `${JSON.stringify({ signed, signature }, null, 2)}\n`);
  console.log(`Signed ${files.length} ${files.length === 1 ? 'file' : 'files'} of ${version}.`);
}
