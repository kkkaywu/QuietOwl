### Worktree cleanup

1. Record the starting disk usage. From the repository run `plugins/pstack/skills/poteto-mode/scripts/worktree-audit.sh [-b <base>]`. This local audit uses available Git refs. It does not fetch, consult private chats or remove anything.
2. Preserve the primary and current worktrees. Check for locked trees, running work, untracked or ignored files, dirty state, unpublished commits and branches still under review. Merged ancestry alone cannot prove that a worktree is disposable. Verify any requested PR status separately.
3. Report the exact paths, evidence, proposed actions and uncertainties. Ask before deleting anything. Limit any authorized cleanup to the listed worktrees. Never delete unrelated caches, simulators or user data.
4. Recheck status just before an approved removal. Use `git worktree remove` without force only for confirmed clean worktrees. Stop on a conflict. Re-run the audit, compare disk usage and report what remains.
