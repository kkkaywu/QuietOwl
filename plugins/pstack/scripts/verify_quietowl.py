"""Exercise QuietOwl's public CLI and tests without live sources or a user database."""

import json
from pathlib import Path
import subprocess
import sys
import tempfile


def project_root():
    # A plugin can run from its checkout or from the Codex plugin cache.
    for start in (Path(__file__).resolve().parent, Path.cwd().resolve()):
        for candidate in (start, *start.parents):
            if (
                (candidate / "plugins/pstack/plugin.json").is_file()
                and (candidate / "quietowl/__main__.py").is_file()
                and (candidate / "tests/test_cli.py").is_file()
            ):
                return candidate
    raise SystemExit("Run this check from the QuietOwl checkout.")


ROOT = project_root()


def quietowl(*args):
    return subprocess.check_output(
        [sys.executable, "-B", "-m", "quietowl", *args], cwd=ROOT, encoding="utf-8"
    )


def check(condition, message):
    if not condition:
        raise SystemExit(message)


def main():
    subprocess.run(
        [sys.executable, "-B", "-m", "unittest", "discover", "-s", "tests"],
        cwd=ROOT,
        check=True,
    )
    plan = json.loads(quietowl("plan", "examples/public.json"))
    check((plan["intents"], plan["operations"]) == (3, 2), "Unexpected public example plan")

    with tempfile.TemporaryDirectory(prefix="quietowl-pstack-") as folder:
        db = Path(folder) / "demo.db"
        report = Path(folder) / "preview.html"
        quietowl("demo", "--db", db, "--report", report)
        html = report.read_text(encoding="utf-8")
        check("QuietOwl" in html and "__CAPTURE_DATA__" not in html, "Incomplete demo report")

        replay = ("replay", "--db", db, "--scope", "demo")
        output = quietowl(*replay)
        rows = [json.loads(line) for line in output.splitlines()]
        check(len(rows) == 6, "Expected six demo observations")
        check(all(row["format"] == "capture/v1" for row in rows), "Unexpected capture format")
        check(rows[3]["items"][0]["delta"] == "changed", "Missing correction at observation 4")
        last = rows[-1]
        check(last["status"] == "error" and last["problem"] == "TIMEOUT", "Missing timeout")
        quietowl("demo", "--db", db)
        check(quietowl(*replay) == output, "Running the demo again changed the replay")

    print("OK — 3 intents, 2 operations, HTML report, 6 stable capture/v1 rows, correction, timeout")


if __name__ == "__main__":
    main()
