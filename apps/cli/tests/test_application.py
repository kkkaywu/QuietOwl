"""The CLI demo and report use the same acquisition API as other applications."""

from contextlib import closing
import json
import unittest
from unittest.mock import patch

from quietowl.acquisition import Response, Task, connect, record, reparse, replay
from quietowl.agent_reach import read_reach
from quietowl.demo import sample, NOTICE, FIRST, CORRECTED
from quietowl.report import render


class ApplicationTests(unittest.TestCase):
    def setUp(self):
        self.db = connect(":memory:")
        self.addCleanup(self.db.close)

    def test_demo(self):
        rows = sample(self.db)
        self.assertEqual([r["status"] for r in rows], ["ok"] * 5 + ["error"])
        self.assertEqual([r["items"][0]["rev"] for r in rows[:-1]], [1, 2, 2, 3, 4])
        self.assertEqual(sum(len(r["request_ids"]) for r in rows), 7)
        self.assertEqual(sample(self.db), rows)
        self.assertNotEqual(rows[3]["items"][0]["locator"], rows[4]["items"][0]["locator"])
        self.assertEqual(rows[0]["items"][0]["locator"], rows[1]["items"][0]["locator"])

    def test_demo_keeps_existing_data_separate(self):
        for scope, batch in [("public", "synthetic-1"), ("demo", "synthetic-11")]:
            with self.subTest(scope=scope, batch=batch), closing(connect(":memory:")) as db:
                record(db, Task("page", NOTICE, scope), Response(b"private"), ["user"], batch=batch)
                with self.assertRaisesRegex(ValueError, "separate database"):
                    sample(db)
                self.assertEqual([r["batch"] for r in replay(db, scope)], [batch])

    def test_raw_reparse_offline(self):
        rows = sample(self.db)
        with patch("socket.create_connection", side_effect=AssertionError("no network")):
            for row in rows[:5]:
                reader = read_reach if row["spec"]["kind"] == "reach" else None
                decoded = reparse(self.db, "demo", row["seq"], reader=reader)
                for item, stored in zip(decoded.items, row["items"]):
                    self.assertEqual(item.fields(), {k: stored[k] for k in item.fields()})
                self.assertEqual(len(decoded.items), len(row["items"]))

    def test_as_of_and_resume(self):
        sample(self.db)
        cutoff = list(replay(self.db, "demo", until="2026-06-05T23:59:59+08:00"))
        self.assertEqual(cutoff[-1]["items"][0]["text"], FIRST)
        self.assertEqual(next(replay(self.db, "demo", after=3))["items"][0]["text"], CORRECTED)
        self.assertEqual([r["seq"] for r in replay(self.db, "demo", after=4)], [5, 6])
        with self.assertRaises(ValueError):
            list(replay(self.db, "demo", until="2026-06-06"))

    def test_plaintext_markup_in_report(self):
        text = "已移除 <script> 标签。保留 <template> 标记。"
        record(
            self.db,
            Task("page", NOTICE),
            Response(text.encode(), 200, media_type="text/plain"),
            ["page"],
        )
        self.assertNotIn("<template>", render(list(replay(self.db, "public")), demo=False))

    def test_html_neutralizes_input(self):
        payload = "</script><script>alert('never')</script>"
        raw = json.dumps([{"url": NOTICE, "text": payload}]).encode()
        record(self.db, Task("json", NOTICE), Response(raw), ["unsafe"])
        html = render(list(replay(self.db, "public")), demo=False)
        self.assertNotIn(payload, html)
        self.assertEqual(html.count("</script>"), 2)
        self.assertIn("connect-src 'none'", html)
