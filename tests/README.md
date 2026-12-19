# OTTO browser tests (old app, `old/index.html`)

Playwright drives the real page in Chromium: it signs in, opens pages, presses buttons and checks what happens.
**Nothing touches real records.** The harness (`harness.mjs`) serves the app from `http://localhost:8765`, answers every
Supabase call from `fixtures.json` (made by `fixtures_gen.py`; writes are recorded, not sent), signs in with the fake
test account `zz-test@example.com` / `ZZ-test-password`, and blocks any other outside request.

One-time setup: `sh tests/setup.sh` (Leaflet, MapLibre, axe-core into `tests/.cache`; Playwright + Chromium are preinstalled
in the cloud container; elsewhere `npm i --no-save playwright && npx playwright install chromium`).

## Level 1: after each change (a few minutes)
    node tests/run.mjs quick                    # what changed = uncommitted changes, else the last commit
    node tests/run.mjs quick --since origin/main
    node tests/run.mjs quick --dry              # show what it would run
Runs `smoke_test.mjs` (sign in through the login form, wrong password refused; the map loads with its layers panel;
add a task on Plan › Today and check it's saved and shown), then the click-through for only the modules the change
touched (matched from the changed lines, see `MODULES` in `run.mjs`), then the feature tests those lines trigger
(`FEATURES`). A change to the header (`gx…`) or the harness runs every page.

## Level 2: nightly or before a big release (~15 minutes)
    node tests/run.mjs full
Smoke + `clickthrough_test.mjs` on phone (390×844) and iPad landscape (1180×820): every module tab, every page tab,
the More menu, Settings, Home, every map layer group opened and each layer switched off and on. Each page must change
the address, show content, show no error banner and raise no script error. Then every feature test.
GitHub Actions runs it nightly (`.github/workflows/ui-tests.yml`, also "Run workflow" from the Actions tab) and keeps
failure screenshots as a downloadable artifact.

## Failures
Each failed check saves a screenshot to `tests/__failures__/<check>.png`, and any script error in any test saves
`<test>-pageerror-N.png`. The runner lists them at the end and exits 1.

## Single tests
`node tests/smoke_test.mjs`, `node tests/clickthrough_test.mjs` (`WIDE=1` iPad, `ONLY=money,car` some modules), and the
feature tests (`gis_test`, `shell_test`, `models_test`, `apartments_layer_test`, `home_test`, `nav_test`, `ar_test`, …).
In a new test: `const T = await launch({ signedIn, viewport, mobile, fixtures })`, then `await T.check(name, ok, detail)` and
`await T.finish()`. `T.writes` holds what the app tried to save, `T.errors` script errors, `T.axe(sel)` an accessibility scan.

`de_test.mjs`, `ot_test.mjs`, `oc_test_v12.mjs` are Edge Function tests from the old chat sandbox (they read `/tmp` bundles) and
are not part of either level. `next/tests/` has the new app's own tests.
