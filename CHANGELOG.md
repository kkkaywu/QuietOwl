# Changelog

## Unreleased

- Show how many items a watch read, how many it added or revised and when it last recorded a change. Explain RSSHub coverage and link to the account’s replies on X.

- Opt in to background research for a directly followed person. Inspect original passages, confirm namesakes, exclude sources and compare profile changes. Search and reading limits are shared across the personal workspace. Optional model summaries require separate authorization.

- Compare profiles, evidence and messages in a resizable side panel. Each reading tab keeps its own detail tabs. Optional local notes link a person's stated views and relationships to dated sources.

- Open a directly followed subject across goals in a single reading tab. Manage that subject’s watches from its source list. Goal customization is optional when adding a follow.

- Detect the source language locally without requesting a separate browser detection model. Show translation pack progress and support cancellation, timeouts and retries while keeping original links intact.

- Choose a per-space reading language independently of source selection. Translate individual passages on supported devices and keep the original visible.
- Store versioned source material before shortening display excerpts. Compare edits across the title, body and source summary, including late corrections. Show RSS and Atom coverage for up to 64 entries per response.
- Review literal mentions of other followed names in saved material, including ambiguous matches. A manual choice reuses the capture. Names alone never trigger alerts.


- Switch between goals without losing searches, filters, evidence views or reading position. Scan a dated timeline, review priority items in split view and preview recent RSSHub posts without adding them to a briefing.

- Generate an RSSHub feed from an X handle or profile link. Verify the profile and posts before following, use a public or self-hosted instance and manage checks alongside other watches.
- Support a private project-local PostgreSQL connection file and `npm run test:pg` with separate temporary schemas for storage, discovery, X API and RSSHub tests.

- Add a [local TypeScript application](README.md#run-the-local-app) with an embedded worker, PostgreSQL storage, a Chinese React interface and isolated personal and sample data.
- Add a guided follow flow with optional on-device type suggestions and ranking. Inspect public results before choosing current items, future watches and the associated goal.
- Save a public X profile from a link, handle or confirmed Wikidata candidate. Optionally collect public posts and replies through the metered X API with an explicit preview and a separate watch confirmation.
- Search Google News, Wikidata, GitHub accounts and repositories, Hacker News and arXiv. Follow public GitHub activity, releases, feeds and pages. Save each watch with its own progress and track revisions in an object timeline.
- Compare the impact of one change across goals. Record the evidence behind a judgement, review stale links, account for working hours and undo feedback with a decision history.
- Organize the CLI, acquisition library, and Agent Reach connector in a uv workspace. Install all local projects with `python3 -m pip install -r requirements.txt`. The root wheel depends on the CLI, which owns the command. See [offline installation and upgrades](CONTRIBUTING.md#offline-installation-and-upgrades).
- Isolate revision histories by reader and comparison profile. Reparse retained responses offline, including the base of a matching HTTP 304.
- Keep failed batches out of revision history, preserve usable items on conflicts, validate request IDs and skip parsing for committed retries.
- Accept external operation kinds through the public API. Existing SQLite files, built-in sources and Agent Reach revision histories remain readable.
- Add a [capture schema and example](contracts/capture). Python consumers can now use `quietowl.acquisition` and `quietowl.agent_reach` in place of the previous internal modules.
- Adopt the [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE) using the [upstream template](https://github.com/the-shop/mitnc/blob/c60939f0d38bcd3368c16680de33d2cf96adb87a/LICENSE). The [original snapshot at `ff5891e`](https://github.com/kkkaywu/QuietOwl/blob/ff5891e5bd405f7d56f44ffa91565f1d65affe81/LICENSE) remains available under Apache-2.0.

## 0.1.0

Initial public version of QuietOwl.

- Plan shared reads for RSS, Atom, static pages, and JSON lists. Import existing Agent Reach v1 results from standard input.
- Record attempts, original bytes, comparable revisions, and conditional request checkpoints in SQLite.
- Replay observations as `capture/v1` JSON Lines, retrieve raw bytes, and compare revisions in a standalone offline HTML report.
- Try the workflow offline with a fictional correction, a quotation of an older version, and a timeout.
