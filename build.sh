#!/bin/bash
# Builds DeskCat.app. Needs Xcode or the Command Line Tools (xcode-select --install). macOS 13 or later.
#   ./build.sh            build and open it
#   ./build.sh --install  build, copy to /Applications and open it
set -euo pipefail
cd "$(dirname "$0")"

APP="build/DeskCat.app"
ARCH="$(uname -m)"

echo "🐱 Building DeskCat for ${ARCH}…"
rm -rf build
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/web"

swiftc -O -parse-as-library -swift-version 5 \
  -target "$ARCH-apple-macos13.0" \
  Sources/*.swift \
  -o "$APP/Contents/MacOS/DeskCat"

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

codesign --force --sign - "$APP" >/dev/null 2>&1 || true
echo "✅ Built $APP"

pkill -x DeskCat 2>/dev/null || true
sleep 0.3
if [ "${1:-}" == "--install" ]; then
  rm -rf /Applications/DeskCat.app
  cp -R "$APP" /Applications/
  open /Applications/DeskCat.app
  echo "📦 Installed to /Applications/DeskCat.app"
else
  open "$APP"
fi
