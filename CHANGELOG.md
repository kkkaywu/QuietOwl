# Changelog

## 0.1.0

Initial public version of QuietOwl.

- Plan shared reads for RSS, Atom, static pages, and JSON lists. Import existing Agent Reach v1 results from standard input.
- Record attempts, original bytes, comparable revisions, and conditional request checkpoints in SQLite.
- Replay observations as `capture/v1` JSON Lines, retrieve raw bytes, and compare revisions in a standalone offline HTML report.
- Try the workflow offline with a fictional correction, a quotation of an older version, and a timeout.
