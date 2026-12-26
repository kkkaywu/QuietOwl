"""Operate a second, non-HTTP protocol through the installed public API."""

import unittest

from quietowl.acquisition import (
    Batch,
    Item,
    Reader,
    Response,
    Task,
    connect,
    fetch,
    group,
    record,
    reparse,
    replay,
)


def read_catalog(task, response):
    return Batch(
        items=[Item("sku:42", "description", text=response.payload.decode())],
        provider={"warehouse": "west"},
        source_variant="west",
    )


class ConnectorTests(unittest.TestCase):
    def setUp(self):
        self.db = connect(":memory:")
        self.addCleanup(self.db.close)

    def test_external_operation_is_not_a_fetchable_url(self):
        task = Task("catalog", "catalog:fixture-42")
        self.assertTrue(task.external)
        with self.assertRaises(ValueError):
            Task("json", task.target)
        with self.assertRaises(ValueError):
            fetch(task, {})
        with self.assertRaises(ValueError):
            group([dict(ref="one", kind=task.kind, target=task.target)])
        with self.assertRaisesRegex(ValueError, "reader"):
            record(self.db, task, Response(b"red"), "one")
        self.assertEqual(list(replay(self.db, "public")), [])

    def test_connector_controls_comparability_across_operation_ids(self):
        reader = Reader("inventory", "1", read_catalog)
        for kind, target in [("catalog", "a"), ("catalog", "b"), ("stock", "a")]:
            record(self.db, Task(kind, target), Response(b"red"), "one", reader=reader)
        rows = list(replay(self.db, "public"))
        self.assertEqual(len({row["task"] for row in rows}), 3)
        self.assertEqual([row["items"][0]["delta"] for row in rows], ["new", "unchanged", "new"])
        self.assertEqual(
            rows[0]["provider"], {"warehouse": "west", "reader": "inventory", "reader_version": "1"}
        )
        self.assertEqual(reparse(self.db, "public", 1, reader=reader).items[0].text, "red")

    def test_named_readers_default_to_separate_operation_histories(self):
        def read(task, response):
            return Batch(items=[Item("sku:42", "description", text="red")])

        for target in ["a", "b", "a"]:
            record(
                self.db,
                Task("catalog", target),
                Response(b"red"),
                "one",
                reader=Reader("catalog", "1", read),
            )
        self.assertEqual(
            [r["items"][0]["delta"] for r in replay(self.db, "public")],
            ["new", "new", "unchanged"],
        )

    def test_operation_kind_is_a_short_slug(self):
        for kind in [None, 5, [], "", " ", "a:b", "A", "x\n", "a" * 65]:
            with self.subTest(kind=kind), self.assertRaises(ValueError):
                Task(kind, "fixture")
        self.assertTrue(Task("catalog-2", "fixture").external)
