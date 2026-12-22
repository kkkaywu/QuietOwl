"""Map a retained response to versioned representations. No HTTP or DB calls."""

import json
import re
from html.parser import HTMLParser
from urllib.parse import urljoin
from xml.etree import ElementTree as ET

from .types import address, Batch, Item, canonical


def clean(value):
    if isinstance(value, str):
        return value.strip() or None
    return None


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


def link(raw, base=""):
    if not clean(raw):
        return None
    try:
        return address(urljoin(base, raw.strip()))
    except ValueError:
        return None


def assign(batch, *, url, native, namespace, ref, facet, **fields):
    locator = url
    if not locator and type(native) in (str, int) and str(native).strip():
        locator = "native:" + canonical([namespace, str(native)])
    if not locator:
        batch.gaps.append(ref + ":missing_identity")
        return
    batch.items.append(Item(locator=locator, url=url, facet=facet, ref=ref, **fields))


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


class Reader(HTMLParser):
    SKIP = {"style", "script", "template", "noscript", "svg", "head"}
    BLOCKS = {"p", "div", "article", "section", "br", "li", "h1", "h2", "h3", "tr"}

    def __init__(self):
        super().__init__()
        self.title, self.body, self.links = [], [], []
        self.meta, self.hidden = {}, []
        self.in_title = False

    def handle_starttag(self, tag, attrs):
        props = dict(attrs)
        if tag == "title":
            self.in_title = True
        if tag in self.SKIP:
            self.hidden.append(tag)
        if tag == "meta":
            self.meta[props.get("property") or props.get("name")] = props.get("content")
        if not self.hidden and tag == "a" and props.get("href"):
            self.links.append(props["href"])
        if not self.hidden and tag in self.BLOCKS:
            self.body.append("\n")

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False
        if self.hidden and tag == self.hidden[-1]:
            self.hidden.pop()
        if not self.hidden and tag in self.BLOCKS:
            self.body.append("\n")

    def handle_data(self, data):
        if self.in_title:
            self.title.append(data)
        elif not self.hidden:
            self.body.append(data)


def page(task, response):
    # A plain-text changelog may quote literal HTML, e.g. removed tags.
    if response.media_type == "text/plain":
        body = clean(response.payload.decode(response.charset))
        if not body:
            return Batch(coverage="no_readable_text", gaps=["missing_body"])
        item = Item(task.target, "document", task.target, text=body, ref="document")
        return Batch([item], "static_page", provider={"media_type": "text/plain"})
    p = Reader()
    p.feed(response.payload.decode(response.charset))
    p.close()
    body = "\n".join(" ".join(x.split()) for x in "".join(p.body).splitlines() if x.strip())
    if not body:
        return Batch(coverage="no_readable_text", gaps=["missing_body"])
    item = Item(
        task.target,
        "document",
        task.target,
        clean("".join(p.title)),
        clean(p.meta.get("author")),
        body,
        clean(p.meta.get("article:published_time")),
        clean(p.meta.get("article:modified_time")),
        "document",
        {"links": [u for u in (link(a, task.target) for a in p.links) if u]},
    )
    return Batch([item], "static_page")


def structured(task, response):
    data = json.loads(response.payload.decode("utf-8-sig"))
    if sensitive(data):
        return Batch(coverage="none", error="SENSITIVE_FIELD")
    reach = task.kind == "reach"
    facet = "listing"
    out = Batch(coverage="result_window")
    if reach:
        if (
            not isinstance(data, dict)
            or type(data.get("schema_version")) is not int
            or data["schema_version"] != 1
            or type(data.get("ok")) is not bool
        ):
            raise ValueError("Unsupported Agent Reach format")
        out.provider = {k: clean(data.get(k)) for k in ("channel", "action", "backend")}
        if not data["ok"]:
            code = (data.get("error") or {}).get("code", "")
            out.error = (
                code
                if isinstance(code, str) and re.fullmatch("[A-Z_]{1,60}", code)
                else "REACH_ERROR"
            )
            out.coverage = "none"
            return out
        op = out.provider["action"]
        if not op or not out.provider["channel"]:
            raise ValueError("Missing channel or action")
        facet = {
            "read": "document",
            "subtitle": "subtitle",
            "transcribe": "transcript",
            "comments": "comment",
            "search": "listing",
            "hot": "listing",
        }.get(op, "action:" + op)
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
        source = out.provider.get("channel") or task.target
        url = link(row.get("url"), "" if reach else task.target)
        # Comments on a video can share the same URL; do not replace the video.
        if facet == "comment":
            if native is None:
                out.gaps.append(ref + ":missing_comment_id")
                continue
            facet_i = "comment:" + str(native)
        else:
            facet_i = facet
        if facet in ("subtitle", "transcript") and not clean(row.get("text")):
            out.gaps.append(ref + ":missing_text")
            continue
        if facet == "document" and not clean(row.get("text")):
            out.gaps.append(ref + ":missing_body")
            facet_i = "metadata"
        elif facet == "document" and out.provider.get("channel") in ("bilibili", "youtube"):
            facet_i = "metadata"
        assign(
            out,
            url=url,
            native=native,
            namespace=source,
            ref=ref,
            facet=facet_i,
            title=clean(row.get("title")),
            text=clean(row.get("text")),
            published=clean(row.get("published_at")),
            updated=clean(row.get("updated_at")),
            author=clean(row.get("author")),
            attributes={"native_id": native, "language": clean(raw.get("lang"))},
        )
    return out


READERS = {"feed": feed, "page": page, "json": structured, "reach": structured}


def parse(task, response):
    try:
        batch = READERS[task.kind](task, response)
        canonical(batch.provider).encode()
        unique, conflicts = {}, set()
        for item in batch.items:
            key = item.locator, item.facet, item.attributes.get("language") or task.language
            body = canonical(item.fields()).encode()
            canonical(item.attributes).encode()
            if key in unique:
                if body != unique[key][0]:
                    batch.gaps.append(item.ref + ":identity_conflict")
                    conflicts.add(key)
            else:
                unique[key] = (body, item)
        batch.items = [item for key, (_, item) in unique.items() if key not in conflicts]
        if batch.gaps:
            batch.coverage = "partial"
        return batch
    except (ET.ParseError, ValueError, TypeError, LookupError, RecursionError, AttributeError):
        return Batch(coverage="none", error="INVALID_PAYLOAD")
