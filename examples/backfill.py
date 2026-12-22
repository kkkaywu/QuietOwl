"""Suggest a first document read only for an explicit list of permitted tasks.

No network, database, or imports from the collector. No target is copied from
received content. This checks missing documents, not freshness or relevance.
"""

import argparse
import json
from pathlib import Path
import sys


def propose(rows, allowed):
    if not isinstance(allowed, list) or not all(
        isinstance(r, dict)
        and r.get("kind") == "page"
        and isinstance(r.get("target"), str)
        and isinstance(r.get("ref"), str)
        for r in allowed
    ):
        raise ValueError("Expected an allowlist of page tasks")
    known = {(r.get("scope", "public"), r["target"], r.get("language", "und")) for r in allowed}
    listed, complete = set(), set()
    for row in rows:
        if row["format"] != "capture/v1":
            raise ValueError("Unsupported record format")
        if row["status"] not in ("ok", "partial"):
            continue
        for item in row["items"]:
            key = (row["spec"]["scope"], item["url"], item["language"])
            if key not in known:
                continue
            if item["facet"] == "listing":
                listed.add(key)
            if row["status"] == "ok" and item["facet"] == "document" and item["text"]:
                complete.add(key)
    missing = listed - complete
    return [
        r
        for r in allowed
        if (r.get("scope", "public"), r["target"], r.get("language", "und")) in missing
    ]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Suggest approved pages that appeared in listings but have no saved body"
    )
    parser.add_argument("allowed", type=Path)
    args = parser.parse_args()
    try:
        proposals = propose(
            (json.loads(x) for x in sys.stdin if x.strip()),
            json.loads(args.allowed.read_text(encoding="utf-8")),
        )
        print(json.dumps(proposals, ensure_ascii=False, indent=2))
    except (ValueError, KeyError, TypeError, OSError) as exc:
        parser.error(str(exc))
