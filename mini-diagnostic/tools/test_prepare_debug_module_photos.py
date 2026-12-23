"""Offline regression tests for bounded reference photo fetch retry."""
import http.client
import io
import unittest
import urllib.error
import urllib.request
from unittest.mock import patch

import prepare_debug_module_photos as photos


class PhotoFetchRetryTest(unittest.TestCase):
    def setUp(self):
        self.request = urllib.request.Request("https://example.invalid/reviewed.jpg")

    def error(self, code):
        return urllib.error.HTTPError(self.request.full_url, code, "test", {}, None)

    def test_transient_http_then_success_same_request(self):
        with patch.object(photos.urllib.request, "urlopen",
                          side_effect=[self.error(503), io.BytesIO(b"photo")]) as fetch, \
             patch.object(photos.time, "sleep") as sleep:
            self.assertEqual(photos.fetch_photo(self.request), b"photo")
            self.assertEqual(fetch.call_count, 2)
            for call in fetch.call_args_list:
                self.assertIs(call.args[0], self.request)
                self.assertEqual(call.kwargs, {"timeout": 18})
            sleep.assert_called_once_with(1)

    def test_timeout_and_incomplete_read_then_success(self):
        with patch.object(photos.urllib.request, "urlopen",
                          side_effect=[TimeoutError(), http.client.IncompleteRead(b"x"),
                                       io.BytesIO(b"photo")]) as fetch, \
             patch.object(photos.time, "sleep") as sleep:
            self.assertEqual(photos.fetch_photo(self.request), b"photo")
            self.assertEqual(fetch.call_count, 3)
            self.assertEqual([c.args for c in sleep.call_args_list], [(1,), (2,)])

    def test_permanent_http_error_is_not_retried(self):
        for code in (403, 404):
            with self.subTest(code=code), \
                 patch.object(photos.urllib.request, "urlopen",
                              side_effect=self.error(code)) as fetch, \
                 patch.object(photos.time, "sleep") as sleep:
                with self.assertRaises(urllib.error.HTTPError):
                    photos.fetch_photo(self.request)
                fetch.assert_called_once()
                sleep.assert_not_called()

    def test_exhaustion_fails_closed(self):
        with patch.object(photos.urllib.request, "urlopen",
                          side_effect=urllib.error.URLError("offline")) as fetch, \
             patch.object(photos.time, "sleep") as sleep:
            with self.assertRaises(urllib.error.URLError):
                photos.fetch_photo(self.request)
            self.assertEqual(fetch.call_count, 3)
            self.assertEqual(sleep.call_count, 2)

    def test_fetch_keeps_original_size_bound(self):
        with patch.object(photos, "MAX_BYTES", 4), \
             patch.object(photos.urllib.request, "urlopen",
                          return_value=io.BytesIO(b"123456789")):
            self.assertEqual(photos.fetch_photo(self.request), b"12345")


if __name__ == "__main__":
    unittest.main()
