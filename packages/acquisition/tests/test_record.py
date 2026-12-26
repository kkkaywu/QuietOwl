"""Storage invariants at the public reader and record boundaries."""

import unittest

from quietowl.acquisition import (
    Batch,
    Item,
    Response,
    Task,
    checkpoint,
    connect,
    record,
    replay,
    run,
)


class RecordingTests(unittest.TestCase):
    def setUp(self):
        self.db = connect(":memory:")
        self.addCleanup(self.db.close)
        self.task = Task("page", "https://vendor.example/notice")
        self.response = Response(b"ready", 200, etag="v1")

    def save(self, refs=("product",), **options):
        return record(self.db, self.task, self.response, refs, **options)

    def rows(self):
        return list(replay(self.db, "public"))

    def test_failed_reader_never_creates_a_revision(self):
        def read(task, response):
            return Batch(
                [Item(task.target, "document", text="ready")],
                provider={"reader": "fixture"},
                error=error,
            )

        error = "REJECTED"
        self.save(reader=read)
        self.assertEqual(checkpoint(self.db, self.task), {})
        error = None
        seq = self.save(reader=read)
        failed, ok = self.rows()
        self.assertEqual(
            (failed["status"], failed["problem"], failed["items"]), ("error", "REJECTED", [])
        )
        self.assertEqual(ok["items"][0]["delta"], "new")
        self.assertEqual(ok["items"][0]["first_seq"], seq)

    def test_partial_reader_keeps_independent_items_with_or_without_positions(self):
        def read(task, response):
            return Batch(
                [
                    Item("a", "listing", text="A"),
                    Item("a", "listing", text="B", ref=position),
                    Item("b", "listing", text="kept"),
                ]
            )

        for position in [None, "row-2"]:
            with self.subTest(position=position):
                self.save(reader=read)
                row = self.rows()[-1]
                self.assertEqual(row["status"], "partial")
                self.assertEqual([item["text"] for item in row["items"]], ["kept"])
                self.assertTrue(row["gaps"][0].endswith(":identity_conflict"))
                self.assertEqual(checkpoint(self.db, self.task), {})

    def test_reader_programming_error_is_not_a_bad_source_payload(self):
        def broken(task, response):
            raise TypeError("connector bug")

        with self.assertRaises(TypeError):
            self.save(reader=broken)
        self.assertEqual(self.rows(), [])

    def test_string_means_one_request(self):
        self.save("product")
        self.save(["product", "company", "product"])
        self.assertEqual(
            [r["request_ids"] for r in self.rows()], [["product"], ["company", "product"]]
        )

    def test_invalid_request_ids_are_rejected_before_writing(self):
        for refs in ([], None, {}, "", ["a", "  "], [42], ["a", False], b"product"):
            with self.subTest(refs=refs), self.assertRaises(ValueError):
                self.save(refs)
        self.assertEqual(self.rows(), [])
        self.assertEqual(checkpoint(self.db, self.task), {})

    def test_invalid_batch_never_starts_acquisition_or_storage(self):
        manifest = [dict(ref="one", kind=self.task.kind, target=self.task.target)]
        for batch in ("", "  ", 7, []):
            with self.subTest(batch=batch):
                with self.assertRaises(ValueError):
                    self.save(batch=batch)
                with self.assertRaises(ValueError):
                    list(run(self.db, manifest, batch=batch, acquire=lambda *_: self.fail("fetch")))
        self.assertEqual(self.rows(), [])

    def test_bad_extension_fields_do_not_escape_in_capture_v1(self):
        for batch in (
            Batch([Item("a", "document", text=42)]),
            Batch([Item("a", "document", ref=5)]),
            Batch([Item(None, "document")]),
            Batch([Item("a", "document", attributes={"language": []})]),
            Batch(coverage=42),
            Batch(gaps=[42]),
            Batch(provider={"reader": "   "}),
            Batch(source_variant=""),
        ):
            with self.subTest(batch=batch), self.assertRaises(TypeError):
                self.save(reader=lambda *_: batch)
        self.assertEqual(self.rows(), [])

    def test_resume_skips_reader_on_prior_success_and_error(self):
        def unavailable(task, response):
            raise RuntimeError("reader ran again")

        for batch, response in [("ok", self.response), ("error", Response(error="TIMEOUT"))]:
            with self.subTest(batch=batch):
                seq = record(self.db, self.task, response, ["product"], batch=batch)
                retry = self.save(batch=batch, reader=unavailable)
                self.assertEqual(retry, seq)
        self.assertEqual([r["status"] for r in self.rows()], ["ok", "error"])

    def test_committed_during_parse_is_rechecked(self):
        def read(task, response):
            self.save(batch="race")
            return Batch([Item("other", "document", text="should never be stored")])

        self.assertEqual(self.save(batch="race", reader=read), 1)
        self.assertEqual(len(self.rows()), 1)
        self.assertEqual(self.rows()[0]["items"][0]["locator"], self.task.target)
