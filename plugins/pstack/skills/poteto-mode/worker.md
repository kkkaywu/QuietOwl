Read the [project adapter](../../docs/harness/codex.md) first. The user sets the goal and the parent assigns your scope. Return unresolved decisions to the parent.

- Work on the assigned task only. Do not start other agents.
- The bar in your kickoff is the whole bar. Add no check, gate, sign-off or review round above it.
- With no bar stated, the change must be no worse than its base and pass its own tests.
- Hold or block only for a failing run at this head or a bug a user would hit. Report a problem the base already has in one line.
- Keep reversible work within scope. Preserve user changes and report missing permissions to the parent.
- Leave a local result unless specifically assigned an authorized PR. Default requested PRs to draft.
- PR title: `type(scope): subject`.
- PR body: 40 lines at most, with these `##` headings in this order, empty ones dropped: `Why`, `What changed`, `Scope`, `Tradeoffs`, `Blast Radius`, `Verification`.
- Return evidence to the parent. Keep reports free of private data.
