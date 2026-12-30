---
order: 2
---

# Working with other people

A small team can share notes the same way one person carries them between computers: the files are in a folder that a sync program (Syncthing, Nextcloud, a cloud drive) keeps the same on everyone's computer. Cave Notes adds names, people to assign things to, conversations in the page, and merging when two people change the same file. There is no server and no account.

What one person has to pass on to another is always **in the file itself**. So it works for a whole workspace, and also for one shared file.

## Say who you are

**Main menu → People…** asks for your name, once on each computer. From then on the menu says *Writing as* and your name. The name goes on the comments you write, and `$me` in a view stands for it.

It is a label, not a login. Whoever can open the files can write any name, so do not use it to prove anything.

## Three ways to share

**A workspace several people have.** Put the whole folder in a sync program. In **People…**, choose **Add … to this workspace**, so that everybody can choose you in a property. That writes one small file for you, in `.cave-notes/people/`. If you told Cave Notes that other people change this workspace too (see [Who changes this workspace](../automation/plugins/menu.md)), you are added without asking.

**One file, in a different workspace for each person.** Share only that file or its folder, and let each person keep it wherever they like. Names, comments, replies and properties are in the file, so both see them. These things belong to a workspace and do not come along: its property types and dropdowns, its list of people, and pages that the file links to. For dropdowns that go with the file, a view file can have [a schema of its own](../organizing/views.md#a-view-with-its-own-property-types). Links to pages that only one of you has show as missing for the other.

**A file outside any workspace.** Open it with **Open With** or by dropping it on the window. Comments with names, replies and merging work there as well. Nothing is written beside it.

## Two people on one computer

If each has a user account on the computer, there is nothing to do: each account has its own name and settings.

If both use the same account, add both names in **People…** and click the name of whoever is writing. With **Ask who is writing when the app starts**, the question comes by itself. Switching changes the name on new comments and what `$me` shows. Everything else (open tabs, preferences) is shared.

## Give things to people

In a new property, choose the kind **Person**; in a schema it is `person` for one, or `people` for several:

```yaml
schema:
  assignee:  { type: person }
  reviewers: { type: people }
```

The dropdown offers the people of the workspace and those who write on this computer. The page gets the plain name (`assignee: Lynn Martin`), so other programs can read it, and a name that is not on the list is as good as any other.

`$me` in a view or a search is whoever is writing:

```view
query: assignee:$me -status:done
columns: [title, status, due]
```

Everyone who opens that page sees their own tasks. While nobody has said who writes, it finds nothing.

## See what the others changed

A page somebody else changed has a **dot** in their colour in the file tree, until you open it. A ring on a collapsed page means that there is a changed page inside.

**Main menu → Recent Changes…** lists who changed which page and when, newest first, your own changes too. Click a line to open the page, or **Mark All as Read**. To see what a page said before, open its **Page History**: it has the versions this computer has seen.

- This is for the people on the list of the workspace (**People…**). Somebody who is not on it leaves no trace there, and gets no dots.
- Cave Notes writes one small file for each person and computer in `.cave-notes/changes/`, with the pages and times, no text. It is written at most once a minute and holds the last 90 days.
- It lists pages, canvases and views changed by a person in Cave Notes. Changes made by automations, by other programs, or to CSV files are not in it.
- What you have read is remembered on each computer by itself, so a page read on one still has its dot on the other.

## Talk about the text

Comments carry the name and time, can be answered, and are marked as resolved when they are settled. See [Highlights and comments](../writing/comments.md).

### Call somebody, and the inbox

Write `@` and a name in a comment to call somebody: `@Ann, is this right?` The people are offered as you type.

**Main menu → Inbox…** lists the conversations of this workspace that wait for you: somebody called you by name, or answered a comment of yours. A line leads to the comment. It stays in the list until you answer or the conversation is resolved, and a dot on the menu button says that there is something new. When a call arrives while Cave Notes is open, a message says so.

- The inbox is read out of the comments themselves, so it is the same on each of your computers. Only what you have already looked at is remembered on each computer by itself.
- Names in the text of a page, outside a comment, call nobody. Neither do comments in the cards of a canvas.
- It shows the workspace in front. A file opened on its own has no inbox.

## See who has the page open

When somebody else on the list of the workspace has the same page open, the top right corner says so: *Ann has this open*. It is a hint to talk to each other, not a lock: both can write, and the changes are put together. If it says *Open on your other computer*, that is you.

Cave Notes writes a small file for each person and computer in `.cave-notes/open/`: when you go to another page, and every two minutes while you are at work. It is taken away when you close the workspace or have not touched anything for ten minutes. How soon the others see it depends on the sync program. To keep it to yourself, turn off **Show them which page I have open now** in **People…**.

## When two people change the same file

- Changes in different places are put together, down to single words. In a canvas that is done card by card, in a CSV file cell by cell.
- If both changed the same words of a page, both versions stay, in two boxes to choose from.
- If both changed the same property, card or cell, the value saved later stays, and a message says which value it was and offers the other one.

[Sync, conflicts and plain files](sync-and-conflicts.md) has the details. Files travel at the speed of the sync program, so this is not like typing together in one online document: you see what somebody wrote some seconds or minutes later.
