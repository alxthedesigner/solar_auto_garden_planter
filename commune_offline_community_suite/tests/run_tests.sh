#!/bin/bash
# Runs every Commune test: the Planter page's calculations, its API, and the page itself in a headless browser.
#   tests/run_tests.sh            (from commune_offline_community_suite/, or anywhere)
# Needs python3, and for the browser tests Node 22+ and Google Chrome (CHROME=/path/to/chrome to use another).
set -e
cd "$(dirname "$0")/.."
echo "== Calculations and API (Python)"
python3 -m unittest discover -s tests -p "test_*.py"
echo
echo "== Planter page in a browser (Node + Chrome)"
if ! command -v node >/dev/null; then echo "Skipped: Node isn't installed (https://nodejs.org)"; exit 0; fi
node --test --test-concurrency=1 --test-reporter=spec tests/ui/planter_ui_test.mjs tests/ui/forms_ui_test.mjs tests/ui/database_ui_test.mjs
