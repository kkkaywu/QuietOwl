"""Static HTML and plain-text documents."""

from html.parser import HTMLParser

from ..types import Batch, Item
from .common import clean, link


class _PageParser(HTMLParser):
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
    p = _PageParser()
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
