import type { JSX } from 'preact';
import { useEffect } from 'preact/hooks';
import type { InboxItem } from '../../shared/api';
import type { Controller } from '../controller';
import { stripExt } from '../paths';
import { Modal } from './Dialogs';

/** Conversations that wait for the person writing: somebody called them by name, or answered them. */
export function InboxDialog({ ctl }: { ctl: Controller }): JSX.Element {
  useEffect(() => void ctl.refreshInbox(), []);
  const list = ctl.inbox.value;
  const row = (i: InboxItem): JSX.Element => (
    <li key={i.key} class={i.unread ? 'unread' : ''} data-inbox={i.page}>
      <button type="button" class="change-open inbox-open" title={i.page} onClick={() => void ctl.openInboxItem(i)}>
        <span class={`change-dot${i.unread ? '' : ' none'}`} aria-label={i.unread ? 'New' : undefined} />
        <span class="inbox-main">
          <span class="inbox-who"><span class="people-dot" style={{ background: (i.by && ctl.personColor(i.by)) || 'var(--dim-fg)' }} /><b>{i.by ?? 'Somebody'}</b> {i.called ? 'mentioned you' : 'answered you'} in {stripExt(i.page).split('/').pop()} <time>{i.date}</time></span>
          <span class="inbox-text">{i.text}</span>
          {i.about !== '' && <span class="inbox-about">about “{i.about}”</span>}
        </span>
      </button>
    </li>
  );
  const fresh = list.filter((i) => i.unread);
  const rest = list.filter((i) => !i.unread);
  return (
    <Modal title="Inbox" wide onClose={() => ctl.closeDialog()}>
      {!ctl.settings.value.me && <p class="dialog-body">Say who you are first, so that others can call you by name. <button type="button" class="pill-button small" onClick={() => ctl.openPeople()}>People…</button></p>}
      {ctl.settings.value.me && list.length === 0 && <p class="dialog-body">Nothing waits for you. When somebody writes <code>@{ctl.settings.value.me}</code> in a comment, or answers a comment of yours, it shows here until you answer or it is resolved.</p>}
      {fresh.length > 0 && <section class="plugin-group"><h3 class="look-h">New</h3><ul class="changes-list">{fresh.map(row)}</ul></section>}
      {rest.length > 0 && <section class="plugin-group"><h3 class="look-h">Still open</h3><ul class="changes-list">{rest.map(row)}</ul></section>}
      <div class="dialog-actions">
        {fresh.length > 0 && <button type="button" class="pill-button" data-inbox-seen onClick={() => void ctl.markInboxSeen(null)}>Mark All as Read</button>}
        <button type="button" class="pill-button suggested" onClick={() => ctl.closeDialog()}>Done</button>
      </div>
    </Modal>
  );
}

/** Who else has the page in front open now. */
export function AlsoHere({ ctl }: { ctl: Controller }): JSX.Element | null {
  const list = ctl.alsoHere.value;
  if (list.length === 0) return null;
  const names = list.map((p) => (p.mine ? 'You, on another computer' : p.by));
  const said = `${names.join(', ')} ${names.length > 1 || list[0]!.mine ? 'have' : 'has'} this page open`;
  return (
    <span class="also-here" role="status" title={`${said}. If you both write, the changes are put together.`}>
      {list.slice(0, 3).map((p) => <span key={p.by} class="people-dot" style={{ background: ctl.personColor(p.by) ?? 'var(--dim-fg)' }} />)}
      <span class="also-here-text">{list.length > 2 ? `${list.length} others have this open` : list.length === 1 ? (list[0]!.mine ? 'Open on your other computer' : `${list[0]!.by} has this open`) : `${list.map((p) => (p.mine ? 'You' : p.by)).join(' and ')} have this open`}</span>
    </span>
  );
}
