### Autonomous run

**You own the exit condition. Define done, then drive to it without stopping.**

1. State the exit condition as a checkable predicate before the first iteration (tests green, repro fixed, all N PRs merged, pixel-diff zero).
2. Monitor the requested condition in this session. Use available event notifications or check at an interval appropriate to the task. Do not create a scheduled automation.
3. Make the smallest supported change, verify it against the predicate, and keep a local checkpoint. Preserve user work when discarding your own unsuccessful experiments.
   Sequence the work via the **sequence-verifiable-units** principle skill, verifying each unit before the next instead of batching checks at the end.
4. Fix relevant blockers within scope. Record unrelated discoveries for the user and return to the predicate. Escalate a decision only when experiments cannot settle it or the user needs to authorize an action.
5. Checkpoint every iteration via the **show-me-your-work** skill, a row for what changed and whether the predicate moved.
6. Stop when the predicate is met. A plateau is not a stop, so keep going and pivot your approach to push past it. Surface a genuine dead end rather than spinning, and never relax the predicate to declare victory.

**Reply:** the exit condition, iterations run, what landed, what was discarded, final predicate state.
