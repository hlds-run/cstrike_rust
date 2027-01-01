#!/usr/bin/env bash
set -euo pipefail
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
dest="${1:?Usage: scripts/materialize-source.sh <new-source-directory>}"
upstream="https://github.com/moondev10/cstrike_rust.git"
revision="1a5d346ad94e904e6411af10c9c466e40eaab69a"
if [[ -e "$dest" ]] && [[ -n "$(ls -A "$dest")" ]]; then
  echo "Refusing to overwrite a nonempty directory: $dest" >&2
  exit 1
fi
git init -q "$dest"
git -C "$dest" remote add origin "$upstream"
git -C "$dest" fetch --quiet --depth 1 origin "$revision"
git -C "$dest" checkout --quiet --detach FETCH_HEAD
test "$(git -C "$dest" rev-parse HEAD)" = "$revision"
git -C "$dest" apply --check --unidiff-zero "$repo/source.patch"
git -C "$dest" apply --unidiff-zero "$repo/source.patch"
