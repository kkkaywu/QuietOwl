# QuietOwl project workflow

Use the repository's [pstack workflow](plugins/pstack/skills/poteto-mode/SKILL.md) by default in this checkout. No explicit invocation is needed. Follow the [Codex adapter](plugins/pstack/docs/harness/codex.md) and [contribution guide](CONTRIBUTING.md). Prefer the files in this checkout over an older plugin cache. Respect the user's scope, any opt-out, and host permissions.

- Route each new task by its intended impact, including Chinese design discussions with no code change. For status, explanations of existing behavior, or minor edits, answer or check locally. Keep the process proportional.
- For decisions or implementation, the lead follows the [review protocol](plugins/pstack/docs/harness/review.md) without waiting for a reminder. Run `python3 -B plugins/pstack/scripts/review.py plan KIND` from the root. Use `product`, `architecture`, `ontology`, or `technology` for consequential decisions, `refactor` for major changes, `core` or `high-impact-fix` for implementation review, and `bug` or `routine` for local work.
- When the plan calls for ZCode, run the first review at the specified time, complete any follow-up with the returned ID, and check `status ID` before reporting. Planning alone performs no review. Carry the ID across turns on the same decision. Do not start duplicate reviews from nested skills or workers.
- Keep external briefs short, anonymized and limited to authorized information. Never upload a workspace, conversation, private data or credentials. If an external round is unavailable or fails, continue safe local work and disclose the missing review. Distinguish a received opinion from a verified result.

For significant tasks, report what was verified, the review outcome and any unresolved disagreements. Keep work local unless the user requests publication.
