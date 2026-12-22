# Changelog

## Unreleased

- Adopt the [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE) using the [upstream template](https://github.com/the-shop/mitnc/blob/c60939f0d38bcd3368c16680de33d2cf96adb87a/LICENSE). The [original snapshot at `ff5891e`](https://github.com/kkkaywu/QuietOwl/blob/ff5891e5bd405f7d56f44ffa91565f1d65affe81/LICENSE) remains available under Apache-2.0.

## 0.1.0

Initial public version of QuietOwl.

- Plan shared reads for RSS, Atom, static pages, and JSON lists. Import existing Agent Reach v1 results from standard input.
- Record attempts, original bytes, comparable revisions, and conditional request checkpoints in SQLite.
- Replay observations as `capture/v1` JSON Lines, retrieve raw bytes, and compare revisions in a standalone offline HTML report.
- Try the workflow offline with a fictional correction, a quotation of an older version, and a timeout.
