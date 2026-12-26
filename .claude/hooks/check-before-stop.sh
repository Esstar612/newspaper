#!/usr/bin/env bash
set -uo pipefail

[ "$(jq -r '.stop_hook_active // false')" = "true" ] && exit 0
cd "${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel)}" || exit 0
[ -d node_modules ] || exit 0

changed=()
while IFS= read -r f; do
  [ -f "$f" ] && changed+=("$f")
done < <({ git diff --name-only HEAD; git ls-files --others --exclude-standard; } | grep -E '\.(ts|tsx|mts|js|jsx|mjs)$' | grep -Ev '^(e2e|eval)/' | sort -u)
[ ${#changed[@]} -eq 0 ] && exit 0

report=""
tsc_out="$(npx --no-install tsc --noEmit 2>&1)" || report+="npx tsc --noEmit failed:"$'\n'"$(printf '%s\n' "$tsc_out" | tail -n 40)"$'\n'
test_out="$(npx --no-install vitest related --run --passWithNoTests "${changed[@]}" 2>&1)" || report+="Vitest (tests related to the changed files) failed:"$'\n'"$(printf '%s\n' "$test_out" | tail -n 60)"$'\n'

[ -z "$report" ] && exit 0
printf '%s\nFix these before finishing, then run npm test, npx tsc --noEmit and npx eslint . in full.\n' "$report" >&2
exit 2
