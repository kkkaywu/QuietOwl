# QuietOwl acquisition

A Python 3.9+ library for collecting and replaying evidence using only the
standard library and SQLite. It can be installed independently from the CLI.

```sh
python3 -m pip install ./packages/acquisition
```

Two applications can request the same page in one round. The collector reads
it once and keeps both request IDs. This example supplies the response locally.

```python
from contextlib import closing
from quietowl.acquisition import Response, connect, replay, run

page = {"kind": "page", "target": "https://vendor.example/notice"}
requests = [dict(page, ref="vendor"), dict(page, ref="product")]

def offline(task, checkpoint):
    return Response(b"<p>Version 2 is available.</p>", code=200)

with closing(connect(":memory:")) as db:
    results = list(run(db, requests, batch="first", acquire=offline))
    assert len(results) == 1
    row = next(replay(db, "public"))
    assert row["request_ids"] == ["product", "vendor"]
    print(row["items"][0]["text"])
```

- `group` plans reads without network access. Iterating `run` without a custom
  `acquire` function will contact the supplied HTTPS targets.
- `record` stores a `Task` and a `Response`. Supply a `reader` callback for
  external formats, such as the optional `quietowl-agent-reach` connector.
- `replay` returns capture/v1 dictionaries in commit order. `raw_bytes` looks up
  retained bytes by scope and sequence number.

Use trusted public sources only. A scope separates datasets within a local
database and provides no access control. See the
[record contract](https://github.com/kkkaywu/QuietOwl/tree/main/contracts/capture).

## External readers and offline parsing

An external operation needs a stable kind and a nonsecret operation ID.
Supply a reader explicitly. The following example uses only this package.

```python
from contextlib import closing
from quietowl.acquisition import Batch, Item, Reader, Response, Task, connect, record, reparse, replay

def read_catalog(task, response):
    sku, description = response.payload.decode(response.charset).split("\t", 1)
    return Batch([Item("sku:" + sku, "description", text=description)])

catalog = Reader("catalog", "1.0", read_catalog, profile="description")
task = Task("catalog", "catalog:fixture-42")
with closing(connect(":memory:")) as db:
    seq = record(db, task, Response(b"42\tRed"), "product", batch="first", reader=catalog)
    assert reparse(db, "public", seq, reader=catalog).items[0].text == "Red"
    assert len(list(replay(db, "public"))) == 1
```

- Use a lowercase kind matching `[a-z][a-z0-9_-]{0,63}`. The HTTPS kinds
  `feed`, `page` and `json` are reserved. For external operations with comparable
  output, a connector can share a stable `Batch.source_variant`. Listings
  always keep their target.
- Pass a single request ID or an iterable of nonblank IDs. A repeated task and
  batch returns the original sequence number, even on failure. Supply a new
  batch for a new observation.
- `Reader(name, version, read)` separates histories by name and implementation
  version. Set `profile` to describe comparable output across compatible versions.
  Change it when the configuration changes what the fields mean. A callback
  can also provide `provider["reader"]`, `reader_version` and `profile` directly.
  Without a reader name or an explicit external source variant each observation
  starts a separate history.
- Return `Batch(error="REJECTED")` for an unusable result. A failed batch
  contributes no items. Return usable items with `gaps` for a partial result.
  Invalid payloads can raise `ValueError`. A reader's `TypeError` propagates
  to the caller.
- `reparse` reads the stored payload or the base of a matching HTTP 304. It
  returns an in-memory `Batch` without adding observations or revisions. A
  missing payload or incorrect scope raises `ValueError`. Pass the desired
  reader again, especially for external content.
