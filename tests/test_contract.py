"""Check the shared replay format against the pre-monorepo correction."""

from contextlib import closing
import json
from pathlib import Path
import unittest

from quietowl.acquisition import (
    Batch,
    Item,
    Reader,
    Response,
    Task,
    __version__,
    connect,
    record,
    replay,
)
from quietowl.demo import sample

CONTRACT = Path(__file__).resolve().parents[1] / "contracts/capture"


def observations():
    """Exercise every capture/v1 status without touching a live source."""
    with closing(connect(":memory:")) as db:
        yield from sample(db)
        task = Task("json", "https://vendor.example/list")
        base = record(db, task, Response(b"[]", 200, etag="v1"), ["updates"])
        record(db, task, Response(code=304), ["updates"], expected_base=base)
        record(db, task, Response(b'{"items":[],"has_more":true}', 200), ["updates"])

        def catalog_entry(task, response):
            item = Item("sku:42", "description", text="Red")
            if response.payload == b"rejected":
                return Batch([item], error="REJECTED")
            if response.payload == b"conflict":
                return Batch(
                    [item, Item("sku:11", "price", text="3"), Item("sku:11", "price", text="4")]
                )
            return Batch([item], provider={"warehouse": "west"})

        external = Task("catalog", "catalog:fixture-42")
        reader = Reader("inventory", "2", catalog_entry, profile="description")
        for payload in [b"rejected", b"accepted", b"conflict"]:
            record(db, external, Response(payload), "product", reader=reader)
        yield from replay(db, "public")


class ContractTests(unittest.TestCase):
    def test_example_correction(self):
        example = json.loads((CONTRACT / "v1.example.json").read_text(encoding="utf-8"))
        actual = list(observations())[3]
        self.assertEqual(actual, {**example, "parser": __version__})

    def test_extension_observations_are_valid_evidence(self):
        rows = [row for row in observations() if row["spec"]["kind"] == "catalog"]
        failed, success, partial = rows
        self.assertEqual([row["status"] for row in rows], ["error", "ok", "partial"])
        self.assertEqual(failed["items"], [])
        self.assertEqual(success["items"][0]["first_seq"], success["seq"])
        self.assertEqual(partial["items"][0]["delta"], "unchanged")
        self.assertEqual(partial["gaps"], ["items[2]:identity_conflict"])
        for row in rows:
            self.assertEqual(row["request_ids"], ["product"])
            self.assertEqual(row["provider"]["reader_version"], "2")

    def test_records_cover_the_contract(self):
        schema = json.loads((CONTRACT / "v1.schema.json").read_text(encoding="utf-8"))
        rows = list(observations())
        self.assertEqual({r["status"] for r in rows}, set(schema["properties"]["status"]["enum"]))
        for row in rows:
            with self.subTest(seq=row["seq"]):
                self.assertEqual(row["format"], schema["properties"]["format"]["const"])
                self.assertTrue(set(schema["required"]) <= row.keys())
                for item in row["items"]:
                    self.assertTrue(set(schema["$defs"]["item"]["required"]) <= item.keys())
