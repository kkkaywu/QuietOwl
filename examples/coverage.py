"""Read capture/v1 from stdin. Report only collection coverage, with no database access."""

import json
import sys
from collections import Counter


def coverage(rows):
    status = Counter()
    intents = 0
    attempts = 0
    issues = []
    for r in rows:
        if r["format"] != "capture/v1":
            raise ValueError("Unsupported record format")
        attempts += 1
        intents += len(r["request_ids"])
        status[r["status"]] += 1
        if r["status"] in ("partial", "error"):
            issues.append([r["seq"], r["problem"] or r["gaps"]])
    return {
        "request_count": intents,
        "attempt_count": attempts,
        "shared_reads_saved": intents - attempts,
        "statuses": dict(status),
        "exceptions": issues,
    }


if __name__ == "__main__":
    print(json.dumps(coverage(json.loads(x) for x in sys.stdin if x.strip()), ensure_ascii=False))
