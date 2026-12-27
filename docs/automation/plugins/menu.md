---
order: 1
---

# The Plugins menu: rules you start from the editor

A plugin is a rule that works on the text you are writing. It is listed in the **Plugins** menu next to the main menu button, and runs on the selected text (or on the whole page if nothing is selected). Give it `on: { menu: "Name" }` (`on: { plugin: "Name" }` is the same thing: it is the older name, from before a *plugin* also meant a package you can [add and remove as one thing](making.md)), and, if it needs to know something, an `ask:` list: the window shows a small dialog with those questions first, and the answers are `${ask.name}` in the actions.

```yaml
rules:
  - id: tidy
    on: { plugin: "Remove trailing spaces" }
    do:
      - transform_text:
          steps:
            - regex: { find: "[ ]+$", replace: "" }
```

For a plugin that needs more than a regular expression, write it in JavaScript with `run_js`. [JavaScript in rules](../javascript.md) has two complete ones: *Numbered list to headings* (with a question for the heading level) and *Number headings at this level* (which uses the cursor's position). With level 2, the first turns this list

```
1. First
   - a
   - b
2. Second
   1. x
```

into

```
## First
- a
- b
## Second
1. x
```

Questions (`ask:`) work the same in a [button](../triggers/buttons.md#buttons-that-ask-first). They have a `label`, a `type` (`text`, `number`, `select`, `boolean` or `info`), a `default`, and `min` and `max` for numbers or `options` for a select. The changed text is put into the editor as one step that Undo takes back. A plugin may also use other actions (`notify`, `set_property` on the current page); `transform_text` (see [Actions](../actions.md)) and [`run_js`](../javascript.md) are the ones that change the text. A plugin runs on this computer, right away, and does not wait for other computers.

## Showing a message

A question of `type: info` is not a question: it shows its `label` as a message, with an **OK** button instead of *Run*. The label may use `${ }` with what the plugin is about to work on: `${words}` and `${characters}` (of the selected text, or of the whole page), `${selection}`, and the usual variables. The message is worked out when the dialog opens.

```yaml
rules:
  - id: page-count
    on: { plugin: "Estimate page count" }
    ask:
      result:
        type: info
        label: "${words} words is about ${round(words / 250, 1)} pages at 250 words per page${selection ? ' (selected text)' : ''}."
    do:
      - log: "page count shown"
```

(The one in the [plugin store](#the-plugin-store) takes the 250 from its page in Preferences: see [A page in Preferences](making.md#a-page-in-preferences).)

A label can also use the answers to the plugin's other questions (`${ask.name}`) and its `let:` values; it is then worked out again as you type, exactly as for [buttons](../triggers/buttons.md#messages-that-follow-the-typing). A message keeps its line breaks.

A word is a run of characters with at least one letter or digit, so a lone `-` or `#` of Markdown is not counted. A plugin whose questions are all `info` just shows its message; the `do:` list still runs when you press OK.

### Turning a plugin off

Every plugin dialog, a question or a message, has a **Turn off this plugin** button, so that a plugin that asks too often can be silenced at once. It is kept on this computer (not in the workspace, so syncing does not carry it to your other computers). The plugin stays in the Plugins menu, dimmed and marked *off*; choosing it there turns it on again. The rule itself is not changed.

**Hiding a plugin's messages.** The message that says a rule ran (or failed) has a **⋯** button. Its menu stays open without the message going away, and **Hide messages like this** stops the messages of that rule, of that kind (ran, or failed), in this workspace on this computer. In the Plugins window, on the **Automations** tab under *Hidden messages*, each hidden kind has a **Show again** button, and **Show all again** brings them all back.

## The Plugins menu

Its first line is a **search box** (type, and Enter runs the first plugin that matches). Below it come the plugins **of this workspace**, then a line, then the plugins **installed for the whole app**, by name.

The button is always in the title bar. In a file opened on its own, without its workspace, the menu has the plugins of the whole app that work on text; the ones that make pages or run programs need a workspace. A dot on the button means that a plugin update waits for your OK.

**Browse plugins…**, **Installed plugins…** and **Automations…** at the bottom open the three tabs of the [Plugins window](#the-plugins-window).

## The Plugins window

### Installed

Every plugin once, those in every workspace first and then those only in this one. The switch turns the whole plugin on or off, wherever it is installed: nothing of a plugin that is off is read. Click a plugin for its own page, which says what it does and what it can do, and has:

- **Use it in**: every workspace, or only this one. (A plugin that made pages in a workspace stays there, and some plugins allow only one of the two.)
- **Make my own copy**: a copy for you to change. It takes the place of the plugin, which is switched off, and updates never change it. **Open its files** on the copy's page shows its files. Only one of the two can be on: switching one on switches the other off.
- **Go back to** the version before the last update.
- **Remove**. Pages the plugin made stay. When you remove your own copy, the plugin it was made from is switched on again.

### Browse

See [the plugin store](#the-plugin-store).

### Automations

Every rule of the workspace in front, yours and those the plugins bring, with a switch for this computer: see [Turning a rule off](../rules.md#turning-a-rule-off). Plugins that another workspace shares and this one has not taken are here too, with a **Use here…** button.

## Updating plugins

Plugins from the store can update by themselves. This is **off** until you switch it on: on the setup screen of a new installation, at the bottom of **Installed**, or in **Preferences → Updates**. The store is then asked once a day (and when Cave Notes starts). With it off, press **Check for updates**.

- An update puts the **whole new version** in place in one step, or changes nothing. If the computer stops in the middle, the version that worked is back the next time.
- Your settings and the switch stay as they are.
- If you **changed a plugin's files**, your version is first kept as your own copy, *Name (my copy)*, and stays the one in use.
- An update that wants to do something new, such as run programs, **waits for your OK**. The old version keeps working.
- A version you went back from is not put in again by itself.
- The plugin's page says **what changed** in the last update.

Cave Notes comes with no plugins of its own. A rule of your own with the same `id` replaces one of the whole app.

## An icon and a description

A plugin can have its own **icon** and a longer **description**, written on the rule beside `name`:

```yaml
rules:
  - id: tidy-lines
    name: Tidy lines
    icon: wand-sparkles
    description: |
      Removes the spaces at the end of every line.

      Works on the selected text, or on the whole page when
      nothing is selected. Nothing else is changed.
    on: { plugin: "Tidy lines" }
    do:
      - transform_text: { steps: [ trim_lines ] }
```

- `icon` is the name of an icon of the bundled set, the same names the **Set Icon…** window offers for a page. It appears beside the plugin in the Plugins menu and, for an installed plugin, in the Plugins window. A name that is not one of those, or a plugin without an icon, shows a standard one.
- `description` can be as long as you like and can have several lines and paragraphs.

## The plugin store

The **Browse** tab of the Plugins window lists plugins that the makers of Cave Notes looked at before listing them. Search by name or by what a plugin does, and press **Install**. Click a plugin first to read about it: most have a picture of what they do, and the page lists what is new in each version and what the plugin can do. The plugin goes where it suggests (you can move it later), and the button becomes **Try it**. A plugin that has a question for you, or that runs programs on your computer, opens a window with the details before anything is installed. One that needs JavaScript asks whether to allow it.

The store is in the [Android app](../../the-app/android.md#plugins) as well.

- The store is asked when you open it or check for updates, and once a day if you let plugins update by themselves. Nothing about you or your notes is sent.
- A download is used only if it is exactly the file the store lists (its fingerprint is compared).
- Being in the store means that someone checked the plugin, not that it cannot have a mistake. What a plugin may do is limited in the same way wherever it came from: see [What protects your computer](../../the-app/security.md).

The plugins are kept, as plain files, in [cave-notes-plugins](https://github.com/cavernous-systems/cave-notes-plugins) on GitHub. To offer one of yours, open an issue there.

## Where a plugin puts its page

Some plugins bring a page of their own. When you add one, **Choose…** beside *Put its page under* opens the pages and folders of the workspace: pick where the page goes, or leave it at the top level. A plugin whose rules count on the page being in a certain place asks for the place itself, or puts it there.

## Adding a plugin from a file

**Add from file…** is on the **Browse** tab of the Plugins window: drag in or browse for a `.cnplugin`, a YAML file, a folder or a zip, and choose whether it goes in this workspace, in the whole app, or in this workspace shared with every workspace. A place the plugin cannot go is shown greyed out, with the reason. In a file opened on its own only the whole app can be chosen. See [Workspace settings files](../../workspaces/workspace-files.md#adding-a-plugin-export-styles-or-a-template-from-a-file).

## Plugins and the cursor

A plugin written in JavaScript can ask where the cursor is and put it somewhere else when it has changed the text. See [JavaScript in rules](../javascript.md).

---

Previous: [Buttons](../triggers/buttons.md)
