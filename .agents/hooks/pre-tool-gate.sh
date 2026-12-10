#!/usr/bin/env bash
# Shared pre-write gate. Refuses secrets and long comments in what is about to be written, and any write
# while the uncommitted files fail lint, types, related tests, complexity, comments or the static review.
set -u
. "$(dirname "${BASH_SOURCE[0]}")/_env.sh"
input="$(cat)"
file="$(printf '%s' "$input" | jq -r '.tool_input.file_path // ""')"
session="$(printf '%s' "$input" | jq -r '.session_id // ""')"
cd "$PROJECT_DIR" || deny "Gate: cannot enter project dir."
rel="${file#"$PROJECT_DIR"/}"

command -v node >/dev/null 2>&1 && node -v >/dev/null 2>&1 || deny "Gate: a working node was not found in PATH; the checks cannot run."

# Secrets are refused before they reach the disk, tooling included. The patterns skip .md and .example files.
if secret_out="$(printf '%s' "$input" | node scripts/review-best-practices.mjs --stdin "$rel" 2>&1)"; then :; else
  deny "Secret check refused the write: $secret_out"
fi

# Docs, agent config and tooling stay editable so a broken gate can be repaired.
case "$rel" in
  docs/*|*.md|.agents/*|.claude/*|.opencode/*|.gitignore|.env.example|package.json|package-lock.json|tsconfig.json|eslint.config.*|vitest.config.*|scripts/*)
    exit 0 ;;
esac

[ -d node_modules ] || deny "Gate: node_modules missing; run npm install."

# Content check on what is about to be written.
if comment_out="$(printf '%s' "$input" | node scripts/check-comments.mjs --stdin "$rel" 2>&1)"; then :; else
  deny "Comment rule: $comment_out"
fi

out="$(node scripts/gate.mjs --changed "$rel" --session "$session" 2>&1)" || deny "$out
Fix this before writing other files."
exit 0
