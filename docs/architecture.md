# QuietOwl architecture

[Quick start](../README.md) · [简体中文](architecture.zh-CN.md)

The monorepo contains a TypeScript personal intelligence app and an independent Python acquisition library and CLI. The app runs as a modular monolith, with one local HTTP server and an embedded worker in the same Node.js process. Python is optional.

## Local app

The [npm workspace](../package.json) separates public reads, the world being observed, and the observer's goals. Only the server opens the database.

| Module | Responsibility |
| --- | --- |
| [web](../apps/web) | Chinese React workspace built with Vite, Tailwind, shadcn/ui Base Rhea, Base UI, and Lucide. UI components live in this repository. |
| [server](../apps/server) and [application](../packages/application) | The server wires HTTP, the worker and the reader together. The application validates commands and coordinates previews, watches, revisions, feedback, and the sample workspace. |
| [observation](../packages/observation) and [public](../connectors/public) | Define the query, capture and watch contracts. The reader receives a query independent of the observer's goals. |
| [ontology](../packages/ontology) | Defines entities, goals, bindings, considerations, changes and judgements. Identity uses the workspace and ID. Names need not be unique. |
| [knowledge](../packages/knowledge) | Stores evidence, links, feedback, watches and progress in PostgreSQL tables and JSONB. PGlite and a standalone server use the same [schema](../packages/knowledge/src/schema.sql). |
| [intelligence](../packages/intelligence) and [attention](../packages/attention) | Determine applicability and consequences for each binding, then weigh the evidence, time remaining, preferences and feedback to produce the brief. |

### Personal chat

The [chat service](../apps/server/src/chat.ts) owns SQL history and streams NDJSON updates. Each Pi turn creates an [in-process agent](../apps/server/src/pi.ts). A linked pair of MCP transports exposes the same [scoped tools](../apps/server/src/chat-data.ts) used by external ACP agents over a private socket. The server resolves scope before starting the turn. Only retrieved event revisions receive clickable references.

[Model settings](../apps/server/src/model-settings.ts) are private to the server installation. The browser sends a configuration revision with consent. A stale revision or changed model blocks replay. Each Pi turn allows up to eight model requests, sixteen tool calls and three minutes. Cancellation signals the agent and the provider request, suppresses late updates and records a stopped turn. Chat usage is separate from the background research allowance.

### Reading across goals

Personal and sample workspaces select separate data. The personal sidebar lists each subject with an active `follows` binding once by entity ID. A subject tab shows its events across goals. Goal tabs retain independent assessments and responses, and the sample workspace keeps goal navigation. Like [project threads in Codex](https://openai.com/index/introducing-the-codex-app/), the [reader](../apps/web/src/reading.ts) keeps search, selection and scroll position in memory under distinct subject and goal keys. Closing a tab leaves the server's watch schedule intact.

The [timeline](../apps/web/src/Timeline.tsx) borrows [AIHOT’s day grouping and summary layout](https://github.com/KKKKhazix/AIHOT/blob/3a1e048e88151cbbd7e7d8b06d95df5b7f8fe3d3/docs/assets/shots-light.png). It groups events by local observation date. Suggested reading uses the existing priority and verification decisions. Both layouts read the same briefing.

The [right panel](../apps/web/src/Inspector.tsx) holds a set of tabs for each reading context. Profiles and follow settings use distinct tab types and entity IDs. Messages use event IDs, plus the goal ID in the archive. Local evidence links refer to a specific event and revision. Feedback still checks the goal and message versions.

Optional [portrait notes](../packages/application/src/portrait.ts) supplement the first page of personal object history when the reader requests `portrait=1`. The [server](../apps/server/src/portrait.ts) checks the person's ID, optional X handle and source references. Missing or invalid notes leave history available. The sample workspace, subsequent pages, ingestion, assessments and scheduled watches never use the notes.

### Person research

The [application worker](../packages/application/src/research/worker.ts) runs alongside feed checks in the same process. A confirmed follow may enqueue one job per personal entity. An active direct person binding is required at dispatch and commit. A lease protects concurrent claims. Pausing invalidates the lease. Before each request, the worker reserves one unit of the monthly workspace limit. The defaults are 300 search or page reads and zero generative calls per UTC month. A cycle uses at most four searches and eight page reads. The first check is due immediately. Further checks usually run daily, weekly after three quiet rounds and sooner after a correction signal. Old material is eligible for rechecking after 30 days. None of these actions advance a feed cursor or create timeline events.

The [public reader](../connectors/public/src/research.ts) searches Bing and the Apple podcast directory. Only publisher text qualifies as evidence. For a podcast, the feed GUID identifies the exact episode. No audio is processed. The optional manual-notes setting supplies public URLs only. [Identity and passage checks](../packages/application/src/research/evidence.ts) use a nearby account or public term, reserve name-only matches for review and distinguish timestamped speakers from publisher descriptions. These are heuristics. Keep conflicting records dated, and verify before inferring a current role.

Each edition stores its document, locator and excerpt offsets. Approval belongs to one edition. Exclusion applies to that source for the person. A new profile version requires a change to the set of normalized, attributed excerpts. The ten latest changes include bounded comparisons. Historical context is read from the exact local edition, subject to identity scope and exclusions.

Use the server environment or a private `.quietowl/research.env`. Set `QUIETOWL_RESEARCH_BING_REGION=cn` to use `cn.bing.com` instead of the default `www.bing.com` when regional redirects prevent access. The service does not follow redirects. For optional summaries, configure `QUIETOWL_RESEARCH_MODEL_URL` with the full chat completions endpoint, `QUIETOWL_RESEARCH_MODEL` with the model name and optionally `QUIETOWL_RESEARCH_API_KEY`. Supply these together from one configuration source. Use HTTPS or loopback HTTP. Restart the service, set a positive monthly call limit in profile settings and authorize each person. The endpoint must return a JSON object in the first message's content. Responses can annotate passages only. Changing the model name or host requires fresh consent. Model use can incur fees.

### From an interest to a confirmed source

1. `POST /api/personal/plan` extracts a subject and a draft goal locally. Explicit cues take precedence. An optional [ONNX adapter](../apps/server/src/embeddings.ts) embeds the name for comparison with type examples. [Rule-based suggestions](../packages/intelligence/src/discovery.ts) remain available offline. No provider receives a request during planning.
2. The [catalog](../packages/observation/src/catalog.ts) distinguishes keyword searches, directories for identity checks, and readers that require a concrete URL, account or repository. Users choose which searches to run. Readers receive the public target, provider and optional read progress. Wikidata [websites](https://www.wikidata.org/wiki/Property:P856), [feeds](https://www.wikidata.org/wiki/Property:P1019), [X handles](https://www.wikidata.org/wiki/Property:P2002), [GitHub names](https://www.wikidata.org/wiki/Property:P2037) and feeds advertised by a page are suggestions that require another click.
3. Each `POST /api/personal/preview` returns a separate success or failure. The server ranks original indexes using literal matches and optional similarity to titles and excerpts. Projecting out two directions derived from generic Chinese and English text reduces language bias. Discovery rank has no bearing on urgency. The preview cache holds up to 160 entries for at most 30 minutes each. Older previews expire early when the total serialized size would exceed 32 MiB. The client receives shortened excerpts and a preview ID.
4. A confirmed [follow command](../packages/application/src/discovery.ts) verifies namesakes, goal versions, preview IDs and selections. A single transaction records the subject, goal binding, selected material and requested watches. Existing bindings retain their role and scope. A new watch fingerprints skipped items from the preview so unchanged items stay out of later checks. A revision makes them eligible again. Expired previews require a new selection.

### X profiles, RSSHub and paid reads

The [RSSHub data flow](x-rsshub.md) traces one request through the instance cache, X guest access, XML parsing and local version history.

The [RSSHub reader](../connectors/public/src/rsshub.ts) stores a query such as `{ provider: "rsshub", target: "xdevelopers" }`. The server builds the user timeline path on one configured instance. Previews and scheduled checks use the same reader. It checks the channel link and uses the existing feed parser to extract posts. Only status links whose author matches the normalized handle qualify. The post ID identifies each item. An empty or mismatched feed fails the check. RSSHub watches follow a handle, which can be reassigned. These watches neither establish a stable X user ID nor trigger metered reads.

An X profile in `qo_profile` links an entity to a public handle. Saving a link alone leaves the platform user ID empty and creates no scheduled work. A name lookup for X searches only Wikidata. A confirmed, metered preview requires `allowPaidXRead`. The [X reader](../connectors/public/src/x.ts) performs a [username lookup](https://docs.x.com/x-api/users/get-user-by-username) and reads the [public timeline](https://docs.x.com/x-api/users/get-posts). Only the server has the credential. Saving selected posts or a watch associates the returned account ID. An existing link to a different entity or account ID fails the transaction. Scheduling requires a separate `allowPaidXWatch` flag.

An official X API watch stores the immutable account ID and highest observed post ID as decimal strings in `qo_watch.reader_progress`. Checks use that account ID and `since_id` and request at most ten new posts without automatic pagination. Failures, expired leases and transaction rollbacks leave progress untouched. Shared reads must match on provider, target and progress.

### From a query to a briefing

1. One-off and scheduled reads use the same reader. Manual queries on the separate source management screen save their results locally. Including selected items leaves watch progress untouched. Each watch binds a channel entity to an observed subject. A channel can itself become an observed subject. Attribution needs independent evidence.
2. Every 30 seconds and at startup, the worker leases up to ten due watches. Identical queries in a batch share a network read outside the transaction. Results and progress belong to each watch. Pausing invalidates outstanding leases. A failed read keeps the last successful cursor. Results cover a limited window, so disappearance from that window proves no deletion.
3. Within a subject, item identity uses the platform and a stable key, plus the requested URL for feeds and pages. Repeated content creates no new revision. Late inclusion of an older preview cannot overwrite a newer observation. Corrections preserve earlier evidence.
4. A goal is one observer context. Scope uses normalized equality. Missing scope on a source requires verification when the goal has a restriction. People can link evidence to a decision, constraint, hypothesis or question. Changes to the evidence or the linked text flag that judgement for review.
5. The briefing presents one entry per change with separate assessments. It compares usable hours before the action deadline, starting now or after the next briefing. Server-local time governs the calculation. Feedback retains a snapshot of the decision and applies to a goal and revision. A goal edit triggers reassessment. Acknowledgement also expires when the action phase changes.

Rules operate on explicit links. Cross-platform news consolidation, inferred personality traits and automated ontology evolution are outside this release. Each refresh computes assessments across the workspace, which currently targets personal workloads. The sample and personal workspaces share a database and have distinct records.

### Source versions and reading preferences

The TypeScript service identifies source items separately from the text it receives. Within each space the normalized title, body and source summary share one immutable document per content fingerprint. Capture slots retain provenance. A changed publication timestamp alone does not create a new factual revision. Existing excerpt-only records keep their original limits. Stored revisions can be read and compared by event and version, scoped to the active space.

[Local mention matching](../packages/knowledge/src/mentions.ts) runs on committed source versions before any translation. It proposes literal matches to other followed names. A user can assign the material to an object or skip that version. Ambiguous matches never preselect a person. Review decisions and original evidence remain separate from feedback on each goal.

The server stores a reading preference per workspace. A browser resolves its default once per page, and a user can pick a language or hide translation. The local browser adapter runs only on request. Derived text stays in page memory. Search languages, source metadata and attention rules do not depend on this setting. The [design record](content-processing.md) distinguishes working behavior from planned analysis and model budgeting.

## Python workspace and dependency direction

The [uv workspace](../pyproject.toml) contains three independently buildable Python distributions. Each member owns its dependencies, source, and tests. Arrows point to the packages and record format each component uses.

```text
apps/cli ──────────────► connectors/agent-reach
    │                              │
    └─────► packages/acquisition ◄──┘
                      │
                      ▼
        contracts/capture/v1.schema.json
```

| Component | Public boundary |
| --- | --- |
| [CLI](../apps/cli) | Assembles the readers, handles user input, and renders HTML from replayed observations. |
| [Acquisition](../packages/acquisition) | `quietowl.acquisition` plans reads, records responses, and replays evidence. RSS, Atom, static documents, and JSON lists work with this package alone. |
| [Agent Reach](../connectors/agent-reach) | `quietowl.agent_reach` validates existing v1 results and maps platform actions to facets. It makes no platform requests. |
| [Capture contract](../contracts/capture) | The JSON Schema describes one replayed observation. Consumers can read JSON Lines without importing Python packages or querying SQLite. |

A custom transport can supply `run(..., acquire=...)` with a function that returns a `Response`. An external format can supply `record(..., reader=...)` and `parse(..., reader=...)` with a function that returns a `Batch`. Both paths share validation, revision comparison, and replay. The CLI selects its connectors explicitly.

The root `quietowl/` directory makes the checkout runnable without installation. The workspace installs editable members. The root `QuietOwl` package declares a dependency on `quietowl-cli`. Each Python file and console script belongs to one member. The [offline installation](../CONTRIBUTING.md#offline-installation-and-upgrades) uses all four wheels.

## What a source means

A researcher might write for a company blog. When following the researcher, the blog acts as a source. When tracking changes to the blog itself, it becomes the object of observation. The same article can also matter to people following a product or industry. These roles can change without changing how the URL is read.

A watch rule can assign its own request ID to a concrete read. The collector can merge several requests for one page, preserving their IDs in `request_ids`. A later analysis can resolve the byline against a person, cite the observation, and revise that interpretation without rewriting the evidence. A publisher name alone does not establish a person's identity.

The rest of this guide describes the Python CLI and its replay contract. The TypeScript app uses its own public readers directly. The Agent Reach importer is confined to the Python CLI. The two implementations have independent stores and capture formats.

## From a request to a record

| Stage | Responsibility |
| --- | --- |
| [Plan](../packages/acquisition/src/quietowl/acquisition/plan.py) | Group requests by `kind`, normalized `target`, `scope`, and `language` within one round. Retain every request ID and use the shortest requested interval. |
| [Acquire](../packages/acquisition/src/quietowl/acquisition/transport.py) | `run --online` reads feeds, static pages, and JSON lists over HTTPS. Separately, `import-reach` reads the result of an external operation from standard input. |
| [Parse](../packages/acquisition/src/quietowl/acquisition/readers/) | Extract source fields, locations, and coverage gaps. A listing and a full document can point to the same URL. |
| [Record](../packages/acquisition/src/quietowl/acquisition/ledger.py) | Commit each attempt, its retained bytes, item references, and checkpoint changes in one transaction. Network calls occur outside the transaction. |
| Replay | Export one scope as JSON Lines. Consumers can compare revisions, inspect gaps, or request missing documents. |

Each invocation runs one round. With `--due`, even a failed attempt counts toward the polling interval. A skipped task creates no attempt. Reusing `--batch` returns the original result for a task, including failures. Use a new batch for a fresh attempt. The unique task and batch pair prevents duplicate **commits**. A crash after a request but before commit can still lead to another network call.

## Reading and interpreting a response

The collector groups HTTP reads by task, regardless of the reader. A committed retry returns its receipt before parsing. A second check inside the write transaction handles a competing commit. Each successful read can support multiple interpretations without another request. For example, `reparse(db, scope, seq, reader=...)` returns a `Batch` using retained bytes, charset and media type. It follows a 304 to its successful base and leaves the receipt, revisions and polling checkpoint intact.

An external connector uses a protocol name such as `catalog` and an opaque operation ID. Only `feed`, `page` and `json` use the built-in HTTPS transport. The connector supplies a reader explicitly and can set `Batch.source_variant` for comparable operations. By default external operations have separate histories. Listings stay scoped to the original target. Agent Reach translates its channel, action and backend into the same comparison key as before.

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

A [named reader](../packages/acquisition/README.md#external-readers-and-offline-parsing) records its name and implementation version in `provider`. The version separates histories by default. An explicit `profile` can keep compatible versions in one history or separate different output, such as a summary and a full article. A failed batch contributes no sightings. A partial batch contributes its usable items and describes omissions in `gaps`.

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
