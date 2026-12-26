"""Public API checks for reading one source with multiple interpretations."""

import unittest

import quietowl.acquisition as owl


class InterpretationTests(unittest.TestCase):
    def setUp(self):
        self.db = owl.connect(":memory:")
        self.addCleanup(self.db.close)
        self.task = owl.Task("page", "https://vendor.example/notice")
        self.response = owl.Response(b"<h1>News</h1><p>Ready</p>", 200, etag='"v1"')

    def rows(self):
        return list(owl.replay(self.db, self.task.scope))

    def add(self, reader, **kwargs):
        return owl.record(self.db, self.task, self.response, ["product"], reader=reader, **kwargs)

    @staticmethod
    def view(name, text):
        def read(task, response):
            return owl.Batch(
                [owl.Item(task.target, "document", text=text)], provider={"reader": name}
            )

        return read

    def test_reader_change_is_not_a_document_edit(self):
        full = self.view("full", "News Ready")
        for reader in (full, self.view("body", "Ready"), full):
            self.add(reader)
        owl.record(
            self.db,
            self.task,
            owl.Response(b"<p>Later</p>", 200),
            ["product"],
            reader=self.view("body", "Later"),
        )
        rows = self.rows()
        self.assertEqual(len({row["task"] for row in rows}), 1)
        self.assertEqual(len({row["payload_key"] for row in rows[:3]}), 1)
        self.assertEqual(
            [row["items"][0]["delta"] for row in rows], ["new", "new", "unchanged", "changed"]
        )

    def test_version_and_comparison_profile_are_distinct(self):
        def extract(task, response):
            return owl.Batch([owl.Item(task.target, "document", text="Ready")])

        for version, profile in [
            ("1", "body"),
            ("2", "body"),
            ("2", "summary"),
            ("3", None),
            ("4", None),
        ]:
            self.add(owl.Reader("editor", version, extract, profile=profile))
        rows = self.rows()
        self.assertEqual(
            [row["provider"]["reader_version"] for row in rows], ["1", "2", "2", "3", "4"]
        )
        self.assertEqual(
            [row["items"][0]["delta"] for row in rows], ["new", "unchanged", "new", "new", "new"]
        )

    def test_invalid_payload_keeps_the_attempted_reader_identity(self):
        def read(task, response):
            raise ValueError("unrecognized payload")

        self.add(owl.Reader("article", "3", read, profile="body"))
        row = self.rows()[0]
        self.assertEqual(row["problem"], "INVALID_PAYLOAD")
        self.assertEqual(row["items"], [])
        self.assertEqual(
            row["provider"],
            {
                "reader": "article",
                "reader_version": "3",
                "profile": "body",
            },
        )

    def test_unnamed_observations_cannot_overwrite_a_builtin_stream(self):
        def read(task, response):
            return owl.Batch([owl.Item(task.target, "document", text="short version")])

        for reader in (None, read, None):
            self.add(reader)
        self.assertEqual([r["items"][0]["delta"] for r in self.rows()], ["new", "new", "unchanged"])

    def test_304_can_be_parsed_offline_without_another_observation(self):
        first = self.add(self.view("summary", "Short"))
        seq = owl.record(
            self.db, self.task, owl.Response(code=304), ["product"], expected_base=first
        )
        before = self.rows()
        full = owl.reparse(self.db, "public", seq)
        self.assertEqual(full.items[0].text, "News\nReady")
        summary = owl.reparse(self.db, "public", first, reader=self.view("body", "Ready"))
        self.assertEqual(summary.items[0].text, "Ready")
        self.assertEqual(self.rows(), before)
        with self.assertRaises(ValueError):
            owl.reparse(self.db, "other", first)

    def test_reparse_restores_media_type_and_charset(self):
        text = "Café removed <template> today."
        seq = owl.record(
            self.db,
            self.task,
            owl.Response(text.encode("latin1"), 200, media_type="text/plain", charset="latin1"),
            ["product"],
        )
        self.assertEqual(owl.reparse(self.db, "public", seq).items[0].text, text)

    def test_media_type_survives_a_switch_from_builtin_to_custom_reader(self):
        def read(task, response):
            return owl.Batch([owl.Item("format", "metadata", text=response.media_type)])

        response = owl.Response(b"<p>hi</p>", 200, media_type="text/html")
        seq = owl.record(self.db, self.task, response, "one")
        decoded = owl.reparse(self.db, "public", seq, reader=read)
        self.assertEqual(decoded.items[0].text, "text/html")

    def test_run_keeps_one_read_for_all_reasons(self):
        calls = []

        def acquire(task, checkpoint):
            calls.append(task)
            return self.response

        manifest = [dict(kind="page", target=self.task.target, ref=r) for r in ["one", "two"]]
        list(owl.run(self.db, manifest, acquire=acquire, reader=self.view("body", "Ready")))
        self.assertEqual(calls, [self.task])
        self.assertEqual(self.rows()[0]["request_ids"], ["one", "two"])
        self.assertEqual(self.rows()[0]["items"][0]["text"], "Ready")

    def test_replay_does_not_export_private_columns(self):
        self.add(None)
        self.db.execute("ALTER TABLE attempt ADD COLUMN internal_note TEXT")
        self.assertNotIn("internal_note", self.rows()[0])
