/**
 * On Windows a file cannot be replaced, moved or deleted while any program has it open: the watcher reading a change, a virus
 * scanner, a sync tool, the search index. It is free again a moment later, so such a step is tried again for a while instead
 * of failing. Every save writes a new file and renames it over the old one, so without this a save fails now and then.
 */
const BUSY = new Set(['EPERM', 'EACCES', 'EBUSY']);
const WAITS = [10, 20, 40, 80, 150, 250, 400, 600, 800];

export function patientFs(impl, { waits = WAITS, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const out = Object.create(impl);
  for (const name of ['rename', 'unlink', 'rm', 'rmdir']) {
    out[name] = async (...args) => {
      for (let i = 0; ; i++) {
        try {
          return await impl[name](...args);
        } catch (e) {
          if (!BUSY.has(e?.code) || i >= waits.length) throw e;
          await sleep(waits[i]);
        }
      }
    };
  }
  return out;
}
