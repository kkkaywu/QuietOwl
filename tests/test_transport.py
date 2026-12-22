"""Check conditional HTTP requests without a live source."""

from email.message import Message
from io import BytesIO
from unittest import TestCase
from unittest.mock import patch
from urllib.error import HTTPError

from quietowl.ledger import checkpoint, connect, raw_bytes, record
from quietowl.plan import fetch, run
from quietowl.types import Response, Task


class TransportTest(TestCase):
    def setUp(self):
        self.url = "https://vendor.example/notice"
        self.task = Task("page", self.url)

    @patch("quietowl.plan.build_opener")
    def test_304_refreshes_validators_and_keeps_bytes(self, opener):
        db = connect(":memory:")
        self.addCleanup(db.close)
        payload = b"<p>Available</p>"
        seq = record(db, self.task, Response(payload, 200, etag='"first"'), ["a"])
        headers = Message()
        headers["ETag"] = 'W/"revalidated"'
        headers["Last-Modified"] = "Tue, 02 Jun 2026 11:00:00 GMT"
        body = BytesIO()
        opener.return_value.open.side_effect = HTTPError(
            self.url, 304, "Not Modified", headers, body
        )
        result = list(run(db, [{"ref": "a", "kind": "page", "target": self.url}]))[0]
        request = opener.return_value.open.call_args.args[0]
        self.assertEqual(request.get_header("If-none-match"), '"first"')
        self.assertTrue(body.closed)
        self.assertEqual(result["status"], "not_modified")
        cp = checkpoint(db, self.task)
        self.assertEqual(cp["base_seq"], seq)
        self.assertEqual(cp["etag"], headers["ETag"])
        self.assertEqual(cp["modified"], headers["Last-Modified"])
        self.assertEqual(raw_bytes(db, "public", result["seq"]), payload)

    @patch("quietowl.plan.build_opener")
    def test_http_error_does_not_store_response_body(self, opener):
        body = BytesIO(b"Error page")
        opener.return_value.open.side_effect = HTTPError(
            self.url, 429, "Too many requests", Message(), body
        )
        result = fetch(self.task, {})
        self.assertEqual(result.code, 429)
        self.assertEqual(result.payload, b"")
        self.assertTrue(body.closed)
