#!/bin/bash
# Build the native Billerbook app for macOS (arm64 and x64): signed, notarized, DMG + ZIP.
#
#   Billerbook.app/Contents/MacOS/Billerbook          Swift/AppKit app (macos/)
#   Billerbook.app/Contents/MacOS/billerbook-node     Node runtime for the engine and the MCP server
#   Billerbook.app/Contents/Resources/app/            server.mjs, mcp.mjs, lib, public, lightroom, node_modules
#
# Signing: "Developer ID Application" certificate in the login keychain.
# Notarization: notarytool keychain profile in APPLE_KEYCHAIN_PROFILE (default: billerbook).
#   xcrun notarytool store-credentials billerbook --apple-id <id> --team-id <team> --password <app-specific-password>
# Without notarization: NOTARIZE=0 scripts/build-mac.sh   ·   One architecture only: ARCHS=arm64 scripts/build-mac.sh
# Publish to GitHub Releases: scripts/build-mac.sh --publish  (uses gh, notes from CHANGELOG.md)
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)
VERSION=$(node -p 'require("./package.json").version')
NODE_VERSION=${NODE_VERSION:-24.15.0}
IDENTITY=${CODESIGN_IDENTITY:-"Developer ID Application"}
PROFILE=${APPLE_KEYCHAIN_PROFILE:-billerbook}
ARCHS=${ARCHS:-"arm64 x64"}
CACHE="$ROOT/.cache/macbuild"
OUT="$ROOT/dist"
ENT="$ROOT/build/node.entitlements.plist"
unset NODE_ENV
mkdir -p "$CACHE" "$OUT"
rm -f "$OUT"/Billerbook-"$VERSION"-* "$OUT/latest-mac.yml"

# ---------- icon ----------
ICNS="$CACHE/Billerbook.icns"
if [[ ! -f "$ICNS" || build/icon.png -nt "$ICNS" ]]; then
  SET="$CACHE/Billerbook.iconset"; rm -rf "$SET"; mkdir -p "$SET"
  for s in 16 32 128 256 512; do
    sips -z $s $s build/icon.png --out "$SET/icon_${s}x${s}.png" >/dev/null
    sips -z $((s*2)) $((s*2)) build/icon.png --out "$SET/icon_${s}x${s}@2x.png" >/dev/null
  done
  iconutil -c icns "$SET" -o "$ICNS"
fi

notarize() { # file
  [[ "${NOTARIZE:-1}" == "0" ]] && return 0
  xcrun notarytool submit "$1" --keychain-profile "$PROFILE" --wait --timeout 60m | tee "$CACHE/notary.log"
  grep -q "status: Accepted" "$CACHE/notary.log" || { echo "notarization failed for $1"; exit 1; }
}

sign() { # file [entitlements]
  if [[ -n "${2:-}" ]]; then
    codesign --force --timestamp --options runtime --entitlements "$2" --sign "$IDENTITY" "$1"
  else
    codesign --force --timestamp --options runtime --sign "$IDENTITY" "$1"
  fi
}

for ARCH in $ARCHS; do
  SWARCH=$([[ $ARCH == arm64 ]] && echo arm64 || echo x86_64)
  echo "=== $ARCH ==="

  # ---------- Swift app ----------
  (cd macos && swift build -c release --arch "$SWARCH")
  BIN="$(cd macos && swift build -c release --arch "$SWARCH" --show-bin-path)/Billerbook"
  lipo -archs "$BIN" | grep -qw "$SWARCH" || { echo "$BIN is not $SWARCH"; exit 1; }

  # ---------- Node runtime (official build, checksum verified) ----------
  TGZ="node-v$NODE_VERSION-darwin-$ARCH.tar.gz"
  if [[ ! -f "$CACHE/$TGZ" ]]; then
    curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/SHASUMS256.txt" -o "$CACHE/SHASUMS256-$NODE_VERSION.txt"
    curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/$TGZ" -o "$CACHE/$TGZ.part"
    WANT=$(grep " $TGZ\$" "$CACHE/SHASUMS256-$NODE_VERSION.txt" | cut -d' ' -f1)
    HAVE=$(shasum -a 256 "$CACHE/$TGZ.part" | cut -d' ' -f1)
    [[ -n "$WANT" && "$WANT" == "$HAVE" ]] || { echo "checksum mismatch for $TGZ"; exit 1; }
    mv "$CACHE/$TGZ.part" "$CACHE/$TGZ"
  fi

  # ---------- bundle ----------
  STAGE="$CACHE/stage-$ARCH"; APP="$STAGE/Billerbook.app"
  rm -rf "$STAGE"; mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/app"
  cp "$BIN" "$APP/Contents/MacOS/Billerbook"
  tar -xzf "$CACHE/$TGZ" -C "$STAGE" "node-v$NODE_VERSION-darwin-$ARCH/bin/node"
  mv "$STAGE/node-v$NODE_VERSION-darwin-$ARCH/bin/node" "$APP/Contents/MacOS/billerbook-node"
  rm -rf "$STAGE/node-v$NODE_VERSION-darwin-$ARCH"
  cp "$ICNS" "$APP/Contents/Resources/Billerbook.icns"
  RES="$APP/Contents/Resources/app"
  cp -R server.mjs mcp.mjs package.json package-lock.json LICENSE lib public lightroom fonts "$RES/"
  (cd "$RES" && npm ci --omit=dev --no-audit --no-fund --cpu="$ARCH" --os=darwin)
  # Keep only this architecture's native sharp build.
  for d in "$RES"/node_modules/@img/*; do
    case "$(basename "$d")" in *darwin-"$ARCH") ;; *darwin*|*wasm*|*linux*|*win32*) rm -rf "$d" ;; esac
  done
  rm -f "$RES/package-lock.json"
  cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Billerbook</string>
  <key>CFBundleDisplayName</key><string>Billerbook</string>
  <key>CFBundleIdentifier</key><string>de.heidrich-digital.billerbook</string>
  <key>CFBundleExecutable</key><string>Billerbook</string>
  <key>CFBundleIconFile</key><string>Billerbook</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.photography</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSHumanReadableCopyright</key><string>© 2026 Till Heidrich · AGPL-3.0</string>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>NSDesktopFolderUsageDescription</key><string>Billerbook saves exported PDFs to your Desktop.</string>
  <key>NSDocumentsFolderUsageDescription</key><string>Billerbook reads photos and Lightroom catalogs you choose.</string>
  <key>NSDownloadsFolderUsageDescription</key><string>Billerbook saves downloaded packages to your Downloads folder.</string>
  <key>NSRemovableVolumesUsageDescription</key><string>Billerbook reads photos and Lightroom catalogs on external drives.</string>
  <key>NSAppleEventsUsageDescription</key><string>Billerbook asks Lightroom Classic and Capture One for your collections.</string>
</dict></plist>
PLIST

  # ---------- sign: inside out ----------
  while IFS= read -r f; do
    if file -b "$f" | grep -q "Mach-O"; then sign "$f"; fi
  done < <(find "$RES" -type f \( -name "*.node" -o -name "*.dylib" -o -name "*.so" -o -perm -u+x \))
  sign "$APP/Contents/MacOS/billerbook-node" "$ENT"
  sign "$APP"
  codesign --verify --deep --strict "$APP"

  # ---------- notarize, staple, package ----------
  ZIP="$OUT/Billerbook-$VERSION-$ARCH.zip"
  ditto -c -k --sequesterRsrc --keepParent "$APP" "$ZIP"
  notarize "$ZIP"
  [[ "${NOTARIZE:-1}" == "0" ]] || xcrun stapler staple "$APP"
  rm -f "$ZIP"; ditto -c -k --sequesterRsrc --keepParent "$APP" "$ZIP"

  DMG="$OUT/Billerbook-$VERSION-$ARCH.dmg"
  DMGSRC="$STAGE/dmg"; mkdir -p "$DMGSRC"; cp -R "$APP" "$DMGSRC/"; ln -s /Applications "$DMGSRC/Applications"
  hdiutil create -volname "Billerbook $VERSION" -srcfolder "$DMGSRC" -fs HFS+ -format UDZO -ov "$DMG" >/dev/null
  codesign --force --timestamp --sign "$IDENTITY" "$DMG"
  notarize "$DMG"
  [[ "${NOTARIZE:-1}" == "0" ]] || xcrun stapler staple "$DMG"
done

# ---------- latest-mac.yml: lets Billerbook 1.0 (Electron) update itself to this version ----------
node scripts/latest-mac.mjs "$VERSION" "$OUT"
ls -lh "$OUT"/Billerbook-"$VERSION"-* "$OUT/latest-mac.yml"

if [[ "${1:-}" == "--publish" ]]; then
  NOTES=$(awk -v v="## $VERSION" 'index($0,v)==1{f=1;next} /^## /{if(f)exit} f' CHANGELOG.md)
  gh release create "v$VERSION" --title "Billerbook $VERSION" --notes "$NOTES" \
    "$OUT"/Billerbook-"$VERSION"-*.zip "$OUT"/Billerbook-"$VERSION"-*.dmg "$OUT/latest-mac.yml"
fi
