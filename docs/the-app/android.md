---
order: 5
---

# The Android app

The Android app is the same notes app on a phone: your notes are the same Markdown files in a folder you choose, and everything is indexed on the phone. This page is about what is different on a small screen.

## The first start

1. **Allow access to files**, turn on the switch for Cave Notes, and come back.
2. Answer the two questions about updates, or skip them.
3. **Start a new notebook** asks for a name and makes a folder for it in the phone's *Documents*. If you have notes already (in a folder that Syncthing keeps in step, for instance), choose **Open a folder…** instead.

## The screen

The bar at the top has, from the left: **Back** (when there is a page to go back to), the name of the page, **Search**, **All pages** and **More** (⋮). The round **+** button makes a new page (it slides away while you read down a page and comes back when you scroll up): type its name and pick **where** it goes, at the top level or inside the open page or one of the pages it is in. A new installation starts with the top level; **Preferences → Pages and files** changes the default.

With no page open, the list of pages fills the screen.

**Search** shows the pages you changed last until you type something; tap one to open it. If nothing is found, one tap makes a page with the name you looked for.

**More** (⋮) holds what is needed less often:

- for the open page: the text size, its contents and links, a view's records, rename, move and delete. **More for this page…** has its properties, a copy, earlier versions and its Markdown
- for the app: tabs and workspaces, history and undo, plugins, preferences and help

The phone's own **Back** closes what is on top first (a menu, a dialog, the tabs, the page list), then goes back a page, and only then leaves the app.

## Deleted pages

A deleted page can be put back at once with **Undo** in the message at the foot of the screen. Later, open **All pages**, tap **…** and choose **Recently deleted…**: tap a page to put it back where it was, with its sub-pages. They are kept in the app's own storage on this phone, so they are gone if you uninstall the app or clear its data.

## Opening a workspace

Opening a big folder takes a while the first time: the app reads the whole folder before it can show it. While it does, a small **progress dialog** with a circle says what it is doing. The circle turns on its own while the length of the wait is not known (listing the folder) and fills as the steps are done. The first time a folder is opened the app also builds its search index; you can use the pages while that goes on. The index is kept on the phone and saved when you leave the app, so later openings are quick.

## The page list

**All pages** slides the page list in from the side; tapping a page puts it away. The **…** at its top makes a canvas or a view, shows unlisted files and templates, and opens the workspace's preferences. **Collapsing idle branches** (Preferences → Pages) works differently here: the seconds count only while the list is **closed**. Open the list and the count stops; close it, and it starts again from zero. A branch that you have open and then put the list away is collapsed that many seconds later, never while you are looking at it.

Press and hold a page for its menu: a new page inside it, a new tab, rename, move and delete, with the rest (icon, template, copies, a workspace of its own) under **More…**.

## Database views

The **…** button at the top right of a view has its sorting, filters and other options, bringing in a spreadsheet, saving the rows as CSV, and the settings as text.

## The toolbar

When you are editing, a toolbar is docked above the keyboard. It is **one row**, and it scrolls sideways if it does not fit. **Undo** takes back the last change at once. Each of the others opens a panel of its kind of tools just above the row:

| Button | Holds |
|---|---|
| **Format** | bold, italic, strike-through, code, link, footnote, comment |
| **Blocks** | paragraph, headings, quote, code block |
| **Lists** | bulleted and numbered lists, tasks, indent and outdent (the keyboard has no Tab key) |
| **Insert** | table and database view |
| **Select** | select all, as text or as HTML |

The name of each tool is under it. Choosing something closes its panel. The toolbar stays where it is while you select text; it is not taken away and put back.

In a **table cell** the toolbar holds what a cell needs instead: **Undo**, **Previous** and **Next** cell (Next in the last cell adds a row), the **Row** and **Column** menus (insert, delete, sort, align) and **Done**, which puts the keyboard away.

## Typing and reading: two modes

The page is always in one of two modes, never in between (the toolbar never covers the last lines of the page: there is room for it below the text):

- **Typing**: the editor has the focus and the keyboard is up. The toolbar is shown and the sub-page bar is out of the way.
- **Reading**: the keyboard is down and the editor does not have the focus. The sub-page bar is shown and the toolbar is not.

**Tapping a link** depends on the mode. While you are reading, a tap follows the link; **Back** returns. While you are typing, a tap puts the cursor in the link so that you can change it. So to change a link, tap the text beside it first. A page that opens is always there to be read; only a new page opens with the keyboard.

When you put the keyboard away (the back gesture, or the keyboard's own button), the editor lets go of the focus, so you are reading again. This is done only when the app has **seen the keyboard go down**. With a hardware keyboard Android usually shows no on-screen keyboard at all; nothing then goes down, so the editor keeps the focus for as long as you type, and tapping outside the text leaves the typing mode. While the keyboard is up for something other than the editor (the search box, a dialog) the sub-page bar stays out of the way too.

## Opening again is quick

The first time a workspace is opened, the app reads the whole folder and builds a search index, which can take minutes on a big one. After that the index is kept, and opening the workspace again shows it at once; the look at what changed since (files from your sync tool, for instance) then runs in the background a few seconds later. A page that takes more than a moment to open shows a small spinner at the top.

## While the index catches up

Until the background look at what changed has finished, the workspace works as a notes app, and the things that need an exact, complete index wait:

- **Works at once:** the page tree (from the index saved last time), opening, typing in and saving any page, formatting, tables, export, and opening a page from a link or a tab. The pages open in tabs are brought up to date first, so what is on screen is right.
- **Works, with a note:** search and database views use the saved index. They say that the index is still being brought up to date, because a page changed by your sync tool may be missing or out of date.
- **Waits, and is grayed out or says so:** moving and renaming pages and folders, changing many pages at once (the selection bar of a view, replace in all pages), and automation buttons. These rewrite other pages from what the index knows, so they must not use an out-of-date one. They turn on by themselves when the index is up to date, and the progress bar at the bottom of the page list shows how far it is, and goes away when it is done.
- **A page that is not found**, because it was moved or renamed while the app was closed, is not given up on: the app says so, and when the index is up to date it looks for the page by name and opens it where it is now.

## Workspaces and tabs

Open **Tabs and workspaces…** in the More menu (⋮). **New tab** starts at the list of pages. The list at the bottom shows every workspace you have added: tap one to go to it (its tab if it is open, a new tab if not), **Add workspace…** picks another folder, and the ✕ on a row takes it off the list (the folder and its notes are left alone; add the folder again to bring it back). Several workspaces can be open at once, each in its own tab; each one keeps its own search index in memory, so on a big workspace close the tabs you are done with.

## Plugins

**Plugins…** in the More menu (⋮) and the [Plugins window](../automation/plugins/menu.md#the-plugins-window) work as on a computer, with the plugin store and its updates. A plugin goes in every workspace on the phone, or in one workspace, from where it syncs with the notes.

A phone does not run **JavaScript** or **programs**. Plugins that need them are marked *Computers only* in the store. One that comes along in a synced workspace is marked *Works on a computer*, and says that it cannot run here when you choose it. Adding a plugin from a file and making your own copy of one need the desktop app.

## The documentation

**Help → Open the documentation** works on the phone: the pages are inside the app and are shown as a read-only workspace of their own.

## Big folders and the `.caveignore` file

Every file call on a phone goes through the system's storage layer, which is much slower than on a computer, and a folder with tens of thousands of entries keeps it busy. The usual cause is not notes but **folders of generated files** that live among them: the `build` and `node_modules` folders of a software project, for example. They are not notes, and they are indexed all the same. Tell the app to leave them out with a `.caveignore` file at the top of the workspace (see [Ignoring files, folders and workspaces](../workspaces/caveignore.md)):

```
build/
node_modules/
release/
dist/
```

If the phone seems to freeze or Android offers to close the app, this is the first thing to try. Opening again after that takes a fraction of the time.

The search index is also saved less often on a big workspace, and always when you leave the app. It is also saved a few seconds after the first full indexing finishes, so a phone that stops the app right afterwards does not have to do it all again.

## HTML, scripts and programs

HTML in a page is drawn as on the desktop. An ```` ```html ```` block is drawn with its HTML and CSS, in a sealed frame, but **its scripts never run on the phone**: the frame says so. Script blocks and rules that run programs do not run on the phone either. See [HTML in a page](../writing/html.md).

## Checkboxes and properties

A checkbox stays a checkbox while you write on its line, and a tap just beside it counts too. Tapping the properties at the top of a page shows them as fields, with a tick box for a yes or no; **Edit as Text** in that window goes to the text itself.
