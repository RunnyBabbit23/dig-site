#!/bin/bash
# Builds build/Dig Site.app: bundles the game, compiles the window, adds the icon and signs it
# (with a Developer ID certificate if this Mac has one, otherwise for this Mac only).
set -euo pipefail
cd "$(dirname "$0")/.."
APP="build/Dig Site.app"; SET=build/AppIcon.iconset
npm run --silent build
rm -rf "$APP" "$SET"; mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources" "$SET"
cp dist/index.html "$APP/Contents/Resources/"; cp mac/Info.plist "$APP/Contents/"; cp node_modules/three/LICENSE "$APP/Contents/Resources/three-LICENSE.txt"
swiftc -O -target arm64-apple-macosx13.0 mac/main.swift -o "$APP/Contents/MacOS/DigSite"
for s in 16 32 128 256 512; do
  sips -z $s $s mac/icon.png --out "$SET/icon_${s}x${s}.png" >/dev/null
  sips -z $((s*2)) $((s*2)) mac/icon.png --out "$SET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$SET" -o "$APP/Contents/Resources/AppIcon.icns"
DEVID="$(security find-identity -v -p codesigning | awk '/Developer ID Application/ && !n++ {print $2}')"
if [[ -n "$DEVID" ]]; then
  codesign --force --options runtime --timestamp --sign "$DEVID" "$APP"
else
  codesign --force --sign - "$APP"
fi
echo "Built $APP"
