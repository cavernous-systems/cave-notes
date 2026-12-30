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
