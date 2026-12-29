/**
 * Plugin files nobody made with Cave Notes: zips that lie, and packages whose plugin.yaml says anything. Both zip readers (the
 * desktop's and the phone's) either give files with safe names or say no, and never fill the memory; a package is read or refused.
 */
import { describe, expect, it } from 'vitest';
import { parsePackage, planInstall, safeRel } from '@cave-notes/service/plugins';
import { unpackZip } from '../../../packages/service/src/webZip';
import { readZip, zipFiles } from '../src/main/zip';
import { readPluginBytes } from '../src/main/pluginSource';

const enc = new TextEncoder();
const good = (): Buffer => zipFiles([
  { name: 'plugin.yaml', data: enc.encode('plugin:\n  id: p\n  name: P\n  version: 1.0.0\n  description: d\nautomations: [automations/a.yaml]\n') },
  { name: 'automations/a.yaml', data: enc.encode('rules:\n  - { id: a, on: { menu: A }, do: [ { log: hi } ] }\n') },
]);
const readers: Record<string, (b: Buffer) => Promise<Array<{ name: string; data: Uint8Array }>>> = {
  desktop: async (b) => readZip(b),
  phone: async (b) => Object.entries(await unpackZip(new Uint8Array(b))).map(([name, data]) => ({ name, data })),
};
const field = (b: Buffer, central: number, local: number, write: (o: Buffer, at: number) => void): Buffer => {
  const o = Buffer.from(b);
  for (let i = 0; i < o.length - 4; i++) {
    if (o.readUInt32LE(i) === 0x02014b50) write(o, i + central);
    if (o.readUInt32LE(i) === 0x04034b50) write(o, i + local);
  }
  return o;
};
/** One piece of stored data, listed `times` times under other names. */
function overlapping(size: number, times: number, says: number): Buffer {
  const data = Buffer.alloc(size, 65);
  const local = Buffer.alloc(31);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt32LE(size, 18); local.writeUInt32LE(says, 22); local.writeUInt16LE(1, 26); local.write('a', 30);
  const dir = Buffer.concat(Array.from({ length: times }, (_, i) => {
    const name = Buffer.from(`f${i}`);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt32LE(size, 20); c.writeUInt32LE(says, 24); c.writeUInt16LE(name.length, 28);
    return Buffer.concat([c, name]);
  }));
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(times, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(local.length + size, 16);
  return Buffer.concat([local, data, dir, end]);
}

describe.each(Object.entries(readers))('zips: the reader of the %s', (_who, read) => {
  it('one piece of data listed a thousand times is not unpacked a thousand times', async () => {
    for (const says of [0, 20 * 1024 * 1024]) {
      const before = process.memoryUsage().rss;
      const r = await read(overlapping(20 * 1024 * 1024, 1000, says)).then((l) => l.reduce((n, e) => n + e.data.length, 0), () => -1);
      expect(r).toBeLessThanOrEqual(100 * 1024 * 1024);
      expect(process.memoryUsage().rss - before).toBeLessThan(600 * 1024 * 1024);
    }
  });
  it('a file that unpacks to more than the zip says is refused, or cut where it says', async () => {
    const bomb = zipFiles([{ name: 'a.txt', data: new Uint8Array(300 * 1024 * 1024) }]);
    await expect(read(bomb)).rejects.toThrow(/too large/);
    await expect(read(field(bomb, 24, 22, (o, at) => o.writeUInt32LE(1000, at)))).rejects.toThrow();
  });
  it('unsafe names are refused', async () => {
    for (const name of ['../x', 'a/../../x', '/etc/x', 'C:/x', 'C:x', '..\\x', 'a\\..\\..\\x', '\\\\host\\x', 'a/..']) await expect(read(zipFiles([{ name, data: enc.encode('x') }])), name).rejects.toThrow();
  });
  it('damaged zips: read or refused with a plain error, with only names that stay inside', async () => {
    let seed = Number(process.env.HARDEN_SEED ?? 3);
    const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
    const base = good();
    for (let i = 0; i < Number(process.env.HARDEN_ROUNDS ?? 5000); i++) {
      let b = Buffer.from(base);
      for (let k = 1 + rnd(6); k > 0; k--) b[rnd(b.length)] = rnd(256);
      if (rnd(5) === 0) b = b.subarray(0, rnd(b.length));
      try {
        for (const e of await read(b)) expect(e.name.split(/[\\/]/).includes('..') || /^([a-zA-Z]:|[\\/])/.test(e.name), JSON.stringify(e.name)).toBe(false);
      } catch (e) {
        expect(e).toBeInstanceOf(Error);
        expect((e as Error).message, String(i)).not.toMatch(/undefined|null|is not a function|out of range|bounds/i);
      }
    }
  });
});

describe('packages', () => {
  it('whatever plugin.yaml says, it is read or refused, and a plan writes only inside the plugin', () => {
    let seed = Number(process.env.HARDEN_SEED ?? 5);
    const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
    const files = readPluginBytes(good());
    const manifest = `plugin:\n  id: p\n  name: P\n  version: 1.0.0\n  description: d\n  scopes: [workspace]\n  icon: i.svg\nsetup:\n  who: { label: Who, type: text, default: me }\nautomations: [automations/a.yaml]\ndefinitions: [definitions/d.yaml]\nexport-styles: [styles/s.yaml]\ntemplates:\n  - { name: T, path: templates/T.md }\npages:\n  - { from: T, path: Hello.md }\nassets: [assets/x.txt]\n`;
    const more: Record<string, Uint8Array> = { ...files, 'definitions/d.yaml': enc.encode('queries:\n  a: b\n'), 'styles/s.yaml': enc.encode('export-style:\n  S: { font: x }\n'), 'templates/T.md': enc.encode('# T {{ setup.who }}\n'), 'assets/x.txt': enc.encode('x'), 'i.svg': enc.encode('<svg/>') };
    const bits = ['../../x', '/etc/passwd', 'null', '[]', '{}', '[[]]', '3', '""', '__proto__', 'constructor', '&a ', '*a', '- ', ': ', '\n', '  ', '..', '~', 'automations/', '"\\0"', '{ path: ../x }'];
    const plain = parsePackage({ ...more, 'plugin.yaml': enc.encode(manifest) });
    expect(plain.ok ? [] : plain.errors).toEqual([]);
    let read = 0;
    for (let i = 0; i < Number(process.env.HARDEN_ROUNDS ?? 5000); i++) {
      let m = manifest;
      for (let k = rnd(4); k > 0; k--) {
        const words = [...m.matchAll(/[\w./]+/g)];
        const w = words[rnd(words.length)]!;
        m = rnd(3) ? m.slice(0, w.index) + bits[rnd(bits.length)] + m.slice(w.index + w[0].length) : m.slice(0, w.index) + m.slice(w.index + rnd(30));
      }
      const say = (): string => JSON.stringify(m);
      let r: ReturnType<typeof parsePackage>;
      try { r = parsePackage({ ...more, 'plugin.yaml': enc.encode(m) }); } catch (e) { throw new Error(`parsePackage: ${(e as Error).stack}\n${say()}`); }
      if (!r.ok) { expect(r.errors.length, say()).toBeGreaterThan(0); continue; }
      read++;
      let plan: ReturnType<typeof planInstall>;
      try { plan = planInstall(r.plugin, { scope: r.plugin.manifest.scopes[0]!, existing: { templates: new Set(), styles: new Set(), queries: new Set(), folders: new Map(), pageTaken: () => false } }); } catch (e) { throw new Error(`planInstall: ${(e as Error).stack}\n${say()}`); }
      expect(safeRel(plan.folder), say()).toBe(plan.folder);
      expect(plan.folder.includes('/') || plan.folder.startsWith('.'), say()).toBe(false);
      for (const f of plan.files) expect(safeRel(f.rel), say()).toBe(f.rel);
    }
    expect(read).toBeGreaterThan(300);
  });
});
