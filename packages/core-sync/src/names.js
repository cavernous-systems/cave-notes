/**
 * The names sync tools give the second copy of a file that was changed in two places:
 *
 *   Grace.sync-conflict-20260101-120000-ABCDEFG.md              Syncthing
 *   Grace (conflicted copy 2026-01-01 120000).md                Nextcloud
 *   Grace_conflict-20260101-120000.md                           ownCloud, older Nextcloud
 *   Grace (Ann's conflicted copy 2026-01-01).md                 Dropbox ("... (1)).md" for a second one that day)
 *
 * Only forms that hold a date count, so that a page somebody called "Notes (conflicted)" is a page.
 */
const FORMS = [
  /^(.+)\.sync-conflict-\d{8}-\d{6}-[A-Z0-9]{7}(\.[^./]+)?$/,
  /^(.+) \((?:[^()]{1,80} )?conflicted copy(?: from [^()]{1,80})? \d{4}-\d{2}-\d{2}(?: \d{4,6})?(?: \(\d+\))?\)(\.[^./]+)?$/i,
  /^(.+)_conflict-\d{8}-\d{6}(\.[^./]+)?$/,
];

const parts = (name) => {
  for (const re of FORMS) {
    const m = re.exec(name);
    if (m) return `${m[1]}${m[2] ?? ''}`;
  }
  return null;
};

/** Is this file name a sync tool's conflict copy? */
export const isConflictName = (name) => parts(name.split('/').pop() ?? name) !== null;

/** The file a conflict copy belongs to (`dir/Grace.md`), or null if `path` is not a conflict copy. A copy of a copy belongs to the file itself. */
export function conflictOriginal(path) {
  const slash = path.lastIndexOf('/');
  let name = parts(path.slice(slash + 1));
  if (name === null) return null;
  for (let next = parts(name); next !== null; next = parts(name)) name = next;
  return `${slash < 0 ? '' : path.slice(0, slash + 1)}${name}`;
}
