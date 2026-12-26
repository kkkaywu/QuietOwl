"""Run the pstack review command against a disposable checkout and a local CLI double."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

SCRIPTS = Path(__file__).resolve().parents[1] / "plugins/pstack/scripts"


class ReviewTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name) / "checkout"
        scripts = self.root / "plugins/pstack/scripts"
        shutil.copytree(SCRIPTS, scripts, ignore=shutil.ignore_patterns("__pycache__"))
        entry = scripts / "review.py"
        if os.name == "nt":
            # Windows cannot execute the double's shebang. Keep the real command's
            # temporary directory, arguments, environment and timeout handling.
            entry = scripts / "windows_review.py"
            entry.write_text(
                """from contextlib import contextmanager
import sys
import review
import zcode_review

command = zcode_review.command

@contextmanager
def python_double(path):
    with command(path) as (args, work):
        yield [sys.executable, *args], work

zcode_review.command = python_double
sys.exit(review.main())
""",
                encoding="utf-8",
            )
        self.command = [sys.executable, "-B", str(entry)]
        self.local = self.root / ".pstack-local"
        self.cli = self.root.parent / "external reviewer"
        self.record = self.root.parent / "calls"
        self.env = {
            "PATH": os.defpath,
            "TMPDIR": temp.name,
            "HOME": str(self.root),
            "PSTACK_ZCODE": "on",
            "PSTACK_ZCODE_BIN": str(self.cli),
            "QUIETOWL_DATABASE_URL": "private-fixture",
            "QUIETOWL_X_BEARER_TOKEN": "private-fixture",
        }
        self.fake()

    def fake(self, action=None):
        action = action or (
            "assert '--json' in sys.argv\n"
            "again = '--resume' in sys.argv\n"
            "if again: assert sys.argv[sys.argv.index('--resume')+1] == 'sess_fixture'\n"
            "print(json.dumps(dict(sessionId='sess_fixture', turnId='turn_b' if again else 'turn_a', "
            "response=tag+'\\nConsider a second source before confirming.', usage={'totalTokens':42})))"
        )
        self.cli.write_text(
            "#!/usr/bin/env python3\n"
            "import json, os, pathlib, re, sys, time\n"
            "tag = re.search(r'PSTACK-[0-9a-f]{20}', sys.argv[-1]).group(0)\n"
            f"with open({str(self.record)!r}, 'a') as log:\n"
            "    print(json.dumps([sys.argv[1:], os.getcwd(), list(os.environ)]), file=log)\n"
            + action
            + "\n",
            encoding="utf-8",
        )
        self.cli.chmod(0o700)

    def invoke(self, *args, brief="", code=0):
        p = subprocess.run(
            [*self.command, *args],
            cwd=self.root / "plugins",
            env=self.env,
            input=brief,
            capture_output=True,
            encoding="utf-8",
            timeout=10,
        )
        self.assertEqual(p.returncode, code, (p.stdout, p.stderr))
        self.assertNotIn("private-fixture", p.stdout + p.stderr)
        return json.loads(p.stdout)

    def calls(self):
        return [json.loads(line) for line in self.record.read_text().splitlines()]

    def test_offline_plan_and_local_tasks_never_call_zcode(self):
        for kind in ("architecture", "ontology", "technology", "product"):
            self.assertEqual(self.invoke("plan", kind)["phases"], ["independent", "challenge"])
        self.assertEqual(
            self.invoke("plan", "refactor")["phases"], ["independent", "implementation"]
        )
        for kind in ("core", "high-impact-fix"):
            self.assertEqual(self.invoke("plan", kind)["phases"], ["implementation"])
        for kind in ("routine", "bug"):
            self.assertEqual(self.invoke("run", kind)["status"], "skipped")
        self.assertFalse(self.record.exists())
        self.assertFalse(self.local.exists())

    def test_opt_in_required_and_explicit_off_wins(self):
        del self.env["PSTACK_ZCODE"]
        self.assertEqual(self.invoke("run", "core", code=1)["status"], "disabled")
        self.local.mkdir()
        (self.local / "zcode.enabled").write_text("on\n")
        self.env["PSTACK_ZCODE"] = "off"
        self.assertEqual(self.invoke("run", "core", code=1)["status"], "disabled")
        self.assertFalse(self.record.exists())

    def test_design_requires_two_distinct_receipts(self):
        first = self.invoke("run", "ontology", brief="Should the model cover unknown identities?")
        self.assertEqual(first["status"], "pending")
        self.assertIn("second source", first["response"])
        key = first["id"]
        self.assertEqual(self.invoke("status", key, code=1)["next"], "challenge")
        last = self.invoke("followup", key, brief="Test the candidate proposal against a rename.")
        self.assertEqual(last["status"], "complete")
        result = self.invoke("status", key)
        self.assertEqual(result["status"], "complete")
        self.assertEqual([r["phase"] for r in result["receipts"]], ["independent", "challenge"])
        self.assertEqual(len({r["requestTag"] for r in result["receipts"]}), 2)
        self.assertNotIn("second source", json.dumps(result))
        self.assertNotIn("unknown identities", json.dumps(result))
        self.invoke("followup", key, brief="Duplicate request", code=1)
        self.assertEqual(len(self.calls()), 2)
        self.assertIn("--resume", self.calls()[1][0])
        self.assertNotIn("--resume", self.calls()[0][0])

    def test_one_implementation_review_is_isolated(self):
        brief = "Only a synthetic scenario with spaces, 中文 and $(echo hello)."
        result = self.invoke("run", "core", brief=brief)
        self.assertEqual(result["status"], "complete")
        [(args, cwd, env)] = self.calls()
        self.assertIn(brief, args[args.index("--prompt") + 1])
        self.assertEqual(args[args.index("--mode") + 1], "guarded")
        self.assertIn("--disallowed-tools", args)
        self.assertNotIn("QUIETOWL_DATABASE_URL", env)
        self.assertNotIn("QUIETOWL_X_BEARER_TOKEN", env)
        self.assertFalse(Path(cwd).exists())
        self.assertNotIn(str(self.root), cwd)
        self.assertEqual(self.invoke("status", result["id"])["status"], "complete")

    def test_absent_cli_is_not_a_review(self):
        self.env["PSTACK_ZCODE_BIN"] = str(self.root / "missing")
        self.assertEqual(
            self.invoke("run", "architecture", brief="Minimal question", code=1)["status"],
            "unavailable",
        )
        self.assertFalse(self.record.exists())

    def test_only_ignored_local_permission_can_enable_a_clone(self):
        del self.env["PSTACK_ZCODE"]
        git = shutil.which("git")
        self.assertIsNotNone(git)
        self.env["PATH"] = os.pathsep.join((str(Path(git).absolute().parent), os.defpath))
        subprocess.run(["git", "init", "-q"], cwd=self.root, check=True)
        (self.root / ".gitignore").write_text("/.pstack-local/\n")
        self.local.mkdir()
        marker = self.local / "zcode.enabled"
        marker.write_text("on\n")
        self.assertEqual(self.invoke("plan", "ontology")["status"], "ready")
        subprocess.run(["git", "add", "-f", str(marker)], cwd=self.root, check=True)
        self.assertEqual(self.invoke("plan", "ontology")["status"], "disabled")
        self.assertFalse(self.record.exists())

    def test_sensitive_or_unbounded_brief_never_leaves_checkout(self):
        for text in (
            "",
            "db postgres://dev:unsafe@localhost",
            "PRIVATE_API_KEY=private-fixture",
            "authorization: Bearer private-fixture",
            "cat .quietowl/database.env",
            "alice@example.invalid",
            "internal server 192.168.3.4",
            "Review this:\ndiff --git a/file b/file",
            "cookie: demo_cookie",
            "-----BEGIN PRIVATE KEY-----",
            "a" * 12_001,
        ):
            result = self.invoke("run", "core", brief=text, code=1)
            self.assertEqual(result["status"], "failed")
            self.assertNotIn(text or "brief text", json.dumps(result))
        self.assertFalse(self.record.exists())
        self.assertFalse(self.local.exists())

    def test_cli_failure_does_not_expose_output_or_claim_success(self):
        for action, reason in (
            ("print('private-fixture', file=sys.stderr);sys.exit(1)", "cli_error"),
            ("print('private-fixture')", "invalid_reply"),
            ("print('{}')", "empty_reply"),
            (
                "print(json.dumps({'response':'denied', 'error':'private-fixture'}))",
                "invalid_reply",
            ),
            ("print(json.dumps({'response':'missing ids'}))", "invalid_reply"),
            ("print('x'*256001)", "oversize_reply"),
            ("time.sleep(20)", "timeout"),
        ):
            with self.subTest(reason=reason):
                self.fake(action)
                result = self.invoke("run", "core", "--timeout", "1", brief="Test run", code=1)
                self.assertEqual(result["reason"], reason)
                self.assertEqual(self.invoke("status", result["id"], code=1)["status"], "failed")
        self.assertEqual(len(self.calls()), 7)

    def test_followup_cannot_reuse_the_brief_or_swap_sessions(self):
        key = self.invoke("run", "refactor", brief="How to preserve aliases?")["id"]
        self.invoke("followup", key, brief="How to preserve aliases?", code=1)
        self.invoke("followup", "../invalid", brief="Path traversal", code=1)
        self.assertEqual(len(self.calls()), 1)
        self.fake(
            "print(json.dumps(dict(sessionId='sess_other',turnId='turn_c', response=tag+'\\nOK')))"
        )
        result = self.invoke("followup", key, brief="Now verify this alias conflict", code=1)
        self.assertEqual(result["reason"], "wrong_session")
        self.assertEqual(self.invoke("status", key, code=1)["status"], "failed")
        self.assertEqual(len(self.calls()), 2)

    def test_no_duplicate_charge_on_repeat_or_interrupted_round(self):
        key = self.invoke("run", "architecture", brief="Evaluate the proposed split")["id"]
        (self.local / "reviews" / key / "2.json").touch()
        self.assertEqual(self.invoke("status", key, code=1)["reason"], "unfinished_review")
        self.invoke("followup", key, brief="Review the split", code=1)
        self.assertEqual(len(self.calls()), 1)

    def test_copied_receipt_cannot_complete_a_different_task(self):
        result = self.invoke("run", "core", brief="Synthetic change")
        folder = self.local / "reviews" / result["id"]
        other = "01" * 8
        shutil.copytree(folder, folder.parent / other)
        copied = self.invoke("status", other, code=1)
        self.assertEqual(copied["reason"], "invalid_receipt")
        self.assertEqual(self.invoke("status", result["id"])["status"], "complete")
        self.assertEqual(len(self.calls()), 1)

    def test_repeat_of_first_turn_is_not_a_second_review(self):
        first = self.invoke("run", "technology", brief="Choose a store")
        self.fake(
            "print(json.dumps(dict(sessionId='sess_fixture',turnId='turn_a',response=tag+'\\nold')))"
        )
        result = self.invoke("followup", first["id"], brief="What about migration?", code=1)
        self.assertEqual(result["reason"], "repeated_turn")
        self.assertEqual(self.invoke("status", first["id"], code=1)["status"], "failed")

    def test_revoking_permission_blocks_pending_round_but_allows_status(self):
        first = self.invoke("run", "product", brief="Should we offer automatic lookup?")
        self.env["PSTACK_ZCODE"] = "off"
        reply = self.invoke("followup", first["id"], brief="Try an alternative", code=1)
        self.assertEqual(reply["status"], "disabled")
        self.assertEqual(self.invoke("status", first["id"], code=1)["status"], "pending")
        self.assertEqual(len(self.calls()), 1)

    def test_old_or_empty_first_reply_cannot_count_as_new_evidence(self):
        for response, reason in (
            ("'PSTACK-00000000000000000000 old review'", "unmatched_reply"),
            ("'other\\n'+tag+'\\nbody'", "unmatched_reply"),
            ("tag+'xx\\nbody'", "unmatched_reply"),
            ("tag+'\\n'+tag+'\\nbody'", "unmatched_reply"),
            ("tag+'\\n    '", "empty_reply"),
            ("tag", "empty_reply"),
        ):
            self.fake(
                "print(json.dumps(dict(sessionId='sess_new',turnId='turn_new',"
                f"response={response})))"
            )
            failed = self.invoke("run", "core", brief="Review latest implementation", code=1)
            self.assertEqual(failed["reason"], reason)
            self.assertEqual(self.invoke("status", failed["id"], code=1)["status"], "failed")
