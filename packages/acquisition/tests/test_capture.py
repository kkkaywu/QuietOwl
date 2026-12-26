"""Run from project root with python3 -B -m unittest discover -s tests -v."""

import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from quietowl.acquisition import (
    Batch,
    Item,
    Response,
    Task,
    checkpoint,
    connect,
    group,
    fetch,
    iter_batches,
    raw_bytes,
    record,
    replay,
    run,
)

NOTICE = "https://sound.example/updates/v1"


def material(body):
    return f"<html><body><p>{body}</p></body></html>".encode()


def packet(data):
    return Response(json.dumps(data, ensure_ascii=False).encode())


class LedgerTests(unittest.TestCase):
    def setUp(self):
        self.db = connect(":memory:")
        self.addCleanup(self.db.close)
        self.page = Task("page", NOTICE)
        self.api = Task("json", "https://example.org/list")
        self.rows = [
            {"ref": "one", "kind": "page", "target": NOTICE, "interval_seconds": 3600},
            {"ref": "two", "kind": "page", "target": NOTICE, "interval_seconds": 300},
        ]

    def add(self, res, t=None, **kw):
        return record(self.db, t or self.page, res, ["source"], **kw)

    def history(self, **kw):
        return list(replay(self.db, "public", **kw))

    def test_external_operation_has_no_implicit_reader_or_network_access(self):
        external = Task("reach", "offline-operation")
        with self.assertRaisesRegex(ValueError, "reader"):
            record(self.db, external, Response(b"data"), ["one"])
        with self.assertRaises(ValueError):
            fetch(external, {})
        with self.assertRaises(ValueError):
            group([{"ref": "one", "kind": "reach", "target": external.target}])
        self.assertEqual(list(iter_batches(self.db)), [])

    def test_custom_reader_uses_the_same_deduplication(self):
        def reader(task, response):
            item = Item(task.target, "document", text=response.payload.decode(), ref="row")
            return Batch(items=[item, item])

        self.add(Response(b"custom"), reader=reader)
        row = self.history()[0]
        self.assertEqual([item["text"] for item in row["items"]], ["custom"])
        self.assertEqual(raw_bytes(self.db, "public", row["seq"]), b"custom")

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

    def test_raw_vs_derived(self):
        for i in (1, 2):
            self.add(Response(material("kept") + f"<script>{i}</script>".encode()))
        a, b = self.history()
        self.assertNotEqual(a["payload_key"], b["payload_key"])
        self.assertEqual(a["items"][0]["rev"], b["items"][0]["rev"])

    def test_transaction_atomic(self):
        self.add(Response(material("saved")))
        with patch(
            "quietowl.acquisition.ledger.store_item", side_effect=sqlite3.OperationalError("full")
        ):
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
