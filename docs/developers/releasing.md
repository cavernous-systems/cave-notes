---
order: 4
---

# Making a release

There are two kinds of release. The version number decides which one it is:

| Kind | Version | On GitHub | Who is offered it | Website |
|---|---|---|---|---|
| **Testing** | `0.39.0-beta.1` | marked as a pre-release | people on the Testing channel | not changed |
| **Stable** | `0.39.0` | the latest release | everyone | published again |

```sh
./build.sh testing     # suggests the next beta: 0.39.0-beta.1, then 0.39.0-beta.2 …
./build.sh stable      # asks which testing release becomes the stable one, and suggests its version: 0.39.0
./build.sh             # asks which
```

Both build the AppImage and the APK, push the commit and its tag, and create the GitHub release with the two files. A stable release first checks that the website builds, and publishes it at the end. The script needs `gh` signed in, and everything committed.

## From testing to stable

1. Work on `main`, and make testing releases from it as often as you like.
2. When a testing release has been in use for a while without trouble, run `./build.sh stable` and choose it from the list. It need not be the newest: the release is built from exactly the code of the one you choose, and later work stays on `main`.
3. If you chose an earlier one, run `./build.sh testing` right after. `0.40.0` counts as newer than `0.40.0-beta.3`, whatever it was made from, so people on the Testing channel would go back to it until there is a `0.41.0-beta.1`.

The list also has the files as they are now, for a release without a testing release before it. The website gets the documentation of the version you chose, with the home page and the look it has on `main`.

## Fixing a stable release while `main` has moved on

Make the fix on a branch that starts at the stable release, so that nothing unfinished comes along:

```sh
git switch -c fix-0.39 v0.39.0
git cherry-pick <the commit with the fix>     # or make the fix here
./build.sh stable                             # 0.39.1
git switch main
```

If `main` is already at `0.40.0-beta.1`, people on the Testing channel stay there: it is the later version. Make sure the fix is in `main` as well.
