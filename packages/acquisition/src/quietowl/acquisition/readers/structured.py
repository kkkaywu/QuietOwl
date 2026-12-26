"""Reusable support for JSON item lists."""

import json
import re

from ..types import Batch
from .common import assign, clean, link


def sensitive(data):
    """Reject common structured secret fields. Only import trusted public data."""
    if isinstance(data, dict):
        return any(
            re.fullmatch(
                r"authorization|(?:set[-_]?)?cookies?|(?:access[-_]?|refresh[-_]?)?token|password|api[-_]?key|client[-_]?secret",
                key,
                re.I,
            )
            or sensitive(v)
            for key, v in data.items()
        )
    if isinstance(data, list):
        return any(sensitive(v) for v in data)
    if isinstance(data, str):
        return bool(
            re.search(r"[?&](?:token|access_token|api.?key|secret|password|signature)=", data, re.I)
        )
    return False


def structured(task, response):
    data = json.loads(response.payload.decode("utf-8-sig"))
    if sensitive(data):
        return Batch(coverage="none", error="SENSITIVE_FIELD")
    return read_items(
        data, Batch(coverage="result_window"), namespace=task.target, base=task.target
    )


def read_items(data, out, *, namespace, base="", classify=None):
    """Normalize a JSON list. A connector may choose a facet or skip a row."""
    rows = data if isinstance(data, list) else data.get("items") if isinstance(data, dict) else None
    if not isinstance(rows, list):
        raise ValueError("Missing list of items")
    if isinstance(data, dict) and (data.get("has_more") or data.get("next_cursor")):
        out.gaps.append("more_pages")
    for i, row in enumerate(rows):
        ref = ("items" if isinstance(data, dict) else "") + f"[{i}]"
        if not isinstance(row, dict):
            out.gaps.append(ref + ":bad_item")
            continue
        raw = row.get("raw") if isinstance(row.get("raw"), dict) else {}
        native = row.get("id") if row.get("id") is not None else raw.get("id")
        facet = classify(row, native, ref) if classify else "listing"
        if facet is None:
            continue
        assign(
            out,
            url=link(row.get("url"), base),
            native=native,
            namespace=namespace,
            ref=ref,
            facet=facet,
            title=clean(row.get("title")),
            text=clean(row.get("text")),
            published=clean(row.get("published_at")),
            updated=clean(row.get("updated_at")),
            author=clean(row.get("author")),
            attributes={"native_id": native, "language": clean(raw.get("lang"))},
        )
    return out
