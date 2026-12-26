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

Your notes, in your folders, ==as a tree of pages.==

## Introduction

Cave Notes is a notes app for Linux that keeps every page as a plain Markdown file in a folder you choose. Pages nest inside pages, links stay correct when you move things, and properties, live views and automations sit on top, without ever locking your notes away.

## Buttons
<!-- One link per line. The first is the blue one. -->

- [Download for Linux](#download)
- [Your first workspace](introduction/first-workspace.md)

## Small print

Free and open source · Version {version} · Android app in progress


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

A folder you already own

## Text

**A page with sub-pages is a file and a folder of the same name.** That is the whole idea. The page tree in Cave Notes is your folder tree, so the notes make sense in a file manager, a sync program or another editor, and they would still make sense if Cave Notes disappeared tomorrow.

The search index, version history and undo journals live in the app's own data folder, never among your notes. Sync with Syncthing, a network folder or a cloud drive; when two computers change the same page, the versions are merged word by word, and nothing you typed is thrown away.

[How Cave Notes handles plain files](workspaces/sync-and-conflicts.md)


# Features

## Heading

Everything a page can do

## Cards
<!-- Each card: a title, an icon (names: https://lucide.dev/icons), the text, and the page it opens. They look best in fours. -->

### Write in Markdown, see it formatted
icon: pen-line

The editor shows the page formatted and reveals the marks only where you type. Lists renumber themselves, quotes curl, and the formatting menu is a right-click away.

[Editing a page](writing/editing.md)

### Links that survive moves
icon: link-2

Link pages with `[[wikilinks]]` or ordinary Markdown links. Rename or move a page and every link to it is rewritten, with a preview and an undo.

[Links and embeds](writing/linking.md)

### Properties and live views
icon: table-2

Give pages properties like `status` and `due`, hand them down to sub-pages, and show any set of pages as a table, board, gallery or calendar.

[Views](organizing/views.md)

### Formulas over your pages
icon: sigma

Totals, counts, averages and dates worked out from the pages a query finds, right in a sentence or as a property.

[Formulas](organizing/formulas.md)

### Automations
icon: zap

Rules in plain YAML: archive finished tasks, repeat chores, roll over the day, remind you of due dates, and run your own scripts, safely.

[Automations](automation.md)

### Export and present
icon: presentation

Word, OpenDocument and PDF with styles you design, headers, footers and footnotes; and any page as slides with a presenter view.

[Exporting and presenting](exporting.md)

### Fast search with filters
icon: search

Full-text search with property filters, dates like `due:<$now.day`, and AND, OR and NOT, across a whole workspace.

[Queries](organizing/queries.md)

### Careful with your computer
icon: shield-check

Pages from anywhere are drawn safely; scripts run sandboxed and only after you allow them; shell commands are off until you switch them on.

[What protects your computer](the-app/security.md)


# Download

## Heading

Download

## Cards
<!-- A line that is only a link becomes a button. A paragraph that starts with "small:" is shown smaller. -->

### Linux (AppImage)
icon: monitor

One file: download it, make it executable and run it. It adds itself to your app menu and updates itself (keeping the previous version, in case).

[Latest release]({github}/releases/latest)

small: Want new features sooner? Choose the [Testing channel](the-app/updates.md#stable-and-testing-releases) in Preferences.

### Android
icon: smartphone

The same notes on your phone, in a folder you choose and sync yourself. The Android app is in progress; you can build it from the source today.

[The Android app](the-app/android.md)

### From the source
icon: code

Node.js, Electron and SQLite. Clone the repository and `npm install`, then `npm start` in `apps/desktop`.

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

Cave Notes is a notes app for Linux that keeps your notes as plain Markdown files in your own folders, arranged as a tree, with properties, live views and automations on top.
