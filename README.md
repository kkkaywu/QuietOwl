# <img src="docs/quietowl.svg" width="40" height="40" alt=""> QuietOwl

**Watches quietly. Speaks up when it matters.**

[![CI](https://github.com/kkkaywu/QuietOwl/actions/workflows/ci.yml/badge.svg)](https://github.com/kkkaywu/QuietOwl/actions/workflows/ci.yml)
[![Python 3.9+](https://img.shields.io/badge/Python-3.9%2B-16483f)](pyproject.toml)
[![MIT + NO CLAUDE](https://img.shields.io/badge/license-MITNC--1.0-16483f)](LICENSE)

[简体中文](README.zh-CN.md) · [CLI guide](docs/cli.md) · [Architecture](docs/architecture.md) · [Contributing](CONTRIBUTING.md)

QuietOwl keeps a local history of public sources. Follow a release feed, read an announcement, then check exactly what changed at the same URL. You can compare versions, recover the original bytes, and replay the history without visiting the source again.

**v0.1 covers collection and replay.** Each command runs on demand. The longer-term goal is to follow people, organizations, products, and topics across sources and surface changes that deserve your attention. Scheduling, relevance ranking, and notifications are outside this version.

## Try it offline

Python 3.9+ with SQLite is enough. The demo uses fictional data and needs no account, API key, or third-party Python packages.

```sh
git clone https://github.com/kkkaywu/QuietOwl.git
cd QuietOwl
python3 -m quietowl demo --report preview.html
```

Open `preview.html` in your browser. At **04 · Correction**, the vendor changes “all requests will stop” to “only new signups will stop.” At **05**, a newsletter quotes the old text. At **06**, the vendor times out. You can still verify both versions of the announcement.

![QuietOwl's offline report compares the original Flow v1 notice with the correction at observation 04](docs/preview.png)

The demo writes `demo.db`. Use a fresh filename for each new report. To install the `quietowl` command, run `python3 -m pip install .` in a virtual environment.

## Follow a source

Start with a dry run. The [sample manifest](examples/public.json) names three reasons to check two public GitHub Atom feeds. QuietOwl groups equivalent reads and retains all three request IDs.

```sh
python3 -m quietowl plan examples/public.json
```

Review the URLs first. Only `run --online` contacts sources. Each run performs one round.

```sh
python3 -m quietowl run examples/public.json --online --db public.db
python3 -m quietowl report --db public.db --scope public live.html
```

| Input | What you get |
| --- | --- |
| RSS 2.0 and Atom | Listings from the current feed window, including the original link when available |
| Static HTML and plain text | Versioned documents with source timestamps when supplied |
| JSON lists | Structured items, with partial coverage flagged for recognized pagination markers |
| Agent Reach v1 | Offline import of existing results, keeping metadata, subtitles, and transcripts separate |

## Reuse a capture

The same JSON Lines stream can answer different questions. Both examples below operate offline and read no database tables.

```sh
python3 -m quietowl replay --db demo.db --scope demo > observations.jsonl
python3 examples/coverage.py < observations.jsonl
python3 examples/changes.py < observations.jsonl
```

The first example reports seven requests, six attempts, and one timeout. The second finds one change to the vendor's text. See the [CLI guide](docs/cli.md) for targeted follow-up reads, original bytes, and time-bounded replay.

## Scope and privacy

QuietOwl is a single-writer tool for trusted local use. Read only public sources you have permission to retain. Databases, exports, and generated reports can contain complete source material. Keep them private and review the [security notes](SECURITY.md) before sharing.

## Project

- [Architecture and record format](docs/architecture.md) explains identity, history, failure handling, and the design influences of [AIHOT](https://github.com/KKKKhazix/AIHOT) and [Agent Reach](https://github.com/Panniantong/Agent-Reach).
- [Contributing](CONTRIBUTING.md) covers local tests, fixtures, and pull requests.
- [Changelog](CHANGELOG.md) tracks changes.

## License

QuietOwl is source-available under the [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE). It grants MIT-style permissions subject to an exclusion for Anthropic and the other parties defined in Section 2. Redistributions and derivative works must preserve the exclusion.

Independent users may choose their own tools for their own non-Anthropic purposes. This gives Anthropic no rights to retain or train on the work. See [Section 2(c)](LICENSE) for the conditions.
