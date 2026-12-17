#!/usr/bin/env bash
# Downloads MapLibre and model-viewer (same versions as js/config.js) and axe-core into next/tests/.cache for the browser tests.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$here/.cache"
tmp="$(mktemp -d)"
(cd "$tmp" && npm pack maplibre-gl@5.24.0 @google/model-viewer@4.4.0 axe-core@4 --silent >/dev/null && for f in *.tgz; do mkdir -p "${f%.tgz}" && tar xzf "$f" -C "${f%.tgz}"; done)
cp "$tmp"/maplibre-gl-*/package/dist/maplibre-gl.js "$tmp"/maplibre-gl-*/package/dist/maplibre-gl.css "$here/.cache/"
cp "$tmp"/axe-core-*/package/axe.min.js "$here/.cache/"
cp "$tmp"/google-model-viewer-*/package/dist/model-viewer.min.js "$here/.cache/"
rm -rf "$tmp"
echo "ok: $(ls "$here/.cache")"
