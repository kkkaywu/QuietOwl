---
name: architect
description: "Sketch types, signatures, and module structure before code, then stay in the loop while implementation fills in. Use for $pstack:architect, 'architect this', 'design this', or non-trivial work where jumping to code would lock in the wrong shape."
---

# Architect

Read the [QuietOwl Codex adapter](../../docs/harness/codex.md) once per task before applying this skill.

For a consequential decision, use the lead's [independent review](../../docs/harness/review.md) before selecting a design. Reuse its ID to challenge the choice or check the resulting refactor. A local sketch alone does not satisfy an external round.

Before writing code, trace every system the change touches, then sketch two different shapes for it (types, signatures, module boundaries) and pick the one where each piece of state has one owner, each task has one way to do it, and callers need to know least. Redesign instead of patching if workarounds repeat.

For a large or contested design, run the **arena** skill instead of sketching alone.
