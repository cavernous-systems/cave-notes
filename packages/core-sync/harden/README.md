# Hardening the merge

Not part of `npm test`. Run on purpose, when working on how two versions of a page are merged:

```sh
npm run harden            # here, or from the repository root (all hardening runs)
HARDEN_RUNS=20000 npm run harden
```

**`merge.harden.js`** has two computers make random edits to one page (lines kept, removed, replaced, added before
others or at the end; frontmatter or none; `\n`, `\r\n` or both; accents, combining marks, emoji and wide characters;
with or without a newline at the end) and merges them. Every line is unique, so each line in the result can be traced to
where it came from. It checks:

- both computers write the same bytes, whichever side is "local";
- no line either side added is lost, and no line both kept is lost (a frontmatter clash may go to `lost`, the history);
- nothing appears that no side wrote, and a line both removed does not come back;
- conflict markers are never nested, never left open, never in the frontmatter, and their count is the count reported;
- no character is cut in half;
- edits that do not touch each other merge to exactly both edits, with no conflict;
- `textChanges` turns the old text into the new one; the stand-in base (no common version known) keeps everything;
- pages of thousands of lines merge in well under a few seconds.

A failure prints the smallest case it found and `HARDEN_SEED=… HARDEN_PATH=…` to play it again.

Found so far: both sides adding a line to the end of a page without a final newline ran the two lines together.

It also makes random histories of a page on two computers, some of them incomplete, and lets `pickBase` guess the common version
from what each computer remembers: whatever it guesses, the merge must not lose a line that nobody removed. Found so far: the old
guess (the version most like both) took a line that only one side had as one the other had removed, and dropped it. Now a line
counts as removed only when that side is known to have had it. The price is that a removed line can come back, or a line
that was edited can be there twice; both can be seen and put right, a lost line cannot.

The same is done with canvases (`mergeCanvas`) and CSV files (`mergeCsv`): no card or row goes that nobody took away, and the
result is still a canvas, or a table with each row once. A canvas is compared card by card, however the file is laid out.
Left out: a CSV row edited on one side and replaced by another on the other; `mergeCsv` takes that for one row with a new name.
