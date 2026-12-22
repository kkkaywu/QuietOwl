# QuietOwl architecture

[Quick start](../README.md) · [简体中文](architecture.zh-CN.md)

QuietOwl records what a source returned and when. A reader can use that history to answer a different question tomorrow without contacting the source again. The current implementation is a single local writer backed by SQLite.

## From a question to a record

A researcher may post on a personal blog and a company website. A single company announcement may matter to people following the company, a product, or the whole industry. Applications decide which sources to follow and supply concrete requests to QuietOwl. Entity resolution, event grouping, relevance scoring, and notifications belong to those applications.

| Stage | Responsibility |
| --- | --- |
| [Plan](../quietowl/plan.py) | Group requests by `kind`, normalized `target`, `scope`, and `language` within one round. Retain every request ID and use the shortest requested interval. |
| Acquire | `run --online` reads feeds, static pages, and JSON lists over HTTPS. Separately, `import-reach` reads the result of an external operation from standard input. |
| [Parse](../quietowl/adapters.py) | Extract source fields, locations, and coverage gaps. A listing and a full document can point to the same URL. |
| [Record](../quietowl/ledger.py) | Commit each attempt, its retained bytes, item references, and checkpoint changes in one transaction. Network calls occur outside the transaction. |
| Replay | Export one scope as JSON Lines. Consumers can compare revisions, inspect gaps, or request missing documents. |

Each invocation runs one round. With `--due`, even a failed attempt counts toward the polling interval. A skipped task creates no attempt. Reusing `--batch` returns the original result for a task, including failures. Use a new batch for a fresh attempt. The unique task and batch pair prevents duplicate **commits**. A crash after a request but before commit can still lead to another network call.

## What counts as a change?

The ledger holds six kinds of records.

| Table | Contents |
| --- | --- |
| `task` | The normalized operation and scope |
| `attempt` | One observation with its batch, time, request IDs, outcome, and parser version |
| `payload` | Retained bytes, deduplicated by fingerprint within a scope |
| `revision` | One distinct set of parsed fields for a comparable item |
| `sighting` | A link from an attempt to a revision, including location, attributes, and change type |
| `checkpoint` | The most recent complete response and its HTTP validators |

Compare revisions within **`(scope, locator, facet, language, variant)`**. The locator uses a URL when available, otherwise a source-specific ID. The facet distinguishes listings, documents, metadata, subtitles, and transcripts. The variant separates listings by source and distinguishes direct page reads from external extraction methods. Two feeds can give one URL different titles without implying an edit to the original page.

A page returning **A → A → B → A** produces four sightings and two revisions. The deltas are `new`, `unchanged`, `changed`, and `reappeared`. Title, author, text, and source timestamps contribute to the revision fingerprint. Item position and observation attributes do not. A script change can alter the raw bytes while leaving the extracted revision intact.

## Reading `capture/v1`

Run from the repository root in a fresh checkout. This example is offline.

```sh
python3 -m quietowl demo --db demo.db
python3 -m quietowl replay --db demo.db --scope demo | python3 examples/changes.py
```

In the fictional demo, Example Audio revises its Flow v1 announcement. Only new signups will stop on July 1. Observation 4 contains that change. A later article quotes the old wording and the final request times out. Both observations remain in the history, and the corrected announcement remains available.

Each line from `replay` has `format: "capture/v1"`, a local `seq`, the task `spec`, `request_ids`, a UTC `observed` timestamp, a `status`, and zero or more `items`. Within an item, `rev` identifies the stored revision, `first_seq` points to its first sighting, and `ref` locates the item in the response. Use `raw` to retrieve retained bytes by scope and sequence number.

| Status | Meaning | Checkpoint |
| --- | --- | --- |
| `ok` | Parsed the returned window | Advance |
| `empty` | Valid window with no items | Advance |
| `not_modified` | HTTP 304 matches a prior response. `base_seq` identifies it. | Keep the base and refresh validators |
| `partial` | Some material is missing. Inspect `gaps` and any usable items. | Keep |
| `error` | Fetch or processing failed. Inspect `problem`. | Keep |

An empty window or failed request cannot establish that the source deleted an item. Check `coverage` before drawing conclusions about completeness.

- **Order.** Replay follows database commit order. Save the last processed `seq` per database and scope, then resume with `--after` (exclusive). Gaps between sequence numbers are normal. Incremental comparisons need prior state.
- **Time.** `--until` includes observations at the specified instant. The source supplies `published` and `updated`, which may be absent. Neither field establishes when a real-world event took effect.
- **Trust.** Use trusted, operator-approved public sources. Scope separates records logically and provides no access control. Treat exports and reports as copies of the source material.

The [backfill example](../examples/backfill.py) checks replayed listings against an explicit list of approved pages and proposes a first read only where the document is missing. It never follows links automatically.

## Related projects

- AIHOT's [source uses](https://github.com/KKKKhazix/AIHOT/blob/d1b852b85114c5ded6ddd472eeba29aeeb84ad56/packages/backend/src/sources/uses.ts) and [collection flow](https://github.com/KKKKhazix/AIHOT/blob/d1b852b85114c5ded6ddd472eeba29aeeb84ad56/packages/backend/src/sources/collect.ts#L425-L541) informed the design of shared reads and conditional requests. QuietOwl implements these locally and has no dependency on AIHOT's publishing workflow.
- QuietOwl accepts the [Agent Reach v1 result format](https://github.com/Panniantong/Agent-Reach/blob/39c27da82d407033b2d2fdc1b8aaa8e968281efa/agent_reach/runtime/result.py#L85-L144). The external tool handles authentication and [backend selection](https://github.com/Panniantong/Agent-Reach/blob/39c27da82d407033b2d2fdc1b8aaa8e968281efa/agent_reach/runtime/dispatch.py#L230-L274). Import happens after the external request, so it cannot merge calls already made.
