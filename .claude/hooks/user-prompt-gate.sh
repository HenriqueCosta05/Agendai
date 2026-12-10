#!/usr/bin/env bash
# Claude Code UserPromptSubmit adapter: blocks credentials via the shared scan, else asks once per session for the prompt-gate skill.
set -u
shared="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.agents/hooks" && pwd)"
input="$(cat)"
decision="$(printf '%s' "$input" | "$shared/prompt-secret-scan.sh")"
if [ -n "$decision" ]; then
  printf '%s' "$decision"
  exit 0
fi

jq -n '{hookSpecificOutput:{hookEventName:"UserPromptSubmit",additionalContext:"Load the `prompt-gate` skill if it is not in context yet, and follow it."}}'
