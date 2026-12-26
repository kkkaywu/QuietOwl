"""A caller starts one synchronous polling round. There is no background timer."""

from datetime import datetime, timedelta

from .ledger import batch_receipt, checkpoint, instant, receipt, record
from .transport import fetch
from .types import Task, batch_id, request_id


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
        rid = request_id(r.get("ref"))
        interval = r.get("interval_seconds", 3600)
        if rid in ids:
            raise ValueError("Each ref must be a unique nonempty string")
        if type(interval) is not int or not 60 <= interval <= 31536000:
            raise ValueError("interval_seconds must be an integer from 60 to 31536000")
        ids.add(rid)
        task = Task(
            r.get("kind"), r.get("target"), r.get("scope", "public"), r.get("language", "und")
        )
        if task.external:
            raise ValueError("Import external results through their connector")
        job = jobs.setdefault(task, {"refs": [], "interval": interval})
        job["refs"].append(rid)
        job["interval"] = min(job["interval"], interval)
    return jobs


def run(db, rows, *, due_only=False, batch=None, acquire=fetch, observed=None, reader=None):
    """Single local worker. A batch ID denotes one logical round across all tasks."""
    batch = batch_id(batch)
    for task, job in group(rows).items():
        existing = batch_receipt(db, task, batch)
        if existing:
            yield {"seq": existing["seq"], "status": existing["status"], "reused": True}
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
            reader=reader,
        )
        yield {**receipt(db, seq), "request_ids": job["refs"], "batch": batch}
