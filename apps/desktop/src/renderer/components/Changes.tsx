import type { JSX } from 'preact';
import { useEffect } from 'preact/hooks';
import type { PageChange } from '../../shared/api';
import type { Controller } from '../controller';
import { stripExt } from '../paths';
import { Modal } from './Dialogs';

const dayOf = (t: number): string => {
  const d = new Date(t);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86_400_000);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
};
export const timeOf = (t: number): string => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** What the people of the workspace changed lately, by day; a dot marks what the person has not seen yet. */
export function ChangesDialog({ ctl }: { ctl: Controller }): JSX.Element {
  useEffect(() => void ctl.refreshChanges(true), []);
  const list = ctl.changes.value;
  const days: Array<{ day: string; items: PageChange[] }> = [];
  for (const c of list.slice(0, 200)) {
    const day = dayOf(c.at);
    if (days[days.length - 1]?.day !== day) days.push({ day, items: [] });
    days[days.length - 1]!.items.push(c);
  }
  const me = ctl.settings.value.me;
  const joined = ctl.people.value.some((p) => p.name.toLowerCase() === me.toLowerCase());
  return (
    <Modal title="Recent Changes" wide onClose={() => ctl.closeDialog()}>
      {!joined && (
        <p class="dialog-body">You are not on the list of people of this workspace, so the others do not see what you change, and nothing is marked as new for you. <button type="button" class="pill-button small" onClick={() => ctl.openPeople()}>People…</button></p>
      )}
      {list.length === 0 && <p class="dialog-body">No changes yet. When somebody on the list of this workspace changes a page, it shows here.</p>}
      {days.map((d) => (
        <section key={d.day} class="plugin-group">
          <h3 class="look-h">{d.day}</h3>
          <ul class="changes-list">
            {d.items.map((c) => (
              <li key={`${c.by}/${c.page}`} class={c.unread ? 'unread' : ''} data-change={c.page}>
                <button type="button" class="change-open" title={c.page} onClick={() => { ctl.closeDialog(); void ctl.openPage(c.page, { reveal: true }); }}>
                  <span class={`change-dot${c.unread ? '' : ' none'}`} aria-label={c.unread ? 'New' : undefined} />
                  <span class="change-name">{stripExt(c.page).split('/').pop()}<span class="change-where">{stripExt(c.page).split('/').slice(0, -1).join(' / ')}</span></span>
                  <span class="change-by"><span class="people-dot" style={{ background: ctl.personColor(c.by) ?? 'var(--dim-fg)' }} />{c.mine ? 'You' : c.by}</span>
                  <time>{timeOf(c.at)}</time>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <div class="dialog-actions">
        {ctl.unread.value.size > 0 && <button type="button" class="pill-button" data-all-seen onClick={() => void ctl.markSeen(null)}>Mark All as Read</button>}
        <button type="button" class="pill-button suggested" onClick={() => ctl.closeDialog()}>Done</button>
      </div>
    </Modal>
  );
}
