# Hardening the permissions

Not part of `npm test`. Run on purpose, when working on what automations, plugins and script blocks may do:

```sh
npm run harden            # from the repository root (all hardening runs), or in apps/desktop (this one)
```

**`escalation.harden.ts`** puts a hostile plugin into a real workspace next to a plugin the person trusts and has
approved, and lets it try to get more than it was given. Everything is real except the windows and the password: the
service loading the rules from disk, the rules engine, the permission center with its approvals file, and the sandbox
(bubblewrap; the suite is skipped where `bwrap` cannot run). The routes it tries:

1. give a rule the trusted rule's id, or copy its command under its own id, to use its approval;
2. smuggle an option (`--output=…`) into the trusted plugin's approved program through a page's name;
3. take over a file of rules the trusted plugin installed, by claiming its name as owner;
4. from inside an approved program, change the workspace's rules, the app's settings or approvals, or start-up files;
5. change a script block the person runs, so their next Run runs its code;
6. forge approvals and switch the app's own setting on (the root-owned policy still says no);
7. edit the trusted plugin's rules (as sync or another program would), keeping its approval;
8. read or write files outside the workspace through symbolic links.

The pieces have their own unit tests in `test/`: `permissions.test.ts` (the decisions, the prompt budget over a month of
use, the wording), `policy.test.ts`, `sandbox.test.ts` (real attacks in the real sandbox), `script-runner.test.ts`,
`links-out.test.ts` and `scripts-text.test.ts`. Some guards are deeper than this suite can reach: links in the workspace
are never indexed, so a rule cannot even name a linked page, and the guards on reading and writing through links are
tested in `links-out.test.ts` instead.

**`arrivals.harden.ts`** is someone hostile who can write to a synced workspace, against the question *Who changes this
workspace?* With "Other people too", nothing new may be in use before it was allowed. It writes `rules:` in every way YAML knows
(in braces, as an escape, a tag, an alias, merged in, in a circle), changes the text at random, gives plugins false or damaged
records, changes files between two readings, and turns a plugin's folder into something else. Found when it was written: more
than half of those ways of writing were not noticed, a record could name files outside the plugin, and one damaged file took all
the settings with it.

**`plugin-files.harden.ts`** gives both zip readers (the desktop's and the phone's) zips that lie, and changes `plugin.yaml` at
random. Found: a small zip that listed the same data a thousand times filled the memory.

`HARDEN_SEED` and `HARDEN_ROUNDS` make other and longer random runs. Spreadsheets have their own in `packages/core-data/harden`.

**`moves.harden.ts`** runs rules on real folders with the real file watcher: a rule that puts a page's words in order and moves it,
while other programs write the file in eight different ways, and while a second computer gets the changes one at a time, late and
in any order (`Sync` stands in for Syncthing). On one computer, the rule runs once for each change and a page never lands on
another. On two, each page ends in one place, the same on both, and no words are lost, also when both edited it, were offline, or
merge conflict copies by themselves. `HARDEN_SEED` picks a run, `HARDEN_PAIRS` how many, `HARDEN_SHOW=1` prints what happened.

Found by it: merging conflict copies automatically guessed the wrong common version and dropped words; a rule wrote to a page here
that the other computer had already moved, which left it in two places; two computers making the same page at the same moment left
one of them half handled. A page moved in the app left its version history at its old place, so Page
History was empty and a merge went by the wrong versions.

Known limits: when sync is slower than `sync_delay`, both computers do the same move (the result is the same). A page that another
program changed before Cave Notes knew any version of it can still lose those words in an automatic merge; both versions are then
in the page's history.

## Not covered

- **Real sync**: Syncthing, two real computers and a phone; `Sync` in `moves.harden.ts` plays what they do to the files.
- **The real password dialog**: `pkexec` is replaced by a stand-in; the checks on the policy file (owned by root, not
  writable by others, not a link) are tested in `policy.test.ts`.

## The window (`harden/window/`)

These run the built app (`npm run build`) in a virtual display (`xvfb-run`), each against a fresh workspace, and drive it
through the app's `CAVE_E2E` hook. `npm run harden` runs them after the suite above; on their own:
`node harden/window/run.mjs [script]`. They are skipped where there is no `xvfb-run` or Electron binary.

**`pages.harden.cjs`** opens hostile pages, as sync, a plugin or an imported note could bring them:

- HTML in the page (scripts, `onerror`, `javascript:` links, frames, SVG, styles that cover the screen, pictures from the
  internet, Mermaid labels with HTML) runs nothing in the window, loads nothing, and never sits over the app's controls;
- an ```html block from elsewhere is drawn in its own frame without its scripts, with Run scripts; its CSS stays inside;
- once allowed, its scripts cannot read the window, reach the app's bridge, use storage or cookies, open windows, fetch,
  post a form, load a picture from outside the workspace, go to another address (or take the window there), or resize
  another block; `cave.page()` answers it;
- a block that never stops leaves the editor answering, in a process of its own;
- a block typed in the editor runs without asking, then and after the page is opened again.

**`questions.harden.cjs`** answers the questions about permissions with real clicks and keys: rules that came with a workspace, the
two switches in Preferences, a script, a program, and Review on a red message. Nothing runs without its own yes: not by Enter or
Escape, by a click or key before the question can be read, by typing on in the editor, or by clicking on quickly when a second
question follows. A no is remembered, Tab stays in the question, long and hostile text cannot hide the answers, and when the
window is loaded again under a question, the request waits and the next one is still asked. The system's own dialogs (the question
about JavaScript, the password) are stand-ins.

Found by it: Escape closed Preferences together with the question over it; the switch for programs showed the wrong state after an
answer; a question in a window that went away held up every later one for ten minutes; the red message about a waiting request was
lost with its window; characters that turn text round or cannot be seen could make a script look like another one; the Installed
tab did not show what waits when no plugin was installed.

**`calls.harden.cjs`** plays a window that has been taken over: every call on the lists the window may use (main process
and worker), each argument in turn given paths that lead out of the workspace (relative, absolute, through a link to a
folder or a file, encoded), wrong types and huge values — about 8,000 calls. Afterwards nothing in a folder next to the
workspace has changed, no answer holds the text of a file there, system and settings folders cannot be opened as a
workspace, programs are still off and the app still answers.

Left out on purpose, because they act on a file or folder the person names: importing a dropped file (`importFile`,
`importExternal`, `copyPageIn`), installing a plugin from a folder, the save and open dialogs, and opening a folder as a
workspace (any ordinary folder may be; the app's guard refuses the whole computer, the home folder, the system's folders and
the hidden folders of programs). A window that has been taken over could still do those, and anything else the person can
do without the password: that is why the password guards turning programs on and full access.

Found so far: duplicating a page, moving a file and importing into a page could write through a link to a folder outside the
workspace; adding a folder to keep a `.caveignore` in took any folder the window named.
