#!/bin/bash
# Installs Daymark from the disk image as a user would, and tries it: tests/e2e/mac.sh <the .dmg> <outDir>
# It replaces /Applications/Daymark.app and switches on "Start with the computer".
set -euo pipefail
image=$(mktemp -d)
app=/Applications/Daymark.app
hdiutil attach "$1" -nobrowse -readonly -mountpoint "$image"
trap 'hdiutil detach "$image" -force >/dev/null 2>&1 || true' EXIT
test "$(readlink "$image/Applications")" = /Applications
rm -rf "$app"
ditto "$image/Daymark.app" "$app"
hdiutil detach "$image"
codesign --verify --deep --strict "$app"
lipo "$app/Contents/MacOS/Daymark" -verify_arch arm64 x86_64
test -f "$app/Contents/Resources/LICENSES.chromium.html"
node tests/e2e/app.mjs "$2" "$app/Contents/MacOS/Daymark"
