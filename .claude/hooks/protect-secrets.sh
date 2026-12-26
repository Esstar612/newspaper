#!/usr/bin/env bash
set -euo pipefail

file="$(jq -r '.tool_input.file_path // .tool_input.notebook_path // empty')"
[ -z "$file" ] && exit 0
name="$(basename "$file")"

case "$name" in
  .env.example) exit 0 ;;
  .env|.env.*|*.pem|*.key) blocked=1 ;;
  *) blocked=0 ;;
esac
case "$file" in
  */.vercel/*) blocked=1 ;;
esac
[ "$blocked" = 0 ] && exit 0

reason="$name holds secrets and is off limits to Claude. Ask the user to change it by hand; add new variable names to .env.example instead."
jq -n --arg reason "$reason" '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: $reason}}'
