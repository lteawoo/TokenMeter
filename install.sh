#!/bin/sh
# Install TokenMeter on Apple Silicon macOS from GitHub Releases.
# Environment variables:
#   TOKENMETER_VERSION      Release tag or version to install (default: latest)
#   TOKENMETER_INSTALL_DIR  Destination directory (default: /Applications)
set -eu

REPO="lteawoo/TokenMeter"
APP_NAME="TokenMeter.app"
BUNDLE_ID="com.lteawoo.tokenmeter"
INSTALL_DIR="${TOKENMETER_INSTALL_DIR:-/Applications}"
REQUESTED_VERSION="${TOKENMETER_VERSION:-latest}"

fail() {
  printf 'Error: %s\n' "$1" >&2
  exit 1
}

if [ "$(uname -s)" != "Darwin" ]; then
  fail "TokenMeter is only supported on macOS."
fi

if [ "$(uname -m)" != "arm64" ]; then
  fail "TokenMeter releases currently support Apple Silicon (arm64) Macs only."
fi

if [ ! -d "$INSTALL_DIR" ]; then
  mkdir -p "$INSTALL_DIR" 2>/dev/null || fail "Cannot create install directory: $INSTALL_DIR"
fi

if [ ! -w "$INSTALL_DIR" ]; then
  fail "Install directory is not writable: $INSTALL_DIR (try TOKENMETER_INSTALL_DIR=\"\$HOME/Applications\")"
fi

case "$REQUESTED_VERSION" in
  latest)
    API_URL="https://api.github.com/repos/$REPO/releases/latest"
    ;;
  *[!0-9A-Za-z._-]*)
    fail "Invalid TOKENMETER_VERSION: $REQUESTED_VERSION"
    ;;
  v*)
    API_URL="https://api.github.com/repos/$REPO/releases/tags/$REQUESTED_VERSION"
    ;;
  *)
    API_URL="https://api.github.com/repos/$REPO/releases/tags/v$REQUESTED_VERSION"
    ;;
esac

TMP_DIR=$(mktemp -d "${TMPDIR:-/tmp}/tokenmeter-install.XXXXXX")
MOUNTPOINT="$TMP_DIR/mnt"
STAGED_APP=""
BACKUP_APP=""
TARGET_APP="$INSTALL_DIR/$APP_NAME"
MOUNTED=0

cleanup() {
  if [ "$MOUNTED" -eq 1 ]; then
    hdiutil detach "$MOUNTPOINT" >/dev/null 2>&1 || true
  fi
  if [ -n "$STAGED_APP" ] && [ -e "$STAGED_APP" ]; then
    rm -rf "$STAGED_APP"
  fi
  if [ -n "$BACKUP_APP" ] && [ -e "$BACKUP_APP" ] && [ ! -e "$TARGET_APP" ]; then
    mv "$BACKUP_APP" "$TARGET_APP" 2>/dev/null || true
  fi
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT INT TERM

printf 'Fetching release metadata (%s)...\n' "$REQUESTED_VERSION"
RELEASE_JSON=$(curl -fsSL -H "Accept: application/vnd.github+json" "$API_URL") \
  || fail "Failed to fetch release metadata from $API_URL"

# Use built-in JXA instead of python3 so systems without Xcode CLT do not trigger an install prompt.
ASSET_INFO=$(printf '%s' "$RELEASE_JSON" | /usr/bin/osascript -l JavaScript -e '
ObjC.import("Foundation");
function run() {
  var nsData = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
  var text = $.NSString.alloc.initWithDataEncoding(nsData, $.NSUTF8StringEncoding).js;
  var release = JSON.parse(text);
  var assets = release.assets || [];
  for (var i = 0; i < assets.length; i++) {
    var asset = assets[i];
    if (asset.name && /_aarch64\.dmg$/.test(asset.name)) {
      return [
        release.tag_name || "",
        asset.name,
        asset.browser_download_url || "",
        asset.digest || ""
      ].join("|");
    }
  }
  return "";
}
')

if [ -z "$ASSET_INFO" ]; then
  fail "No Apple Silicon DMG asset found for release $REQUESTED_VERSION."
fi

IFS='|' read -r TAG_NAME ASSET_NAME DOWNLOAD_URL EXPECTED_DIGEST <<EOF
$ASSET_INFO
EOF

if [ -z "$DOWNLOAD_URL" ]; then
  fail "Release metadata did not include a download URL for $ASSET_NAME."
fi

case "$EXPECTED_DIGEST" in
  sha256:*)
    EXPECTED_SHA="${EXPECTED_DIGEST#sha256:}"
    ;;
  *)
    fail "Release metadata did not include a sha256 digest for $ASSET_NAME."
    ;;
esac

DMG_PATH="$TMP_DIR/$ASSET_NAME"
printf 'Downloading %s (%s)...\n' "$ASSET_NAME" "$TAG_NAME"
curl -fsSL -o "$DMG_PATH" "$DOWNLOAD_URL" || fail "Failed to download $DOWNLOAD_URL"

ACTUAL_SHA=$(shasum -a 256 "$DMG_PATH" | awk '{print $1}')
if [ "$ACTUAL_SHA" != "$EXPECTED_SHA" ]; then
  fail "SHA-256 mismatch for $ASSET_NAME (expected $EXPECTED_SHA, got $ACTUAL_SHA)."
fi

mkdir -p "$MOUNTPOINT"
if ! ATTACH_ERR=$(hdiutil attach -readonly -nobrowse -mountpoint "$MOUNTPOINT" "$DMG_PATH" 2>&1 >/dev/null); then
  fail "Failed to mount DMG: $ATTACH_ERR"
fi
MOUNTED=1

SOURCE_APP="$MOUNTPOINT/$APP_NAME"
if [ ! -d "$SOURCE_APP" ]; then
  fail "Expected $APP_NAME inside $ASSET_NAME."
fi

codesign --verify --deep --strict -R "=identifier \"$BUNDLE_ID\"" "$SOURCE_APP" >/dev/null 2>&1 \
  || fail "Code signature verification failed for $APP_NAME."

STAGED_APP="$INSTALL_DIR/.$APP_NAME.new.$$"
ditto "$SOURCE_APP" "$STAGED_APP"

hdiutil detach "$MOUNTPOINT" >/dev/null 2>&1 || true
MOUNTED=0

WAS_REPLACED=0
if [ -e "$TARGET_APP" ]; then
  WAS_REPLACED=1
  BACKUP_APP="$INSTALL_DIR/.$APP_NAME.prev.$$"
  mv "$TARGET_APP" "$BACKUP_APP"
fi

mv "$STAGED_APP" "$TARGET_APP"
STAGED_APP=""

if [ -n "$BACKUP_APP" ] && [ -e "$BACKUP_APP" ]; then
  rm -rf "$BACKUP_APP"
  BACKUP_APP=""
fi

touch "$TARGET_APP" 2>/dev/null || true
RESOLVED_INSTALL_DIR=$(CDPATH='' cd -- "$INSTALL_DIR" && pwd)
if [ "$RESOLVED_INSTALL_DIR" = "/Applications" ] || [ "$RESOLVED_INSTALL_DIR" = "$HOME/Applications" ]; then
  LSREGISTER="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
  if [ -x "$LSREGISTER" ]; then
    "$LSREGISTER" -f "$TARGET_APP" >/dev/null 2>&1 || true
  fi
  if command -v mdimport >/dev/null 2>&1; then
    mdimport "$TARGET_APP" >/dev/null 2>&1 || true
  fi
fi

printf 'Installed TokenMeter %s to %s\n' "$TAG_NAME" "$TARGET_APP"
if [ "$WAS_REPLACED" -eq 1 ] && pgrep -x tokenmeter >/dev/null 2>&1; then
  printf 'TokenMeter is currently running. Quit and reopen it to use %s.\n' "$TAG_NAME"
fi
printf 'Launch with: open "%s"\n' "$TARGET_APP"
