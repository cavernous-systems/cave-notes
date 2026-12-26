<!--
The words on the home page of the website. Everything below is the current text: replace any of it with your own.

- Leave the lines that start with # or ## as they are: they say where the text goes. The ### lines are titles you can change.
- Leave a part empty and it is left out. Cards (###) can be added, removed and moved around.
- Markdown works: **bold**, *italic*, `code`, [link](writing/editing.md). A link to a .md file is a page of the docs folder.
- ==words like these== are shown in the accent colour.
- {version} becomes the current version, {github} the address of the repository.
- Notes like this one are not shown.

To look at it:     cd site && npm run build && npm run serve      then open http://localhost:8080/cave-notes/
To put it online:  site/publish.sh
-->

# Top of the page

## Small label
<!-- The small rounded label above the main heading. -->

Notes in place

## Main heading

Your notes, in your folders, ==in one hierarchy of pages.==

## Introduction

Cave Notes is a notes app for Linux that stores notes as local Markdown files wherever you choose. 
- It’s built for syncing through whatever sync method you use.
- Everything can be edited in plain text for power users, and the core functionality can be done graphically as well.
- Pages can have properties, database-like views, visual canvases, slides for presentations, and automations.
- You can always open your notes in a markdown or text editor—or export them or present them as slides

## Buttons
<!-- One link per line. The first is the blue one. -->

- [Download for Linux](#download)
- [Your first workspace](introduction/first-workspace.md)

## Small print

Free and open source · Version {version} · Android app in testing


# Picture of the app

## First text
<!-- The sentence under "Garden" in the drawing of the app's window. Keep it about this long. -->

Plans and notes for the vegetable beds. The table below lists every plant under this page, and keeps itself up to date.

## Second text
<!-- Under "Beds" in the drawing. -->

Beans go in the north bed again this year, after the tomatoes.


# Your folders
<!-- Next to the list of files in ~/Notes. -->

## Heading

Your pages go in existing folders, or new folders just for notes

## Text

**Pages can have sub-pages, stored in a folder of the same name as the page.** 

The page tree in Cave Notes is just your folder tree, so the note hierarchy makes sense in a file manager, a sync program, or another editor. ==They’d be organized and usable even if Cave Notes disappeared tomorrow, or if you had to open them on a computer that doesn’t have Cave Notes installed.==

The search index, version history, and undo/redo list live in the app's data folder, not among your notes. ==Sync your notes folders with Syncthing, a network folder, or a cloud drive.== When two computers change the same page, the versions are merged and nothing you typed is thrown away.

[How Cave Notes handles plain files](workspaces/sync-and-conflicts.md)


# Features

## Heading

Everything a page can do

## Cards
<!-- Each card: a title, an icon (names: https://lucide.dev/icons), the text, and the page it opens. They look best in fours. -->

### Write in Markdown or visually. View it visually or in Markdown
icon: pen-line

The editor shows the page formatted and reveals the underlying Markdown only where your cursor is. 

Lists renumber themselves, and curly quotes and dashes are automatic. Right-clicking brings up a formatting menu.

[Editing a page](writing/editing.md)

### Links survive moves
icon: link-2

Link pages with `[[wikilinks]]` or ordinary Markdown links. 

When you rename or move a page, every link to it is rewritten.

[Links and embeds](writing/linking.md)

### Properties and live views
icon: table-2

Give pages properties like `status` and `due`, make sub-pages inherit properties, and show any set of pages as a table, board, gallery, or calendar.

[Views](organizing/views.md)

### Formulas within pages
icon: sigma

Embed a query that provides totals, counts, averages, and dates directly from the pages it finds. 

Put these formulas right in a sentence or in a property.

[Formulas](organizing/formulas.md)

### Automations
icon: zap

Create automation rules (or have an LLM create rules) in YAML. You can archive finished tasks, repeat chores, get reminded you of due dates, and even run your own scripts.

[Automations](automation.md)

### Export a page or give a presentation
icon: presentation

Export to Word, OpenDocument, and PDF files. Use preset styles that you can design yourself. Include headers, footers, and footnotes. 

You can embed slides into any page and present them right from Cave Notes.

[Exporting and presenting](exporting.md)

### Fast search with filters
icon: search

Search the full text of notes across a whole workspace. 

Filter by properties, including dates like `due:<$now.day`. Put filters together with AND, OR and NOT.

[Queries](organizing/queries.md)

### Security under your control
icon: shield-check

The most risky functionality is turned off by default, and also sandboxed where it makes sense.

[What protects your computer](the-app/security.md)


# Download

## Heading

Download

## Cards
<!-- A line that is only a link becomes a button. A paragraph that starts with "small:" is shown smaller. -->

### Linux (AppImage)
icon: monitor

Download the file, make it executable, and run it. 

It adds itself to your app menu and updates itself (also keeping the previous version, just in case).

[Latest release]({github}/releases/latest)

small: Want new features sooner? Choose the [Testing channel](the-app/updates.md#stable-and-testing-releases) in Preferences.

### Android
icon: smartphone

If you can sync your files to your Android phone, you can view and edit them in the Cave Notes Android app. 

The Android app is in testing, so it’s still a bit clunky.

[The Android app](the-app/android.md)

### From the source
icon: code

Built from Node.js, Electron and SQLite. 

Build it yourself by cloning the repository and running `npm install`, then `npm start` in `apps/desktop`.

[Build it yourself]({github}#building)


# First steps

## Heading

Start here

## Cards
<!-- Each needs a line that is only a link: where the whole card leads. The link's own words are not shown. -->

### Your first workspace

Ten minutes from an empty folder to a tree of pages with a live table.

[Open](introduction/first-workspace.md)

### The window

The parts of the screen, and what each is for.

[Open](introduction/the-window.md)

### Organizing your notes

Properties, views, queries and formulas.

[Open](organizing.md)


# Search engines
<!-- Not shown on the page: what search results and link previews show, and the title of the browser tab. -->

## Page title

Cave Notes: notes in place

## Description

Cave Notes is a notes app for Linux that keeps your notes as plain Markdown files in your own folders, arranged as a tree, with properties, live views, canvases, slides, and automations.
