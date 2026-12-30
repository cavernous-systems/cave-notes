---
order: 2
---

# The Windows version

The installer is `Cave_Notes-<version>-windows-x64-setup.exe`. Nobody needs a Windows computer to make it: GitHub builds it on one of its own.

## On GitHub

`.github/workflows/windows.yml` runs

- when a release is published (`./build.sh` does that): the installer is added to the release a few minutes later
- when something is pushed to `main`: a trial build, kept for a week on the run's page under **Artifacts**
- by hand: **Actions → Windows → Run workflow**, with a tag such as `v0.40.0` to add the installer to that release

Each run starts the built app on a small workspace, makes, saves and renames pages, and stops if any of that fails (`e2e/windows-smoke.mjs`). The unit tests run too. Some were written with Linux paths in mind, so a failure there is shown but does not stop the installer.

## On Linux

With Wine, 32-bit part included (`wine` and `wine32`, or `wine.i686` on Fedora):

```sh
cd apps/desktop
node build.mjs --minify
npx electron-builder --win nsis --x64 --publish never --config electron-builder.win.yml -c.electronVersion=$(node -p "require('electron/package.json').version")
```

To try the result, run it headless; Wine does not draw Electron's windows well: `wine release/win-unpacked/cave-notes.exe --no-sandbox --headless --disable-gpu`. The installer's silent mode (`/S`) stops with code 2 under Wine, because it asks PowerShell whether the app is running and Wine's stand-in always says yes.

## Signing

The installer is not signed, so Windows shows **Windows protected your PC** the first time; **More info → Run anyway** goes on. A code signing certificate removes that: electron-builder signs when `CSC_LINK` and `CSC_KEY_PASSWORD` are set as secrets of the repository and passed to the build step.

## What is different on Windows

- Paths are `C:/Users/…` with forward slashes everywhere inside the app. `src/main/win-paths.ts` changes them where they come in and go out.
- Windows refuses to replace a file for a moment while another program reads it, so such steps are tried again for a short while (`packages/platform/src/win-retry.js`).
- The app says when there is a newer version and opens its page; it does not install it by itself.
- Shell commands in automations do not work: they need `/bin/sh` and the sandbox of Linux.
- Deleting a page asks first, and is undone from the Recycle Bin.
