/**
 * Where to read an installed plugin of a workspace from: its folder, or (while a change of it that came by sync waits, see
 * arrivals.ts) this computer's copy of the version in use. Kept here, by settings folder, so that every reader asks the same.
 */
import { path } from '@cave-notes/platform';

export type Held = (folder: string) => { dir: string | null } | null;
const holders = new Map<string, Held>();
export const setHeld = (settingsDir: string, held: Held | null): void => void (held ? holders.set(path.resolve(settingsDir), held) : holders.delete(path.resolve(settingsDir)));

/** The folder the plugin's files in use are in; null: it is not in use (it is new, and waits). */
export function pluginFilesDir(settingsDir: string, folder: string): string | null {
  const h = holders.get(path.resolve(settingsDir))?.(folder);
  return h ? h.dir : path.join(settingsDir, 'plugins', folder);
}
