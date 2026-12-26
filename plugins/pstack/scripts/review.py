"""Route a QuietOwl task to zero, one, or two external reviews. Run from the checkout."""

import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys

from zcode_review import ReviewError, invoke, locate, validate_ids

ROOT = Path(__file__).resolve().parents[3]
LOCAL = ROOT / ".pstack-local"
DESIGN = ("independent", "challenge")
PHASES = {
    "routine": (),
    "bug": (),
    "product": DESIGN,
    "architecture": DESIGN,
    "ontology": DESIGN,
    "technology": DESIGN,
    "refactor": ("independent", "implementation"),
    "core": ("implementation",),
    "high-impact-fix": ("implementation",),
}
SENSITIVE = re.compile(
    r"(?m)^(?:diff --git |@@ -\d+|--- a/|\+\+\+ b/)"
    r"|-----BEGIN [\w ]*PRIVATE KEY-----|://[^/\s]*@|(?:postgres(?:ql)?|file)://"
    r"|(?:/Users/|/home/|[A-Z]:\\Users\\)|\.quietowl/|(?:^|[\s/])\.env\b"
    r"|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b"
    r"|\b(?:(?:127|10)\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))(?:\.\d{1,3}){2}\b"
    r"|\b(?:Bearer\s+\S+|(?:sk-|gh[pousr]_|github_pat_)[\w-]{8,})"
    r"|(?:password|passwd|secret|token|api[_-]?key|authorization|cookie|密码|密钥)"
    r"""["']?\s*[:=]\s*\S""",
    re.IGNORECASE,
)


def enabled():
    setting = os.environ.get("PSTACK_ZCODE")
    if setting is not None:
        return setting == "on"
    marker = LOCAL / "zcode.enabled"
    if LOCAL.is_symlink() or marker.is_symlink() or not marker.is_file():
        return False
    # A tracked file supplied by a checkout cannot grant permission to send data.
    ignored = subprocess.run(
        ["git", "check-ignore", "-q", "--", ".pstack-local/zcode.enabled"],
        cwd=ROOT,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        timeout=5,
    )
    return ignored.returncode == 0 and marker.read_bytes().strip() == b"on"


def brief_from_stdin():
    if sys.stdin.isatty():
        raise ReviewError("brief_required")
    raw = sys.stdin.buffer.read(12_001)
    if len(raw) > 12_000 or b"\x00" in raw:
        raise ReviewError("invalid_brief")
    try:
        brief = raw.decode("utf-8").strip()
    except UnicodeError:
        raise ReviewError("invalid_brief")
    if not brief:
        raise ReviewError("brief_required")
    if SENSITIVE.search(brief):
        raise ReviewError("sensitive_brief")
    return brief


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def report(folder, kind, receipts):
    phases = PHASES[kind]
    if not phases or len(receipts) > len(phases):
        raise ReviewError("invalid_receipt")
    for phase, item in zip(phases, receipts):
        if item.get("id") != folder.name or item["kind"] != kind or item["phase"] != phase:
            raise ReviewError("invalid_receipt")
        if item.get("error"):
            return {"id": folder.name, "kind": kind, "status": "failed", "reason": item["error"]}
        validate_ids(item)
        if not all(
            re.fullmatch("[a-f0-9]{64}", item.get(k, "")) for k in ("responseHash", "briefHash")
        ):
            raise ReviewError("invalid_receipt")
        if item["sessionId"] != receipts[0]["sessionId"]:
            raise ReviewError("wrong_session")
    if len({r["turnId"] for r in receipts}) != len(receipts):
        raise ReviewError("repeated_turn")
    remaining = phases[len(receipts) :]
    return {
        "id": folder.name,
        "kind": kind,
        "status": "pending" if remaining else "complete",
        "next": remaining[0] if remaining else None,
        "receipts": receipts,
    }


def load_review(key):
    if not re.fullmatch("[0-9a-f]{16}", key):
        raise ReviewError("invalid_id")
    folder = LOCAL / "reviews" / key
    if folder.is_symlink() or not folder.is_dir():
        raise ReviewError("unknown_id")
    items = []
    for name in ("1.json", "2.json"):
        path = folder / name
        if path.is_symlink():
            raise ReviewError("invalid_receipt")
        if not path.exists():
            break
        if not path.stat().st_size:
            raise ReviewError("unfinished_review")
        item = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(item, dict):
            raise ReviewError("invalid_receipt")
        items.append(item)
    if not items:
        raise ReviewError("unfinished_review")
    return report(folder, items[0]["kind"], items)


def execute(args):
    previous = []
    if args.action in ("followup", "status"):
        info = load_review(args.id)
        if args.action == "status":
            return info, int(info["status"] != "complete")
        if info["status"] != "pending":
            raise ReviewError("no_pending_round")
        kind, previous = info["kind"], info["receipts"]
    else:
        kind = args.kind
    phases = PHASES[kind]
    plan = {"kind": kind, "phases": phases, "provider": "zcode"}
    if not phases:
        return {**plan, "status": "skipped"}, 0
    if not enabled():
        return {**plan, "status": "disabled"}, int(args.action != "plan")
    path = locate()
    if not path:
        return {**plan, "status": "unavailable"}, int(args.action != "plan")
    if args.action == "plan":
        return {**plan, "status": "ready"}, 0
    if not 1 <= args.timeout <= 1800:
        raise ReviewError("invalid_timeout")
    brief = brief_from_stdin()
    if previous and previous[0]["briefHash"] == digest(brief):
        raise ReviewError("unchanged_brief")
    key = args.id if previous else secrets.token_hex(8)
    folder = LOCAL / "reviews" / key
    if not previous:
        folder.mkdir(mode=0o700, parents=True)
    phase = phases[len(previous)]
    item = {"id": key, "kind": kind, "phase": phase, "briefHash": digest(brief)}
    # Exclusively claim the round before starting a billable process.
    target = folder / f"{len(previous) + 1}.json"
    with target.open("x", encoding="utf-8") as writer:
        try:
            session = previous[0]["sessionId"] if previous else None
            answer, evidence = invoke(path, phase, brief, args.timeout, session)
            if previous and evidence["turnId"] == previous[0]["turnId"]:
                raise ReviewError("repeated_turn")
            item.update(evidence, responseHash=digest(answer))
        except ReviewError as error:
            item["error"] = str(error)
        except OSError:
            item["error"] = "launch_failed"
        item["time"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
        json.dump(item, writer)
    if "error" in item:
        return {"id": key, "kind": kind, "status": "failed", "reason": item["error"]}, 1
    return {**report(folder, kind, previous + [item]), "response": answer}, 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    descriptions = {
        "plan": "Check phases and local readiness without contacting ZCode.",
        "run": "Start a review. Supply an approved summary on standard input.",
        "followup": "Send a new summary on standard input for the pending second round.",
        "status": "Check local receipts. Exit zero only for a complete review.",
    }
    for name, description in descriptions.items():
        cmd = commands.add_parser(name, help=description, description=description)
        if name in ("plan", "run"):
            cmd.add_argument("kind", choices=PHASES)
        else:
            cmd.add_argument("id")
        if name in ("run", "followup"):
            cmd.add_argument("--timeout", type=int, default=600, help="Seconds per round (1–1800)")
    args = parser.parse_args()
    try:
        if LOCAL.is_symlink() or (LOCAL / "reviews").is_symlink():
            raise ReviewError("unsafe_storage")
        result, code = execute(args)
    except ReviewError as error:
        result, code = {"status": "failed", "reason": str(error)}, 1
    except (ValueError, OSError, TypeError, KeyError, subprocess.SubprocessError):
        result, code = {"status": "failed", "reason": "local_review_error"}, 1
    print(json.dumps(result, ensure_ascii=False))
    return code


if __name__ == "__main__":
    sys.exit(main())
