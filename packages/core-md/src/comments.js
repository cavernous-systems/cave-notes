/**
 * Who wrote a comment, and when, are the first words of the comment itself, so that they go wherever the file goes:
 *
 *   {>>@Lynn Martin, 2026-12-29 21:15: Is this date right?<<}
 *
 * Comments directly after one another are one thread; a thread whose last comment starts with `✓` is resolved.
 */
const HEAD = /^\s*@([^,\n:{}<>]{1,60}), (\d{4}-\d\d-\d\d(?: \d\d:\d\d)?):[ \t]?/;

/** @returns {{ author: string | null, date: string | null, text: string }} */
export function readComment(raw) {
  const m = HEAD.exec(raw);
  return m ? { author: m[1].trim(), date: m[2], text: raw.slice(m[0].length) } : { author: null, date: null, text: raw };
}

const two = (n) => String(n).padStart(2, '0');

/** The first words of a comment `author` writes now (local time, as the person sees it on the clock); '' without a name. */
export function commentHead(author, now = new Date()) {
  if (!author) return '';
  return `@${author}, ${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}: `;
}

export const RESOLVED = '✓';

export const isResolved = (raw) => readComment(raw).text.trimStart().startsWith(RESOLVED);

const BODY = String.raw`((?:(?!\n[ \t]*\n)[\s\S])*?)`;
const MARK = new RegExp(String.raw`\{==${BODY}==\}(?:\{>>${BODY}<<\})?|\{>>${BODY}<<\}`, 'g');

/** The text with its front matter and code replaced by blanks, so that offsets stay and nothing in them is taken for a comment. */
function withoutCode(text) {
  const blank = (s) => s.replace(/[^\n]/g, ' ');
  let out = text.replace(/^---\r?\n[\s\S]*?\n(?:---|\.\.\.)[ \t]*(?=\r?\n|$)/, blank);
  out = out.replace(/^([ \t>]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n[ \t>]*\2[`~]*[ \t]*(?=\r?\n|$)|$(?![\s\S]))/gm, blank);
  return out.replace(/(?<!`)(`+)(?!`)((?:(?!\n[ \t]*\n)[\s\S])*?[^`])\1(?!`)/g, blank);
}

/**
 * The comment threads of a page's text (highlights without a comment are left out).
 * @returns {Array<{ text: string, line: number, resolved: boolean, comments: Array<{ author: string | null, date: string | null, text: string }> }>}
 */
export function threadsIn(text) {
  if (!text.includes('{>>')) return [];
  const clean = withoutCode(text);
  const out = [];
  let end = -1;
  let line = 1;
  let at = 0;
  MARK.lastIndex = 0;
  for (let m = MARK.exec(clean); m; m = MARK.exec(clean)) {
    const raw = m[2] ?? m[3];
    if (raw === undefined) continue;
    const said = readComment(raw);
    if (m[1] === undefined && m.index === end) {
      const t = out[out.length - 1];
      t.comments.push(said);
      t.resolved = isResolved(raw);
    } else {
      for (; at < m.index; at++) if (clean.charCodeAt(at) === 10) line++;
      out.push({ text: m[1] ?? '', line, resolved: isResolved(raw), comments: [said] });
    }
    end = m.index + m[0].length;
  }
  return out;
}

/** Which of `names` a comment calls (`@Ann, can you look?`). The longest name wins: `@Ann Lee` is not a call for Ann. */
export function mentionsIn(text, names) {
  const byLength = [...names].filter(Boolean).sort((a, b) => b.length - a.length);
  const low = text.toLowerCase();
  const out = new Set();
  for (let i = low.indexOf('@'); i >= 0; i = low.indexOf('@', i + 1)) {
    if (i > 0 && /[\p{L}\p{N}._-]/u.test(low[i - 1])) continue; // an e-mail address
    const hit = byLength.find((n) => low.startsWith(n.toLowerCase(), i + 1) && !/[\p{L}\p{N}]/u.test(low.charAt(i + 1 + n.length)));
    if (hit) out.add(hit);
  }
  return [...out];
}
