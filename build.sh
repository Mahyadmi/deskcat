#!/bin/bash
# Builds DeskCat.app (universal: Apple Silicon + Intel). Needs Xcode or the Command Line Tools
# (xcode-select --install) on macOS 13 or later.
#   ./build.sh            build and open it
#   ./build.sh --install  build, copy to /Applications and open it
#   ./build.sh --dmg      build and make build/DeskCat-mac.dmg (drag-to-install disk image)
set -euo pipefail
cd "$(dirname "$0")"

MODE="${1:-}"
APP="build/DeskCat.app"

echo "🐱 Building DeskCat (Apple Silicon + Intel)…"
rm -rf build
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/web" build/obj

for ARCH in arm64 x86_64; do
  swiftc -O -parse-as-library -swift-version 5 \
    -target "${ARCH}-apple-macos13.0" \
    Sources/*.swift \
    -o "build/obj/DeskCat-${ARCH}"
done
lipo -create build/obj/DeskCat-arm64 build/obj/DeskCat-x86_64 -output "$APP/Contents/MacOS/DeskCat"

cp Info.plist "$APP/Contents/Info.plist"
cp Resources/web/index.html "$APP/Contents/Resources/web/index.html"
cp Resources/fish.png "$APP/Contents/Resources/fish.png"

# App icon
ICONSET="build/AppIcon.iconset"
mkdir -p "$ICONSET"
for s in 16 32 128 256 512; do
  sips -z $s $s Resources/AppIcon.png --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  sips -z $((s*2)) $((s*2)) Resources/AppIcon.png --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns"

codesign --force --deep --sign - "$APP" >/dev/null 2>&1 || true
echo "✅ Built ${APP}"

if [ "$MODE" == "--dmg" ]; then
  STAGE="build/dmg"
  rm -rf "$STAGE"; mkdir -p "$STAGE"
  cp -R "$APP" "$STAGE/"
  ln -s /Applications "$STAGE/Applications"
  hdiutil create -volname "DeskCat" -srcfolder "$STAGE" -ov -format UDZO "build/DeskCat-mac.dmg" >/dev/null
  echo "💿 Made build/DeskCat-mac.dmg"
  exit 0
fi

pkill -x DeskCat 2>/dev/null || true
sleep 0.3
if [ "$MODE" == "--install" ]; then
  rm -rf /Applications/DeskCat.app
  cp -R "$APP" /Applications/
  open /Applications/DeskCat.app
  echo "📦 Installed to /Applications/DeskCat.app"
else
  open "$APP"
fi
