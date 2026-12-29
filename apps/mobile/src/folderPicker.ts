// A plain folder chooser: the system's own picker hands out content:// addresses, but the app works on real paths (the folder is
// the same one Syncthing syncs), so it lists real folders itself.
import { CaveFs, pluginBusy } from './caveFs';
import { withTimeout } from './timeout';

/** The phone's own storage, and where the cards and drives that are put in show up. */
const START = '/storage/emulated/0';
const DRIVES = '/storage';
export const DOCUMENTS = `${START}/Documents`;

/** Why a name cannot be a folder on the phone's storage (or on the computers it may be synced with), or null when it can. */
export function folderNameProblem(name: string): string | null {
  const n = name.trim();
  if (!n) return 'Type a name first.';
  if (/^\./.test(n)) return 'A name cannot start with a dot.';
  if (/[\\/:*?"<>|\u0000-\u001f]/.test(n)) return 'A name cannot have any of these in it: \\ / : * ? " < > |';
  if (/\.$/.test(n)) return 'A name cannot end with a dot.';
  return null;
}

/** A path as a person knows it: “Phone storage › Documents › My Notes”. */
export function placeName(path: string): string {
  const p = path.replace(/\/+$/, '');
  if (p === DRIVES) return 'All storage';
  const [top, rest] = p === START || p.startsWith(`${START}/`) ? ['Phone storage', p.slice(START.length)] : p.startsWith(`${DRIVES}/`) ? ['Card or drive', p.slice(DRIVES.length)] : ['', p];
  return [top, ...rest.split('/')].filter(Boolean).join(' › ');
}

/** The folder above, or null at the top. (The folders between the phone's storage and the list of drives cannot be opened.) */
export function folderAbove(path: string): string | null {
  const p = path.replace(/\/+$/, '');
  if (p === DRIVES || p === '') return null;
  if (p === START) return DRIVES;
  return p.replace(/\/[^/]*$/, '') || null;
}

/** Whether a folder can be used for notes: not the whole of the phone's storage, nor a whole card or drive. */
const usable = (path: string): boolean => path !== START && path !== DRIVES && folderAbove(path) !== DRIVES;

const FOLDER = '<svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true"><path d="M1.8 12.7V3.3h4.4l1.5 1.9h6.5v7.5z"/></svg>';

const STYLE = `
  .cave-picker { position: fixed; inset: 0; z-index: 10000; display: flex; align-items: flex-end; justify-content: center; background: rgba(0,0,0,.5);
    padding: env(safe-area-inset-top) 0 env(safe-area-inset-bottom); box-sizing: border-box; }
  .cave-picker-card { width: 100%; max-width: 560px; height: 88%; display: flex; flex-direction: column; background: var(--view-bg, #242424); color: var(--view-fg, #eee);
    border-radius: 14px 14px 0 0; overflow: hidden; }
  .cave-picker-title { padding: 16px 16px 2px; font-weight: 700; font-size: 18px; }
  .cave-picker-path { padding: 0 16px 10px; font-size: 14px; opacity: .75; overflow-wrap: anywhere; }
  .cave-picker button { min-height: 48px; padding: 8px 14px; font: inherit; font-size: 15px; border-radius: 10px; border: 1px solid rgba(128,128,128,.4); background: transparent; color: inherit; }
  .cave-picker button:disabled { opacity: .4; }
  .cave-picker-row, .cave-picker-actions { display: flex; gap: 8px; padding: 0 12px 10px; }
  .cave-picker-row[hidden] { display: none; }
  .cave-picker-row > button, .cave-picker-actions > button { flex: 1; }
  .cave-picker-row input { flex: 2; min-width: 0; font: inherit; font-size: 16px; padding: 8px 12px; border-radius: 10px; border: 1px solid rgba(128,128,128,.6); background: transparent; color: inherit; }
  .cave-picker-note { padding: 0 16px 10px; font-size: 14px; margin: 0; }
  .cave-picker-note:empty { display: none; }
  .cave-picker-list { flex: 1; overflow-y: auto; border-block: 1px solid rgba(128,128,128,.3); min-height: 60px; }
  .cave-picker-list > button { width: 100%; display: flex; align-items: center; gap: 12px; padding: 13px 16px; border: 0; border-bottom: 1px solid rgba(128,128,128,.15); border-radius: 0; text-align: left; overflow-wrap: anywhere; }
  .cave-picker-list svg { flex: none; opacity: .75; }
  .cave-picker-list .empty { padding: 16px; font-size: 15px; opacity: .7; }
  .cave-picker-actions { padding-top: 10px; }
  .cave-picker .cave-picker-primary { background: var(--accent-bg, #3584e4); color: #fff; border-color: transparent; }
`;

export function chooseFolder(startAt?: string | null, title = 'Choose a folder'): Promise<string | null> {
  return new Promise((resolve) => {
    const root = document.createElement('div');
    root.className = 'cave-picker';
    root.innerHTML = `
      <div class="cave-picker-card" role="dialog" aria-label="${title}">
        <div class="cave-picker-title">${title}</div>
        <div class="cave-picker-path" id="cp-path"></div>
        <div class="cave-picker-row">
          <button id="cp-up">Go up</button>
          <button id="cp-new">New folder</button>
        </div>
        <form class="cave-picker-row" id="cp-form" hidden>
          <input id="cp-name" type="text" aria-label="Name of the new folder" placeholder="Name" autocomplete="off" />
          <button type="submit" class="cave-picker-primary">Create</button>
        </form>
        <p class="cave-picker-note" id="cp-note" role="status"></p>
        <div class="cave-picker-list" id="cp-list"></div>
        <div class="cave-picker-actions">
          <button id="cp-cancel">Cancel</button>
          <button id="cp-use" class="cave-picker-primary">Use this folder</button>
        </div>
      </div>`;
    const style = document.createElement('style');
    style.textContent = STYLE;
    root.prepend(style);
    document.body.append(root);

    const el = <T extends HTMLElement>(id: string): T => root.querySelector(`#${id}`) as T;
    const pathEl = el('cp-path');
    const listEl = el('cp-list');
    const note = el('cp-note');
    const form = el<HTMLFormElement>('cp-form');
    const nameBox = el<HTMLInputElement>('cp-name');
    const use = el<HTMLButtonElement>('cp-use');
    const up = el<HTMLButtonElement>('cp-up');
    const add = el<HTMLButtonElement>('cp-new');
    let current = START;
    const finish = (value: string | null): void => {
      root.remove();
      resolve(value);
    };
    const empty = (text: string): void => {
      const none = document.createElement('div');
      none.className = 'empty';
      none.textContent = text;
      listEl.append(none);
    };
    const show = async (path: string): Promise<boolean> => {
      form.hidden = true;
      note.textContent = 'Opening…';
      try {
        const { entries } = await withTimeout(CaveFs.list({ path }), 6000, 'Listing the folder').catch((e: Error) => {
          const busy = pluginBusy();
          throw new Error(`${e.message}${busy ? `. The phone's file layer is busy with: ${busy}` : ''}`);
        });
        current = path;
        pathEl.textContent = placeName(path);
        up.disabled = folderAbove(path) === null;
        add.disabled = path === DRIVES;
        use.disabled = !usable(path);
        note.textContent = '';
        listEl.replaceChildren();
        const row = (label: string, target: string): void => {
          const b = document.createElement('button');
          b.innerHTML = FOLDER;
          b.append(label);
          b.onclick = () => void show(target);
          listEl.append(b);
        };
        const dirs = entries.filter((e) => e.isDir).sort((a, b) => a.name.localeCompare(b.name));
        if (path === DRIVES) {
          row('Phone storage', START);
          for (const d of dirs) if (d.name !== 'emulated' && d.name !== 'self') row(`Card or drive (${d.name})`, `${DRIVES}/${d.name}`);
          return true;
        }
        for (const d of dirs) if (!d.name.startsWith('.')) row(d.name, `${path.replace(/\/+$/, '')}/${d.name}`);
        if (!listEl.children.length) empty('No folders in here.');
        return true;
      } catch (e) {
        note.textContent = `That folder cannot be opened: ${String((e as Error).message ?? e)}`;
        return false;
      }
    };
    el('cp-cancel').onclick = () => finish(null);
    up.onclick = () => {
      const above = folderAbove(current);
      if (above) void show(above);
    };
    add.onclick = () => {
      form.hidden = !form.hidden;
      note.textContent = '';
      if (form.hidden) return;
      nameBox.value = '';
      nameBox.focus();
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      const name = nameBox.value.trim();
      const problem = folderNameProblem(name);
      if (problem) {
        note.textContent = problem;
        return;
      }
      void (async () => {
        const made = `${current}/${name}`;
        try {
          const { entries } = await CaveFs.list({ path: current });
          if (entries.some((x) => x.name.toLowerCase() === name.toLowerCase())) {
            note.textContent = 'There is something with that name here already.';
            return;
          }
          await CaveFs.mkdir({ path: made });
        } catch (err) {
          note.textContent = `The folder could not be made: ${String((err as Error).message ?? err)}`;
          return;
        }
        nameBox.blur();
        await show(made);
      })();
    };
    use.onclick = () => finish(current);
    void (async () => {
      // the folder it starts at may be gone, or on a card that was taken out
      if (!(await show(startAt?.startsWith('/') ? startAt : START)) && current === START) await show(START);
    })();
  });
}
