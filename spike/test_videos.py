"""Tests for the files a customer is handed. Run from this folder:

    python -m unittest test_videos

Real FFmpeg on a two second clip it draws itself, and a folder in place of the
bucket. Nothing here touches the network.
"""

from __future__ import annotations

import json
import os
import subprocess
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

os.environ["PIPELINE_DEV"] = "1"

import api
import render
from ffmpeg_tools import binary
from storage import LocalStorage


def ffmpeg(*args: str) -> bytes:
    return subprocess.run(
        [binary("ffmpeg"), "-v", "error", "-y", *args], check=True, capture_output=True
    ).stdout


def streams(path: Path) -> dict[str, dict]:
    out = subprocess.run(
        [binary("ffprobe"), "-v", "error", "-show_streams", "-of", "json", str(path)],
        check=True, capture_output=True,
    ).stdout
    return {s["codec_type"]: s for s in json.loads(out)["streams"]}


def brightest(path: Path, top: float, bottom: float) -> int:
    """The brightest pixel between two heights of the first frame, 0 to 255."""
    raw = ffmpeg(
        "-i", str(path), "-frames:v", "1",
        "-vf", f"crop=iw:ih*{bottom - top}:0:ih*{top},format=gray", "-f", "rawvideo", "-",
    )
    return max(raw)


class Videos(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory()
        cls.dir = Path(cls._tmp.name)
        # A dark picture, so anything drawn on it is easy to see.
        cls.master = cls.dir / "cut.mp4"
        ffmpeg(
            "-f", "lavfi", "-i", "color=c=0x101010:s=1080x1920:r=30:d=2",
            "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
            "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-shortest", str(cls.master),
        )
        cls.preview = render.make_preview(cls.master)

    @classmethod
    def tearDownClass(cls):
        cls._tmp.cleanup()

    def test_free_copy_has_the_word_in_the_middle_and_the_badge_on_top(self):
        self.assertGreater(brightest(self.preview, 0.55, 0.61), 100)
        self.assertGreater(brightest(self.preview, 0.01, 0.07), 150)

    def test_free_copy_is_clean_everywhere_else(self):
        self.assertLess(brightest(self.preview, 0.12, 0.50), 40)
        self.assertLess(brightest(self.preview, 0.66, 1.00), 40)

    def test_clean_copy_is_never_marked(self):
        self.assertLess(brightest(self.master, 0.0, 1.0), 40)

    def test_open_copy_is_a_format_every_browser_carries(self):
        out = render.make_open_copy(self.preview, self.dir / "open.webm")
        got = streams(out)
        self.assertEqual(got["video"]["codec_name"], "vp9")
        self.assertEqual(got["audio"]["codec_name"], "opus")
        self.assertEqual((got["video"]["width"], got["video"]["height"]), (540, 960))
        self.assertGreater(brightest(out, 0.55, 0.61), 100)

    def test_open_copy_of_a_silent_video(self):
        silent = self.dir / "silent.mp4"
        ffmpeg("-i", str(self.master), "-an", "-c:v", "copy", str(silent))
        got = streams(render.make_open_copy(silent, self.dir / "silent.webm"))
        self.assertNotIn("audio", got)
        self.assertEqual(got["video"]["width"], render.OPEN_MAX_W)


class OpenCopies(unittest.TestCase):
    """The route that hands them out, with the encoder replaced by a copy."""

    VERSION = {"n": 1, "hd_key": "u/j/cut.mp4", "preview_key": "u/j/cut__preview.mp4", "marked": True}

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.store = LocalStorage(Path(tmp.name))
        for name, body in (("cut.mp4", b"clean"), ("cut__preview.mp4", b"marked")):
            path = Path(tmp.name) / "u" / "j" / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(body)
        self.root = Path(tmp.name)
        self.made: list[bytes] = []

        def fake(clip: Path, out: Path) -> Path:
            self.made.append(clip.read_bytes())
            out.write_bytes(b"open " + clip.read_bytes())
            return out

        api._open_known.clear()
        for target, value in (
            ("api.storage", self.store),
            ("api.make_open_copy", fake),
            ("api._owned", lambda job, user: ({"state": {"variations": [{"versions": [self.VERSION]}]}}, None)),
        ):
            patch = mock.patch(target, value)
            patch.start()
            self.addCleanup(patch.stop)

    def ask(self, hd: bool, n: int = 1) -> dict:
        with mock.patch("api._account", return_value={"hd": hd}):
            return api.open_version("j", 0, n, {"id": "u"})

    def test_free_gets_a_copy_of_the_marked_file(self):
        self.assertTrue(self.ask(hd=False)["url"].endswith("cut__preview.webm"))
        self.assertEqual(self.made, [b"marked"])

    def test_paid_gets_a_copy_of_the_clean_file(self):
        self.assertTrue(self.ask(hd=True)["url"].endswith("cut.webm"))
        self.assertEqual(self.made, [b"clean"])

    def test_made_once_however_many_ask_at_the_same_time(self):
        asks = [threading.Thread(target=api._open_copy, args=("u/j/cut.mp4",)) for _ in range(6)]
        [t.start() for t in asks]
        [t.join() for t in asks]
        self.assertEqual(len(self.made), 1)
        api._open_known.clear()  # a restarted server finds it in storage
        self.ask(hd=True)
        self.assertEqual(len(self.made), 1)

    def test_a_failure_is_not_remembered(self):
        with mock.patch("api.make_open_copy", side_effect=RuntimeError("no")), self.assertLogs("admultiply", "ERROR"):
            with self.assertRaises(api.HTTPException) as caught:
                self.ask(hd=False)
        self.assertEqual(caught.exception.status_code, 503)
        self.assertIn("url", self.ask(hd=False))

    def test_a_version_that_does_not_exist(self):
        with self.assertRaises(api.HTTPException) as caught:
            self.ask(hd=False, n=9)
        self.assertEqual(caught.exception.status_code, 404)

    def test_the_page_is_told_when_the_word_is_in_the_file(self):
        version = {**self.VERSION, "poster_key": ""}
        self.assertTrue(api._present_version(version, "x", False)["marked"])
        self.assertFalse(api._present_version(version, "x", True)["marked"])
        old = {k: v for k, v in version.items() if k != "marked"}
        self.assertFalse(api._present_version(old, "x", False)["marked"])


if __name__ == "__main__":
    unittest.main()
