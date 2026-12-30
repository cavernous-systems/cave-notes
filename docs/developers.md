---
order: 9
---

# For developers

For building Cave Notes yourself. The source is at [github.com/cavernous-systems/cave-notes](https://github.com/cavernous-systems/cave-notes); its `README.md` has the current build steps.

- [Packaging as an AppImage](developers/packaging.md): building the AppImage, its sandbox, desktop file and icon
- [The Windows version](developers/windows.md): building the installer without a Windows computer
- [Building the Android app](developers/android-build.md): building and signing the APK
- [Making a release](developers/releasing.md): testing and stable releases, and fixing a stable one
- [The website](developers/website.md): building and publishing the home page and this documentation

Two things that help while working on the app:

- **Developer mode** shows the app's HTML and CSS; see [Themes and developer mode](the-app/developer-mode.md).
- **Trying a rule without changing anything:** call `automationRun(id, { dry: true })` in the worker. It reports what each action would do and writes nothing.
