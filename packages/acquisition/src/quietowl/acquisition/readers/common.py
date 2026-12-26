"""Shared locator and field normalization for the built-in readers."""

from urllib.parse import urljoin

from ..types import Item, address, canonical


def clean(value):
    if isinstance(value, str):
        return value.strip() or None
    return None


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
