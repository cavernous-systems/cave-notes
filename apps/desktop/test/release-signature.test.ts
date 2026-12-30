import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { checkRelease, isOfficial, RELEASE_KEYS, signedName } from '../src/main/release-signature';
import { findUpdate, installUpdate } from '../src/main/updater';

const pair = () => {
  const k = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { priv: k.privateKey, pub: k.publicKey.export({ type: 'spki', format: 'pem' }) as string };
};
const mine = pair();
const theirs = pair();
const sha = (b: Buffer): string => crypto.createHash('sha256').update(b).digest('hex');
const app = (tag: string): Buffer => {
  const b = Buffer.alloc(1_200_000, 7);
  Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0, 0x41, 0x49, 0x02]).copy(b, 0);
  Buffer.from(tag).copy(b, 100);
  return b;
};
const text = (version: string, files: Record<string, Buffer>): string => ['cave-notes release 1', `version ${version}`, ...Object.entries(files).map(([n, b]) => `file ${sha(b)} ${b.length} ${n}`), ''].join('\n');
const sign = (signed: string, key = mine.priv) => ({ signed, signature: crypto.sign('sha512', Buffer.from(signed), key).toString('base64') });
const nameOf = (v: string): string => `Cave_Notes-${v}-x86_64.AppImage`;

const made: string[] = [];
afterAll(() => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const tmp = (): string => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-sig-')); made.push(d); return d; };

/** GitHub with whatever someone who has the account puts there: checksums that fit, names and numbers as they like. */
function github(tag: string, file: Buffer, doc: unknown, name = nameOf(tag)) {
  const asked: string[] = [];
  const fetch = async (url: string) => {
    asked.push(url);
    const say = (data: unknown, body: Buffer | null = null, status = 200) => ({ ok: status < 400, status, json: async () => JSON.parse(JSON.stringify(data)), headers: { get: () => (body ? String(body.length) : null) }, body: body ? new Response(new Uint8Array(body)).body : null });
    if (url.includes('api.github.com')) return say({ tag_name: `v${tag}`, assets: [{ name, browser_download_url: 'https://dl/app', size: file.length, digest: `sha256:${sha(file)}` }, ...(doc === undefined ? [] : [{ name: signedName(tag), browser_download_url: 'https://dl/signed' }])] });
    if (url === 'https://dl/signed') return doc === 404 ? say({}, null, 404) : say(doc);
    return say({}, file);
  };
  return { fetch, asked };
}
async function update(tag: string, file: Buffer, doc: unknown, over: { name?: string; source?: string } = {}) {
  const dir = tmp();
  const target = path.join(dir, 'App.AppImage');
  fs.writeFileSync(target, app('old'));
  const g = github(tag, file, doc, over.name);
  let started = 0;
  const offer = await findUpdate({ current: '1.0.0', source: over.source ?? '', variant: 'fuse2', arch: 'x64', fetch: g.fetch });
  const error = await installUpdate({ offer: offer!, target, fetch: g.fetch, backupDir: dir, keys: [mine.pub], selfTest: async (f) => { started++; fs.accessSync(f, fs.constants.X_OK); } }).then(() => null, (e: Error) => e.message);
  return { error, now: fs.readFileSync(target).subarray(100, 103).toString(), started, downloaded: g.asked.includes('https://dl/app'), left: fs.readdirSync(dir) };
}

describe('an update of the project has to be signed', () => {
  const good = app('new');
  it('a signed one is installed', async () => {
    const r = await update('1.1.0', good, sign(text('1.1.0', { 'x.apk': app('apk'), [nameOf('1.1.0')]: good })));
    expect(r).toMatchObject({ error: null, now: 'new', started: 1 });
  });
  it('nothing else is: it is not even started, and the version in place stays', async () => {
    const evil = app('bad');
    const real = sign(text('1.1.0', { [nameOf('1.1.0')]: good }));
    const attacks: Record<string, [Parameters<typeof update>, RegExp]> = {
      'no signature': [['1.1.0', evil, undefined], /not signed/],
      'a signature that is gone': [['1.1.0', evil, 404], /could not be downloaded/],
      'signed with another key': [['1.1.0', evil, sign(text('1.1.0', { [nameOf('1.1.0')]: evil }), theirs.priv)], /not that of the maker/],
      'the real signature, another file': [['1.1.0', evil, real], /not the one that was signed/],
      'the real text changed': [['1.1.0', evil, { ...real, signed: text('1.1.0', { [nameOf('1.1.0')]: evil }) }], /not that of the maker/],
      'a line added to the real text': [['1.1.0', evil, { ...real, signed: `${real.signed}file ${sha(evil)} ${evil.length} ${nameOf('1.1.0')}\n` }], /not that of the maker/],
      'an old release under a new number': [['9.0.0', good, real, { name: nameOf('1.1.0') }], /signed as another version/],
      'an old release under a new number and name': [['9.0.0', good, real], /signed as another version/],
      'another file of the same release': [['1.1.0', good, sign(text('1.1.0', { 'Cave_Notes-1.1.0.apk': good }))], /does not name this file/],
      'a signature of another kind of text': [['1.1.0', evil, sign(`version 1.1.0\n${text('1.1.0', { [nameOf('1.1.0')]: evil })}`)], /a kind/],
      'nonsense': [['1.1.0', evil, 'x'], /cannot be read/],
      'nothing at all': [['1.1.0', evil, null], /cannot be read/],
      'lists': [['1.1.0', evil, { signed: ['a'], signature: {} }], /cannot be read/],
      'an empty signature': [['1.1.0', evil, { ...real, signature: '' }], /not that of the maker/],
      'the address typed out': [['1.1.0', evil, undefined, { source: 'https://www.github.com/Cavernous-Systems/Cave-Notes.git' }], /not signed/],
      'the address under its earlier name': [['1.1.0', evil, undefined, { source: 'https://github.com/elvishcraftsman/cave-notes' }], /not signed/],
      'the address of the API': [['1.1.0', evil, undefined, { source: 'https://api.github.com/repos/cavernous-systems/cave-notes/releases/latest' }], /not signed/],
    };
    for (const [how, [args, why]] of Object.entries(attacks)) {
      const r = await update(...args);
      expect(r.error, how).toMatch(why);
      expect(r, how).toMatchObject({ now: 'old', started: 0, left: ['App.AppImage'] });
    }
  });
  it('nothing is downloaded when the signature is already wrong', async () => {
    expect((await update('1.1.0', app('bad'), undefined)).downloaded).toBe(false);
  });
  it('the address of one of its files asks for the signature beside it', async () => {
    const o = await findUpdate({ current: '1.0.0', variant: 'fuse2', source: `https://github.com/cavernous-systems/cave-notes/releases/download/v1.1.0/${nameOf('1.1.0')}`, fetch: (async () => { throw new Error(); }) as never });
    expect(o?.signed).toBe(`https://github.com/cavernous-systems/cave-notes/releases/download/v1.1.0/${signedName('1.1.0')}`);
  });
  it('someone’s own address goes on working without one', async () => {
    expect(await update('1.1.0', good, undefined, { source: 'https://api.github.com/repos/me/my-cave/releases/latest' })).toMatchObject({ error: null, now: 'new' });
    expect(isOfficial('https://example.org/cavernous-systems/cave-notes')).toBe(false);
    expect(isOfficial('https://github.com/me/cave-notes')).toBe(false);
  });
});

describe('the key the app knows', () => {
  it('is a strong public key, and nothing private is in the file', () => {
    expect(RELEASE_KEYS.length).toBeGreaterThan(0);
    for (const k of RELEASE_KEYS) {
      expect(k).not.toMatch(/PRIVATE/);
      expect(crypto.createPublicKey(k).asymmetricKeyDetails!.modulusLength).toBeGreaterThanOrEqual(4096);
    }
    expect(checkRelease(sign(text('1.1.0', { a: app('x') })), { version: '1.1.0', name: 'a' })).toHaveProperty('error');
  });
});

const hasJava = spawnSync('keytool', ['-help']).error === undefined && spawnSync('javac', ['-version']).error === undefined;
describe.skipIf(!hasJava)('the signing tool, with a key made for the test', () => {
  const tool = path.join(import.meta.dirname, '../../../scripts/signing/sign-release.mjs');
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^CAVE_KEY/.test(k)));
  function repo(type: string) {
    const dir = tmp();
    const android = path.join(dir, 'apps/mobile/android');
    fs.mkdirSync(android, { recursive: true });
    execFileSync('keytool', ['-genkeypair', '-keystore', path.join(android, 'k.jks'), '-storetype', type, '-alias', 'cavenotes', '-keyalg', 'RSA', '-keysize', '2048', '-storepass', 'pass word', '-keypass', 'pass word', '-dname', 'CN=T'], { stdio: 'ignore' });
    fs.writeFileSync(path.join(android, 'keystore.properties'), 'storeFile=k.jks\nstorePassword=pass word\nkeyAlias=cavenotes\nkeyPassword=pass word\n');
    const pub = execFileSync('sh', ['-c', `keytool -exportcert -rfc -keystore "${path.join(android, 'k.jks')}" -alias cavenotes -storepass 'pass word' 2>/dev/null`], { encoding: 'utf8' });
    const keys = path.join(dir, 'keys.json');
    const pem = new crypto.X509Certificate(pub).publicKey.export({ type: 'spki', format: 'pem' }) as string;
    fs.writeFileSync(keys, JSON.stringify({ keys: [pem] }));
    return { dir, pem, keys };
  }
  const run = (args: string[], more: Record<string, string> = {}) => spawnSync(process.execPath, [tool, ...args], { encoding: 'utf8', env: { ...env, ...more } as NodeJS.ProcessEnv });
  it.each(['JKS', 'PKCS12'])('a %s key: what it signs is what the app accepts', (type) => {
    const r = repo(type);
    const file = path.join(r.dir, nameOf('1.1.0'));
    fs.writeFileSync(file, app('new'));
    expect(run(['check', r.dir], { CAVE_RELEASE_KEYS: r.keys }).status).toBe(0);
    const out = path.join(r.dir, signedName('1.1.0'));
    const s = run(['sign', r.dir, '1.1.0', out, file], { CAVE_RELEASE_KEYS: r.keys });
    expect(s.stderr.replace(/^Picked up.*$/gm, '').trim() + s.status).toBe('0');
    expect(checkRelease(JSON.parse(fs.readFileSync(out, 'utf8')), { version: '1.1.0', name: nameOf('1.1.0') }, [r.pem])).toEqual({ sha256: sha(app('new')), size: 1_200_000 });
  }, 60_000);
  it('says no to a key the app does not know, and never shows the password', () => {
    const r = repo('PKCS12');
    const file = path.join(r.dir, 'a.AppImage');
    fs.writeFileSync(file, 'x');
    const out = path.join(r.dir, 'out.json');
    const c = run(['check', r.dir]);
    expect(c.status).toBe(1);
    expect(c.stderr).toMatch(/not the one Cave Notes knows/);
    const s = run(['sign', r.dir, '1.1.0', out, file]);
    expect(s.status).toBe(1);
    expect(fs.existsSync(out)).toBe(false);
    const wrong = run(['check', r.dir], { CAVE_KEYSTORE_PASSWORD: 'wrong one' });
    expect(wrong.status).toBe(1);
    expect(c.stdout + c.stderr + s.stdout + s.stderr + wrong.stdout + wrong.stderr).not.toMatch(/pass word|wrong one/);
    fs.rmSync(path.join(r.dir, 'apps/mobile/android/keystore.properties'));
    expect(run(['check', r.dir]).stderr).toMatch(/is not set/);
  }, 60_000);
});
