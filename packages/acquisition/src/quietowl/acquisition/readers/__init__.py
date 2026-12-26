"""Map a retained response to versioned representations without HTTP or storage."""

from dataclasses import dataclass, replace
from typing import Callable, Optional
from xml.etree import ElementTree as ET

from ..types import Batch, Item, Response, Task, canonical
from .common import clean
from .feed import feed
from .page import page
from .structured import read_items, sensitive, structured

__all__ = ["Reader", "clean", "parse", "read_items", "sensitive"]

READERS = {"feed": feed, "page": page, "json": structured}


def _provider(batch):
    if not isinstance(batch, Batch) or not isinstance(batch.provider, dict):
        raise TypeError("A reader must return a Batch with a provider mapping")
    return batch.provider


@dataclass(frozen=True)
class Reader:
    """Declare who parsed a response and which versions produce comparable output."""

    name: str
    version: str
    read: Callable[[Task, Response], Batch]
    profile: Optional[str] = None

    def __post_init__(self):
        if not callable(self.read):
            raise TypeError("Expected a reader function")
        labels = [self.name, self.version]
        if self.profile is not None:
            labels.append(self.profile)
        if any(not isinstance(label, str) or not label.strip() for label in labels):
            raise ValueError("Reader identity fields must be nonempty strings")

    def __call__(self, task, response):
        return self._identify(self.read(task, response))

    def _identify(self, result):
        provider = dict(_provider(result), reader=self.name, reader_version=self.version)
        if self.profile is None:
            provider.pop("profile", None)
        else:
            provider["profile"] = self.profile
        return replace(result, provider=provider)


def _item_data(task, item):
    if not isinstance(item, Item) or not isinstance(item.attributes, dict):
        raise TypeError("Expected an Item with an attributes mapping")
    fields = item.fields()
    language = item.attributes.get("language")
    for value in (*fields.values(), item.ref, language):
        if value is not None and not isinstance(value, str):
            raise TypeError("Expected text or None for item fields, ref and language")
    if not item.locator or not item.facet:
        raise TypeError("An item needs a locator and facet")
    canonical(item.attributes).encode()
    return (item.locator, item.facet, language or task.language), canonical(fields).encode()


def _normalize(task, batch):
    provider = _provider(batch)
    if not isinstance(batch.coverage, str):
        raise TypeError("Expected coverage to be a string")
    if not isinstance(batch.gaps, list) or not all(isinstance(gap, str) for gap in batch.gaps):
        raise TypeError("Expected a list of gap descriptions")
    if batch.source_variant is not None and (
        not isinstance(batch.source_variant, str) or not batch.source_variant.strip()
    ):
        raise TypeError("Expected a nonempty source variant")
    canonical(provider).encode()
    for field in ("reader", "reader_version", "profile"):
        if field in provider:
            label = provider[field]
            if not isinstance(label, str) or not label.strip():
                raise TypeError(f"Expected a nonempty string for provider.{field}")
    if batch.error is not None:
        if not isinstance(batch.error, str) or not batch.error.strip():
            raise TypeError("Expected a nonempty error code")
        return replace(batch, items=[], coverage="none")
    gaps = list(batch.gaps)
    unique, conflicts = {}, set()
    for position, item in enumerate(batch.items):
        key, body = _item_data(task, item)
        if key not in unique:
            unique[key] = (body, item)
        elif body != unique[key][0]:
            ref = item.ref or f"items[{position}]"
            gaps.append(ref + ":identity_conflict")
            conflicts.add(key)
    items = [item for key, (_, item) in unique.items() if key not in conflicts]
    return replace(batch, items=items, gaps=gaps, coverage="partial" if gaps else batch.coverage)


def parse(task, response, *, reader=None):
    """Validate and deduplicate output from a built-in or caller-supplied reader."""
    builtin = reader is None
    if builtin:
        reader = READERS.get(task.kind)
        if reader is None:
            raise ValueError(f"Supply a reader for external task kind {task.kind!r}")
    try:
        result = reader(task, response)
        return _normalize(task, result)
    except (ET.ParseError, ValueError, RecursionError, LookupError) as error:
        if isinstance(error, LookupError) and not builtin:
            raise
        failed = Batch(coverage="none", error="INVALID_PAYLOAD")
        return reader._identify(failed) if isinstance(reader, Reader) else failed
