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
./build.sh stable      # suggests the version the betas led to: 0.39.0
./build.sh             # asks which
```

Both build the AppImage and the APK, push the commit and its tag, and create the GitHub release with the two files. A stable release first checks that the website builds, and publishes it at the end. The script needs `gh` signed in, and everything committed.

## From testing to stable

1. Work on `main`, and make testing releases from it as often as you like.
2. When a testing release has been in use for a while without trouble, stop adding features and run `./build.sh stable`. It says how many commits were made since the last testing release: those have not been tried by anyone, so best is none.

## Fixing a stable release while `main` has moved on

Make the fix on a branch that starts at the stable release, so that nothing unfinished comes along:

```sh
git switch -c fix-0.39 v0.39.0
git cherry-pick <the commit with the fix>     # or make the fix here
./build.sh stable                             # 0.39.1
git switch main
```

If `main` is already at `0.40.0-beta.1`, people on the Testing channel stay there: it is the later version. Make sure the fix is in `main` as well.
