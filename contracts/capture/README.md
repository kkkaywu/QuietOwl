# capture/v1

[JSON Schema](v1.schema.json) · [Example correction](v1.example.json) · [Replay semantics](../../docs/architecture.md#reading-capturev1)

Each JSON Lines record represents one committed observation. Select a dataset
by `spec.scope`, then resume processing with `seq` within that database and
scope. `request_ids` preserves the reasons for a shared read. A consumer can
associate those IDs with its watch rules without exposing its object model to
the collector.

`task` identifies a read operation. `items[].locator` identifies material.
Authors, links, and publisher names are claims from the source. A downstream
application resolves the people or organizations they describe and retains a
reference to the observation as evidence.

Accept additional properties. Removing a required field, changing its type
or meaning, or changing identity semantics requires a new contract version.
The parser version and SQLite schema version are independent of this contract.

## Reader and connector compatibility

- `spec.kind` accepts a lowercase protocol name. `feed`, `page` and `json`
  use HTTPS. Other kinds, including `reach`, use an external operation ID in
  `spec.target`. Update validators that used the old four-value enumeration
  before consuming new protocols. Treat unknown operation IDs as opaque.
- A request ID is a nonblank string. The writer stores one or more distinct IDs.
  A failed attempt contributes no revisions. A partial attempt can include
  usable items and location hints in `gaps`. An omitted `ref` stays null.
- `parser` identifies the acquisition package version. When present,
  `provider.reader`, `provider.reader_version` and `provider.profile` identify the
  reader, implementation version and comparison profile. `provider.media_type`
  preserves the response type when supplied.
- Compare the opaque `variant` for equality together with scope, locator,
  facet and language. A different variant starts a separate history.
  Built-in and Agent Reach keys are unchanged. The experimental unversioned
  custom-reader results in earlier checkouts remain readable. New named
  readers start their own histories without rewriting old observations.
- A 304 carries no new items. Follow `base_seq` to recover the original
  response. Reprocessing retained bytes does not advance a replay cursor.
