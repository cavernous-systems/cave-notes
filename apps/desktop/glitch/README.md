# Looking for glitches

Not part of `npm test`. Run on purpose, before a release or after work on opening pages, tabs, saving or views:

```sh
npm run glitch                                   # in apps/desktop; about two minutes, needs xvfb-run
GLITCH_SEED=7 GLITCH_STEPS=1000 npm run glitch   # other and longer random use
```

**`glitch.cjs`** drives the built app with real keys and clicks and checks that:

- what is typed is kept while a page opens, a tab changes, the page is saved or the file changes on disk, also on a slow disk;
- text, tab and page tree agree after a run of fast page and tab changes, and no page gets another page's text;
- changing pages and tabs shows no empty editor and moves nothing, and a long page is where it was left;
- a table stays still while its pages change;
- keys show within 100 ms on short, very long and table pages, with the cursor in sight;
- Escape closes each dialog and gives the cursor back to the page; the menu button opens and closes every time;
- the Undo on the screen is the one for the last thing done;
- nothing is cut off from full width to phone width;
- opening many pages leaves no elements or listeners behind;
- random keys, clicks and outside changes cause no freeze, error or difference between the editor and the file.

Found so far: letters typed just as another page opened, or a tab changed, were lost; the text jumped by 42 pixels for a moment at
each tab change; after two quick actions the Undo on the screen was the one for the first.

Not covered: the phone, a real sync tool, dragging, pinch zoom, canvases and presentations, and very large workspaces.
