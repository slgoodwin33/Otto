#!/bin/sh
# Test dependencies for tests/harness.mjs (repo-relative). Playwright + Chromium are preinstalled in the cloud container.
set -e
cd "$(dirname "$0")" && mkdir -p .cache && cd .cache
[ -f leaflet-1.9.4/package/dist/leaflet.js ] || (npm pack leaflet@1.9.4 >/dev/null 2>&1 && mkdir -p leaflet-1.9.4 && tar xzf leaflet-1.9.4.tgz -C leaflet-1.9.4)
[ -f axe-core-4.10.2/package/axe.min.js ] || (npm pack axe-core@4.10.2 >/dev/null 2>&1 && mkdir -p axe-core-4.10.2 && tar xzf axe-core-4.10.2.tgz -C axe-core-4.10.2)
[ -f maplibre-gl-5.24.0/package/dist/maplibre-gl.js ] || (npm pack maplibre-gl@5.24.0 >/dev/null 2>&1 && mkdir -p maplibre-gl-5.24.0 && tar xzf maplibre-gl-5.24.0.tgz -C maplibre-gl-5.24.0)
[ -f model-viewer-4.4.0/package/dist/model-viewer.min.js ] || (npm pack @google/model-viewer@4.4.0 >/dev/null 2>&1 && mkdir -p model-viewer-4.4.0 && tar xzf google-model-viewer-4.4.0.tgz -C model-viewer-4.4.0)
cd .. && python3 fixtures_gen.py
echo "testkit ready"
