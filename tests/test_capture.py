"""Run from project root with python3 -B -m unittest discover -s tests -v."""

import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from quietowl.adapters import parse
from quietowl.types import Response, Task
from quietowl.plan import group, run
from quietowl.ledger import connect, replay, raw_bytes, record, checkpoint
from quietowl.demo import material, sample, NOTICE, FIRST, CORRECTED
from quietowl.report import render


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


class LedgerTests(unittest.TestCase):
    def setUp(self):
        self.db = connect(":memory:")
        self.addCleanup(self.db.close)
        self.page = Task("page", NOTICE)
        self.api = Task("json", "https://example.org/list")
        self.reach = Task("reach", "fixture")
        self.rows = [
            {"ref": "one", "kind": "page", "target": NOTICE, "interval_seconds": 3600},
            {"ref": "two", "kind": "page", "target": NOTICE, "interval_seconds": 300},
        ]

    def add(self, res, t=None, **kw):
        return record(self.db, t or self.page, res, ["source"], **kw)

    def history(self, **kw):
        return list(replay(self.db, "public", **kw))

    def test_demo(self):
        rows = sample(self.db)
        self.assertEqual([r["status"] for r in rows], ["ok"] * 5 + ["error"])
        self.assertEqual([r["items"][0]["rev"] for r in rows[:-1]], [1, 2, 2, 3, 4])
        self.assertEqual(sum(len(r["request_ids"]) for r in rows), 7)
        self.assertEqual(sample(self.db), rows)
        self.assertNotEqual(rows[3]["items"][0]["locator"], rows[4]["items"][0]["locator"])
        self.assertEqual(rows[0]["items"][0]["locator"], rows[1]["items"][0]["locator"])

    def test_duplicate_plan_min_frequency(self):
        calls = []

        def get(task, cp):
            calls.append(task.key)
            return Response(material("A"))

        self.assertEqual(group(self.rows)[self.page]["interval"], 300)
        r = list(run(self.db, self.rows, acquire=get, batch="round1"))
        self.assertEqual(len(calls), 1)
        self.assertEqual(r[0]["request_ids"], ["one", "two"])
        second = list(run(self.db, self.rows, acquire=get, batch="round1"))
        self.assertTrue(second[0]["reused"])
        self.assertEqual(len(calls), 1)

    def test_due_round(self):
        def check(timestamp):
            return list(
                run(
                    self.db,
                    self.rows,
                    observed=timestamp,
                    due_only=True,
                    acquire=lambda t, c: Response(material("ok")),
                )
            )[0]["status"]

        self.assertEqual(check("2026-01-01T00:00:00Z"), "ok")
        self.assertEqual(check("2026-01-01T00:04:59Z"), "not_due")
        self.assertEqual(check("2026-01-01T00:05:00Z"), "ok")

    def test_scopes_and_languages(self):
        more = [
            dict(self.rows[0], scope="team", ref="3"),
            dict(self.rows[0], language="en", ref="4"),
        ]
        self.assertEqual(len(group(self.rows + more)), 3)
        list(run(self.db, self.rows + more, acquire=lambda t, c: Response(material("A"))))
        self.assertEqual(len(self.history()), 2)
        self.assertEqual(len(list(replay(self.db, "team"))), 1)
        self.assertEqual(self.db.execute("SELECT count(*) FROM revision").fetchone()[0], 3)
        with self.assertRaises(ValueError):
            raw_bytes(self.db, "team", 1)

    def test_invalid_config(self):
        for bad in (
            "http://example.org/",
            "https://key@example.org",
            "https://foo.org/?api_key=x",
            "https://foo.org/abc#x",
            "https://foo.org/\r\nb",
            "/tmp/bad",
        ):
            with self.assertRaises(ValueError):
                Task("page", bad)
        for rows in (
            [],
            self.rows + self.rows,
            [dict(self.rows[0], interval_seconds=-1)],
            [dict(self.rows[0], unrecognized="yes")],
        ):
            with self.assertRaises(ValueError):
                group(rows)

    def test_raw_reparse_offline(self):
        rows = sample(self.db)
        with patch("socket.create_connection", side_effect=AssertionError("no network")):
            for row in rows[:5]:
                raw = raw_bytes(self.db, "demo", row["seq"])
                decoded = parse(Task(**row["spec"]), Response(raw, charset=row["charset"]))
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

    def test_reversion(self):
        for v in ("A", "B", "A", "A"):
            self.add(Response(material(v)))
        seen = [r["items"][0] for r in self.history()]
        self.assertEqual([i["delta"] for i in seen], ["new", "changed", "reappeared", "unchanged"])
        self.assertEqual([i["rev"] for i in seen], [1, 2, 1, 1])

    def test_failed_fetch_does_not_advance_checkpoint(self):
        self.add(Response(material("ok"), 200, etag="etag1"))
        before = checkpoint(self.db, self.page)
        self.add(Response(error="TIMEOUT"))
        self.add(Response(code=404))
        self.add(Response(b"", 200))
        self.assertEqual(checkpoint(self.db, self.page), before)
        self.assertEqual([r["status"] for r in self.history()], ["ok", "error", "error", "partial"])
        self.assertEqual(self.db.execute("SELECT count(*) FROM revision").fetchone()[0], 1)

    def test_304_chain(self):
        first = self.add(Response(material("ok"), 200, etag="etag1"))
        for _ in range(2):
            n = self.add(Response(code=304), expected_base=first)
            self.assertEqual(raw_bytes(self.db, "public", n), material("ok"))
            self.assertEqual(checkpoint(self.db, self.page)["base_seq"], first)
        self.assertEqual(self.history()[-1]["items"], [])
        self.assertEqual(self.history()[-1]["status"], "not_modified")

    def test_304_missing_or_stale(self):
        self.add(Response(code=304))
        self.add(Response(material("one"), 200, etag="e1"))
        self.add(Response(material("two"), 200, etag="e2"))
        self.add(Response(code=304), expected_base=2)
        self.assertEqual(self.history()[0]["problem"], "UNMATCHED_304")
        self.assertEqual(self.history()[-1]["problem"], "UNMATCHED_304")

    def test_success_empty_partial_and_corrupt(self):
        self.add(packet([]), self.api)
        self.add(packet([{"url": NOTICE, "title": "A"}, {"title": "B"}]), self.api)
        self.add(Response(b"{"), self.api)
        self.assertEqual([r["status"] for r in self.history()], ["empty", "partial", "error"])
        self.assertEqual(checkpoint(self.db, self.api)["base_seq"], 1)
        self.assertEqual(len(self.history()[1]["items"]), 1)

    def test_more_pages_coverage(self):
        self.add(packet({"items": [{"id": 0}], "next_cursor": "c1"}), self.api)
        self.assertEqual(self.history()[0]["gaps"], ["more_pages"])
        self.assertEqual(len(self.history()[0]["items"]), 1)
        self.assertFalse(checkpoint(self.db, self.api))

    def test_batch_ambiguity(self):
        self.add(packet([{"url": NOTICE, "title": word} for word in ("a", "b")]), self.api)
        row = self.history()[0]
        self.assertEqual(row["status"], "partial")
        self.assertFalse(row["items"])
        self.assertTrue(raw_bytes(self.db, "public", 1))

    def test_video_representations_have_separate_revisions(self):
        for op in ["search", "read", "subtitle", "transcribe"]:
            self.add(reach(op, text="content"), self.reach)
        facets = [r["items"][0]["facet"] for r in self.history()]
        self.assertEqual(facets, ["listing", "metadata", "subtitle", "transcript"])
        self.assertIsNone(self.history()[-1]["items"][0]["title"])
        self.assertIsNone(self.history()[-1]["items"][0]["published"])

    def test_incomplete_subtitle(self):
        self.add(reach("subtitle", text=None), self.reach)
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
            self.reach,
        )
        row = self.history()[0]
        self.assertEqual(row["problem"], "NEED_LOGIN")
        self.assertFalse(row["payload_key"])
        self.assertFalse(checkpoint(self.db, self.reach))

    def test_invalid_reach(self):
        for item in [{}, {"ok": True, "schema_version": 2, "items": []}]:
            self.add(packet(item), self.reach)
        self.assertTrue(all(r["status"] == "error" for r in self.history()))

    def test_credential_field(self):
        self.add(reach("read", text="data", raw={"api_key": "example"}), self.reach)
        self.assertEqual(self.history()[0]["problem"], "SENSITIVE_FIELD")
        self.assertFalse(self.history()[0]["payload_key"])

    def test_atom(self):
        xml = b'<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>tag:ID</id><link href="/x"/><title>X</title><updated>2026-05-04</updated><author><name>Z</name></author></entry></feed>'
        self.add(Response(xml, 200), Task("feed", "https://example.org/f"))
        item = self.history()[0]["items"][0]
        self.assertEqual(item["url"], "https://example.org/x")
        self.assertIsNone(item["published"])
        self.assertEqual(item["updated"], "2026-05-04")
        self.assertEqual(item["author"], "Z")

    def test_unsafe_xml_not_parsed(self):
        self.add(Response(b"<!DOCTYPE rss><rss><channel/></rss>"), Task("feed", NOTICE))
        self.assertEqual(self.history()[0]["problem"], "INVALID_PAYLOAD")

    def test_dom_does_not_execute(self):
        self.add(
            Response(
                b'<html><title>X</title><script>spoof</script><p>ok</p><a href="/x">Y</a></html>'
            )
        )
        it = self.history()[0]["items"][0]
        self.assertNotIn("spoof", it["text"])
        self.assertEqual(it["attributes"]["links"], ["https://sound.example/x"])

    def test_plaintext_changelog_keeps_literal_markup(self):
        line = "已移除 <script> 标签。\n保留 <template> 标记。"
        self.add(Response(line.encode(), 200, media_type="text/plain"))
        row = self.history()[0]
        self.assertEqual(row["items"][0]["text"], line)
        self.assertEqual(row["provider"]["media_type"], "text/plain")
        self.assertNotIn("<template>", render([row], demo=False))

    def test_raw_vs_derived(self):
        for i in (1, 2):
            self.add(Response(material("kept") + f"<script>{i}</script>".encode()))
        a, b = self.history()
        self.assertNotEqual(a["payload_key"], b["payload_key"])
        self.assertEqual(a["items"][0]["rev"], b["items"][0]["rev"])

    def test_html_neutralizes_input(self):
        payload = "</script><script>alert('never')</script>"
        self.add(packet([{"url": NOTICE, "text": payload}]), self.api)
        html = render(self.history(), demo=False)
        self.assertNotIn(payload, html)
        self.assertEqual(html.count("</script>"), 2)
        self.assertIn("connect-src 'none'", html)

    def test_transaction_atomic(self):
        self.add(Response(material("saved")))
        with patch("quietowl.ledger.store_item", side_effect=sqlite3.OperationalError("full")):
            with self.assertRaises(sqlite3.OperationalError):
                self.add(Response(material("bad")))
        self.assertEqual(checkpoint(self.db, self.page)["base_seq"], 1)
        self.assertEqual(len(self.history()), 1)
        self.assertEqual(self.db.execute("SELECT count(*) FROM payload").fetchone()[0], 1)

    def test_integrity_check(self):
        self.add(Response(material("A")))
        self.db.execute("UPDATE payload SET body=?", (b"corrupt",))
        with self.assertRaises(ValueError):
            raw_bytes(self.db, "public", 1)

    def test_unrelated_db_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "unrelated.db"
            other = sqlite3.connect(path)
            other.executescript("CREATE TABLE user_data(name TEXT); PRAGMA user_version=1;")
            other.close()
            with self.assertRaises(ValueError):
                connect(path)

    def test_different_listings_dont_mutate_each_other(self):
        a = Task("feed", "https://a.example/rss")
        b = Task("feed", "https://b.example/rss")
        for source, heading in [(a, "A"), (b, "B"), (a, "A")]:
            data = f"<rss><channel><item><title>{heading}</title><link>{NOTICE}</link></item></channel></rss>"
            self.add(Response(data.encode()), source)
        items = [r["items"][0] for r in self.history()]
        self.assertEqual([i["delta"] for i in items], ["new", "new", "unchanged"])
        self.assertEqual(len(set(i["locator"] for i in items)), 1)

    def test_two_renderers_same_document(self):
        self.add(Response(material("A")))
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
            self.reach,
        )
        self.add(Response(material("A")))
        self.assertEqual(
            [r["items"][0]["delta"] for r in self.history()], ["new", "new", "unchanged"]
        )
