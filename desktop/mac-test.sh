#!/bin/bash
# Installs Soffan on this Mac from its disk image, and tries it.  bash mac-test.sh dist/Soffan-…-Mac.dmg
set -euo pipefail
disk="$(mktemp -d)"
app=/Applications/Soffan.app

hdiutil attach -quiet -nobrowse -readonly -mountpoint "$disk" "$1"
rm -rf "$app"
cp -R "$disk/Soffan.app" /Applications/
hdiutil detach -quiet "$disk"

codesign --verify --deep --strict "$app"
codesign --display --verbose=2 --entitlements - "$app" 2>&1 | grep -E 'flags|Signature|TeamIdentifier|cs\.'
echo "made for: $(lipo -archs "$app/Contents/MacOS/Soffan"), this is $(uname -m) with macOS $(sw_vers -productVersion)"

node test.js "$app/Contents/MacOS/Soffan"

if security find-generic-password -s 'Soffan Safe Storage' > /dev/null 2>&1; then
  echo 'It has put a key in the keychain, and the user would be asked for a password after an update.'
  exit 1
fi