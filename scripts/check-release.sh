#!/usr/bin/env bash
set -euo pipefail
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
"$repo/scripts/materialize-source.sh" "$tmp/source"
release="$(sed -nE 's#.*src="\./releases/([0-9a-f]{24})/app\.js".*#\1#p' "$repo/public/index.html")"
[[ "$release" =~ ^[0-9a-f]{24}$ ]] && test -d "$repo/public/releases/$release"
for dir in pkg render-pkg render-gl-pkg; do
  cp -R "$repo/public/releases/$release/$dir" "$tmp/source/web/"
done
node "$tmp/source/web/package-release.mjs" "$tmp/deployment"
cmp "$repo/public/index.html" "$tmp/deployment/index.html"
diff -qr "$repo/public/releases/$release" "$tmp/deployment/releases/$release"
node --test "$tmp/source/web/test-asset-resolver.mjs" "$tmp/source/web/test-photo-keyframes.mjs" "$tmp/source/web/test-photo-gif.mjs" "$tmp/source/web/test-photo-optics.mjs" "$tmp/source/web/test-free-camera.mjs" "$tmp/source/web/test-camera-path-guide.mjs" "$tmp/source/web/test-compact-header.mjs" "$tmp/source/web/test-kill-modifiers.mjs" "$tmp/source/web/test-sound-esp.mjs" "$tmp/source/web/test-player-actions.mjs" "$tmp/source/web/test-aim-history.mjs" "$tmp/source/web/test-aim-telemetry.mjs"
# Direct canonical module imports must also work, independently of staging.
node --test "$repo/tests/unit/test-asset-resolver.mjs" "$repo/tests/unit/test-photo-keyframes.mjs" "$repo/tests/unit/test-photo-gif.mjs" "$repo/tests/unit/test-photo-optics.mjs" "$repo/tests/unit/test-aim-history.mjs" "$repo/tests/unit/test-aim-telemetry.mjs" "$repo/tests/unit/test-player-actions.mjs" "$repo/tests/unit/test-kill-modifiers.mjs" "$repo/tests/unit/test-sound-esp.mjs"
printf 'Verified release %s and reconstructible source.\n' "$release"
