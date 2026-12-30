// Starts a packaged Windows build on a small workspace, changes a page and looks at the file. Usage: node e2e/windows-smoke.mjs path/to/cave-notes.exe
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSample } from './sample-workspace.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cave-smoke-'));
const ws = path.join(dir, 'ws');
const log = path.join(dir, 'out.txt');
await createSample(ws);
const out = fs.openSync(log, 'w');
const child = spawn(path.resolve(process.argv[2]), [`--user-data-dir=${path.join(dir, 'data')}`, '--disable-gpu'], {
  stdio: ['ignore', out, out],
  env: { ...process.env, CAVE_OPEN: ws, CAVE_SAMPLE: ws, CAVE_SHOTS: dir, CAVE_E2E: path.join(here, 'smoke.cjs') },
});
const timer = setTimeout(() => child.kill(), 120_000);
await new Promise((r) => child.on('close', r));
clearTimeout(timer);
const text = fs.readFileSync(log, 'utf8');
console.log(text.split('\n').filter((l) => /\[e2e\]| (WARN|ERROR) /.test(l)).join('\n'));
if (!text.includes('[e2e] ALL CHECKS PASSED')) {
  console.error('The app did not pass. The end of what it wrote:\n' + text.slice(-4000));
  process.exit(1);
}
