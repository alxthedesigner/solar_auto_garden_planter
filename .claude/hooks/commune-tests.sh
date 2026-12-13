#!/bin/bash
# Claude Code Stop hook: when Claude finishes a reply that changed Commune's code, run all of Commune's tests
# (tests/run_tests.sh). If any fail, the stop is blocked and the failures go back to Claude to fix.
# Runs only when a source file changed since the last run, so a reply that touched nothing costs nothing,
# and a failure Claude can't fix doesn't block forever.

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SUITE="$ROOT/commune_offline_community_suite"
STAMP="$ROOT/.claude/hooks/.commune-tests-last-run"
LOG="$ROOT/.claude/hooks/.commune-tests-last.log"

cat > /dev/null   # the hook's input (not needed)

# Anything changed since the last run? (code, pages and tests; not data, caches or the log)
if [ -f "$STAMP" ]; then
  changed=$(find "$SUITE" -newer "$STAMP" -type f \( -name '*.py' -o -name '*.js' -o -name '*.mjs' -o -name '*.html' -o -name '*.css' -o -name '*.sh' \) \
    -not -path '*/__pycache__/*' -not -path '*/node_modules/*' | head -1)
  [ -z "$changed" ] && exit 0
fi
touch "$STAMP"

if bash "$SUITE/tests/run_tests.sh" > "$LOG" 2>&1; then
  summary=$(grep -E '^Ran |ℹ (pass|fail) ' "$LOG" | tr '\n' ' ')
  printf '{"systemMessage": "Commune tests passed: %s"}\n' "$summary"
  exit 0
fi

# Failed: block the stop and hand Claude what failed.
{
  echo "Commune's tests failed after your changes. Fix them before finishing (full log: $LOG)."
  grep -E 'FAIL|Error|✖|not ok|AssertionError|Traceback|expected|actual' "$LOG" | head -60
  echo "--- end of log ---"
  tail -25 "$LOG"
} >&2
exit 2
