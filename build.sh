#!/usr/bin/env bash
# Makes a release: builds the AppImage and the APK, pushes the commit and its tag, and creates the GitHub release.
#
#   ./build.sh testing     a testing release (0.39.0-beta.1): a pre-release on GitHub, offered on the Testing channel only
#   ./build.sh stable      a stable release (0.39.0): offered to everyone, and the website is published again
#   ./build.sh             asks which
#
# See docs/developers/releasing.md.
set -euo pipefail

# Always work from the repo root, wherever the script is started from
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

die() { echo "Error: $*" >&2; exit 1; }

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

# 3. The version: suggest the next one of this kind
CURRENT_VERSION=$(node -p "require('./package.json').version")
SUGGESTED=$(node -e '
  const [, a, b, c, n] = /^(\d+)\.(\d+)\.(\d+)(?:-[a-z]+\.?(\d+))?/.exec(process.argv[1]);
  const pre = process.argv[1].includes("-");
  if (process.argv[2] === "testing") console.log(pre ? process.argv[1].replace(/\d+$/, (x) => Number(x) + 1) : `${a}.${Number(b) + 1}.0-beta.1`);
  else if (pre) console.log(`${a}.${b}.${c}`);
  else console.log(process.argv[3].startsWith("fix") ? `${a}.${b}.${Number(c) + 1}` : `${a}.${Number(b) + 1}.0`);
' "$CURRENT_VERSION" "$CHANNEL" "$(git symbolic-ref --short HEAD)")
echo "Current version is: $CURRENT_VERSION"
read -rp "Version of the new $CHANNEL release [$SUGGESTED]: " NEW_VERSION
NEW_VERSION="${NEW_VERSION:-$SUGGESTED}"
NEW_VERSION="${NEW_VERSION#v}"

if [ "$CHANNEL" = testing ]; then
  [[ "$NEW_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+-(alpha|beta|rc)\.[0-9]+$ ]] || die "a testing version looks like 0.39.0-beta.1"
else
  [[ "$NEW_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "a stable version looks like 0.39.0"
  # what nobody on the Testing channel has tried yet
  LAST_TEST=$(git describe --tags --abbrev=0 --match "v${NEW_VERSION}-*" 2>/dev/null || true)
  if [ -n "$LAST_TEST" ]; then
    echo "Commits since the last testing release ($LAST_TEST): $(git rev-list --count "$LAST_TEST..HEAD")"
  else
    echo "Note: there was no testing release of $NEW_VERSION."
  fi
  read -rp "Release $NEW_VERSION to everyone? [y/N]: " SURE
  case "$SURE" in y|Y|yes) ;; *) echo "Nothing was changed."; exit 1 ;; esac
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

# 6. Push the branch and the tag to GitHub
echo "Pushing commits and tags to GitHub..."
git push --follow-tags -u origin HEAD

# 7. Create the GitHub release with the AppImage and the APK
echo "Creating GitHub Release v${NEW_VERSION}..."
if [ "$CHANNEL" = testing ]; then KIND=(--prerelease --latest=false); else KIND=(--latest); fi
gh release create "v${NEW_VERSION}" "$ARTIFACT_PATH" "$APK_PATH" \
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
