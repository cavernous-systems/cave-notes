---
order: 1
---

# Sync, conflicts and plain files

Cave Notes keeps your notes as plain files in a folder, so any sync program (Syncthing, Nextcloud, a cloud drive, Git) can carry them between computers, and any other program can open them. This page lists what can go wrong with notes kept that way, and what Cave Notes does about each.

## What can go wrong, and what Cave Notes does

Plain files in a folder are simple, but they bring real risks. Cave Notes is built to reduce each of them.

- **Other programs can change a file while you have it open.** The open page follows its file. If both sides changed, the two versions are merged word by word against the text they both grew from, and where both rewrote the same words both are kept between conflict markers, which the editor shows as two boxes (**Version A** and **Version B**) that you can edit like the rest of the page, with **Keep A**, **Keep B** and **Keep Both** in the corner of the first. The markers are ordinary lines in the file (`<<<<<<< conflict: both versions kept`, `=======`, `>>>>>>> end of conflict`), so other programs see them as text. Nothing you typed is thrown away.
- **Two people change the same thing.** A canvas is merged card by card and a CSV or TSV file cell by cell (rows are told apart by their first column), so neither ever gets marker lines. Where both sides set the same property, card or cell to different values, the one saved later stays. A message says which value it was, with a button to use the other, and the other version is in the page history.
- **Sync tools make conflict copies.** Copies made by Syncthing (`Name.sync-conflict-…md`), Nextcloud and ownCloud (`Name (conflicted copy 2026-12-29 101500).md`) and Dropbox (`Name (Ann's conflicted copy 2026-12-29).md`) are hidden from the tree, and the app offers to merge them into the page and delete them. A copy is deleted only after the merged page is safely written, and its text stays in the history. When it is not certain that a line was removed on purpose, the merge keeps it: a line you deleted can come back, but words are not dropped on a guess.
- **Files can be moved or deleted behind your back.** A page that moves on disk stays open at its new place; one that is deleted asks whether to keep it. Either way the text goes into the version history first.
- **Renaming a page can break links.** Moves and renames show a preview of every link they will change, write a journal first, edit files by writing a temporary file and renaming it, and put everything back if any step fails. **Undo Last Move or Rename** (the folder-with-an-arrow button in the row of icons at the top of the main menu) reverses a finished one.
- **Mistakes in a page.** The **History** button lists the undo and redo steps, and below them the recent messages and automation runs, newest first (the ⋯ on a run turns its rule off, hides its messages or opens the log). **Page History** keeps recent versions of pages you use, kept on this computer only, and restores one as an ordinary edit you can undo.
- **Deleting a page by mistake.** On Linux, deleting a page (and its sub-pages) moves it to the system trash at once and says so, with an **Undo** button that puts it back where it was, links and all, and opens it again. Where the system trash cannot be restored from by a program (macOS, Windows), Cave Notes asks first, as before. Either way the trash is the system’s own, so a page can also be restored from the file manager.
- **A workspace can be huge.** The index is built in the background and the app stays usable while it runs; search and views use it once it is ready.
- **Several computers can run the same automations.** They take turns and check before acting, so each change is made once.
- **Rules that run programs are dangerous.** Shell commands are off until you switch them on (with your password, on Linux), each command is approved before it runs, and commands run in a sandbox that can change the workspace's pages and nothing else.
- **A page can come from anyone.** Pages arrive by sync, from plugins and from other programs. HTML in them is drawn only as plain formatting, an ```` ```html ```` block runs in a sealed frame and runs its scripts only once you allow them, links to programs are not opened, and nothing is read or written through a link that leads outside the workspace. See [What protects your computer, and the limits](../the-app/security.md).
- **Something goes wrong.** Every step of a move, and everything slow or failing in the app, is written to a log that never contains your note text. See [Troubleshooting](../the-app/troubleshooting.md).

What is left over: other names for conflict copies are not recognised (Google Drive's `Name (1).md` and OneDrive's `Name-COMPUTER.md` could just as well be pages of yours), so those show as ordinary pages; JSON and YAML data files are not merged; Cave Notes only understands the files it can read, so a page with a broken header is shown as it is and flagged, not repaired; and properties and queries are features of this app, so another program will see them as plain text at the top of the page.
