# QuietOwl command guide

[Quick start](../README.md) · [Record format](architecture.md) · [简体中文](../README.zh-CN.md)

This guide covers the independent Python CLI. The [local TypeScript app](../README.md#run-the-local-app) runs separately and uses PostgreSQL.

Run these examples in a fresh checkout with Python 3.9+ and SQLite. The installed `quietowl` command accepts the same arguments as `python3 -m quietowl`. Each command has `--help`. The commands use `capture.db` by default, except for `demo`, which uses `demo.db`.

To install the command from a checkout, use `python3 -m pip install -r requirements.txt` in a new virtual environment. See [offline installation and upgrades](../CONTRIBUTING.md#offline-installation-and-upgrades) to transfer the wheels or replace an older bundle.

## Explore a correction offline

```sh
python3 -m quietowl demo --report preview.html
python3 -m quietowl replay --db demo.db --scope demo > observations.jsonl
python3 -m quietowl raw --db demo.db --scope demo 4 original.txt
```

Open the report locally and inspect the retained announcement in a text editor. Reports and raw exports require new paths. Shell redirection with `>` replaces the target file. Use separate databases for the demo and live reads.

To see only observations 3 and 4, supply an exclusive sequence number and an inclusive observation time with a time zone.

```sh
python3 -m quietowl replay --db demo.db --scope demo --after 2 --until 2026-06-06T23:59:59+08:00
```

## Plan a request

A manifest is a nonempty JSON array. For example, a release feed and a pricing page could share a dataset.

```json
[
  {"ref": "releases", "kind": "feed", "target": "https://vendor.example/releases.atom"},
  {"ref": "pricing", "kind": "page", "target": "https://vendor.example/pricing", "interval_seconds": 86400}
]
```

The `.example` addresses are placeholders. Use your own trusted public HTTPS URLs. `ref` must be unique within a manifest. `scope` defaults to `public`, `language` to `und` (unspecified), and `interval_seconds` to 3600. Intervals must be whole seconds from 60 to 31536000. Use short language tags such as `en` or `zh-CN`. When specified, the language also sets the Accept-Language header.

- `feed` accepts UTF-8 RSS 2.0 and Atom. Entries are listings, even when they include a summary or full text.
- `page` accepts static HTML, XHTML, and plain text. Navigation changes can affect extracted text. QuietOwl does not execute page scripts.
- `json` accepts an array or an object with an `items` array. Supply a `url` or `id` for each item. Optional fields include `title`, `text`, `author`, `published_at`, and `updated_at`. A truthy top-level `has_more` or `next_cursor` marks the result partial. The next page is never fetched automatically.

Preview the [public sample](../examples/public.json) offline. Three requests should produce two tasks.

```sh
python3 -m quietowl plan examples/public.json
```

## Read public sources

Only run these commands after inspecting the manifest. The sample reads the public commit feeds of AIHOT and Agent Reach.

```sh
python3 -m quietowl run examples/public.json --online --db public.db
python3 -m quietowl run examples/public.json --online --db public.db --due
python3 -m quietowl report --db public.db --scope public live.html
```

The second command returns `not_due` for tasks whose interval has not elapsed since the last attempt. It starts no background timer. Omit `--due` for an immediate round. Conditional requests use ETag and Last-Modified when available. HTTP 304 records refer to the last complete response. `raw` follows this reference.

QuietOwl requests uncompressed responses up to 4 MiB, sets a 15-second socket timeout, and does not follow redirects. An HTML report can contain up to 12 MiB of serialized observation data. Prefer streaming `replay` for large datasets.

## Ask for a missing document

The [backfill example](../examples/backfill.py) reads history from standard input and suggests already approved page tasks. The fixture has two reasons to read the same notice. Replay only the initial feed observation to see them merge into one task.

```sh
python3 -m quietowl replay --db demo.db --scope demo --until 2026-06-04T09:02:30+08:00 | python3 examples/backfill.py examples/allowed-demo.json > proposed.json
python3 -m quietowl plan proposed.json
python3 examples/backfill.py examples/allowed-demo.json < observations.jsonl
```

The last command sees the whole history and prints `[]`. This means no follow-up is needed. The example checks for any successful document with the same URL, scope, and language. It makes no judgment about freshness. It never follows links or sends an external request.

## Import an existing Agent Reach result

```sh
python3 -m quietowl import-reach --scope lab --operation video-42-zh --db sample.db < examples/reach-v1.json
python3 -m quietowl replay --scope lab --db sample.db
```

Provide a single trusted v1 JSON object up to 4 MiB on standard input. Choose a stable, nonsecret operation ID that distinguishes channel, action, target, and language. QuietOwl has no login or account management. The [fixture](../examples/reach-v1.json) contains fictional Chinese subtitles.

## Retries and exit codes

Use the same `--batch` with `run` or `import-reach` to resume an interrupted round. Supply a nonblank batch ID. Already committed tasks reuse their original outcome, including errors, without invoking the reader again. Omit the flag for a new attempt. To reinterpret retained bytes without a new attempt, use the [Python reparse API](../packages/acquisition/README.md#external-readers-and-offline-parsing). Exit code 0 means the command completed, 1 means a collection returned partial data or an error, and 2 indicates an argument, input, or local operation error. A simulated timeout in the offline demo is expected and leaves the demo exit code at 0.
