#!/usr/bin/env bash
# Run right before committing a build, AFTER `git pull --rebase origin main`.
# Sets APP_BUILD in next/js/config.js and the "Current build" line in CLAUDE.md to next-<today>.<N>, where N is one more
# than the highest number on main for today, so two sessions never ship the same number. Prints the new build.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
git fetch -q origin main
today="$(TZ=America/New_York date +%F)"
num() { sed -n "s/.*APP_BUILD = 'next-$today\.\([0-9]*\)'.*/\1/p" | head -1; }
main_n=$(git show origin/main:next/js/config.js | num); main_n=${main_n:-0}
here_n=$(num < next/js/config.js); here_n=${here_n:-0}
n=$(( here_n > main_n ? here_n : main_n + 1 ))
build="next-$today.$n"
sed -i "s/APP_BUILD = '[^']*'/APP_BUILD = '$build'/" next/js/config.js
sed -i "s/Current build: \*\*[^*]*\*\*/Current build: **$build**/" CLAUDE.md
echo "$build"
