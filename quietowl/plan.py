"""A caller starts one synchronous polling round. There is no background timer."""

from datetime import datetime, timedelta
from urllib.request import Request, HTTPRedirectHandler, build_opener
from urllib.error import HTTPError, URLError
from http.client import HTTPException
import socket
import uuid

from . import __version__
from .ledger import instant, checkpoint, record
from .types import Response, Task

MAX_BYTES = 4 * 1024 * 1024


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def fetch(task, cp):
    """Explicit, operator-supplied public HTTPS addresses. Do not follow links."""
    if task.kind == "reach":
        raise ValueError("Use import-reach with standard input")
    headers = {"User-Agent": f"QuietOwl/{__version__}", "Accept-Encoding": "identity"}
    if task.language != "und":
        headers["Accept-Language"] = task.language
    for src, dst in (("etag", "If-None-Match"), ("modified", "If-Modified-Since")):
        if cp.get(src):
            headers[dst] = cp[src]
    try:
        with build_opener(NoRedirect).open(
            Request(task.target, headers=headers), timeout=15
        ) as res:
            raw = res.read(MAX_BYTES + 1)
            if len(raw) > MAX_BYTES:
                return Response(code=res.status, error="TOO_LARGE")
            if res.headers.get("Content-Encoding", "identity").lower() != "identity":
                return Response(code=res.status, error="UNSUPPORTED_ENCODING")
            if task.kind == "page" and res.headers.get_content_type() not in (
                "text/html",
                "application/xhtml+xml",
                "text/plain",
            ):
                return Response(code=res.status, error="NOT_HTML_OR_TEXT")
            return Response(
                payload=raw,
                code=res.status,
                etag=res.headers.get("ETag"),
                modified=res.headers.get("Last-Modified"),
                charset=res.headers.get_content_charset() or "utf-8",
                media_type=res.headers.get_content_type(),
            )
    except HTTPError as e:
        # urllib surfaces valid conditional responses through HTTPError.
        try:
            if e.code == 304 and e.headers:
                return Response(
                    code=304,
                    etag=e.headers.get("ETag"),
                    modified=e.headers.get("Last-Modified"),
                )
            return Response(code=e.code)
        finally:
            e.close()
    except (socket.timeout, TimeoutError):
        return Response(error="TIMEOUT")
    except (URLError, OSError, HTTPException, ValueError) as e:
        if isinstance(getattr(e, "reason", None), socket.timeout):
            return Response(error="TIMEOUT")
        return Response(error="REQUEST_FAILED")


def group(rows):
    """Group equivalent operations; keep every consumer ID and use the shortest interval."""
    if not isinstance(rows, list) or not rows:
        raise ValueError("Expected a nonempty JSON array of tasks")
    jobs, ids = {}, set()
    for r in rows:
        if not isinstance(r, dict) or set(r) - {
            "ref",
            "kind",
            "target",
            "scope",
            "language",
            "interval_seconds",
        }:
            raise ValueError("Expected a task object with known fields")
        rid = r.get("ref")
        interval = r.get("interval_seconds", 3600)
        if not isinstance(rid, str) or not rid.strip() or rid in ids:
            raise ValueError("Each ref must be a unique nonempty string")
        if type(interval) is not int or not 60 <= interval <= 31536000:
            raise ValueError("interval_seconds must be an integer from 60 to 31536000")
        ids.add(rid)
        task = Task(
            r.get("kind"), r.get("target"), r.get("scope", "public"), r.get("language", "und")
        )
        if task.kind == "reach":
            raise ValueError("Use import-reach for Agent Reach data")
        job = jobs.setdefault(task, {"refs": [], "interval": interval})
        job["refs"].append(rid)
        job["interval"] = min(job["interval"], interval)
    return jobs


def run(db, rows, *, due_only=False, batch=None, acquire=fetch, observed=None):
    """Single local worker. A batch ID denotes one logical round across all tasks."""
    batch = batch or uuid.uuid4().hex
    for task, job in group(rows).items():
        receipt = db.execute(
            "SELECT seq,status FROM attempt WHERE task=? AND batch=?", (task.key, batch)
        ).fetchone()
        if receipt:
            yield {"seq": receipt["seq"], "status": receipt["status"], "reused": True}
            continue
        cp = checkpoint(db, task)
        if due_only:
            last = db.execute(
                "SELECT observed FROM attempt WHERE task=? ORDER BY seq DESC LIMIT 1", (task.key,)
            ).fetchone()
            now = datetime.fromisoformat(instant(observed))
            if last and now < datetime.fromisoformat(last[0]) + timedelta(seconds=job["interval"]):
                yield {"status": "not_due", "request_ids": job["refs"]}
                continue
        res = acquire(task, cp)
        seq = record(
            db,
            task,
            res,
            job["refs"],
            batch=batch,
            observed=observed,
            expected_base=cp.get("base_seq"),
        )
        row = db.execute(
            "SELECT seq,status,code,problem,coverage FROM attempt WHERE seq=?", (seq,)
        ).fetchone()
        yield {**dict(row), "request_ids": job["refs"], "batch": batch}
