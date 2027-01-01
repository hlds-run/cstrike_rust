#!/usr/bin/env bash
# Verify source compilation on engine changes, independently of prebuilt WASM.
set -euo pipefail
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
toolchain="${REPLAY_RUST_TOOLCHAIN:-1.101.0}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
"$repo/scripts/materialize-source.sh" "$tmp/source"
cd "$tmp/source"
cargo "+$toolchain" test --locked --lib -p cstrike-web -p gs-formats -p gs-hltv -p gs-render
cargo "+$toolchain" check --locked --target wasm32-unknown-unknown -p cstrike-web -p cstrike-web-render
cargo "+$toolchain" check --locked --target wasm32-unknown-unknown -p cstrike-web-render --features webgl-fallback
