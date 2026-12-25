#!/bin/bash
# Builds, notarizes and staples Dig Site, then zips it for a GitHub release.
# Needs a Developer ID Application certificate and a saved notary login:
#   xcrun notarytool store-credentials PROFILE --apple-id ... --team-id ...
# Set NOTARY_PROFILE if yours is not called twinkle-notary.
set -euo pipefail
cd "$(dirname "$0")/.."
PROFILE="${NOTARY_PROFILE:-twinkle-notary}"
./mac/build.sh
APP="build/Dig Site.app"
VERSION="$(plutil -extract CFBundleShortVersionString raw "$APP/Contents/Info.plist")"
ZIP="build/Dig-Site-$VERSION.zip"
codesign --verify --strict "$APP"
SIGNATURE="$(codesign -dvv "$APP" 2>&1)"
grep -q 'Authority=Developer ID Application' <<<"$SIGNATURE" || { echo "Not signed with a Developer ID certificate"; exit 1; }
ditto -c -k --keepParent "$APP" build/notarize.zip
RESULT="$(xcrun notarytool submit build/notarize.zip --keychain-profile "$PROFILE" --wait --timeout 30m 2>&1)" || true
echo "$RESULT"
grep -q 'status: Accepted' <<<"$RESULT" || { echo "Not accepted. For details: xcrun notarytool log ID --keychain-profile $PROFILE"; exit 1; }
rm build/notarize.zip
xcrun stapler staple "$APP"
spctl --assess --type execute -vv "$APP"
# Zipped after stapling, so the download opens even without a connection.
rm -f "$ZIP"; ditto -c -k --keepParent "$APP" "$ZIP"
echo "Ready: $ZIP"
