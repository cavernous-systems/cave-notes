import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Controller } from '../controller';
import { Modal } from './Dialogs';
import { Icon } from './icons';

/** Who is writing on this computer, and who is in the workspace. Also the question at the start on a computer several people share. */
export function PeopleDialog({ ctl, ask }: { ctl: Controller; ask: boolean }): JSX.Element {
  const s = ctl.settings.value;
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => void ctl.refreshPeople(), []);
  const add = (): boolean => {
    const err = ctl.addProfile(name);
    setError(err);
    if (err === null) setName('');
    return err === null;
  };
  const ws = ctl.peoplePlace();
  const others = ctl.people.value;
  const inWorkspace = others.some((p) => p.name.toLowerCase() === s.me.toLowerCase());
  return (
    <Modal title={ask ? 'Who is writing?' : 'People'} onClose={() => ctl.closeDialog()}>
      {!ask && <p class="dialog-body">Your name goes on the comments you write, and <code>$me</code> in a view stands for it. It is a label, not a login: anybody who can open the files can write any name.</p>}
      {s.people.length > 0 && (
        <div class="people-list" role="radiogroup" aria-label="Who is writing on this computer">
          {s.people.map((p) => (
            <div key={p.name} class="people-row" data-person={p.name}>
              <label class="people-pick">
                <input type="radio" name="people-me" checked={p.name === s.me} onChange={() => { ctl.setMe(p.name); if (ask) ctl.closeDialog(); }} />
                <span>{p.name}</span>
              </label>
              {!ask && <input type="color" value={p.color} aria-label={`Colour of ${p.name}`} onChange={(e) => ctl.setProfileColor(p.name, (e.currentTarget as HTMLInputElement).value)} />}
              {!ask && <button class="icon-button small" aria-label={`Remove ${p.name} from this computer`} title="Remove from this computer" onClick={() => ctl.removeProfile(p.name)}><Icon name="close" size={12} /></button>}
            </div>
          ))}
        </div>
      )}
      <div class="page-props-add">
        <input type="text" data-person-name autoFocus={s.people.length === 0} placeholder={s.people.length === 0 ? 'Your name' : 'Somebody else on this computer'} aria-label="Name" value={name} spellcheck={false}
          onInput={(e) => { setName((e.currentTarget as HTMLInputElement).value); setError(null); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
        <button class="pill-button small" data-person-add onClick={add}>Add</button>
      </div>
      {error && <p class="field-error" role="alert">{error}</p>}
      {s.people.length > 1 && (
        <label class="dialog-check">
          <input type="checkbox" checked={s.askWho} onChange={(e) => ctl.setPreferences({ askWho: (e.currentTarget as HTMLInputElement).checked })} />
          <span>Ask who is writing when the app starts</span>
        </label>
      )}
      {!ask && ws && (
        <section class="people-ws">
          <h3>In “{ws}”</h3>
          {others.length === 0 && <p class="dialog-body">Nobody yet. The people added here can be chosen in properties of the kind Person by everybody who has this workspace.</p>}
          <p class="pref-hint">The people here see which pages the others changed, and when.</p>
          <label class="dialog-check">
            <input type="checkbox" data-show-open checked={s.showOpenPage} onChange={(e) => ctl.setPreferences({ showOpenPage: (e.currentTarget as HTMLInputElement).checked })} />
            <span>Show them which page I have open now</span>
          </label>
          {others.map((p) => (
            <div key={p.name} class="people-row" data-member={p.name}>
              <span class="people-dot" style={{ background: p.color }} />
              <span class="people-name">{p.name}{p.name === s.me ? ' (you)' : ''}</span>
              <button class="icon-button small" aria-label={`Take ${p.name} off the list of this workspace`} title="Take off the list" onClick={() => void ctl.leaveWorkspace(p.name)}><Icon name="close" size={12} /></button>
            </div>
          ))}
          {s.me && !inWorkspace && <button class="pill-button small" data-join onClick={() => void ctl.joinWorkspace()}>Add {s.me} to this workspace</button>}
        </section>
      )}
      <div class="dialog-actions">
        <button class="pill-button suggested" data-people-done onClick={() => { if (name.trim() && !add()) return; ctl.closeDialog(); }}>Done</button>
      </div>
    </Modal>
  );
}
