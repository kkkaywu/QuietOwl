"""Source-specific facts only. No domain entity IDs or relevance scores here."""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field, asdict
from typing import Optional
from urllib.parse import urlsplit, urlunsplit, parse_qsl
from hashlib import sha256
import json
import re
import uuid


HTTP_KINDS = frozenset({"page", "feed", "json"})


def canonical(data):
    return json.dumps(
        data, ensure_ascii=False, allow_nan=False, sort_keys=True, separators=(",", ":")
    )


def digest(data):
    return sha256(data).hexdigest()


def batch_id(value):
    if value is None:
        return uuid.uuid4().hex
    if not isinstance(value, str) or not value.strip():
        raise ValueError("Expected a nonempty batch ID")
    return value


def request_id(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError("Each request ID must be a nonempty string")
    return value


def request_ids(refs):
    if isinstance(refs, str):
        refs = [refs]
    if not isinstance(refs, Iterable) or isinstance(refs, (bytes, Mapping)):
        raise ValueError("Expected a request ID or an iterable of IDs")
    identifiers = {request_id(value) for value in refs}
    if not identifiers:
        raise ValueError("Provide at least one request ID")
    return sorted(identifiers)


def scope_check(value):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", value):
        raise ValueError("Scope must contain 1 to 64 ASCII letters, digits, hyphens or underscores")
    return value


def address(value):
    """Minimize false merges. Do not unwrap redirects or discard query/fragment."""
    if not isinstance(value, str) or not value or any(ch.isspace() for ch in value):
        raise ValueError("Empty URL or unexpected whitespace")
    p = urlsplit(value)
    if (
        p.scheme not in ("http", "https")
        or not p.hostname
        or p.username is not None
        or p.password is not None
        or "\\" in value
    ):
        raise ValueError("Expected an HTTP(S) URL without embedded credentials")
    port = p.port
    host = p.hostname.lower()
    if ":" in host:
        host = "[" + host + "]"
    if port is not None and (p.scheme, port) not in (("https", 443), ("http", 80)):
        host += ":" + str(port)
    return urlunsplit((p.scheme, host, p.path or "/", p.query, p.fragment))


@dataclass(frozen=True)
class Task:
    kind: str
    target: str
    scope: str = "public"
    language: str = "und"

    def __post_init__(self):
        scope_check(self.scope)
        if not isinstance(self.language, str) or not re.fullmatch(
            "[a-zA-Z0-9-]{1,40}", self.language
        ):
            raise ValueError("Expected a short language tag")
        if not isinstance(self.target, str) or not self.target.strip():
            raise ValueError("Missing URL or operation ID")
        if not isinstance(self.kind, str) or not re.fullmatch("[a-z][a-z0-9_-]{0,63}", self.kind):
            raise ValueError("Expected a short lowercase source kind")
        if not self.external:
            url = address(self.target)
            p = urlsplit(url)
            if p.scheme != "https" or p.fragment:
                raise ValueError("Use an HTTPS URL without a fragment")
            if any(
                re.search(r"token|api.?key|secret|password|signature|authorization|^key$", k, re.I)
                for k, _ in parse_qsl(p.query, keep_blank_values=True)
            ):
                raise ValueError("Remove credentials from the URL")
            object.__setattr__(self, "target", url)

    @property
    def external(self):
        """capture/v1 uses an operation ID for externally fetched results."""
        return self.kind not in HTTP_KINDS

    @property
    def key(self):
        return digest(canonical(asdict(self)).encode())


@dataclass
class Response:
    payload: bytes = b""
    code: Optional[int] = None
    etag: Optional[str] = None
    modified: Optional[str] = None
    error: Optional[str] = None
    charset: str = "utf-8"
    media_type: Optional[str] = None


@dataclass
class Item:
    locator: str  # platform URI, or source-local native ID
    facet: str  # listing / document / subtitle / ...
    url: Optional[str] = None
    title: Optional[str] = None
    author: Optional[str] = None
    text: Optional[str] = None
    published: Optional[str] = None
    updated: Optional[str] = None
    ref: Optional[str] = None  # position within the captured payload
    attributes: dict = field(default_factory=dict)

    def fields(self):
        # Per-observation metadata (counts, list position) is kept separately.
        return {k: v for k, v in asdict(self).items() if k not in ("ref", "attributes")}


@dataclass
class Batch:
    items: list = field(default_factory=list)
    coverage: str = "response"
    gaps: list = field(default_factory=list)
    provider: dict = field(default_factory=dict)
    error: Optional[str] = None
    source_variant: Optional[str] = None
