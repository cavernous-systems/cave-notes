#!/usr/bin/env bash
# Makes a release: builds the AppImage and the APK, pushes the commit and its tag, and creates the GitHub release.
#
#   ./build.sh testing     a testing release (0.39.0-beta.1): a pre-release on GitHub, offered on the Testing channel only
#   ./build.sh stable      a stable release (0.39.0): offered to everyone, and the website is published again.
#                          Asks which testing release it is made from, so it need not be the newest one
#   ./build.sh             asks which
#
# See docs/developers/releasing.md.
set -euo pipefail

# All of it is one function, so that bash has read the whole file before anything runs: making a stable release from an earlier
# testing release puts that release's files in place for a while, this one included.
main() {

# Always work from the repo root, wherever the script is started from
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

die() { echo "Error: $*" >&2; exit 1; }

# After a stable release made from an earlier testing release: back to the branch, and no trace of one that was not finished
go_back() {
  trap - EXIT
  rm -rf "$SIGNING"
  git switch -q -f "$BRANCH" || echo "Could not go back to $BRANCH. Run: git switch -f $BRANCH" >&2
  if [ -z "${PUSHED:-}" ] && [ -n "${NEW_VERSION:-}" ] && git rev-parse -q --verify "refs/tags/v$NEW_VERSION" >/dev/null; then
    git tag -d "v$NEW_VERSION" >/dev/null
    echo "The release was not finished. Nothing of it was published, and you are back on $BRANCH." >&2
  fi
}

# 1. Which kind of release
CHANNEL="${1:-}"
if [ -z "$CHANNEL" ]; then
  read -rp "Testing or stable release? [t/s]: " CHANNEL
fi
case "$CHANNEL" in
  t|testing) CHANNEL=testing ;;
  s|stable)  CHANNEL=stable ;;
  *) die "say 'testing' or 'stable'." ;;
esac

# 2. Things that would otherwise fail halfway
[ -z "$(git status --porcelain)" ] || die "there are uncommitted changes. Commit or stash them first."
git symbolic-ref -q HEAD >/dev/null || die "not on a branch. Make one first: git switch -c fix-0.39"
command -v gh >/dev/null || die "the GitHub CLI (gh) is not installed."
gh auth status >/dev/null 2>&1 || die "gh is not signed in. Run: gh auth login"

if [ -z "${CAVE_KEYSTORE_B64:-}${CAVE_KEYSTORE_FILE:-}" ] && [ ! -s apps/mobile/android/keystore.properties ]; then
  die "the Android signing key is not on this computer, so the APK could not update the app on anyone's phone. See docs/developers/android-build.md."
fi

# The same key signs the release itself, or the app would not install it. A copy of what signs it is used, because a stable release
# can be made from an earlier version that did not have it yet.
SIGNING="$(mktemp -d)"
trap 'rm -rf "$SIGNING"' EXIT
cp -r scripts/signing/. "$SIGNING"
node "$SIGNING/sign-release.mjs" check "$ROOT" || die "the release could not be signed. Nothing was changed."

# 3. What it is made from, and the version: suggest the next one of this kind
echo "Getting the list of releases from GitHub..."
git fetch -q --tags origin || die "could not reach GitHub."
BRANCH="$(git symbolic-ref --short HEAD)"
START="$(git rev-parse HEAD)"
FROM=""  # the testing release a stable one is made from; empty: the files as they are now
LATEST_STABLE="$(git tag --list 'v*' | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | sort -V | tail -1 || true)"
LATEST_STABLE="${LATEST_STABLE#v}"

if [ "$CHANNEL" = stable ] && [[ "$BRANCH" != fix* ]]; then
  # the testing releases that are newer than the latest stable release, newest first
  TESTED=()
  while read -r t; do
    base="${t#v}"; base="${base%%-*}"
    if [ "$base" != "$LATEST_STABLE" ] && [ "$(printf '%s\n%s\n' "$base" "${LATEST_STABLE:-0.0.0}" | sort -V | tail -1)" = "$base" ]; then TESTED+=("$t"); fi
  done < <(git tag --list 'v*' | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+-(alpha|beta|rc)\.[0-9]+$' | sort -rV)
  if [ "${#TESTED[@]}" -gt 0 ]; then
    echo ""
    echo "Which version should become the stable release?"
    for n in "${!TESTED[@]}"; do
      t="${TESTED[$n]}"
      printf '  %2d) %-16s %s%s\n' "$((n + 1))" "${t#v}" "$(git log -1 --format=%cd --date=format:'%a %d %b, %H:%M' "$t")" "$([ "$n" = 0 ] && echo '   (the newest)' || true)"
    done
    printf '  %2d) %s\n' 0 "the files as they are now ($(git rev-list --count "${TESTED[0]}..HEAD") commits after ${TESTED[0]#v})"
    read -rp "Number: " PICK
    [[ "$PICK" =~ ^[0-9]+$ ]] && [ "$((10#$PICK))" -le "${#TESTED[@]}" ] || die "that is not one of the numbers. Nothing was changed."
    PICK="$((10#$PICK))"
    if [ "$PICK" -gt 0 ]; then FROM="${TESTED[$((PICK - 1))]}"; fi
  fi
fi

if [ -n "$FROM" ]; then CURRENT_VERSION="${FROM#v}"; else CURRENT_VERSION=$(node -p "require('./package.json').version"); fi
SUGGESTED=$(node -e '
  let [, current, channel, branch, stable] = process.argv;
  const base = (v) => v.split("-")[0].split(".").map(Number);
  const newer = (x, y) => (x[0] - y[0] || x[1] - y[1] || x[2] - y[2]) > 0;
  // a stable release made from an earlier testing release leaves the version here behind it: go on from the stable one
  if (stable && !branch.startsWith("fix") && !newer(base(current), base(stable))) current = stable;
  const [a, b, c] = base(current);
  const pre = current.includes("-");
  if (channel === "testing") console.log(pre ? current.replace(/\d+$/, (x) => Number(x) + 1) : `${a}.${b + 1}.0-beta.1`);
  else if (pre) console.log(`${a}.${b}.${c}`);
  else console.log(branch.startsWith("fix") ? `${a}.${b}.${c + 1}` : `${a}.${b + 1}.0`);
' "$CURRENT_VERSION" "$CHANNEL" "$BRANCH" "$LATEST_STABLE")
if [ -n "$FROM" ]; then echo "Making it from: $CURRENT_VERSION"; else echo "Current version is: $CURRENT_VERSION"; fi
read -rp "Version of the new $CHANNEL release [$SUGGESTED]: " NEW_VERSION
NEW_VERSION="${NEW_VERSION:-$SUGGESTED}"
NEW_VERSION="${NEW_VERSION#v}"

! git rev-parse -q --verify "refs/tags/v$NEW_VERSION" >/dev/null || die "there is a release $NEW_VERSION already."
if [ "$CHANNEL" = testing ]; then
  [[ "$NEW_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+-(alpha|beta|rc)\.[0-9]+$ ]] || die "a testing version looks like 0.39.0-beta.1"
else
  [[ "$NEW_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "a stable version looks like 0.39.0"
  # what nobody on the Testing channel has tried yet
  if [ -n "$FROM" ]; then
    echo "Leaves out $(git rev-list --count "$FROM..HEAD") later commits; they stay on $BRANCH for a next release."
  else
  LAST_TEST=$(git describe --tags --abbrev=0 --match "v${NEW_VERSION}-*" 2>/dev/null || true)
  if [ -n "$LAST_TEST" ]; then
    echo "Commits since the last testing release ($LAST_TEST): $(git rev-list --count "$LAST_TEST..HEAD")"
  else
    echo "Note: there was no testing release of $NEW_VERSION."
  fi
  fi
  read -rp "Release $NEW_VERSION to everyone? [y/N]: " SURE
  case "$SURE" in y|Y|yes) ;; *) echo "Nothing was changed."; exit 1 ;; esac
  if [ -n "$FROM" ]; then
    # the files of that testing release, without moving the branch. Whatever happens, end on the branch again.
    trap go_back EXIT
    git switch -q --detach "$FROM"
    # the website keeps its present look and home page; the documentation is that of the release
    git rm -rq --ignore-unmatch site && git checkout -q "$START" -- site
    git diff --cached --quiet || git commit -q -m "Website as on $BRANCH"
  fi
  echo "Checking that the website builds..."
  "$ROOT/site/publish.sh" --no-push
fi

echo ""
echo "=========================================="
echo " Preparing $CHANNEL release v${NEW_VERSION}"
echo "=========================================="
echo ""

# 4. Bump version in package.json & package-lock.json, create git commit + tag
npm version "$NEW_VERSION" -m "chore: release v%s"

# 5. Build
echo "Installing clean dependencies..."
npm ci

echo "Building AppImage package..."
(cd "$ROOT/apps/desktop" && npm run package:appimage:uruntime)

echo "Building the Android APK..."
(cd "$ROOT/apps/mobile/scripts" && bash ./build-apk.sh)

APK_BUILT="$ROOT/apps/mobile/dist/cave-notes-debug.apk"
[ -f "$APK_BUILT" ] || die "built APK not found at $APK_BUILT"
# the phone app looks for an .apk among the files of a release
APK_PATH="$ROOT/apps/mobile/dist/Cave_Notes-${NEW_VERSION}.apk"
cp "$APK_BUILT" "$APK_PATH"

ARTIFACT_PATH="$ROOT/apps/desktop/release/Cave_Notes-${NEW_VERSION}-x86_64-uruntime.AppImage"
[ -f "$ARTIFACT_PATH" ] || die "built AppImage not found at $ARTIFACT_PATH"

# What the files are, signed (see scripts/signing)
SIGNED_PATH="$ROOT/apps/desktop/release/Cave_Notes-${NEW_VERSION}.signed.json"
node "$SIGNING/sign-release.mjs" sign "$ROOT" "$NEW_VERSION" "$SIGNED_PATH" "$ARTIFACT_PATH" "$APK_PATH" || die "the release could not be signed. Nothing was published."

# 6. Push the branch and the tag to GitHub
echo "Pushing commits and tags to GitHub..."
if [ -n "$FROM" ]; then git push origin "refs/tags/v${NEW_VERSION}"; else git push --follow-tags -u origin HEAD; fi
PUSHED=1

# 7. Create the GitHub release with the AppImage, the APK and the signature
echo "Creating GitHub Release v${NEW_VERSION}..."
if [ "$CHANNEL" = testing ]; then KIND=(--prerelease --latest=false); else KIND=(--latest); fi
gh release create "v${NEW_VERSION}" "$ARTIFACT_PATH" "$APK_PATH" "$SIGNED_PATH" \
  --verify-tag "${KIND[@]}" \
  --title "${NEW_VERSION}" \
  --notes "Release v${NEW_VERSION}"

echo ""
echo "Successfully published v${NEW_VERSION} to GitHub Releases!"

# 8. The website describes the stable release. The release is out by now, so a failure here is only reported.
if [ "$CHANNEL" = stable ]; then
  echo "Publishing the website..."
  "$ROOT/site/publish.sh" || echo "The release is out, but the website was not published. Try again with: site/publish.sh" >&2
fi

if [ -n "$FROM" ] && [ "$(git rev-list --count "$FROM..$START")" -gt 0 ]; then
  echo ""
  echo "Next, run: ./build.sh testing"
  echo "$NEW_VERSION counts as newer than the later testing releases, so people on the Testing channel would go back to it"
  echo "until there is a testing release after it."
fi

}
main "$@"
exit
