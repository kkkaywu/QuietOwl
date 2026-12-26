"""Exercise delivered commands without accessing web services."""

from contextlib import closing
from pathlib import Path
import json
import subprocess
import sys
import tempfile
import unittest

from quietowl.acquisition import Batch, Item, Reader, Response, Task, connect, record

ROOT = Path(__file__).resolve().parents[1]


class CliTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.out = Path(temp.name)
        self.db = str(self.out / "capture.db")

    def call(self, *args, stdin=b"", status=0, standalone=None):
        entry = ["-m", "quietowl"] if standalone is None else [str(ROOT / "examples" / standalone)]
        prog = subprocess.run(
            [sys.executable, "-B", *entry, *args], cwd=ROOT, input=stdin, capture_output=True
        )
        self.assertEqual(prog.returncode, status, prog.stderr)
        return prog.stdout

    def test_clean_replay(self):
        path = self.out / "show.html"
        self.call("demo", "--db", self.db, "--report", str(path))
        self.assertEqual(path.read_text(encoding="utf8").count("__CAPTURE_DATA__"), 0)
        self.call("demo", "--db", self.db, "--report", str(path), status=2)
        before = Path(self.db).read_bytes()
        lines = self.call("replay", "--db", self.db, "--scope", "demo")
        self.assertEqual(len(lines.splitlines()), 6)
        self.assertEqual(before, Path(self.db).read_bytes())
        out = self.out / "out.bin"
        self.call("raw", "--db", self.db, "--scope", "demo", "4", str(out))
        self.assertIn("new signups", out.read_text(encoding="utf8"))
        self.call("raw", "--db", self.db, "--scope", "demo", "4", str(out), status=2)
        self.assertEqual(before, Path(self.db).read_bytes())

    def test_independent_consumers(self):
        self.call("demo", "--db", self.db)
        lines = self.call("replay", "--db", self.db, "--scope", "demo")
        stats = json.loads(self.call(standalone="coverage.py", stdin=lines))
        diff = json.loads(self.call(standalone="changes.py", stdin=lines))
        self.assertEqual(stats["shared_reads_saved"], 1)
        self.assertEqual(stats["exceptions"], [[6, "TIMEOUT"]])
        self.assertEqual([diff["old"]["seq"], diff["new"]["seq"]], [3, 4])
        self.assertIn("Only new signups", diff["new"]["text"])

    def test_change_consumer_compares_only_matching_representations(self):
        task = Task("page", "https://vendor.example/news")

        def extract(task, response):
            return Batch([Item(task.target, "document", text=response.payload.decode())])

        def summary(task, response):
            return Batch([Item(task.target, "document", text="Short")])

        full = Reader("story", "1", extract, profile="full")
        brief = Reader("story", "1", summary, profile="summary")
        with closing(connect(self.db)) as db:
            for reader in (full, brief, full):
                record(db, task, Response(b"Full text"), "product", reader=reader)
            lines = self.call("replay", "--db", self.db, "--scope", "public")
            self.assertEqual(self.call(standalone="changes.py", stdin=lines), b"")
            record(db, task, Response(b"New text"), "product", reader=full)
        lines = self.call("replay", "--db", self.db, "--scope", "public")
        change = json.loads(self.call(standalone="changes.py", stdin=lines))
        self.assertEqual([change["old"]["seq"], change["new"]["seq"]], [3, 4])

    def test_agent_reach(self):
        result = (ROOT / "examples" / "reach-v1.json").read_bytes()
        for _ in range(2):
            self.call(
                "import-reach",
                "--scope",
                "lab",
                "--db",
                self.db,
                "--operation",
                "subtitles",
                "--batch",
                "fixed",
                stdin=result,
            )
        row = json.loads(self.call("replay", "--scope", "lab", "--db", self.db))
        self.assertEqual(row["items"][0]["facet"], "subtitle")
        report = self.out / "report.html"
        self.call("report", "--scope", "lab", "--db", self.db, str(report))
        self.assertIn("这是说明", report.read_text(encoding="utf8"))

    def test_no_live_requests_without_flag(self):
        m = "examples/public.json"
        preview = json.loads(self.call("plan", m))
        self.assertEqual([preview["intents"], preview["operations"]], [3, 2])
        self.call("run", m, "--db", self.db, status=2)
        self.assertFalse(Path(self.db).exists())

    def test_backfill_keeps_both_purposes_until_document_arrives(self):
        self.call("demo", "--db", self.db)
        allowed = "examples/allowed-demo.json"
        lines = self.call("replay", "--db", self.db, "--scope", "demo")
        listing = lines.splitlines()[0]
        proposed = self.call(allowed, stdin=listing, standalone="backfill.py")
        temp = self.out / "proposed.json"
        temp.write_bytes(proposed)
        plan = json.loads(self.call("plan", str(temp)))
        self.assertEqual([plan["intents"], plan["operations"]], [2, 1])
        self.assertEqual(json.loads(self.call(allowed, stdin=lines, standalone="backfill.py")), [])

    def test_backfill_never_exports_an_unapproved_link_or_changes_scope(self):
        self.call("demo", "--db", self.db)
        row = json.loads(self.call("replay", "--db", self.db, "--scope", "demo").splitlines()[0])

        def candidates(r):
            return json.loads(
                self.call(
                    "examples/allowed-demo.json",
                    stdin=json.dumps(r).encode(),
                    standalone="backfill.py",
                )
            )

        row["spec"]["scope"] = "other"
        self.assertEqual(candidates(row), [])
        row["spec"]["scope"] = "demo"
        row["items"][0]["language"] = "en"
        self.assertEqual(candidates(row), [])
        row["items"][0]["language"] = "und"
        row["items"][0]["url"] = "https://other.example/updates/v1"
        self.assertEqual(candidates(row), [])

    def test_command_name_and_version(self):
        from quietowl import __version__

        self.assertEqual(self.call("--version").decode().strip(), "QuietOwl " + __version__)
        self.assertIn(b"quietowl", self.call("--help"))

    def test_online_flag_requires_full_spelling(self):
        with self.assertRaises(SystemExit) as err:
            from contextlib import redirect_stderr
            import io
            from quietowl.__main__ import arguments

            with redirect_stderr(io.StringIO()):
                arguments(["run", "examples/public.json", "--on"])
        self.assertEqual(err.exception.code, 2)
