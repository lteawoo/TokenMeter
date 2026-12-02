#!/bin/sh
# Verify the application users actually receive, after DMG packaging.
set -eu
dmg=${1:?usage: verify-dmg.sh path/to/TokenMeter.dmg}
mountpoint=$(mktemp -d)
trap 'rmdir "$mountpoint"' EXIT
hdiutil attach -readonly -nobrowse -mountpoint "$mountpoint" "$dmg" >/dev/null
trap 'hdiutil detach "$mountpoint" >/dev/null && rmdir "$mountpoint"' EXIT
app="$mountpoint/TokenMeter.app"
codesign --verify --deep --strict --verbose=2 -R '=identifier "com.lteawoo.tokenmeter"' "$app"
