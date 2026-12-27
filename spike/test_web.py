"""Tests for the server as a browser, or somebody worse, meets it.

    python -m unittest test_web

The real web server on a spare port, with a stand in for the database and a
folder for the bucket. Nothing here touches the network beyond this machine.
Written against the standard library, so the image that goes live can run it
as it is.
"""

from __future__ import annotations

import http.client
import json
import os
import socket
import subprocess
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

os.environ["PIPELINE_DEV"] = "1"

import uvicorn

import api
from ffmpeg_tools import binary
from storage import LocalStorage

# Whichever addresses this copy is set up to answer. In production, the site.
SITE = api._EXACT_ORIGINS[0]
EDGE = "xxPARTxx"


class Store:
    """Says yes, and remembers what it was asked."""

    def __init__(self):
        self.reserved: list[tuple] = []
        self.updates: list[dict] = []
        self.failed: list[str] = []

    def reserve_job(self, user, job, name, captions, **limits):
        self.reserved.append((user, job, name, captions))
        return {"hd": False, "tokens": 2}

    def update_job(self, job, patch, **_):
        self.updates.append(patch)

    def fail_job(self, job, message):
        self.failed.append(message)


def form(file_name: str, body: bytes, **fields: str) -> bytes:
    out = b""
    for name, value in fields.items():
        out += f'--{EDGE}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode()
    out += (
        f'--{EDGE}\r\nContent-Disposition: form-data; name="file"; filename="{file_name}"\r\n'
        "Content-Type: video/mp4\r\n\r\n"
    ).encode()
    return out + body + f"\r\n--{EDGE}--\r\n".encode()


class Web(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            cls.port = s.getsockname()[1]
        cls.server = uvicorn.Server(
            uvicorn.Config(api.app, host="127.0.0.1", port=cls.port, lifespan="off", log_level="error")
        )
        cls.thread = threading.Thread(target=cls.server.run, daemon=True)
        cls.thread.start()
        while not cls.server.started:
            time.sleep(0.02)

    @classmethod
    def tearDownClass(cls):
        cls.server.should_exit = True
        cls.thread.join(10)

    def setUp(self):
        tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(tmp.cleanup)
        self.store = Store()
        for target, value in (
            ("api.store", self.store),
            ("api.storage", LocalStorage(Path(tmp.name) / "bucket")),
            ("api.JOBS_DIR", Path(tmp.name) / "jobs"),
            ("api.DEV", False),
            ("api._user_for", lambda token: {"id": "u"} if token == "good" else None),
        ):
            patch = mock.patch(target, value)
            patch.start()
            self.addCleanup(patch.stop)

    def ask(self, method, path, body=b"", token=None, **headers):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=20)
        self.addCleanup(c.close)
        named = {k.replace("_", "-"): v for k, v in headers.items()}
        if token:
            named["Authorization"] = f"Bearer {token}"
        c.request(method, path, body, {"Origin": SITE, **named})
        r = c.getresponse()
        return r.status, r.read(), r.headers

    def upload(self, body, token="good", **headers):
        return self.ask(
            "POST", "/jobs", body, token,
            **{"Content_Type": f"multipart/form-data; boundary={EDGE}", **headers},
        )

    def announce(self, length: int, host: str = "api.admultiply.io", token: str = "") -> int:
        """Start an upload, send none of it, and see what comes back.

        Only a refusal made before the file is received can answer at all.
        """
        with socket.create_connection(("127.0.0.1", self.port), timeout=6) as s:
            sign_in = f"Authorization: Bearer {token}\r\n" if token else ""
            s.sendall(
                f"POST /jobs HTTP/1.1\r\nHost: {host}\r\n{sign_in}"
                f"Content-Type: multipart/form-data; boundary={EDGE}\r\n"
                f"Content-Length: {length}\r\n\r\n".encode()
            )
            try:
                return int(s.recv(200).split(b" ")[1])
            except TimeoutError:
                return 0

    # ------------------------------------------------------------ strangers

    def test_a_stranger_gets_nothing(self):
        for method, path in (
            ("GET", "/jobs"),
            ("GET", "/jobs/j"),
            ("POST", "/jobs/j/variations/0/open/1"),
            ("POST", "/jobs/j/variations/0/refine"),
        ):
            for token in (None, "made-up"):
                with self.subTest(path=path, token=token):
                    self.assertEqual(self.ask(method, path, token=token)[0], 401)

    def test_a_strangers_upload_is_refused_before_it_is_received(self):
        self.assertEqual(self.announce(50_000_000), 401)

    def test_a_made_up_address_does_not_get_around_that(self):
        """Older Starlette worked out the path from the Host header, so this
        one looked like a request for /health and was let through."""
        for host in ("x/health?", "x/health#"):
            with self.subTest(host=host):
                self.assertIn(self.announce(50_000_000, host), (400, 401))

    def test_an_upload_over_the_limit_is_refused_before_it_is_received(self):
        self.assertEqual(self.announce((api.MAX_UPLOAD_MB + 50) * 1024 * 1024, token="good"), 413)

    # -------------------------------------------------------------- uploads

    def test_an_upload_is_stored_and_lined_up(self):
        clip = Path(api.JOBS_DIR.parent) / "ad.mp4"
        subprocess.run(
            [binary("ffmpeg"), "-v", "error", "-y", "-f", "lavfi", "-i", "color=red:s=90x160:d=16", str(clip)],
            check=True,
        )
        status, body, headers = self.upload(
            form("my ad.mp4", clip.read_bytes(), id="job_1", captions="true", open_copy="true")
        )
        self.assertEqual(status, 200, body)
        self.assertEqual(headers["Access-Control-Allow-Origin"], SITE)
        self.assertEqual(json.loads(body)["tokens"], 2)
        self.assertEqual(self.store.reserved, [("u", "job_1", "my ad.mp4", True)])
        self.assertEqual(self.store.updates[-1]["status"], "queued")
        self.assertTrue(self.store.updates[-1]["state"]["open"])
        self.assertEqual(self.store.failed, [])

    def test_a_video_of_the_wrong_length_gives_the_token_back(self):
        for seconds, words in ((9, "The minimum is 15 seconds"), (95, "The maximum is 90 seconds")):
            with self.subTest(seconds=seconds):
                self.store.failed.clear()
                clip = Path(api.JOBS_DIR.parent) / "ad.mp4"
                subprocess.run(
                    [binary("ffmpeg"), "-v", "error", "-y", "-f", "lavfi", "-i", f"color=red:s=90x160:r=5:d={seconds}", str(clip)],
                    check=True,
                )
                status, body, _ = self.upload(form("ad.mp4", clip.read_bytes(), id="job_3"))
                self.assertEqual(status, 422)
                self.assertIn(words, json.loads(body)["detail"])
                self.assertEqual(len(self.store.failed), 1)

    def test_a_file_that_is_no_video_gives_the_token_back(self):
        status, body, _ = self.upload(form("ad.mp4", b"not a video at all", id="job_2"))
        self.assertEqual(status, 422)
        self.assertIn("could not read", json.loads(body)["detail"])
        self.assertEqual(len(self.store.failed), 1)

    def test_other_kinds_of_file_never_take_a_token(self):
        self.assertEqual(self.upload(form("notes.txt", b"hello"))[0], 415)
        self.assertEqual(self.store.reserved, [])

    # ------------------------------------------------------------- browsers

    def test_only_our_own_pages_may_ask(self):
        ask = {"Access_Control_Request_Method": "POST", "Access_Control_Request_Headers": "authorization"}
        status, _, headers = self.ask("OPTIONS", "/jobs", **ask)
        self.assertEqual((status, headers["Access-Control-Allow-Origin"]), (200, SITE))
        _, _, headers = self.ask("OPTIONS", "/jobs", **{**ask, "Origin": "https://example.com"})
        self.assertIsNone(headers["Access-Control-Allow-Origin"])

    def test_a_refusal_can_be_read_by_our_page(self):
        """Without this header the browser hides the reason from the customer."""
        status, _, headers = self.upload(form("ad.mp4", b"x"), token="made-up")
        self.assertEqual((status, headers["Access-Control-Allow-Origin"]), (401, SITE))


if __name__ == "__main__":
    unittest.main()
