/** Reading a plugin package where there is no Node (the Android app): zips that are stored or deflated, and the SHA-256 of a download. */

const LIMIT = { files: 2000, bytes: 100 * 1024 * 1024 };

async function inflate(raw: Uint8Array, size: number): Promise<Uint8Array> {
  const reader = new Blob([raw as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const out = new Uint8Array(size);
  let at = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    // more than the zip says there is: stop before it fills the memory
    if (at + value.length > size) {
      await reader.cancel().catch(() => undefined);
      throw new Error('The zip file is damaged.');
    }
    out.set(value, at);
    at += value.length;
  }
  if (at !== size) throw new Error('The zip file is damaged.');
  return out;
}

/** The files of a zip by path. A folder that holds everything is left out of the paths. Unsafe paths are an error. */
export async function unpackZip(data: Uint8Array): Promise<Record<string, Uint8Array>> {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const damaged = (): never => { throw new Error('The zip file is damaged.'); };
  let end = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('This is not a zip file.');
  const count = v.getUint16(end + 10, true);
  if (count > LIMIT.files) throw new Error('The zip holds too many files.');
  const files = new Map<string, Uint8Array>();
  let total = 0;
  let p = v.getUint32(end + 16, true);
  try {
    for (let n = 0; n < count; n++) {
      if (v.getUint32(p, true) !== 0x02014b50) damaged();
      const [method, packed, size, nameLen] = [v.getUint16(p + 10, true), v.getUint32(p + 20, true), v.getUint32(p + 24, true), v.getUint16(p + 28, true)];
      const local = v.getUint32(p + 42, true);
      const name = new TextDecoder().decode(data.subarray(p + 46, p + 46 + nameLen));
      p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
      if (name.endsWith('/')) continue;
      if (/^([a-zA-Z]:|\/)/.test(name) || name.includes('\\') || name.split('/').some((x) => x === '' || x === '.' || x === '..')) throw new Error(`The zip has an unsafe path: ${name}`);
      total += size;
      if (total > LIMIT.bytes) throw new Error('The zip is too large.');
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      if (start + packed > data.length) damaged();
      const raw = data.subarray(start, start + packed);
      if (method !== 0 && method !== 8) throw new Error('The zip is packed in a way that cannot be read.');
      if (method === 0 && packed !== size) damaged();
      files.set(name, method === 0 ? raw.slice() : await inflate(raw, size));
    }
  } catch (e) {
    if (e instanceof RangeError) damaged();
    throw e;
  }
  const tops = new Set([...files.keys()].map((k) => k.split('/')[0]!));
  const top = tops.size === 1 && !files.has('plugin.yaml') ? `${[...tops][0]}/` : '';
  return Object.fromEntries([...files].map(([k, d]) => [k.slice(top.length), d]));
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', data as Uint8Array<ArrayBuffer>))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
