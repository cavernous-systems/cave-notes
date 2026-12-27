import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sha256Hex, unpackZip } from '@cave-notes/service/webZip';
import { zipFiles } from '../src/main/zip';

const big = Buffer.from('line of text\n'.repeat(20_000));
const names = [{ name: 'plugin.yaml', data: Buffer.from('é') }, { name: 'a/b.txt', data: big }, { name: 'empty', data: Buffer.alloc(0) }];

describe('packages read without Node (the Android app)', () => {
  it('gives the files of a zip, also when they are inside one folder', async () => {
    for (const prefix of ['', 'Name']) {
      const f = await unpackZip(new Uint8Array(zipFiles(names, prefix)));
      expect(Object.keys(f).sort()).toEqual(['a/b.txt', 'empty', 'plugin.yaml']);
      expect(Buffer.from(f['a/b.txt']!).equals(big)).toBe(true);
    }
  });
  it('refuses unsafe paths, what is not a zip, and one that is cut short or lies about a size', async () => {
    await expect(unpackZip(new Uint8Array(zipFiles([{ name: '../x', data: big }])))).rejects.toThrow('unsafe path');
    await expect(unpackZip(new Uint8Array(100))).rejects.toThrow('not a zip');
    const z = zipFiles(names);
    await expect(unpackZip(new Uint8Array(z.subarray(400)))).rejects.toThrow();
    const lie = Buffer.from(z);
    const at = lie.indexOf(Buffer.from([0x50, 0x4b, 1, 2]), lie.indexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 4);
    lie.writeUInt32LE(100, at + 24);
    await expect(unpackZip(new Uint8Array(lie))).rejects.toThrow('damaged');
  });
  it('gives the same fingerprint as Node', async () => {
    expect(await sha256Hex(new Uint8Array(big))).toBe(createHash('sha256').update(big).digest('hex'));
  });
});
