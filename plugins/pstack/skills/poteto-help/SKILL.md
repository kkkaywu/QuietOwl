---
name: poteto-help
description: "Answer pstack usage and setup questions in QuietOwl. Explain which skill, playbook or principle fits the task. 用于查询 pstack 用法、技能及工作流程。"
---

# Poteto help

Read the [QuietOwl Codex adapter](../../docs/harness/codex.md) once per task before applying this skill.

Answer the user's question about pstack, hand them a prompt they can send, and link the file the answer came from. For a help question, don't start the work. The user asked how, and a pstack run spends real tokens, so let them send the prompt.

For a request to do work with pstack, route to [poteto-mode](../poteto-mode/SKILL.md). Link to the relevant files here in QuietOwl. The local [README](../../README.md) and [Codex adapter](../../docs/harness/codex.md) govern installation, model selection and authorization. The upstream guides describe other clients.

## Get started in Codex

1. Open QuietOwl as a trusted project. Check `.agents/plugins/marketplace.json` and `[plugins."pstack@quietowl"]` in `.codex/config.toml`. Reopen the project or start a fresh conversation after a marketplace refresh. Use the project setting to toggle this plugin.
2. QuietOwl's root `AGENTS.md` selects `$pstack:poteto-mode` for project tasks. Both the main workflow and setup allow implicit invocation. Other skills are explicit or reached through a workflow.
3. Check [external review](../../docs/harness/review.md) with `python3 -B plugins/pstack/scripts/review.py plan architecture`. The plan uses no model tokens. Actual use of the ZCode CLI requires local authorization.

The default is the current session model. A solo pass is cheaper than a review panel. For a preference change, see [setup-pstack](../setup-pstack/SKILL.md). For verification start from the [local CLI checks](../../scripts/verify_quietowl.py), then use **create-verification-skill** for repeatable user journeys or **create-formal-verification-skill** for invariants.

## Pick a skill

The default answer is `$pstack:poteto-mode`, which runs most of the others when its steps need them. Name a skill directly when the user wants more or less of something than the playbook gives. Read the skill before you recommend it, and give one example prompt.

| The user wants to | Skill |
|---|---|
| Do any non-trivial task with rigor | [`$pstack:poteto-mode`](../poteto-mode/SKILL.md) |
| Check that the agent understood their goal and the problem before it starts | [`$pstack:in-your-own-words`](../in-your-own-words/SKILL.md) |
| Get a prompt rewritten deeper, not bigger, before sending it: what a top professional would add, their raw material and methods, and an outside check. It returns the prompt and doesn't do the task | [`$pstack:sharpen`](../sharpen/SKILL.md) |
| Learn the expert words for what they're building, including words borrowed from neighboring fields, with every cited source checked, and get their description rewritten with them | [`$pstack:reframe`](../reframe/SKILL.md) |
| Know how code works now, or where new code should live | [`$pstack:how`](../how/SKILL.md) |
| Know why code is shaped this way, or where a number came from | [`$pstack:why`](../why/SKILL.md) |
| Understand a change or subsystem, explained plainly | [`$pstack:teach`](../teach/SKILL.md) |
| Catch up on their own recent work on a topic | [`$pstack:recall`](../recall/SKILL.md) |
| Catch up on what changed in this chat since their last message, in plain words and small visuals, with every item waiting on them listed and decidable from the reply alone | [`$pstack:ketchup`](../ketchup/SKILL.md) |
| Catch up like `$pstack:ketchup`, in a short subtitled video of slides, with the waiting calls as text under it | [`$pstack:ketchup-video`](../ketchup-video/SKILL.md) |
| Know what a small diff could break outside itself | [`$pstack:blast-radius`](../blast-radius/SKILL.md) |
| Settle types and module shape before code that crosses a function boundary | [`$pstack:architect`](../architect/SKILL.md) |
| Get several attempts at one brief, merged into the best one | [`$pstack:arena`](../arena/SKILL.md) |
| Run separate checks across slices or compare worker results | [`$pstack:swarm`](../swarm/SKILL.md) |
| Have different models review a diff and try to break it | [`$pstack:interrogate`](../interrogate/SKILL.md) |
| Fix a bug test-first when a cheap local test exists | [`$pstack:tdd`](../tdd/SKILL.md) |
| Apply TypeScript rules to `.ts` or `.tsx` work | [`$pstack:typescript-best-practices`](../typescript-best-practices/SKILL.md) |
| Strip comments before review, using a reviewer that didn't write them | [`$pstack:no-comments`](../no-comments/SKILL.md) |
| Clean AI tells out of prose | [`$pstack:unslop`](../unslop/SKILL.md) |
| Write docs, an RFC, a README, a PR description, or a commit message to a standard | [`$pstack:technical-writing`](../technical-writing/SKILL.md) |
| Hear the last reply again in plain words | [`$pstack:bro`](../bro/SKILL.md) |
| Give agents a scripted way to drive the app and prove behavior | [`$pstack:create-verification-skill`](../create-verification-skill/SKILL.md) |
| Bring a verification skill and its feature map back in line with the app | [`$pstack:maintain-verification-skill`](../maintain-verification-skill/SKILL.md) |
| Formally verify a race, invariant, or other property that tests rarely reach | [`$pstack:create-formal-verification-skill`](../create-formal-verification-skill/SKILL.md) |
| Bring a formal verification back in line after the code it covers changed, and learn whether a failure is drift or a bug | [`$pstack:maintain-formal-verification-skill`](../maintain-formal-verification-skill/SKILL.md) |
| Show a TLA+ model or a Lean 4 proof as Mermaid charts, with the shortest path to each rule break or unproven gap | [`$pstack:statechart`](../statechart/SKILL.md) |
| Vet a performance number before reporting or acting on it | [`$pstack:benchmark-checklist`](../benchmark-checklist/SKILL.md) |
| Run a large or cross-cutting change, or one to review after stepping away | [`$pstack:figure-it-out`](../figure-it-out/SKILL.md) |
| Keep a decision log during a run, and review it afterward | [`$pstack:show-me-your-work`](../show-me-your-work/SKILL.md) |
| Pick a model for each role and a reasoning budget | [`$pstack:setup-pstack`](../setup-pstack/SKILL.md) |
| Turn their own working habits into a personal mode skill | [`$pstack:automate-me`](../automate-me/SKILL.md) |
| Turn what a finished task taught into skill edits | [`$pstack:reflect`](../reflect/SKILL.md) |
| Stop agents from repeating the same mistakes in this repo | [`$pstack:correct`](../correct/SKILL.md) |
| Audit agent-facing prose, replace enforceable rules with code and checks, and prune the rest by blinded ablation | [`$pstack:no-prose`](../no-prose/SKILL.md) |
| Build a local bot UI with a test receiver or an existing webhook | [`$pstack:make-bot-ui`](../make-bot-ui/SKILL.md) |
| Find their way around pstack | `$pstack:poteto-help` |

If a skill directory next to this one is missing from the table, read its frontmatter and route by its description. The `principle-*` directories are covered under principles below.

Close calls:

- `$pstack:how` explains what the code does. `$pstack:why` explains the reasons. `$pstack:teach` runs one or both and explains the result plainly.
- `$pstack:arena` gives every worker the same brief and merges the best parts. `$pstack:swarm` splits work into slices or a race and returns one report.
- `$pstack:interrogate` reviews the diff. `$pstack:blast-radius` looks for breakage outside the diff and proves the one fact that makes the change safe.
- `$pstack:recall` rebuilds context across recent chats. `$pstack:ketchup` covers only this chat since the user's last message. Resuming one specific chat or branch is the Session pickup playbook.
- `$pstack:figure-it-out` designs one rigorous run. The Autonomous run playbook drives one task to a finish condition.
- `$pstack:correct` starts from recurring agent mistakes and encodes fixes. `$pstack:no-prose` audits existing docs, rules, and skills top-down and deletes prose that fails blinded ablation.

See [the adapter](../../docs/harness/codex.md) for CLI and browser checks, diff review, scheduling and skill authoring.

## Playbooks and principles

Playbooks are step lists inside `$pstack:poteto-mode`, not skills, so they have no slash command. Inside `$pstack:poteto-mode`, describing the task picks one, and these phrases name one directly:

- "babysit this pr" or "check on pr 123" runs Babysit. It drives the PR to merge-ready and stops there. It doesn't merge unless the user asks to merge, land, or ship.
- "land the stack" runs Shipping.
- "take over this branch" runs Session pickup.
- "pause safely" runs Pause safely.
- "full autopilot on this queue" runs Autopilot-full. "autopilot, don't merge" runs Autopilot-stack.
- "run the eval playbook" runs Eval.

[Poteto mode](../poteto-mode/SKILL.md) lists every playbook. For a plan without implementation, use [Multi-phase plan](../poteto-mode/playbooks/multi-phase-plan.md). For a design tradeoff, use Prototype or `$pstack:architect`.

Principles are one-rule skills that `$pstack:poteto-mode` reads and cites in its replies. The user rarely invokes one. They steer with the names instead, as in "apply prove it works. show me the real output." Use a specific skill such as `$pstack:principle-prove-it-works` to open it directly. [Guide page 8](../../docs/guide/08-principles.md) lists them.

## Fix a run that went wrong

| Symptom | Fix |
|---|---|
| The mode stopped applying after a few turns | Verify that the current checkout's root `AGENTS.md` is loaded and that the project plugin is enabled. |
| A question got treated as the next step of the last task | Say "new task", or say the turn doesn't need the mode. |
| A new model choice had no effect | Check the requested role against the available Codex models and project preferences. |
| Runs cost more than expected | Ask for a single pass or reduce panel size. |
| A skill didn't load on its own | The main workflow and setup allow implicit invocation. The main workflow reads only skills relevant to the task. |
| Parallel agents overwrote each other | Give each agent its own worktree, or assign disjoint outputs. |
| An overnight run moved but finished nothing | Use a testable stop condition in this session. See [guide page 7](../../docs/guide/07-overnight.md). |
| The reply claims success from a green build | Ask for the real command, flow, stored value, or profile. That's the prove-it-works principle. |

For a run that drifts, [`references/prompting.md`](references/prompting.md) has one-line steers. [Guide page 10](../../docs/guide/10-recipes-and-pitfalls.md) has more pitfalls and the recipes worth copying.

## Make pstack my own

- [`$pstack:automate-me`](../automate-me/SKILL.md) drafts a personal mode skill from the user's own history, to use alongside `$pstack:poteto-mode`.
- [`$pstack:reflect`](../reflect/SKILL.md) after a session turns its lessons into skill edits the user approves.
- `$pstack:poteto-mode write a skill for <workflow>` runs the authoring playbook. The eval playbook tests a skill change blind.
- Fix a misbehaving skill in its own PR, not inside the feature work where it went wrong.

[Guide page 9](../../docs/guide/09-make-it-yours.md) covers each of these.

## Reply

Lead with the answer. Give at most one example prompt in a code block, adapted from [`references/recipes.md`](references/recipes.md) when one fits, then the link to that file. Keep it short unless the user asked for the whole map.
