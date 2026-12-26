"""Synthetic fixtures. Never requires a network connection."""

import json
from .acquisition import Response, iter_batches, replay, run
from .agent_reach import import_reach


NOTICE = "https://sound.example/updates/v1"
FEED = "https://sound.example/feed"
COPY = "https://weekly.example/notes/182"
FIRST = "All Flow v1 requests will stop on July 1."
CORRECTED = "Only new signups will stop on July 1. Existing customers can keep using Flow v1."
TITLE = "Changes to the Flow v1 API"


def material(body):
    return (
        "<html><head><title>"
        + TITLE
        + '</title><meta name="author" content="Example Audio">'
        + '<meta property="article:published_time" content="2026-06-04T09:00:00+08:00">'
        + "</head><body><article><p>"
        + body
        + "</p></article></body></html>"
    ).encode()


def sample(db):
    batches = {f"synthetic-{i}" for i in range(1, 7)}
    if any(scope != "demo" or batch not in batches for scope, batch in iter_batches(db)):
        raise ValueError("Choose a separate database for the demo")
    feed = (
        '<rss version="2.0"><channel><title>Example Audio updates</title>'
        f"<item><guid>42</guid><link>{NOTICE}</link><title>{TITLE}</title></item>"
        "</channel></rss>"
    )
    post = {
        "schema_version": 1,
        "ok": True,
        "channel": "web",
        "action": "read",
        "backend": "example",
        "items": [
            {
                "url": COPY,
                "title": "API changes this week",
                "author": "The Weekly",
                "published_at": "2026-06-08",
                "text": f'On June 4, Example Audio announced, "{FIRST}" See {NOTICE}',
                "raw": {"citation": NOTICE},
            }
        ],
        "meta": {"elapsed_ms": 0, "attempts": []},
        "error": None,
    }
    for idx, (stamp, response) in enumerate(
        [
            ("04T09:02", Response(feed.encode(), 200)),
            ("04T09:03", Response(material(FIRST), 200)),
            ("05T09:03", Response(material(FIRST), 200)),
            ("06T10:00", Response(material(CORRECTED), 200)),
            ("08T18:30", Response(json.dumps(post, ensure_ascii=False).encode())),
            ("09T09:03", Response(error="TIMEOUT")),
        ]
    ):
        when = "2026-06-" + stamp + ":00+08:00"
        batch = f"synthetic-{idx + 1}"
        if idx == 4:
            import_reach(
                db,
                response.payload,
                operation="web:read:weekly-182",
                scope="demo",
                ref="industry-weekly",
                batch=batch,
                observed=when,
            )
        else:
            feed_request = idx == 0
            refs = (
                ["find-notices"]
                if feed_request
                else (["vendor-updates", "api-dependency"] if idx == 1 else ["track-notice"])
            )
            rows = [
                {
                    "ref": ref,
                    "kind": "feed" if feed_request else "page",
                    "scope": "demo",
                    "target": FEED if feed_request else NOTICE,
                }
                for ref in refs
            ]
            list(run(db, rows, batch=batch, acquire=lambda task, cp: response, observed=when))
    return list(replay(db, "demo"))
