#!/usr/bin/env bash
set -euo pipefail
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
dest="${1:?Usage: scripts/materialize-source.sh <new-source-directory>}"
# The Git submodule link is the single source of truth for the engine revision.
revision="$(git -C "$repo" ls-files -s -- upstream | awk '$1 == "160000" {print $2}')"
[[ "$revision" =~ ^[0-9a-f]{40}$ ]] || { echo "Missing pinned upstream submodule revision." >&2; exit 1; }
mirror="$(git -C "$repo" config -f .gitmodules --get submodule.upstream.url)"
if [[ -e "$dest" ]] && [[ -n "$(ls -A "$dest")" ]]; then
  echo "Refusing to overwrite a nonempty directory: $dest" >&2
  exit 1
fi
git init -q "$dest"
git -C "$dest" remote add origin "$mirror"
if [[ -n "${REPLAY_UPSTREAM_BUNDLE:-}" ]]; then
  # The independent recovery archive contains full histories. Resolve the
  # advertised exact revision without contacting any network repository.
  bundle="$(realpath "$REPLAY_UPSTREAM_BUNDLE")"
  ref="$(git bundle list-heads "$bundle" | awk -v sha="$revision" '$1 == sha {print $2; exit}')"
  [[ -n "$ref" ]] || { echo "Recovery bundle does not advertise the pinned revision." >&2; exit 1; }
  git -C "$dest" fetch --quiet "$bundle" "$ref"
elif [[ -e "$repo/upstream/.git" ]] && git -C "$repo/upstream" cat-file -e "$revision^{commit}" 2>/dev/null; then
  # Read from the initialized local submodule without patching or changing it.
  git -C "$dest" fetch --quiet --depth 1 "$repo/upstream" "$revision"
else
  # A non-recursive clone still works using our independent mirror. Never
  # fetch the original author's mutable repository during a release build.
  git -C "$dest" fetch --quiet --depth 1 origin "$revision"
fi
git -C "$dest" checkout --quiet --detach FETCH_HEAD
test "$(git -C "$dest" rev-parse HEAD)" = "$revision"
git -C "$dest" apply --check --unidiff-zero "$repo/patches/engine.patch"
git -C "$dest" apply --unidiff-zero "$repo/patches/engine.patch"
# Copy our own engine adapter files separately; do not overwrite a file that
# upstream gained in a future version without explicit conflict resolution.
while IFS= read -r -d '' file; do
  relative="${file#"$repo/src/engine/"}"
  if [[ -e "$dest/$relative" ]]; then
    echo "Engine overlay collides with upstream file: $relative" >&2; exit 1
  fi
  mkdir -p "$(dirname "$dest/$relative")"
  cp -p "$file" "$dest/$relative"
done < <(find "$repo/src/engine" -type f -print0)

node "$repo/scripts/browser-layout.mjs" stage "$repo" "$dest"
