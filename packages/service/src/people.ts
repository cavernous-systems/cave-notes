/**
 * The people of a workspace: one small file each in `.cave-notes/people/`, so that two people who join at the same time never
 * write the same file. A name is a label, not an account: it says who wrote or is to do something, and proves nothing.
 */
import YAML from 'yaml';
import { fs, path, sha1 } from '@cave-notes/platform';
import type { Person } from './api';

export const PEOPLE_DIR = '.cave-notes/people';
export const PERSON_COLORS = ['#3584e4', '#33d17a', '#e5a50a', '#ff7800', '#e01b24', '#9141ac', '#986a44', '#2190a4'];

/** A name as it can stand in a comment (`@Name, date: …`), a filter and a property: one line, without the characters that have a meaning there. */
export const cleanName = (raw: unknown): string => (typeof raw === 'string' ? raw.replace(/[\u0000-\u001f,:<>{}[\]"|@#]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim() : '');

export const colorOf = (name: string): string => PERSON_COLORS[parseInt(sha1(name.toLowerCase()).slice(0, 6), 16) % PERSON_COLORS.length]!;

export function cleanPeople(raw: unknown): Person[] {
  const out: Person[] = [];
  for (const p of Array.isArray(raw) ? raw : []) {
    const name = cleanName((p as Person | null)?.name);
    if (!name || out.some((x) => same(x.name, name))) continue;
    const color = (p as Person).color;
    out.push({ name, color: typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color : colorOf(name) });
  }
  return out.slice(0, 200);
}

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
/** A name as part of a file name: its letters, and a few characters that tell `Ann B` from `Ann-B`. */
export const personSlug = (name: string): string => `${name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'person'}-${sha1(name.toLowerCase()).slice(0, 4)}`;
const fileOf = (name: string): string => `${personSlug(name)}.yaml`;

export async function readPeople(root: string): Promise<Person[]> {
  const dir = path.join(root, ...PEOPLE_DIR.split('/'));
  const names = ((await fs.readdir(dir).catch(() => [])) as string[]).filter((n) => /\.ya?ml$/i.test(n) && !/conflict/i.test(n)).sort().slice(0, 500);
  const found: unknown[] = [];
  for (const n of names) {
    try {
      found.push(YAML.parse(await fs.readFile(path.join(dir, n), 'utf8') as string));
    } catch {
      /* a file that cannot be read is nobody */
    }
  }
  return cleanPeople(found).sort((a, b) => a.name.localeCompare(b.name));
}

export async function writePerson(root: string, person: Person): Promise<void> {
  const [p] = cleanPeople([person]);
  if (!p) throw Object.assign(new Error('Enter a name.'), { code: 'INVALID' });
  const have = (await readPeople(root)).find((x) => same(x.name, p.name));
  if (have && have.name === p.name && have.color === p.color) return;
  const dir = path.join(root, ...PEOPLE_DIR.split('/'));
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, fileOf(p.name)), YAML.stringify({ name: p.name, color: p.color }));
}

export async function deletePerson(root: string, name: string): Promise<void> {
  await fs.rm(path.join(root, ...PEOPLE_DIR.split('/'), fileOf(cleanName(name))), { force: true });
}
