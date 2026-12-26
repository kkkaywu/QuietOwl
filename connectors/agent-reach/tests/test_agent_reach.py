"""Exercise the independent connector against the public library API."""

import json
import unittest
from unittest.mock import patch

from quietowl.acquisition import (
    MAX_BYTES,
    Response,
    Task,
    checkpoint,
    connect,
    iter_batches,
    record,
    replay,
)
from quietowl.agent_reach import import_reach

NOTICE = "https://sound.example/updates/v1"


def packet(data):
    return Response(json.dumps(data, ensure_ascii=False).encode())


def reach(op, **item):
    return packet(
        dict(
            schema_version=1,
            ok=True,
            channel="youtube",
            action=op,
            items=[{"url": NOTICE, **item}],
            backend="sample",
            meta={},
            error=None,
        )
    )


class AgentReachTests(unittest.TestCase):
    def setUp(self):
        self.db = connect(":memory:")
        self.addCleanup(self.db.close)
        self.reach = Task("reach", "fixture")

    def add(self, response):
        return import_reach(
            self.db, response.payload, operation=self.reach.target, scope=self.reach.scope
        )

    def history(self):
        return list(replay(self.db, self.reach.scope))

    def test_comment_identity_is_separate_from_video(self):
        self.add(reach("comments", id=42, text="first"))
        self.add(reach("comments", id=43, text="second"))
        self.add(reach("comments", text="unknown"))
        a, b, c = self.history()
        self.assertEqual(a["items"][0]["facet"], "comment:42")
        self.assertEqual(b["items"][0]["facet"], "comment:43")
        self.assertEqual(c["gaps"], ["items[0]:missing_comment_id"])

    def test_video_representations_have_separate_revisions(self):
        for op in ["search", "read", "subtitle", "transcribe"]:
            self.add(reach(op, text="content"))
        facets = [r["items"][0]["facet"] for r in self.history()]
        self.assertEqual(facets, ["listing", "metadata", "subtitle", "transcript"])
        self.assertIsNone(self.history()[-1]["items"][0]["title"])
        self.assertIsNone(self.history()[-1]["items"][0]["published"])

    def test_existing_capture_v1_variants_are_preserved(self):
        self.add(reach("search", text="listed"))
        self.add(reach("subtitle", text="captions"))
        self.assertEqual(
            [row["items"][0]["variant"] for row in self.history()],
            ["reach:fixture", 'reach:["youtube","subtitle","sample"]'],
        )

    def test_incomplete_subtitle(self):
        self.add(reach("subtitle", text=None))
        self.assertEqual(self.history()[0]["status"], "partial")
        self.assertFalse(self.history()[0]["items"])

    def test_reach_failure_is_not_empty(self):
        self.add(
            packet(
                dict(
                    schema_version=1,
                    ok=False,
                    channel="x",
                    action="read",
                    items=[],
                    error={"code": "NEED_LOGIN", "message": "example"},
                )
            ),
        )
        row = self.history()[0]
        self.assertEqual(row["problem"], "NEED_LOGIN")
        self.assertFalse(row["payload_key"])
        self.assertFalse(checkpoint(self.db, self.reach))

    def test_offline_import_reuses_batch_and_reports_status(self):
        args = dict(operation="clip", scope="team", batch="round", ref="video")
        payload = reach("subtitle", text="caption").payload
        with patch("socket.create_connection", side_effect=AssertionError("no network")):
            first = import_reach(self.db, payload, **args)
            self.assertEqual(import_reach(self.db, payload, **args), first)
        self.assertEqual(
            first, {"seq": 1, "status": "ok", "coverage": "result_window", "problem": None}
        )
        self.assertEqual(list(iter_batches(self.db)), [("team", "round")])
        self.assertEqual(next(replay(self.db, "team"))["request_ids"], ["video"])

    def test_oversized_import_leaves_ledger_empty(self):
        with self.assertRaisesRegex(ValueError, "4 MiB"):
            import_reach(self.db, b"x" * (MAX_BYTES + 1), operation="clip", scope="team")
        self.assertEqual(list(iter_batches(self.db)), [])

    def test_invalid_reach(self):
        for item in [{}, {"ok": True, "schema_version": 2, "items": []}]:
            self.add(packet(item))
        self.assertTrue(all(r["status"] == "error" for r in self.history()))

    def test_credential_field(self):
        self.add(reach("read", text="data", raw={"api_key": "example"}))
        self.assertEqual(self.history()[0]["problem"], "SENSITIVE_FIELD")
        self.assertFalse(self.history()[0]["payload_key"])

    def test_two_renderers_same_document(self):
        record(self.db, Task("page", NOTICE), Response(b"<p>A</p>"), ["direct"])
        self.add(
            packet(
                dict(
                    schema_version=1,
                    ok=True,
                    channel="web",
                    action="read",
                    items=[dict(text="excerpt", url=NOTICE)],
                    backend="other",
                )
            ),
        )
        record(self.db, Task("page", NOTICE), Response(b"<p>A</p>"), ["direct"])
        self.assertEqual(
            [r["items"][0]["delta"] for r in self.history()], ["new", "new", "unchanged"]
        )
