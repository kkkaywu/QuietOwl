"""A second, independent consumer. Compare text within one locator and language."""

import json
import sys


def changes(rows):
    last = {}
    for row in rows:
        if row["format"] != "capture/v1":
            raise ValueError("Unsupported record format")
        if row["status"] != "ok":
            continue
        for item in row["items"]:
            if item["facet"] != "document" or not item["text"]:
                continue
            key = (row["spec"]["scope"], item["locator"], item["language"], item["variant"])
            previous = last.get(key)
            if previous and previous["text"] != item["text"]:
                yield {
                    "locator": item["locator"],
                    "old": previous,
                    "new": {"seq": row["seq"], "text": item["text"]},
                }
            last[key] = {"seq": row["seq"], "text": item["text"]}


if __name__ == "__main__":
    for change in changes(json.loads(x) for x in sys.stdin if x.strip()):
        print(json.dumps(change, ensure_ascii=False))
