"""Single-writer capture ledger. Fetch outside the transaction, commit a complete receipt."""

from dataclasses import asdict
from datetime import datetime, timezone
import json
from pathlib import Path
import sqlite3

from ._version import __version__
from .readers import parse
from .types import Batch, Response, Task, batch_id, canonical, digest, request_ids, scope_check

SCHEMA = """
CREATE TABLE IF NOT EXISTS task(
  k TEXT PRIMARY KEY, spec TEXT NOT NULL, scope TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS payload(
  scope TEXT NOT NULL, fingerprint TEXT NOT NULL, body BLOB NOT NULL,
  PRIMARY KEY(scope,fingerprint));
CREATE TABLE IF NOT EXISTS attempt(
  seq INTEGER PRIMARY KEY, task TEXT NOT NULL REFERENCES task(k), batch TEXT NOT NULL,
  observed TEXT NOT NULL, status TEXT NOT NULL, request_ids TEXT NOT NULL,
  code INTEGER, problem TEXT, coverage TEXT NOT NULL, gaps TEXT NOT NULL,
  payload_key TEXT, base_seq INTEGER REFERENCES attempt(seq), parser TEXT NOT NULL,
  provider TEXT NOT NULL, charset TEXT NOT NULL, UNIQUE(task,batch));
CREATE TABLE IF NOT EXISTS checkpoint(
  task TEXT PRIMARY KEY REFERENCES task(k), base_seq INTEGER NOT NULL REFERENCES attempt(seq),
  etag TEXT, modified TEXT, checked TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS revision(
  id INTEGER PRIMARY KEY, scope TEXT NOT NULL, locator TEXT NOT NULL,
  facet TEXT NOT NULL, language TEXT NOT NULL, variant TEXT NOT NULL, fingerprint TEXT NOT NULL,
  fields TEXT NOT NULL, first_seq INTEGER NOT NULL REFERENCES attempt(seq),
  UNIQUE(scope,locator,facet,language,variant,fingerprint));
CREATE TABLE IF NOT EXISTS sighting(
  seq INTEGER NOT NULL REFERENCES attempt(seq), position INTEGER NOT NULL,
  rev INTEGER NOT NULL REFERENCES revision(id), delta TEXT NOT NULL, ref TEXT, attributes TEXT NOT NULL,
  PRIMARY KEY(seq,position));
CREATE INDEX IF NOT EXISTS by_rev ON sighting(rev,seq);
CREATE INDEX IF NOT EXISTS by_task ON attempt(task,seq);
CREATE INDEX IF NOT EXISTS by_scope ON task(scope);
PRAGMA user_version=1;
"""


def clock():
    return datetime.now(timezone.utc)


def instant(value=None):
    dt = datetime.fromisoformat(value.replace("Z", "+00:00")) if value else clock()
    if dt.tzinfo is None:
        raise ValueError("Include a time zone in the timestamp")
    return dt.astimezone(timezone.utc).isoformat(timespec="microseconds")


def connect(path, readonly=False):
    if readonly:
        path = Path(path).resolve().as_uri() + "?mode=ro"
    db = sqlite3.connect(path, timeout=10, uri=readonly)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    version = db.execute("PRAGMA user_version").fetchone()[0]
    tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    owned = {"task", "payload", "attempt", "checkpoint", "revision", "sighting"}
    if version == 1 and "variant" not in {r[1] for r in db.execute("PRAGMA table_info(revision)")}:
        db.close()
        raise ValueError("Use a database created with this version of QuietOwl")
    if version not in (0, 1) or (readonly and version != 1) or (version == 1 and tables != owned):
        db.close()
        raise ValueError("Incompatible database format")
    if not readonly:
        if version == 0 and tables:
            db.close()
            raise ValueError("Choose an empty database for QuietOwl")
        db.executescript(SCHEMA)
    return db


def iter_batches(db):
    """Yield the scope and batch of each stored attempt without reading payloads."""
    for row in db.execute("SELECT t.scope,a.batch FROM attempt a JOIN task t ON a.task=t.k"):
        yield row["scope"], row["batch"]


def checkpoint(db, task):
    row = db.execute("SELECT * FROM checkpoint WHERE task=?", (task.key,)).fetchone()
    return dict(row) if row else {}


def comparison_variant(task, item, batch, seq, custom):
    """Partition revision history without changing the shared fetch key."""
    if item.facet == "listing":
        variant = task.kind + ":" + task.target
    elif task.external:
        variant = task.kind + ":" + (batch.source_variant or task.target)
    else:
        variant = task.kind
    if not custom:
        return variant
    provider = batch.provider
    name = provider.get("reader")
    if name is None:
        if task.external and batch.source_variant is not None:
            return variant
        return "@anonymous:" + str(seq)
    if "profile" in provider:
        key = ["profile", provider["profile"]]
    else:
        key = ["version", provider.get("reader_version")]
    return "@reader:" + canonical([variant, name, *key])


def store_item(db, task, seq, pos, item, variant):
    language = item.attributes.get("language") or task.language
    identity = (task.scope, item.locator, item.facet, str(language), variant)
    previous = db.execute(
        """
        SELECT r.id,r.fingerprint FROM revision r JOIN sighting s ON s.rev=r.id
        WHERE scope=? AND locator=? AND facet=? AND language=? AND variant=?
        ORDER BY s.seq DESC,s.position DESC LIMIT 1""",
        identity,
    ).fetchone()
    data = canonical(item.fields())
    fingerprint = digest(data.encode())
    written = db.execute(
        """INSERT INTO revision
        (scope,locator,facet,language,variant,fingerprint,fields,first_seq) VALUES(?,?,?,?,?,?,?,?)
        ON CONFLICT(scope,locator,facet,language,variant,fingerprint) DO NOTHING""",
        (*identity, fingerprint, data, seq),
    )
    if written.rowcount:
        rev, delta = written.lastrowid, "changed" if previous else "new"
    else:
        rev = db.execute(
            """SELECT id FROM revision WHERE scope=? AND locator=?
              AND facet=? AND language=? AND variant=? AND fingerprint=?""",
            (*identity, fingerprint),
        ).fetchone()[0]
        delta = "unchanged" if previous and previous["id"] == rev else "reappeared"
    db.execute(
        "INSERT INTO sighting VALUES(?,?,?,?,?,?)",
        (seq, pos, rev, delta, item.ref, canonical(item.attributes)),
    )


def batch_receipt(db, task, batch):
    return db.execute(
        "SELECT seq,status FROM attempt WHERE task=? AND batch=?", (task.key, batch)
    ).fetchone()


def receipt(db, seq):
    """Read the outcome of a committed attempt, without its payload or items."""
    row = db.execute(
        "SELECT seq,status,code,problem,coverage FROM attempt WHERE seq=?", (seq,)
    ).fetchone()
    if row is None:
        raise ValueError("No such observation")
    return dict(row)


def record(db, task, response, refs, *, batch=None, observed=None, expected_base=None, reader=None):
    """Exactly one logical receipt per (request group, batch) for idempotent writes."""
    refs = request_ids(refs)
    batch = batch_id(batch)
    old = batch_receipt(db, task, batch)
    if old:
        return old["seq"]
    observed = instant(observed)
    status = "error"
    raw = response.payload
    parsed = Batch(coverage="none", error=response.error)
    if not response.error:
        if response.code == 304:
            parsed = Batch(coverage="previous_response")
            status = "not_modified"
        elif response.code is not None and response.code != 200:
            parsed.error = "HTTP_" + str(response.code)
        else:
            parsed = parse(task, response, reader=reader)
            if response.media_type:
                parsed.provider = dict(parsed.provider, media_type=response.media_type)
            if not parsed.error:
                status = "partial" if parsed.gaps else ("ok" if parsed.items else "empty")
    with db:
        db.execute("BEGIN IMMEDIATE")
        old = batch_receipt(db, task, batch)
        if old:
            return old["seq"]
        db.execute(
            "INSERT OR IGNORE INTO task VALUES(?,?,?)",
            (task.key, canonical(asdict(task)), task.scope),
        )
        cp = checkpoint(db, task)
        base = cp.get("base_seq")
        if status == "not_modified" and (
            not base or expected_base != base or not (cp.get("etag") or cp.get("modified"))
        ):
            parsed = Batch(coverage="none", error="UNMATCHED_304")
            status = "error"
        latest = db.execute(
            "SELECT observed FROM attempt WHERE task=? ORDER BY seq DESC LIMIT 1", (task.key,)
        ).fetchone()
        if latest and observed < latest[0]:
            raise ValueError("Observation times must be chronological for each task")
        ptr = None
        if (
            raw
            and status != "not_modified"
            and not response.error
            and response.code in (200, None)
            and (not task.external or not parsed.error)
            and parsed.error != "SENSITIVE_FIELD"
        ):
            ptr = digest(raw)
            db.execute("INSERT OR IGNORE INTO payload VALUES(?,?,?)", (task.scope, ptr, raw))
        seq = db.execute(
            """INSERT INTO attempt
          (task,batch,observed,status,request_ids,code,problem,coverage,gaps,payload_key,
           base_seq,parser,provider,charset) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                task.key,
                batch,
                observed,
                status,
                canonical(refs),
                response.code,
                parsed.error,
                parsed.coverage,
                canonical(parsed.gaps),
                ptr,
                base if status == "not_modified" else None,
                __version__,
                canonical(parsed.provider),
                response.charset,
            ),
        ).lastrowid
        for pos, item in enumerate(parsed.items):
            variant = comparison_variant(task, item, parsed, seq, reader is not None)
            store_item(db, task, seq, pos, item, variant)
        if status in ("ok", "empty", "not_modified"):
            same = status == "not_modified"
            db.execute(
                """INSERT INTO checkpoint VALUES(?,?,?,?,?)
                ON CONFLICT(task) DO UPDATE SET base_seq=excluded.base_seq,etag=excluded.etag,
                modified=excluded.modified,checked=excluded.checked""",
                (
                    task.key,
                    base if same else seq,
                    (response.etag or cp.get("etag")) if same else response.etag,
                    (response.modified or cp.get("modified")) if same else response.modified,
                    observed,
                ),
            )
        return seq


def replay(db, scope, *, after=0, until=None):
    """Read complete receipts in commit order, never touching a source."""
    scope_check(scope)
    limit = instant(until) if until else "9999-12-31T23:59:59.999999+00:00"
    rows = db.execute(
        """SELECT a.seq,a.task,a.batch,a.observed,a.status,a.request_ids,a.code,a.problem,
             a.coverage,a.gaps,a.payload_key,a.base_seq,a.parser,a.provider,a.charset,t.spec
      FROM attempt a JOIN task t ON t.k=a.task
      WHERE t.scope=? AND a.seq>? AND a.observed<=? ORDER BY a.seq""",
        (scope, after, limit),
    )
    for r in rows:
        out = dict(r)
        out["format"] = "capture/v1"
        for key in ("request_ids", "gaps", "provider", "spec"):
            out[key] = json.loads(out[key])
        out["items"] = []
        items = db.execute(
            """SELECT s.rev,s.delta,s.ref,s.attributes,r.fields,
            r.fingerprint,r.language,r.variant,r.first_seq FROM sighting s JOIN revision r ON s.rev=r.id
            WHERE s.seq=? ORDER BY s.position""",
            (r["seq"],),
        )
        for i in items:
            d = dict(i)
            fields = json.loads(d.pop("fields"))
            d["attributes"] = json.loads(d["attributes"])
            out["items"].append({**d, **fields})
        yield out


def _retained(db, scope, seq):
    row = db.execute(
        """SELECT p.body,p.fingerprint,t.spec,b.code,b.charset,b.provider FROM attempt a
       JOIN task t ON a.task=t.k JOIN attempt b ON b.seq=coalesce(a.base_seq,a.seq)
       JOIN payload p ON p.scope=t.scope AND b.payload_key=p.fingerprint
       WHERE t.scope=? AND a.seq=? AND b.task=a.task""",
        (scope_check(scope), seq),
    ).fetchone()
    if not row:
        raise ValueError("No raw payload for this observation in this scope")
    if digest(row["body"]) != row["fingerprint"]:
        raise ValueError("Payload integrity check failed")
    return row


def raw_bytes(db, scope, seq):
    """Resolve a 304 through its actual successful base response."""
    return _retained(db, scope, seq)["body"]


def reparse(db, scope, seq, *, reader=None):
    """Interpret stored bytes offline without changing history or the polling checkpoint."""
    row = _retained(db, scope, seq)
    response = Response(
        row["body"],
        row["code"],
        charset=row["charset"],
        media_type=json.loads(row["provider"]).get("media_type"),
    )
    return parse(Task(**json.loads(row["spec"])), response, reader=reader)
