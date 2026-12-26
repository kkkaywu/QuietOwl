### Opening a PR

For a local task, finish with a scoped diff review, verification results and any remaining risks. Stop here unless the user requested a PR.

Keep the change isolated. Use a `codex/` branch for new work. Review the diff and run `git diff --check` before an authorized commit. Preserve unrelated changes and existing history.

Title: `type(scope): subject`, naming a real symbol when one carries the change. Body: a one-minute briefing under 40 lines with these `##` headings in order, dropping empty ones: `## Why`, `## What changed`, `## Scope`, `## Tradeoffs` (only rejected alternatives a reviewer would otherwise ask about), `## Blast Radius`, `## Verification`.

Stack follow-ups by base branch. Use the available PR tool with `draft: true` or `gh pr create --draft` unless the user asks for a ready PR. Do not start monitoring or merge unless requested.
