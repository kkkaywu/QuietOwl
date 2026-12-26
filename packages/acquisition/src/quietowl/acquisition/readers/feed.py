"""RSS 2.0 and Atom feed windows."""

import re
from xml.etree import ElementTree as ET

from ..types import Batch
from .common import assign, clean, link


def local_name(tag):
    return tag.rsplit("}", 1)[-1]


def child_text(entry, *names):
    for name in names:
        for child in entry:
            if local_name(child.tag) == name:
                text = clean("".join(child.itertext()))
                if text:
                    return text
    return None


def feed(task, response):
    # Keep the XML bytes for original markup. Accept UTF-8 RSS2 and Atom.
    raw = response.payload.decode("utf-8-sig")
    if re.search(r"<!\s*(?:DOCTYPE|ENTITY)", raw, re.I) or "\x00" in raw:
        raise ValueError("Feeds with DTDs are unsupported")
    root = ET.fromstring(raw)
    atom = local_name(root.tag) == "feed"
    if atom:
        container = root
    elif local_name(root.tag) == "rss":
        container = next((x for x in root if local_name(x.tag) == "channel"), None)
    else:
        raise ValueError("Expected RSS or Atom")
    if container is None:
        raise ValueError("Missing channel")
    name = "entry" if atom else "item"
    out = Batch(coverage="feed_window")
    entries = [x for x in container if local_name(x.tag) == name]
    for i, row in enumerate(entries):
        native = child_text(row, "id", "guid")
        if atom:
            raw_url = next(
                (
                    x.get("href")
                    for x in row
                    if local_name(x.tag) == "link" and x.get("rel", "alternate") == "alternate"
                ),
                None,
            )
        else:
            raw_url = child_text(row, "link")
        url = link(raw_url, task.target) or link(native)
        author = child_text(row, "creator", "author")
        if atom:
            author = next(
                (child_text(x, "name") for x in row if local_name(x.tag) == "author"), None
            )
        assign(
            out,
            url=url,
            native=native,
            namespace=task.target,
            ref=f"{name}[{i}]",
            facet="listing",
            title=child_text(row, "title"),
            author=author,
            text=child_text(row, "encoded", "content", "summary", "description"),
            published=child_text(row, "published", "pubDate"),
            updated=child_text(row, "updated"),
            attributes={"native_id": native},
        )
    return out
