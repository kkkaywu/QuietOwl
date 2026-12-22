"""Local CLI. Only 'run --online' can issue network requests."""

import argparse
from contextlib import closing
import json
import os
from pathlib import Path
import sqlite3
import sys
from . import __version__
from .types import Task, Response, canonical
from .ledger import connect, record, replay, raw_bytes
from .plan import MAX_BYTES, group, run
from .demo import sample


def arguments(argv=None):
    parser = argparse.ArgumentParser(
        prog="quietowl",
        description="QuietOwl captures public sources and replays their history offline.",
        allow_abbrev=False,
    )
    parser.add_argument("--version", action="version", version=f"QuietOwl {__version__}")
    commands = parser.add_subparsers(required=True, dest="command")
    for name, help_text in [
        ("plan", "Preview a manifest and merge equivalent reads offline"),
        ("run", "Fetch one round of approved public HTTPS sources"),
        ("import-reach", "Read one Agent Reach v1 object from standard input"),
        ("replay", "Write observations as JSON Lines in commit order"),
        ("report", "Create a self-contained HTML report for one scope"),
        ("raw", "Save the original bytes of one observation to a new file"),
        ("demo", "Replay a fictional six-observation example offline"),
    ]:
        p = commands.add_parser(name, help=help_text, description=help_text, allow_abbrev=False)
        if name != "plan":
            p.add_argument("--db", default="demo.db" if name == "demo" else "capture.db")
        if name in ("run", "plan"):
            p.add_argument("manifest", type=Path)
        if name in ("run", "import-reach"):
            p.add_argument("--batch", help="Reuse this ID to resume the same logical round")
        if name == "run":
            p.add_argument(
                "--online",
                action="store_true",
                required=True,
                help="Allow network requests for this round",
            )
            p.add_argument("--due", action="store_true", help="Skip tasks that are not due yet")
        if name == "import-reach":
            p.add_argument(
                "--operation",
                required=True,
                help="Stable operation ID, e.g. youtube-subtitle-42-zh",
            )
            p.add_argument("--ref", default="reach")
        if name in ("replay", "raw", "import-reach", "report"):
            p.add_argument("--scope", required=True, help="Select a dataset, e.g. public")
        if name == "replay":
            p.add_argument(
                "--after",
                type=int,
                default=0,
                help="Return observations after this sequence number",
            )
            p.add_argument("--until", help="Inclusive ISO 8601 observation time with time zone")
        if name == "raw":
            p.add_argument("seq", type=int)
        if name in ("report", "raw"):
            p.add_argument("destination", type=Path)
        if name == "demo":
            p.add_argument("--report", type=Path, help="Create an HTML demo at a new path")
    return parser.parse_args(argv)


def execute(args):
    cmd = args.command
    if cmd in ("plan", "run"):
        rows = json.loads(args.manifest.read_text(encoding="utf-8"))
        jobs = group(rows)
        if cmd == "plan":
            print(
                canonical(
                    {
                        "intents": len(rows),
                        "operations": len(jobs),
                        "jobs": [{**job, **vars(t)} for t, job in jobs.items()],
                    }
                )
            )
            return 0
    if cmd == "demo" and args.report and args.report.exists():
        raise ValueError("Report exists. Choose a new path.")
    with closing(connect(args.db, readonly=cmd in ("replay", "raw", "report"))) as db:
        if cmd == "run":
            failed = False
            for result in run(db, rows, due_only=args.due, batch=args.batch):
                print(canonical(result))
                failed |= result["status"] in ("partial", "error")
            return int(failed)
        if cmd == "import-reach":
            raw = sys.stdin.buffer.read(MAX_BYTES + 1)
            if len(raw) > MAX_BYTES:
                raise ValueError("Input exceeds 4 MiB")
            task = Task("reach", args.operation, args.scope)
            seq = record(db, task, Response(raw), [args.ref], batch=args.batch)
            row = db.execute(
                "SELECT seq,status,problem,coverage FROM attempt WHERE seq=?", (seq,)
            ).fetchone()
            print(canonical(dict(row)))
            return int(row["status"] in ("partial", "error"))
        if cmd == "replay":
            for row in replay(db, args.scope, after=args.after, until=args.until):
                print(canonical(row))
        if cmd == "report":
            from .report import render

            report = render(list(replay(db, args.scope)), demo=False)
            with args.destination.open("x", encoding="utf-8") as target:
                target.write(report)
        if cmd == "raw":
            data = raw_bytes(db, args.scope, args.seq)
            with args.destination.open("xb") as target:
                target.write(data)
        if cmd == "demo":
            other = db.execute("""SELECT 1 FROM attempt a JOIN task t ON a.task=t.k
                     WHERE t.scope!='demo' OR a.batch NOT GLOB 'synthetic-[1-6]' LIMIT 1""").fetchone()
            if other:
                raise ValueError("Choose a separate database for the demo")
            receipts = sample(db)
            if args.report:
                from .report import render

                report = render(receipts)
                with args.report.open("x", encoding="utf-8") as f:
                    f.write(report)
            for row in receipts:
                print(
                    row["seq"],
                    row["observed"],
                    row["status"],
                    ", ".join(f"{i['facet']} #{i['rev']} {i['delta']}" for i in row["items"])
                    or row["problem"]
                    or "—",
                )
    return 0


def main(argv=None):
    args = arguments(argv)
    previous_mask = os.umask(0o077)
    try:
        return execute(args)
    except (ValueError, OSError, sqlite3.Error) as exc:
        print("quietowl: error:", exc, file=sys.stderr)
        return 2
    finally:
        os.umask(previous_mask)


if __name__ == "__main__":
    sys.exit(main())
