/**
 * CriticMarkup highlights and comments in the editor:
 *
 *   {==highlighted text==}            a highlight
 *   {==highlighted text==}{>>why<<}   a highlight with a comment (the comment follows the highlight directly)
 *   {>>a comment<<}                   a comment on a point in the text
 *
 * Away from the cursor the braces are hidden: a highlight is shown with a background and a comment as a small speech bubble
 * that shows its text on hover. With the cursor in one, the whole thing shows as it is written, to edit. The sidebar lists
 * them (`threadsOf`), and the comment button of the selection menu adds one, or takes the one at the cursor away.
 */
import { commentHead, isResolved, readComment, RESOLVED } from '@cave-notes/core-md/comments';
import type { CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import { type EditorState, type Extension, RangeSetBuilder, StateField, type Transaction } from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';
import { Decoration, type DecorationSet, EditorView, keymap, WidgetType } from '@codemirror/view';

export interface Annotation {
  /** the whole thing, from `{==` or `{>>` to the end */
  from: number;
  to: number;
  /** the highlighted text (empty for a comment on its own) */
  text: string;
  hlFrom: number;
  hlTo: number;
  /** the comment (null for a highlight without one) */
  comment: string | null;
  cFrom: number;
  cTo: number;
  /** 1-based line of the start */
  line: number;
}

const BODY = String.raw`((?:(?!\n[ \t]*\n)[\s\S])*?)`;
const RE = new RegExp(String.raw`\{==${BODY}==\}(?:\{>>${BODY}<<\})?|\{>>${BODY}<<\}`, 'g');

const inCode = (state: EditorState, pos: number): boolean => {
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1); n; n = n.parent) {
    if (/Code|Frontmatter|Comment|HTMLBlock/.test(n.name)) return true;
  }
  return false;
};

/** The highlights and comments of a document, in order (not those in code, the front matter or an HTML comment). */
export function annotationsOf(state: EditorState): Annotation[] {
  const doc = state.doc;
  if (doc.length > 2_000_000) return [];
  const text = doc.toString();
  if (!text.includes('{==') && !text.includes('{>>')) return [];
  const out: Annotation[] = [];
  RE.lastIndex = 0;
  for (let m = RE.exec(text); m; m = RE.exec(text)) {
    if (inCode(state, m.index)) continue;
    const from = m.index;
    const to = from + m[0].length;
    if (m[1] !== undefined) {
      const hlFrom = from + 3;
      const hlTo = hlFrom + m[1].length;
      const hasComment = m[2] !== undefined;
      out.push({ from, to, text: m[1], hlFrom, hlTo, comment: hasComment ? m[2]! : null, cFrom: hasComment ? hlTo + 6 : hlTo + 3, cTo: hasComment ? hlTo + 6 + m[2]!.length : hlTo + 3, line: doc.lineAt(from).number });
    } else {
      const cFrom = from + 3;
      out.push({ from, to, text: '', hlFrom: from, hlTo: from, comment: m[3]!, cFrom, cTo: cFrom + m[3]!.length, line: doc.lineAt(from).number });
    }
  }
  return out;
}

/** The annotation the cursor is in or touching, if any. */
export function annotationAt(state: EditorState, pos: number = state.selection.main.head): Annotation | null {
  return annotationsOf(state).find((a) => pos >= a.from && pos <= a.to) ?? null;
}

/** A highlight or comment with the comments directly after it, which are the replies to it. */
export interface Thread {
  from: number;
  to: number;
  /** the highlighted text ('' for a comment on a point) */
  text: string;
  line: number;
  /** [] for a highlight without a comment */
  comments: Array<{ at: Annotation; author: string | null; date: string | null; text: string }>;
  resolved: boolean;
}

export function groupThreads(list: Annotation[]): Thread[] {
  const out: Thread[] = [];
  let lone = false; // the thread being read belongs to a highlight without a comment
  for (const a of list) {
    const prev = out[out.length - 1];
    const said = a.comment === null ? [] : [{ at: a, ...readComment(a.comment) }];
    const isReply = a.hlFrom === a.from && a.comment !== null; // it has no highlight of its own
    if (prev && isReply && prev.to === a.from && !lone) {
      prev.to = a.to;
      prev.comments.push(...said);
      prev.resolved = isResolved(a.comment!);
    } else out.push({ from: a.from, to: a.to, text: a.text, line: a.line, comments: said, resolved: a.comment !== null && isResolved(a.comment) });
    lone = a.comment === null;
  }
  return out;
}

export const threadsOf = (state: EditorState): Thread[] => groupThreads(annotationsOf(state));

/** After `@` in a comment: the people who can be called. */
export function mentionSource(names: () => string[]) {
  return (ctx: CompletionContext): CompletionResult | null => {
    const m = ctx.matchBefore(/@[^@\n:,{}<>]{0,40}/);
    if (!m) return null;
    const a = annotationAt(ctx.state, ctx.pos);
    // in the words of a comment, and not in its first ones, which say who writes it
    if (!a || a.comment === null || ctx.pos < a.cFrom || ctx.pos > a.cTo) return null;
    const head = a.comment.length - readComment(a.comment).text.length;
    if (m.from < a.cFrom + head || /[\p{L}\p{N}._-]/u.test(ctx.state.sliceDoc(Math.max(0, m.from - 1), m.from))) return null;
    const typed = m.text.slice(1).toLowerCase();
    const found = names().filter((n) => n.toLowerCase().startsWith(typed) || n.toLowerCase().split(' ').some((w) => w.startsWith(typed)));
    // (a name that is there already, with a space after it, asks nothing more)
    if (found.length === 0) return null;
    return { from: m.from + 1, filter: false, options: found.slice(0, 12).map((label) => ({ label, type: 'text' })) };
  };
}

/** Who is writing, for new comments; `unnamed` is told when a comment was begun and nobody said who writes. */
let writer: { name: () => string; unnamed?: () => void } = { name: () => '' };
export const setCommentWriter = (w: typeof writer): void => void (writer = w);

/** A comment as it can stand in the text: on one line, not ending early, and not ending a cell of a table. */
const commentText = (view: EditorView, at: number, text: string): string => {
  const flat = text.replace(/<<\}/g, '<< }').replace(/\s+/g, ' ').trim();
  return /^\s*\|/.test(view.state.doc.lineAt(at).text) ? flat.replace(/\\?\|/g, '\\|') : flat;
};

/** Put a comment by the person writing at the end of the thread that starts at `from`. */
export function replyTo(view: EditorView, from: number, text: string): boolean {
  const t = threadsOf(view.state).find((x) => x.from === from);
  if (!t || view.state.readOnly || text.trim() === '') return false;
  view.dispatch({ changes: { from: t.to, insert: `{>>${commentHead(writer.name())}${commentText(view, t.to, text)}<<}` }, userEvent: 'input' });
  return true;
}

/** Mark a thread as resolved (a `✓` comment at its end), or open it again (that comment goes; one with words keeps them). */
export function resolveThread(view: EditorView, from: number, on: boolean): boolean {
  if (on) return replyTo(view, from, RESOLVED);
  const t = threadsOf(view.state).find((x) => x.from === from);
  const last = t?.comments[t.comments.length - 1];
  if (!t?.resolved || !last || view.state.readOnly) return false;
  const words = last.text.trimStart().slice(RESOLVED.length).trim();
  if (words === '' && t.comments.length > 1) view.dispatch({ changes: { from: last.at.from, to: last.at.to }, userEvent: 'delete' });
  else {
    const at = last.at.cFrom + last.at.comment!.indexOf(RESOLVED);
    view.dispatch({ changes: { from: at, to: at + RESOLVED.length + (view.state.sliceDoc(at + 1, at + 2) === ' ' ? 1 : 0) }, userEvent: 'delete' });
  }
  return true;
}

class Bubble extends WidgetType {
  constructor(readonly comment: string, readonly from: number, readonly to: number, readonly resolved: boolean) {
    super();
  }
  override eq(o: Bubble): boolean {
    return o.comment === this.comment && o.from === this.from && o.to === this.to && o.resolved === this.resolved;
  }
  override toDOM(view: EditorView): HTMLElement {
    const b = document.createElement('span');
    b.className = `cm-critic-bubble${this.resolved ? ' resolved' : ''}`;
    b.title = this.comment || 'Comment';
    b.setAttribute('role', 'button');
    b.setAttribute('aria-label', `${this.resolved ? 'Resolved comment' : 'Comment'}: ${this.comment}`);
    b.textContent = '💬';
    // a click puts the cursor in the comment, which shows it as written
    b.addEventListener('mousedown', (e) => {
      e.preventDefault();
      view.dispatch({ selection: { anchor: this.to - 3 }, scrollIntoView: true });
      view.focus();
    });
    return b;
  }
  override ignoreEvent(): boolean {
    return true;
  }
}

const hide = Decoration.replace({});
const hlMark = Decoration.mark({ class: 'cm-critic-hl' });
const rawMark = Decoration.mark({ class: 'cm-critic-raw' });
const rawComment = Decoration.mark({ class: 'cm-critic-comment-src' });

function build(state: EditorState): DecorationSet {
  const list = annotationsOf(state);
  if (list.length === 0) return Decoration.none;
  const threads = groupThreads(list);
  let at = 0;
  const sel = state.selection.main;
  const b = new RangeSetBuilder<Decoration>();
  for (const a of list) {
    // a thread opens as one, and away from the cursor it is one bubble
    while (threads[at]!.to < a.to) at++;
    const thread = threads[at]!;
    const active = sel.from <= thread.to && sel.to >= thread.from;
    const hasHl = a.hlTo > a.hlFrom || a.text !== '' || state.sliceDoc(a.from, a.from + 3) === '{==';
    if (hasHl && state.sliceDoc(a.from, a.from + 3) === '{==') {
      if (active) b.add(a.from, a.from + 3, rawMark);
      else b.add(a.from, a.from + 3, hide);
      if (a.hlTo > a.hlFrom) b.add(a.hlFrom, a.hlTo, hlMark);
      if (active) b.add(a.hlTo, a.hlTo + 3, rawMark);
      else b.add(a.hlTo, a.hlTo + 3, hide);
    }
    if (a.comment !== null) {
      const start = a.cFrom - 3;
      if (active) {
        b.add(start, a.cFrom, rawMark);
        if (a.cTo > a.cFrom) b.add(a.cFrom, a.cTo, rawComment);
        b.add(a.cTo, a.to, rawMark);
      } else if (thread.comments[0]!.at === a) {
        const said = thread.comments.map((c) => (c.author ? `${c.author}, ${c.date}: ${c.text}` : c.text)).join('\n\n');
        b.add(start, a.to, Decoration.replace({ widget: new Bubble(said, start, a.to, thread.resolved) }));
      } else b.add(start, a.to, hide);
    }
  }
  return b.finish();
}

const field = StateField.define<DecorationSet>({
  create: (state) => build(state),
  update: (deco, tr: Transaction) => (tr.docChanged || tr.selection ? build(tr.state) : deco),
  provide: (f) => EditorView.decorations.from(f),
});

/** Add a comment: on the selected text (it becomes a highlight with the comment after it), or at the cursor. The cursor goes into the comment. */
export function insertComment(view: EditorView): boolean {
  const { from, to } = view.state.selection.main;
  const text = view.state.sliceDoc(from, to);
  const name = writer.name();
  const open = `${text ? `{==${text}==}` : ''}{>>${commentHead(name)}`;
  view.dispatch({
    changes: { from, to, insert: `${open}<<}` },
    selection: { anchor: from + open.length },
    scrollIntoView: true,
    userEvent: 'input',
  });
  view.focus();
  if (!name) writer.unnamed?.();
  return true;
}

/** Take an annotation away: a highlight goes back to plain text; a comment on its own is deleted. */
export function removeAnnotation(view: EditorView, a: Annotation): boolean {
  view.dispatch({ changes: { from: a.from, to: a.to, insert: a.text }, userEvent: 'delete' });
  return true;
}

/** Take a thread away with every reply in it: the highlighted text stays. */
export function removeThread(view: EditorView, from: number): void {
  const t = threadsOf(view.state).find((x) => x.from === from);
  if (t && !view.state.readOnly) view.dispatch({ changes: { from: t.from, to: t.to, insert: t.text }, userEvent: 'delete' });
}

/** The comment button: removes the highlight and comment at the cursor, or adds one. */
export function toggleComment(view: EditorView): boolean {
  const at = annotationAt(view.state);
  const thread = at && threadsOf(view.state).find((t) => at.from >= t.from && at.to <= t.to);
  // a conversation is not deleted by a key press: the sidebar has the ways to resolve and delete it
  if (thread && thread.comments.length > 1) return true;
  if (at) return removeAnnotation(view, at);
  return insertComment(view);
}

export function criticMarkup(): Extension {
  return [
    field,
    keymap.of([{ key: 'Mod-Alt-m', run: toggleComment }]),
    EditorView.baseTheme({
      '.cm-critic-hl': { backgroundColor: 'rgba(255, 214, 0, 0.35)', borderRadius: '2px' },
      '.cm-critic-raw': { opacity: '0.55', fontFamily: 'var(--code-font, monospace)' },
      '.cm-critic-comment-src': { backgroundColor: 'rgba(120, 160, 255, 0.18)', borderRadius: '2px', fontStyle: 'italic' },
      '.cm-critic-bubble.resolved': { opacity: '0.4', filter: 'grayscale(1)' },
      '.cm-critic-bubble': { cursor: 'pointer', fontSize: '0.8em', verticalAlign: 'super', lineHeight: '0', margin: '0 1px', userSelect: 'none' },
    }),
  ];
}
