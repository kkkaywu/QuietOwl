"""Read approved public HTTPS targets with bounded responses and no redirects."""

from urllib.request import Request, HTTPRedirectHandler, build_opener
from urllib.error import HTTPError, URLError
from http.client import HTTPException
import socket

from ._version import __version__
from .types import Response

MAX_BYTES = 4 * 1024 * 1024


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def fetch(task, cp):
    """Explicit, operator-supplied public HTTPS addresses. Do not follow links."""
    if task.external:
        raise ValueError("External operation IDs are not HTTPS targets")
    headers = {"User-Agent": f"QuietOwl/{__version__}", "Accept-Encoding": "identity"}
    if task.language != "und":
        headers["Accept-Language"] = task.language
    for src, dst in (("etag", "If-None-Match"), ("modified", "If-Modified-Since")):
        if cp.get(src):
            headers[dst] = cp[src]
    try:
        with build_opener(NoRedirect).open(
            Request(task.target, headers=headers), timeout=15
        ) as res:
            raw = res.read(MAX_BYTES + 1)
            if len(raw) > MAX_BYTES:
                return Response(code=res.status, error="TOO_LARGE")
            if res.headers.get("Content-Encoding", "identity").lower() != "identity":
                return Response(code=res.status, error="UNSUPPORTED_ENCODING")
            if task.kind == "page" and res.headers.get_content_type() not in (
                "text/html",
                "application/xhtml+xml",
                "text/plain",
            ):
                return Response(code=res.status, error="NOT_HTML_OR_TEXT")
            return Response(
                payload=raw,
                code=res.status,
                etag=res.headers.get("ETag"),
                modified=res.headers.get("Last-Modified"),
                charset=res.headers.get_content_charset() or "utf-8",
                media_type=res.headers.get_content_type(),
            )
    except HTTPError as e:
        # urllib surfaces valid conditional responses through HTTPError.
        try:
            if e.code == 304 and e.headers:
                return Response(
                    code=304,
                    etag=e.headers.get("ETag"),
                    modified=e.headers.get("Last-Modified"),
                )
            return Response(code=e.code)
        finally:
            e.close()
    except (socket.timeout, TimeoutError):
        return Response(error="TIMEOUT")
    except (URLError, OSError, HTTPException, ValueError) as e:
        if isinstance(getattr(e, "reason", None), socket.timeout):
            return Response(error="TIMEOUT")
        return Response(error="REQUEST_FAILED")
