---
name: setup-pstack
description: "Check or configure the QuietOwl pstack plugin and optional role preferences. Route explicit requests to use pstack or ask about pstack, including 用 pstack、检查 pstack 和配置 pstack。"
---

# Set up pstack for QuietOwl

Read the [QuietOwl Codex adapter](../../docs/harness/codex.md) once per task before applying this skill.

When the user explicitly requests work with pstack, open the named sibling skill or [poteto-mode](../poteto-mode/SKILL.md) for a general task. For usage questions, see [poteto-help](../poteto-help/SKILL.md). Use the steps below for onboarding or configuration.

For QuietOwl review setup or status, check the root `AGENTS.md` and run `python3 -B plugins/pstack/scripts/review.py plan architecture` offline from the checkout. Follow the [review protocol](../../docs/harness/review.md) for live tasks. ZCode is an optional external reviewer, separate from model preferences. Change the local opt-in only when authorized.

1. Check the project marketplace `.agents/plugins/marketplace.json`, source `plugins/pstack/`, project setting `[plugins."pstack@quietowl"]` in `.codex/config.toml`, [worker brief](../poteto-mode/worker.md) and the [two role briefs](../../agents/). On a status request, report what you find and stop. For onboarding, suggest a first task. Do not install a global plugin, change trust settings or create user-level configuration.
2. Default all roles to inherit the session model and effort. If asked to customize, list the available options from Codex and the current project preferences. For a budget, offer a single pass, scoped verification, or independent review when supported. Do not assume specific vendors, prices or model names.
3. Map only requested overrides to `feature, refactoring`, `bug-fix`, `perf-issue`, `hillclimb`, `judgment and prose`, `swarm workers`, `arena runners`, `arena cross-judge pool` or `interrogate reviewers`. Use ordered lists for panels. Show unavailable choices and fall back to inheritance. Model selection requires explicit user direction and host support.
4. For a session-only choice, keep it in the conversation. If the user requests persistence, show the proposed changes and record the chosen roles as Markdown bullets in `.codex/pstack-models.md` at the QuietOwl root. Preserve other settings. This is a pstack instruction file, not native Codex configuration.
5. Point to the [offline check](../../scripts/verify_quietowl.py). For additional coverage, suggest **create-verification-skill** or **create-formal-verification-skill** as appropriate. Create a project skill only when requested.
