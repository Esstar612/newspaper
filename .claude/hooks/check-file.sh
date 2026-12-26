#!/usr/bin/env bash
set -uo pipefail

file="$(jq -r '.tool_input.file_path // empty')"
[ -f "$file" ] || exit 0
root="${CLAUDE_PROJECT_DIR:-$(git -C "$(dirname "$file")" rev-parse --show-toplevel)}"
case "$file" in
  "$root"/node_modules/*|"$root"/.next/*) exit 0 ;;
  "$root"/*) ;;
  *) exit 0 ;;
esac
cd "$root" || exit 0

problems=""
em_dash="$(printf '\xe2\x80\x94')"
if git ls-files --error-unmatch -- "$file" >/dev/null 2>&1; then
  added="$(git diff -U0 HEAD -- "$file" | grep '^+' | grep -v '^+++' || true)"
else
  added="$(cat "$file")"
fi
dashes="$(printf '%s\n' "$added" | grep -F "$em_dash" || true)"
[ -n "$dashes" ] && problems+="Em dashes are not allowed (CLAUDE.md). New lines with one:"$'\n'"$dashes"$'\n'

case "$file" in
  *.ts|*.tsx|*.js|*.jsx|*.mjs|*.mts|*.cjs)
    if [ -d node_modules ]; then
      lint="$(npx --no-install eslint --no-warn-ignored "$file" 2>&1)" || problems+="ESLint:"$'\n'"$lint"$'\n'
    fi
    ;;
esac

[ -z "$problems" ] && exit 0
printf '%s\nFix these in %s before moving on.\n' "$problems" "${file#"$root"/}" >&2
exit 2
