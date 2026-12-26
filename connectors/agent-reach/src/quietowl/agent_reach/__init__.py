"""Offline importer for the Agent Reach v1 wire format."""

import json
import re

from quietowl.acquisition import MAX_BYTES, Batch, Response, Task, canonical, receipt, record
from quietowl.acquisition.readers import clean, read_items, sensitive

__all__ = ["import_reach", "read_reach"]


def read_reach(task, response):
    """Map the external action and its result to comparable capture items."""
    if task.kind != "reach":
        raise ValueError("Expected an external Agent Reach operation")
    data = json.loads(response.payload.decode("utf-8-sig"))
    if sensitive(data):
        return Batch(coverage="none", error="SENSITIVE_FIELD")
    out = Batch(coverage="result_window")
    if (
        not isinstance(data, dict)
        or type(data.get("schema_version")) is not int
        or data["schema_version"] != 1
        or type(data.get("ok")) is not bool
    ):
        raise ValueError("Unsupported Agent Reach format")
    out.provider = {k: clean(data.get(k)) for k in ("channel", "action", "backend")}
    if not data["ok"]:
        error = data.get("error") or {}
        if not isinstance(error, dict):
            raise ValueError("Expected an Agent Reach error object")
        code = error.get("code", "")
        out.error = (
            code if isinstance(code, str) and re.fullmatch("[A-Z_]{1,60}", code) else "REACH_ERROR"
        )
        out.coverage = "none"
        return out
    op = out.provider["action"]
    if not op or not out.provider["channel"]:
        raise ValueError("Missing channel or action")
    out.source_variant = canonical([out.provider["channel"], op, out.provider["backend"]])
    facet = {
        "read": "document",
        "subtitle": "subtitle",
        "transcribe": "transcript",
        "comments": "comment",
        "search": "listing",
        "hot": "listing",
    }.get(op, "action:" + op)

    def classify(row, native, ref):
        if facet == "comment":
            # Comments on a video can share its URL.
            if native is None:
                out.gaps.append(ref + ":missing_comment_id")
                return None
            return "comment:" + str(native)
        if facet in ("subtitle", "transcript") and not clean(row.get("text")):
            out.gaps.append(ref + ":missing_text")
            return None
        if facet == "document":
            if not clean(row.get("text")):
                out.gaps.append(ref + ":missing_body")
                return "metadata"
            if out.provider["channel"] in ("bilibili", "youtube"):
                return "metadata"
        return facet

    return read_items(data, out, namespace=out.provider["channel"], classify=classify)


def import_reach(db, payload, *, operation, scope, ref="reach", batch=None, observed=None):
    """Record an existing Agent Reach result without making a network call."""
    if len(payload) > MAX_BYTES:
        raise ValueError("Input exceeds 4 MiB")
    task = Task("reach", operation, scope)
    seq = record(
        db, task, Response(payload), [ref], batch=batch, observed=observed, reader=read_reach
    )
    result = receipt(db, seq)
    return {key: result[key] for key in ("seq", "status", "problem", "coverage")}
