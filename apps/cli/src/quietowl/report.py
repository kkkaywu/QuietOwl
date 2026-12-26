"""Portable inspection report, with no external resources or active links."""

from pathlib import Path
from .acquisition import canonical


def render(receipts, demo=True):
    if not receipts:
        raise ValueError("No observations found in this scope")
    data = canonical({"demo": demo, "receipts": receipts})
    if len(data.encode()) > 12 * 1024 * 1024:
        raise ValueError("Report data exceeds 12 MiB. Use replay to export smaller batches.")
    safe = data.replace("<", r"\u003c").replace(">", r"\u003e").replace("&", r"\u0026")
    return (
        Path(__file__)
        .with_name("report.html")
        .read_text(encoding="utf-8")
        .replace("__CAPTURE_DATA__", safe)
    )
