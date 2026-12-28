"""Tests for taking subtitles out of the picture.

    python -m unittest test_subtitles

The first half is about what is a subtitle and what is not, which matters most:
wiping the brand off a bottle is worse than any subtitle left in. The second
half really does it, to a small ad made here, and needs the reader and the
drawing model. In the server image those are there and it always runs. On a
laptop without them it is skipped.
"""

from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from importlib.util import find_spec
from pathlib import Path
from unittest import mock

import pipeline
import subtitles
from edl import Variation
from ffmpeg_tools import ContentCrop, binary, probe
from subtitles import Box, Look, _follow, odd_ones, spoken, style_of
from transcribe import Transcript, Word

FONT = "fonts/ArchivoBlack-Regular.ttf"


def said(text: str, start: float = 0.0, each: float = 0.3) -> list[Word]:
    return [Word(round(start + i * each, 2), round(start + (i + 1) * each, 2), w) for i, w in enumerate(text.split())]


class Spoken(unittest.TestCase):
    words = said("our firm collagen is out of this world and I love it")

    def test_words_that_are_being_said(self):
        self.assertEqual(spoken("firm collagen", 0.6, self.words), 1.0)
        self.assertEqual(spoken("Firm Collagen!", 0.6, self.words), 1.0)

    def test_a_reader_that_drops_the_spaces_or_a_letter(self):
        self.assertEqual(spoken("OUTOF", 1.4, self.words), 1.0)
        self.assertGreater(spoken("firm colagen is out", 1.0, self.words), 0.8)

    def test_a_single_letter_has_to_be_a_word(self):
        self.assertEqual(spoken("I", 2.8, self.words), 1.0)
        self.assertEqual(spoken("L", 2.8, self.words), 0.0)

    def test_a_headline_a_handle_and_a_price_are_not_said(self):
        for text in ("Buy one get one free", "@numoss", "$29.99", "50% off"):
            self.assertLess(spoken(text, 1.0, self.words), 0.6, text)

    def test_words_said_much_later_do_not_count(self):
        self.assertLess(spoken("firm collagen", 30.0, self.words), 0.6)


class Following(unittest.TestCase):
    """Subtitles keep their place and their row. A product does not."""

    @staticmethod
    def line(text: str, y: float, x: float = 270, wide: float = 200, tall: float = 24) -> Box:
        return Box(text, x - wide / 2, y - tall / 2, x + wide / 2, y + tall / 2)

    def test_lines_are_followed_and_a_moving_bottle_is_not(self):
        reads = []
        for i in range(40):
            words = ["less rushing", "more intention", "every morning", "firm collagen"][i // 10]
            reads.append([self.line(words, 700), self.line("firm collagen", 640 + 3 * i, 200 + 4 * i)])
        found = _follow(reads, 24, 540)
        self.assertEqual([s.text for s in found], ["less rushing", "more intention", "every morning", "firm collagen"])
        self.assertTrue(all(s.box.middle[1] == 700 for s in found))

    def test_a_still_label_on_another_row_stays(self):
        reads = [
            [self.line(["one two", "three four", "five six", "seven eight"][i // 10], 700)]
            + ([self.line("firm", 655)] if 12 <= i < 17 else [])
            for i in range(40)
        ]
        self.assertNotIn("firm", [s.text for s in _follow(reads, 24, 540)])

    def test_a_third_line_that_comes_and_goes_with_the_others_is_one(self):
        reads = [
            [self.line(["one two", "three four", "five six", "seven eight"][i // 10], 700)]
            + ([self.line("and nine", 728)] if 10 <= i < 20 else [])
            for i in range(40)
        ]
        self.assertIn("and nine", [s.text for s in _follow(reads, 24, 540)])

    @unittest.skipUnless(find_spec("numpy"), "numpy is not on this machine")
    def test_a_line_that_does_not_look_like_the_others_is_not_one(self):
        import numpy as np

        def look(colour, beside=5.0):
            return Look(np.tile(np.array(colour), (50, 1)), np.full((50, 3), beside), True)

        yellow, label = look((250, 230, 5)), look((190, 175, 190), 180)
        colour = np.array((250, 230, 5))
        self.assertEqual(odd_ones([yellow] * 6 + [label], colour, [30] * 7), {6})
        self.assertEqual(odd_ones([yellow] * 7, colour, [30] * 7), set())

    @unittest.skipUnless(find_spec("numpy"), "numpy is not on this machine")
    def test_white_letters_with_an_outline_are_not_black_ones(self):
        """On something white the outline stands out more than the letters do."""
        import numpy as np

        def seen(behind):
            white, black, other = (np.full((25, 3), v) for v in (250, 3, behind))
            as_white = Look(np.vstack([white, white]), np.vstack([black, black]), True)
            as_black = Look(np.vstack([black, black]), np.vstack([white, other]), True)
            return {True: as_white, False: as_black}, None

        style = style_of([seen(250), seen(230), seen(120), seen(60)], [30, 30, 30, 30])
        self.assertTrue(style.light)
        self.assertGreater(style.colour.min(), 240)

    @unittest.skipUnless(find_spec("numpy"), "numpy is not on this machine")
    def test_plain_white_letters_are_not_the_gaps_between_them(self):
        import numpy as np

        def seen(behind):
            white, gap = (np.full((50, 3), v) for v in (250, behind))
            return {True: Look(white, gap, True), False: Look(gap, white, True)}, None

        self.assertTrue(style_of([seen(20), seen(90), seen(160), seen(220)], [30, 30, 30, 30]).light)


class Program(unittest.TestCase):
    """The work is done by a program of its own."""

    def test_it_can_be_called_off(self):
        stop = threading.Event()
        threading.Timer(0.5, stop.set).start()
        began = time.monotonic()
        code, why = subtitles._run([sys.executable, "-c", "import time; time.sleep(30)"], stop)
        self.assertEqual((code, why), (-1, "called off"))
        self.assertLess(time.monotonic() - began, 10)

    def test_it_is_stopped_when_it_takes_too_long(self):
        with mock.patch("subtitles.LONGEST_S", 0.5):
            code, why = subtitles._run([sys.executable, "-c", "import time; time.sleep(30)"], threading.Event())
        self.assertEqual(code, -1)
        self.assertIn("not done after", why)

    def test_it_is_not_given_our_keys(self):
        show = "import os; print(sorted(k for k in os.environ if k.startswith('TESTED_')))"
        keys = {"TESTED_API_KEY": "x", "TESTED_SECRET": "x", "TESTED_TOKEN": "x", "TESTED_OTHER": "x"}
        with mock.patch.dict("os.environ", keys):
            code, out = subtitles._run([sys.executable, "-c", show], threading.Event())
        self.assertEqual((code, out), (0, "['TESTED_OTHER']"))


class Ad(unittest.TestCase):
    """A small ad with a subtitle, a headline nobody says and a moving bottle."""

    SAYS = [("this one is really", 0.0, 1.2), ("firm collagen for you", 1.2, 2.4), ("try some every day", 2.4, 3.6)]

    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.dir = Path(cls._tmp.name)
        cls.words = [
            Word(a + i * (b - a) / 4, a + (i + 1) * (b - a) / 4, w)
            for text, a, b in cls.SAYS for i, w in enumerate(text.split())
        ]
        cls.transcript = Transcript(" ".join(t for t, *_ in cls.SAYS), cls.words, "english", 4.0, 0.0, True, 0.0)

        def text(what: str, y: str, x: str = "(w-tw)/2", size: int = 44, more: str = "") -> str:
            return f"drawtext=fontfile={FONT}:text='{what}':x={x}:y={y}:fontsize={size}:fontcolor=white{more}"

        plain = ",".join([
            text("Half price today", "120", size=40),
            text("FIRM COLLAGEN", "470+40*t", "60+50*t", size=26),
        ])
        burnt = ",".join(
            text(t, "720", size=38, more=f":borderw=4:bordercolor=black:enable='between(t,{a},{b - 0.02})'")
            for t, a, b in cls.SAYS
        )
        # Marked the way real ads are. The strip that is worked on is not.
        marked = "setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709"
        for name, words in (("truth", plain), ("ad", f"{plain},{burnt}")):
            subprocess.run(
                [binary("ffmpeg"), "-y", "-v", "error",
                 "-f", "lavfi", "-i", "gradients=s=540x960:r=30:d=4:c0=0x24506e:c1=0x9a5a3c:speed=0.02:seed=7",
                 "-f", "lavfi", "-i", "sine=frequency=330:duration=4",
                 "-vf", f"{words},format=yuv420p,{marked}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "12",
                 "-pix_fmt", "yuv420p", "-c:a", "aac", str(cls.dir / f"{name}.mp4")],
                check=True, cwd=Path(__file__).parent,
            )
        cls.source = probe(cls.dir / "ad.mp4")

    @classmethod
    def tearDownClass(cls):
        cls._tmp.cleanup()

    def setUp(self):
        cache = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(cache.cleanup)
        self.cache = Path(cache.name)
        # The model stays where it is while the cache moves.
        self.model = subtitles.model_path()
        for patch in (
            mock.patch("subtitles.CACHE_DIR", self.cache),
            mock.patch.dict("os.environ", {"LAMA_MODEL": str(self.model)}),
        ):
            patch.start()
            self.addCleanup(patch.stop)

    def test_whatever_goes_wrong_the_ad_is_cut_as_it_came(self):
        for answer in ({"return_value": (1, "no such model")}, {"side_effect": OSError("no memory")}):
            with mock.patch("subtitles._run", **answer), self.assertLogs("admultiply", "WARNING"):
                self.assertIs(subtitles.without_subtitles(self.source, self.transcript, "a"), self.source)
        self.assertEqual([p.name for p in self.cache.rglob("*.*")], [])

    def test_an_ad_without_any_is_searched_only_once(self):
        with mock.patch("subtitles._run", return_value=(subtitles.NOTHING_THERE, "")) as run:
            for _ in range(2):
                self.assertIs(subtitles.without_subtitles(self.source, self.transcript, "a"), self.source)
        self.assertEqual(run.call_count, 1)

    def test_an_ad_where_nobody_speaks_is_left_alone(self):
        silent = Transcript("", [], "english", 4.0, 0.0, True, 0.0)
        with mock.patch("subtitles._run") as run:
            self.assertIs(subtitles.without_subtitles(self.source, silent, "a"), self.source)
        run.assert_not_called()

    def test_clips_are_cut_from_the_clean_copy(self):
        clean = mock.Mock(width=1080, height=1920)
        footage = mock.Mock(source=mock.Mock(width=2160, height=3840), clean=clean)
        footage.content_crop = ContentCrop(2160, 2000, 0, 920)
        with (
            mock.patch("pipeline.render_variation", return_value=mock.Mock(duration=1.0)) as go,
            mock.patch("pipeline.faults", return_value=[]),
        ):
            pipeline._render(footage, Variation("a", ""), self.dir, fit="crop", opts=pipeline.Options(), text_band=None)
        self.assertIs(go.call_args.args[1], clean)
        self.assertEqual(go.call_args.kwargs["content_crop"], ContentCrop(1080, 1000, 0, 460))

    @unittest.skipUnless(
        os.environ.get("LAMA_MODEL")
        or (find_spec("torch") and find_spec("rapidocr_onnxruntime") and subtitles.model_path().exists()),
        "the reader and the drawing model are not on this machine",
    )
    def test_the_subtitles_go_and_nothing_else_does(self):
        import numpy as np

        clean = subtitles.without_subtitles(self.source, self.transcript, "real")
        self.assertNotEqual(clean.path, self.source.path, "nothing was taken out")
        self.assertTrue(clean.has_audio)
        self.assertAlmostEqual(probe(clean.path).duration, 4.0, delta=0.1)

        def frames(path: Path):
            raw = subprocess.run(
                [binary("ffmpeg"), "-v", "error", "-i", str(path), "-vf", "fps=30:start_time=0",
                 "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, check=True,
            ).stdout
            return np.frombuffer(raw, np.uint8).reshape(-1, 960, 540, 3).astype(np.int16)

        truth, ad, now = (frames(p) for p in (self.dir / "truth.mp4", self.source.path, clean.path))
        self.assertEqual(len(ad), len(now))
        written = np.abs(ad - truth).max(axis=3) > 40
        self.assertGreater(written.any(axis=(1, 2)).sum(), 100)
        # Where the words were, the picture is what it would have been.
        self.assertLess(np.abs(now - truth).max(axis=3)[written].mean(), 12)
        worst = max(np.abs(now[i] - truth[i]).max(axis=2)[written[i]].mean() for i in range(len(now)) if written[i].any())
        self.assertLess(worst, 30)
        # Beside them it did not get darker or lighter.
        beside = (now - ad)[:, 690:800, :40]
        self.assertLess(np.abs(beside.mean(axis=(0, 1, 2))).max(), 0.6)
        # The headline and the bottle are as they were.
        self.assertLess(np.abs(now - ad).max(axis=3)[:, :690].mean(), 3)
        # A second time it is there already.
        with mock.patch("subtitles._run") as run:
            self.assertEqual(subtitles.without_subtitles(self.source, self.transcript, "real").path, clean.path)
        run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
