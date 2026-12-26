# Content processing and reading languages

[简体中文](content-processing.zh-CN.md) · [Architecture](architecture.md) · [Usage guide](workspace.zh-CN.md#设置阅读语言)

This decision applies to the local TypeScript application. The implemented scope covers evidence preservation, local name matching, review hints and on-demand browser translation. Automatic summaries, paid inference and cross-publisher event consolidation are future work.

## Independent language choices

A reader following an English-speaking researcher in Japanese needs the same sources, revision history and evidence as someone reading in Chinese. QuietOwl separates four concerns.

| Concern | Scope |
| --- | --- |
| Interface locale | Application labels, dates and system explanations. The current interface is Chinese. |
| Source and search language | Source content and connector-specific parameters. A source may contain several languages. A reading preference never constrains the query. |
| Reading language | One active preference per data space. It affects generated reading aids and leaves the source intact. |
| Observer and goal | Bindings, scope, feedback, time pressure and the resulting delivery decision. These do not depend on translation availability. |

The default `auto` follows the first usable browser locale, resolved once per page. `original` hides translation controls. A fixed target accepts a common BCP 47 subset with a two- or three-letter language and optional script and region. Examples include `zh-Hans`, `zh-Hant`, `pt-BR` and `sr-Latn`. A valid preference does not guarantee that the device supports the pair.

When a reader requests automatic source detection, the page loads [ELD](https://github.com/nitotm/efficient-language-detector-js) from the local app. Short or ambiguous passages can be assigned a source language manually. Detection does not require a browser model. The browser's [Translator API](https://developer.chrome.com/docs/ai/translator-api) handles explicitly requested passages. URLs bypass the translator. The original remains readable on failure. There is no cloud fallback.

The device check expires after 8 seconds. Pack setup starts directly from the reader's confirmation click. Only increasing download progress resets the 45-second inactivity limit. Setup has a hard limit of 3 minutes and translation has a separate 30-second limit. Each view may cancel or retry independently. The last cancellation signals the device to stop. The browser may continue downloading, but delayed results cannot replace a newer translation or enter the cache.

## First preserve the evidence

Consider a newsletter titled “December update.” A sentence after 13,000 characters changes from “We will retire v1” to “We will not retire v1.” An excerpt, a title or a short embedding could miss the change. Version identity therefore uses the normalized title, body and source summary before any display truncation.

1. Discovery previews are temporary. Only confirmed items enter a workspace. A separate one-off query saves its result for later inclusion. Watches keep independent progress and exclusions.
2. Each capture records its provenance. Document payloads are immutable and deduplicated within a space. Timestamp-only differences leave the text fingerprint unchanged. Identical text alone establishes neither a shared publisher nor independent corroboration.
3. Each source revision references a capture slot. A changed version offers a first-difference excerpt and an on-demand comparison of title, body and summary. Large or expensive comparisons show a broader range that contains all differences. The interface marks it for manual inspection. A manual correction remains its own revision.
4. Literal mentions of other followed names are candidates. A match can come from the end of a document. Users can confirm a target or skip a version. Ambiguous names have no default choice. Previous decisions from that source are hints. Confirmation reuses the capture without creating a watch or asserting that the content is true.
5. Goal-specific rules run on the original evidence. **待细读** groups low-information classifications and source revisions. **待核实** indicates insufficient evidence for a decision. Both are non-interrupting. A spelling edit or an extra translation never raises urgency by itself.
6. The browser caches up to 120 translations in page memory using the engine, space, source and target languages, input scope, date and text. Concurrent requests can share a result. Changing languages triggers no bulk processing. A translation cannot create a factual revision or supply independent corroboration.

This path works before a final importance score is available. It cannot establish that an entire article was understood. A lack of clicks, a missing translation or a missed name carries no negative feedback. The optional local embedding model is used for discovery and ranking only.

## Limits and upgrades

- Each public response is bounded at 4 MiB. Ordinary RSS and Atom feeds yield up to 64 entries. Search and RSSHub lists yield at most 12. Official X reads yield at most 10. No connector can recover items absent from the response.
- The 12,000 UTF-16 unit excerpt limit is separate from stored source text. A feed summary does not imply access to the linked article. Original text here means the normalized text received by the connector. Versions have no automatic deletion policy.
- Historic excerpt-only records remain valid. An unchanged legacy excerpt establishes a new baseline without replaying old alerts. Changes to previously unavailable text before that baseline cannot be reconstructed. When a watch expands from 12 to 64 entries, extra items are baselined unless dated after its last successful read. Undated arrivals can be missed.
- Name matching scans new committed source versions against the other active names at that time. It does not infer aliases, pronouns, one-character names or an unknown publisher's identity. Duplicate captures can still produce separate object-specific events.

## Later model and cost policy

The [translation design proposal](translation-design.md) separates evidence, speaker attribution, term resolution and scheduling. Its [paired review cases](translation-cases.json) cover omissions, wrong senses and errors hidden by fluent output. These proposals do not change today's on-device defaults.

Background generation should require explicit authorization, a budget and evaluation on representative languages. Confirmed short posts and shared event summaries can be prepared once per source version and target language. A full translation remains a reader request. Personalized analysis should be scoped to a goal version and its cited evidence. Conflicts or time-sensitive reversals should take precedence over routine preparation.

Future workers should reserve worst-case input, output and retry costs before dispatch, reconcile the actual charge and avoid duplicate work across concurrent readers. Reaching a limit should keep original evidence and existing attention rules available. Derived summaries must never enqueue themselves as new source evidence. Language coverage, missed corrections, false interruptions, time to first useful content and cost per useful finding should drive model selection.

## Follow-up for independent person research

Deferred. Compare a clean first run with and without manual source links. Count independently discovered documents, speaker passages, publisher descriptions and unavailable sources separately. Hiding local notes can leave previously checked links in the evidence set.

Evaluate discovery of publisher transcripts, speaker abbreviations supported by context, and versioned attribution. Compare initial synthesis and incremental updates with and without a generative model. Check the source for each claim and measure calls and costs. Exclude manually written introductions, topics and relationships from automated results.

## Verification

Run `npm test`, `npm run test:pg` and `npm run test:ui`. See the [evidence fixtures](../tests/ts/evidence.test.ts), [language and cache checks](../tests/ts/language.test.ts), [attention rules](../tests/ts/attention.test.ts) and [browser flows](../tests/browser/language.spec.ts). Browser tests use a controllable translation double. They verify behavior and invocation counts, leaving language quality and device compatibility to separate evaluation.
