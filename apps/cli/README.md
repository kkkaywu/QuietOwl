# QuietOwl CLI

This application turns a manifest into capture jobs, imports Agent Reach v1 results,
and displays replayed evidence in a standalone HTML report. The CLI depends on
`quietowl-acquisition` and the offline `quietowl-agent-reach` connector.
The application uses the acquisition API for all database access.

From the repository root, try the offline demo without installing anything.

```sh
python3 -m quietowl demo --report preview.html
```

For development, run `uv sync --locked` and `uv run quietowl --help`. With pip,
install the three local members in a fresh environment with
`python3 -m pip install ./packages/acquisition ./connectors/agent-reach ./apps/cli`.

The [CLI guide](https://github.com/kkkaywu/QuietOwl/blob/main/docs/cli.md)
covers planning, online access, and replay.
