"""Tests for how an ad becomes clips.

    python -m unittest test_cutting

The questions put to a model are answered here by stand ins, so these cost
nothing and run anywhere. What they hold in place is everything that has to be
true whatever a model answers: an ad always divides, words are never cut
through, clips play in the order they were planned, and nobody is ever handed
the same clip twice.
"""

from __future__ import annotations

import json
import subprocess
import tempfile
import unittest
from array import array
from pathlib import Path
from unittest import mock

import api
import check
import director
import listen
import pipeline
import render
from ai import AiError, Spend
from assemble import MIN_AD_SECONDS, THREE_FROM, clip_length, clips_wanted, make_clip, place, shared
from edl import EDL, Segment, Variation, offsets, remap_captions, validate
from ffmpeg_tools import binary, detect_content_crop, probe
from lines import MAX_LINE, build_lines, carry_marks, read_lines
from look import STEP, Look
from transcribe import Transcript, Word

# Shaped like the ad that was handed back to a customer three times over: 30
# seconds, one voice, and in the transcript not one mark of punctuation.
SCRIPT = (
    "The quiet minutes are quite possibly the best minutes of my day, | which for me means "
    "sitting down early and being kinder to my head. | Which is why I decided to start "
    "drinking slow roast coffee. | Less hurry, more flavour, | and part of it is finding "
    "things that wake me up without feeling like a jolt. | This coffee is smooth but "
    "strong. | It helps with my long mornings, | focus and mood from the first cup, | "
    "without a complicated machine. | So if you're looking for a morning coffee blend "
    "that's an all rounder and can carry your day, | and you need to try slow roast coffee."
)


def speak(script: str, start: float = 0.4, word: float = 0.24, pause: float = 0.3):
    """Words with times and the sound that goes with them. `|` is a pause."""
    words, quiet, t = [], [], start
    for token in script.split():
        if token == "|":
            quiet.append((t, t + pause))
            t += pause
            continue
        words.append(Word(round(t, 3), round(t + word, 3), token.strip(".,!?;:")))
        t += word
    length = t + 0.3
    levels = [2000] * int(length / STEP)
    for a, b in [(0, start), *quiet, (t, length)]:
        for i in range(int(a / STEP), min(int(b / STEP), len(levels))):
            levels[i] = 60
    text = script.replace("| ", "")
    transcript = Transcript(text, words, "english", length, 0.0, True, 0.0, "speech", t)
    return transcript, Look(cuts=[], levels=levels, sheet=None), length


def bare(text: str) -> str:
    for mark in ".,":
        text = text.replace(mark, "")
    return text.lower()


class Lines(unittest.TestCase):
    def check_covers(self, lines, length):
        self.assertGreater(len(lines), 1)
        for a, b in zip(lines, lines[1:]):
            self.assertLessEqual(a.cut_out, b.cut_in + 0.06)
            self.assertLess(a.cut_in, b.cut_in)
        for x in lines:
            self.assertLessEqual(x.length, MAX_LINE + 1.5, x)
            self.assertGreater(x.length, 0.3, x)
        self.assertEqual(lines[0].cut_in, 0.0)
        self.assertAlmostEqual(lines[-1].cut_out, length, delta=0.6)

    def test_an_ad_with_punctuation_divides_where_it_is_marked(self):
        transcript, look, length = speak(SCRIPT)
        lines = build_lines(transcript, look, length)
        self.check_covers(lines, length)
        self.assertEqual(lines[0].text, "The quiet minutes are quite possibly the best minutes of my day,")
        self.assertTrue(lines[-1].closes)

    def test_an_ad_with_no_punctuation_still_divides(self):
        """The fault: one line, so one possible cut, delivered three times."""
        transcript, look, length = speak(SCRIPT)
        transcript.text = bare(transcript.text)
        self.check_covers(build_lines(transcript, look, length), length)

    def test_an_ad_with_no_punctuation_and_no_pauses_still_divides(self):
        transcript, look, length = speak(bare(SCRIPT), pause=0.0)
        self.check_covers(build_lines(transcript, look, length), length)

    def test_an_ad_where_nobody_speaks_divides_at_its_shots(self):
        silent = Transcript("", [], "?", 40.0, 0.0, True, 0.0, "none", 0.0)
        look = Look(cuts=[4.0, 4.5, 9.0, 21.0, 33.0], levels=[], sheet=None)
        lines = build_lines(silent, look, 40.0)
        self.check_covers(lines, 40.0)
        self.assertTrue({4.0, 9.0, 21.0, 33.0} <= {x.cut_in for x in lines})

    def test_one_long_silent_shot_still_divides(self):
        silent = Transcript("", [], "?", 20.0, 0.0, True, 0.0, "none", 0.0)
        self.check_covers(build_lines(silent, Look([], [], None), 20.0), 20.0)

    def test_a_silent_stretch_between_words_is_a_line_of_its_own(self):
        transcript, look, length = speak("Look at this. | It works.", pause=6.0)
        lines = build_lines(transcript, look, length)
        self.assertEqual([x.spoken for x in lines[:1] + lines[-1:]], [True, True])
        self.assertTrue(any(not x.spoken for x in lines[1:-1]))

    def test_cuts_land_in_the_pauses_even_when_the_words_are_timed_early(self):
        """Whisper counts the pause before a word as part of the word."""
        transcript, look, length = speak(SCRIPT)
        words = transcript.words
        for a, b in zip(words, words[1:]):
            b.start = a.end
        for line in build_lines(transcript, look, length)[1:]:
            with self.subTest(line=line.n):
                self.assertLess(look.level(line.cut_in), 1000)

    def test_only_marks_are_taken_from_a_model(self):
        said = "less hurry more flavour i need slow roast coffee"
        self.assertEqual(
            carry_marks(said, "Less hurry, more flavour. I need Slo-Roast coffee!"),
            "Less hurry, more flavour. I need slow roast coffee!",
        )
        self.assertEqual(carry_marks(said, "Something else entirely was written here."), "")

    def test_no_help_from_a_model_is_not_the_end_of_it(self):
        transcript, look, length = speak(bare(SCRIPT))
        with (
            mock.patch("lines.cache_read", return_value=None),
            mock.patch("lines.cache_write"),
            mock.patch("lines.ask", side_effect=AiError("down")),
        ):
            lines = read_lines(transcript, look, length, "x", "key", Spend())
        self.check_covers(lines, length)

    def test_a_joining_word_comes_off_only_where_the_sound_dips(self):
        transcript, look, length = speak("Buy it now please today. | and | you need to try slow roast coffee.", pause=0.12)
        self.assertEqual(build_lines(transcript, look, length)[-1].lead, "and")
        transcript, look, length = speak("Buy it now please today. | and you need to try slow roast coffee.")
        self.assertEqual(build_lines(transcript, look, length)[-1].lead, "")


class Lengths(unittest.TestCase):
    def test_the_lengths_that_were_agreed(self):
        for ad, low, high, count in ((90, 20, 25, 3), (60, 15, 20, 3), (45, 12, 16, 3), (30, 8, 13, 3), (17, 6.5, 11, 2)):
            with self.subTest(ad=ad):
                a, b = clip_length(ad)
                self.assertGreaterEqual(a, low)
                self.assertLessEqual(b, high)
                self.assertEqual(clips_wanted(ad), count)


def idea(*blocks, purpose="The hook", title="A title", drop=False):
    return {
        "purpose": purpose, "title": title, "logline": "What happens.",
        "blocks": [{"first": a, "last": b, "drop_brackets": drop, "why": ""} for a, b in blocks],
    }


class Clips(unittest.TestCase):
    def setUp(self):
        self.transcript, self.look, self.length = speak(SCRIPT)
        self.lines = build_lines(self.transcript, self.look, self.length)

    def clip(self, *blocks, **kw):
        return make_clip(idea(*blocks, **kw), self.lines, self.look, self.length, (8, 13))

    def test_blocks_play_in_the_order_they_were_given(self):
        clip = self.clip((9, 9), (4, 5))
        self.assertEqual(clip.problems, [])
        self.assertGreater(clip.segments[0].start, clip.segments[1].start)

    def test_lines_that_follow_on_are_not_cut_apart(self):
        self.assertEqual(len(self.clip((3, 3), (4, 5)).segments), 1)

    def test_what_is_wrong_is_said(self):
        for blocks, words in (
            (((1, 1),), "too short"),
            (((1, 9),), "too long"),
            (((1, 40),), "no line 40"),
            (((4, 5), (5, 7)), "twice"),
            (((4, 6),), "middle of a sentence"),
            ((), "no usable blocks"),
        ):
            with self.subTest(blocks=blocks):
                self.assertIn(words, " ".join(self.clip(*blocks).problems))

    def test_the_sound_of_a_join_stays_inside_the_pauses(self):
        clip = self.clip((4, 5), (9, 9))
        self.assertLessEqual(clip.joins[0], 0.25)
        self.assertGreaterEqual(clip.joins[0], render.MIN_JOIN)

    def test_a_flash_of_the_next_shot_is_never_shown(self):
        first = self.lines[3]
        self.look.cuts = [round(first.start + 0.15, 2), round(self.lines[4].cut_out - 0.1, 2)]
        clip = self.clip((4, 5), (9, 9))
        shown_from = clip.segments[0].start - clip.segments[0].lead
        shown_to = clip.segments[0].end + clip.segments[0].tail
        self.assertGreaterEqual(shown_from, self.look.cuts[0] - 0.01)
        self.assertLessEqual(shown_to, self.look.cuts[1] + 0.01)

    def test_titles_have_no_dashes(self):
        self.assertEqual(self.clip((4, 5), title="Calm \u2014 not chaos").title, "Calm, not chaos")


GOOD = {"opening_ok": True, "joins_ok": True, "ending_ok": True, "hook": 4, "sense": 4, "sells": 4, "problem": ""}


class Directing(unittest.TestCase):
    """The whole decision, with stand ins for the two questions."""

    def setUp(self):
        self.transcript, self.look, self.length = speak(SCRIPT)
        self.lines = build_lines(self.transcript, self.look, self.length)
        self.source = mock.Mock(duration=self.length, has_audio=False)
        self.asked = []

    def direct(self, *rounds, review=None):
        """`rounds` is what the director answers each time it is asked."""
        answers = iter(rounds)

        def ask(key, system, user, schema, *, name, **_):
            text = user[0]["text"]
            self.asked.append((name, text))
            if name == "ideas":
                return {
                    "product": "Coffee", "audience": "Everyone", "format": "lifestyle",
                    "arc": "", "reframe": "crop", "ideas": next(answers),
                }
            ids = [x.split(",")[0] for x in text.split("CLIP ")[1:]]
            return {"clips": [{**GOOD, **(review or {}).get(i, {}), "id": i} for i in ids], "same_ad": []}

        with mock.patch("director.ask", ask), mock.patch("director.tune", return_value=0.0):
            return director.direct(self.source, self.lines, self.look, "", "english", "key", Spend())

    def test_three_different_clips(self):
        d = self.direct([idea((1, 3)), idea((4, 5), (9, 9)), idea((6, 7), (9, 9))])
        self.assertEqual(len(d.clips), 3)
        self.assertEqual(d.note, "")
        self.assertEqual(len(self.asked), 2)

    def test_the_same_idea_over_and_over_is_not_delivered(self):
        same = [idea((1, 3), purpose=p) for p in ("The hook", "The story", "The benefits")]
        with self.assertRaises(director.NotEnough):
            self.direct(same, same)

    def test_the_whole_ad_is_not_a_clip(self):
        whole = [idea((1, 9))] * 3
        with self.assertRaises(director.NotEnough):
            self.direct(whole, whole)

    def test_two_when_a_third_would_repeat_and_the_customer_is_told(self):
        two = [idea((1, 3)), idea((4, 5), (9, 9)), idea((1, 3))]
        d = self.direct(two, two)
        self.assertEqual(len(d.clips), 2)
        self.assertEqual(d.note, director.TWO_CLIPS_NOTE)

    def test_a_second_try_hears_what_was_wrong_with_the_first(self):
        first = [idea((1, 3)), idea((1, 9)), idea((4, 5), (9, 9))]
        d = self.direct(first, [idea((6, 7), (9, 9))], review={"C": {"joins_ok": False, "problem": "It breaks at the cut."}})
        self.assertEqual(len(d.clips), 2)
        again = [text for name, text in self.asked if name == "ideas"][1]
        self.assertIn("too long", again)
        self.assertIn("It breaks at the cut.", again)

    def test_a_clip_the_reviewer_calls_broken_is_never_delivered(self):
        ideas = [idea((1, 3)), idea((4, 5), (9, 9)), idea((6, 7), (9, 9))]
        d = self.direct(ideas, ideas, review={k: {"opening_ok": False} for k in "AD"})
        self.assertNotIn(1, [c.blocks[0].first for c in d.clips])

    def test_a_silent_ad_is_not_turned_away_over_how_a_shot_ends(self):
        self.look = Look([2.4, 4.8, 7.2, 9.6, 12.0, 14.4], [], None)
        self.lines = build_lines(Transcript("", [], "?", 17.0, 0.0, True, 0.0, "none", 0.0), self.look, 17.0)
        self.source = mock.Mock(duration=17.0, has_audio=False)
        ideas = [idea((1, 3)), idea((4, 6)), idea((2, 4)), idea((3, 5)), idea((5, 7))]
        fussy = {k: {"ending_ok": False, "problem": "She is still stirring."} for k in "ABCDEFGHIJKLMN"}
        d = self.direct(ideas, ideas, review=fussy)
        self.assertEqual(len(d.clips), 2)
        self.assertEqual(d.note, director.SHORT_AD_NOTE)
        with self.assertRaises(director.NotEnough) as nothing:
            self.direct(ideas, ideas, review={k: {"sense": 1} for k in "ABCDEFGHIJKLMN"})
        self.assertIn('"', str(nothing.exception))

    def test_a_long_shared_ending_is_still_a_repeat(self):
        a = make_clip(idea((3, 3), (8, 9)), self.lines, self.look, self.length, (8, 13))
        b = make_clip(idea((5, 5), (8, 9)), self.lines, self.look, self.length, (8, 13))
        self.assertGreater(shared(a, b), director.MAX_SHARED_IN_ALL)


    def recut(self, *answers, picks, others=(), review=None):
        given = iter(answers)

        def ask(key, system, user, schema, *, name, **_):
            self.asked.append((name, user[0]["text"]))
            if name == "recut":
                return {"idea": next(given)}
            return {"clips": [{**GOOD, **(review or {}), "id": "A"}], "same_ad": []}

        def at(*run):
            return [{"start": self.lines[a - 1].cut_in, "end": self.lines[b - 1].cut_out} for a, b in run]

        with mock.patch("director.ask", ask), mock.patch("director.tune", return_value=0.0):
            return director.recut(
                self.source, self.lines, self.look, "", "english",
                {"strategy": "The hook", "title": "T", "logline": "", "picks": at(*picks)},
                [{"strategy": "The story", "title": "Mornings", "picks": at(*o)} for o in others],
                "key", Spend(), intent="different_opening",
            )

    def test_a_re_cut_is_not_a_copy_of_their_other_clip(self):
        clip = self.recut(
            idea((4, 5), (9, 9)), idea((6, 7), (9, 9)),
            picks=[(1, 3)], others=[[(4, 5), (9, 9)]],
        )
        self.assertEqual(clip.blocks[0].first, 6)
        again = [text for name, text in self.asked if name == "recut"][1]
        self.assertIn('too close to their clip "Mornings"', again)

    def test_a_re_cut_that_never_gets_good_still_gives_the_better_one(self):
        clip = self.recut(
            idea((4, 5), (9, 9)), idea((6, 7), (9, 9)), picks=[(1, 3)], review={"hook": 1},
        )
        self.assertIn(clip.blocks[0].first, (4, 6))


class Listening(unittest.TestCase):
    def edge(self, words, start=True, unwanted=()):
        return listen.Edge(None, None, 0.0, start, words.split(), list(unwanted))

    def test_a_short_word_that_was_cut_off_is_missed(self):
        """A re-cut once opened on "decided to start", without its "I"."""
        opening = self.edge("i decided to start taking")
        self.assertLess(listen.score("decided to start taking".split(), opening), listen.GOOD)
        self.assertEqual(listen.score("i decided to start taking".split(), opening), 1.0)
        ending = self.edge("they are good for me", start=False)
        self.assertLess(listen.score("they are good for".split(), ending), listen.GOOD)

    def test_words_that_run_together_are_not_pulled_apart(self):
        """"Why I" has no gap in it. A cut there passes only by a hair, so the
        joining words go back on."""
        transcript, look, length = speak(SCRIPT)
        lines = build_lines(transcript, look, length)
        line = next(x for x in lines if x.text.startswith("Which is why"))
        clip = make_clip(idea((line.n, line.n), (9, 9)), lines, look, length, (3, 30))
        whole = "i decided to start taking".split()

        def tuned(gap):
            line.lead, line.cut_past_lead = "Which is why", line.cut_in + 0.7
            clip.blocks[0].drop_lead = True
            place(clip, lines, look, length)
            gone = line.cut_past_lead + gap
            ear = mock.Mock(seconds=0.0)
            ear.hear = lambda a, b: whole if a <= gone else whole[1:]
            with mock.patch("listen.Ear", return_value=ear), mock.patch("listen._tries", return_value=[]):
                listen.tune([clip], lines, look, mock.Mock(has_audio=True, duration=length), "key", "english", {
                    (b.last, False, False) for b in clip.blocks} | {(9, True, False)})
            return line.lead

        self.assertEqual(tuned(gap=0.10), "Which is why")
        self.assertEqual(tuned(gap=0.01), "")

    def test_one_word_written_as_two_is_not_a_fault(self):
        self.assertGreaterEqual(listen.score("allrounder and help".split(), self.edge("all rounder and help")), listen.GOOD)
        self.assertGreaterEqual(listen.score("all rounder and help".split(), self.edge("allrounder and help")), listen.GOOD)


class LastGuard(unittest.TestCase):
    def test_two_clips_that_are_the_same_never_pass(self):
        whole = [Segment(0, 29.9)]
        edl = EDL("ad.mp4", [Variation("a", "The hook", segments=whole), Variation("b", "The story", segments=whole)])
        self.assertIn("same clip", " ".join(validate(edl, 30.0)))

    def test_captions_follow_the_order_clips_play_in(self):
        v = Variation("a", "", segments=[Segment(20, 24), Segment(5, 8)], joins=[0.1])
        v.captions = [api_caption(6, 7, "later"), api_caption(21, 22, "first")]
        got = remap_captions(v, offsets([4.0, 3.0], [0.1]))
        self.assertEqual([(c.text, round(c.start, 2)) for c in got], [("first", 1.0), ("later", 4.9)])


def api_caption(a, b, text):
    from edl import Caption
    return Caption(a, b, text)


def ffmpeg(*args: str) -> bytes:
    return subprocess.run([binary("ffmpeg"), "-v", "error", "-y", *args], check=True, capture_output=True).stdout


def colour(path: Path, at: float) -> tuple[int, int, int]:
    raw = ffmpeg("-ss", f"{at:.3f}", "-i", str(path), "-frames:v", "1", "-vf", "scale=1:1:flags=area,format=rgb24", "-f", "rawvideo", "-")
    return tuple(raw[:3])


class Rendering(unittest.TestCase):
    """A real ad of three plain colours, really cut."""

    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.dir = Path(cls._tmp.name)
        cls.ad = cls.dir / "ad.mp4"
        ffmpeg(
            "-f", "lavfi", "-i", "color=red:s=180x320:r=30:d=4",
            "-f", "lavfi", "-i", "color=lime:s=180x320:r=30:d=4",
            "-f", "lavfi", "-i", "color=blue:s=180x320:r=30:d=4",
            "-f", "lavfi", "-i", "sine=frequency=440:duration=11",
            "-filter_complex", "[0][1][2]concat=n=3[v]", "-map", "[v]", "-map", "3:a",
            "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", str(cls.ad),
        )
        cls.source = probe(cls.ad)

    @classmethod
    def tearDownClass(cls):
        cls._tmp.cleanup()

    def cut(self, name, *segments, joins=()):
        v = Variation(name, "The hook", segments=list(segments), joins=list(joins))
        with mock.patch.dict("os.environ", {"X264_PRESET": "ultrafast"}):
            return v, render.render_variation(v, self.source, self.dir / name)

    def test_a_phone_video_that_is_stored_on_its_side_keeps_all_of_its_picture(self):
        side, phone = self.dir / "side.mp4", self.dir / "phone.mp4"
        ffmpeg("-t", "2", "-i", str(self.ad), "-vf", "transpose=1", "-c:v", "libx264", "-preset", "ultrafast", str(side))
        ffmpeg("-display_rotation", "90", "-i", str(side), "-c", "copy", str(phone))
        source = probe(phone)
        self.assertEqual((source.width, source.height), (180, 320))
        self.assertFalse(detect_content_crop(source).is_significant(source))

    def test_it_plays_in_order_opens_at_full_picture_and_keeps_its_length(self):
        # Blue first, then red. The sound stops at 11s, inside the first piece.
        v, clip = self.cut("order", Segment(8.5, 11.9), Segment(0.5, 3.0), joins=[0.1])
        self.assertAlmostEqual(clip.duration, 5.8, delta=0.02)
        self.assertEqual(check.faults(clip.output, clip.duration, v, self.source), [])
        r, g, b = colour(clip.output, 0.0)
        self.assertGreater(b, 180, "the first frame has to be at full brightness")
        r, g, b = colour(clip.output, 4.5)
        self.assertGreater(r, 180)

    def test_every_shot_is_read_from_its_own_place(self):
        """Read once for all of them, a clip that opens on a late line held
        every earlier frame in memory: 3 GB for a phone video."""
        with mock.patch("render.run", wraps=render.run) as go:
            self.cut("inputs", Segment(9.0, 11.0), Segment(4.5, 7.5), Segment(0.5, 3.0), joins=[0.1, 0.1])
        args = go.call_args.args[0]
        self.assertEqual(args.count(str(self.ad.resolve())), 3)
        self.assertEqual([args[i + 1] for i, a in enumerate(args) if a == "-ss"], ["8.000", "3.500", "0.000"])

    def test_a_very_short_join_never_skips_into_the_next_shot(self):
        """A join is hardly more than a frame long. When rounding left the first
        shot a frame short of it, the picture jumped ahead by as much as had
        already played, and stopped that much before the sound did."""
        for k in (9, 18, 27):
            with self.subTest(k=k):
                start, length = round(0.5 + k * 0.0371, 3), 1.5 + k / 300
                v, clip = self.cut(
                    f"short{k}", Segment(start, round(start + length, 3)), Segment(5.0, 9.5), joins=[0.04]
                )
                self.assertEqual(check.faults(clip.output, clip.duration, v, self.source), [])
                # The ad turns from green to blue at 8s, 3s into the second shot.
                turns = length - 0.04 + 3.0
                r, g, b = colour(clip.output, turns - 0.15)
                self.assertGreater(g, 180)
                r, g, b = colour(clip.output, turns + 0.15)
                self.assertGreater(b, 180)

    def test_the_sound_follows_the_order_and_never_drops_out(self):
        """FFmpeg's own ways of joining sound went silent on clips like these,
        each version on different ones."""
        ad = self.dir / "tones.mp4"
        ffmpeg(
            "-f", "lavfi", "-i", "color=red:s=180x320:r=30:d=9",
            "-f", "lavfi", "-i", "sine=f=300:d=3", "-f", "lavfi", "-i", "sine=f=900:d=3",
            "-f", "lavfi", "-i", "sine=f=2700:d=3",
            "-filter_complex", "[1][2][3]concat=n=3:v=0:a=1[a]", "-map", "0:v", "-map", "[a]",
            "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", str(ad),
        )
        v = Variation("tones", "", joins=[0.2, 0.1], segments=[
            Segment(6.5, 8.5), Segment(0.5, 2.5), Segment(3.5, 5.5),
        ])
        clip = render.render_variation(v, probe(ad), self.dir / "tones")
        raw = subprocess.run(
            [binary("ffmpeg"), "-v", "error", "-i", str(clip.output), "-ac", "1", "-ar", "8000", "-f", "s16le", "-"],
            capture_output=True, check=True,
        ).stdout
        sound = array("h", raw)
        self.assertAlmostEqual(len(sound) / 8000, 5.7, delta=0.1)

        def pitch(a, b):
            part = sound[int(a * 8000): int(b * 8000)]
            return sum((x < 0) != (y < 0) for x, y in zip(part, part[1:])) / 2 / (b - a)

        for (a, b), hz in [((0.2, 1.7), 2700), ((2.1, 3.5), 300), ((4.0, 5.2), 900)]:
            self.assertAlmostEqual(pitch(a, b), hz, delta=hz * 0.03)
        loud = [max(sound[i: i + 400]) for i in range(400, len(sound) - 3200, 400)]
        self.assertGreater(min(loud), 0.5 * max(loud), "a hole in the sound")
        self.assertEqual(list((self.dir / "tones").glob("*.wav")), [])

    def test_a_held_first_frame_hides_the_shot_before_it(self):
        v, clip = self.cut("hold", Segment(3.8, 7.5, lead=-0.2))
        self.assertAlmostEqual(probe(clip.output).duration, 3.7, delta=0.1)
        r, g, b = colour(clip.output, 0.0)
        self.assertGreater(g, 180)
        self.assertLess(r, 60)

    def test_a_black_opening_is_noticed(self):
        black = self.dir / "black.mp4"
        ffmpeg(
            "-f", "lavfi", "-i", "color=black:s=1080x1920:r=30:d=2", "-f", "lavfi", "-i", "sine=duration=2",
            "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", str(black),
        )
        found = check.faults(black, 2.0, Variation("a", "", segments=[Segment(0.5, 2.5)]), self.source)
        self.assertIn("it opens on a black frame", found)

    def test_a_picture_that_stops_before_the_sound_is_noticed(self):
        early = self.dir / "early.mp4"
        ffmpeg(
            "-f", "lavfi", "-i", "color=red:s=1080x1920:r=30:d=1", "-f", "lavfi", "-i", "sine=duration=3",
            "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", str(early),
        )
        found = check.faults(early, 3.0, Variation("a", "", segments=[Segment(0.5, 3.5)]), self.source)
        self.assertEqual(found, ["its picture runs 1.00s and should run 3.00s"])

    def test_a_bad_clip_is_made_again_once_and_then_fails(self):
        footage = mock.Mock(source=self.source, content_crop=None)
        made = mock.Mock(output=self.ad, duration=1.0)
        with (
            mock.patch("pipeline.render_variation", return_value=made) as go,
            mock.patch("pipeline.faults", return_value=["it is upside down"]),
            self.assertLogs("admultiply", "WARNING"),
        ):
            with self.assertRaises(RuntimeError):
                pipeline._render(footage, Variation("a", ""), self.dir, fit="crop", opts=pipeline.Options(), text_band=None)
        self.assertEqual(go.call_count, 2)


class Customers(unittest.TestCase):
    def test_what_a_customer_is_told_when_there_is_nothing_to_cut(self):
        self.assertIn("your token has been returned", api._customer_reason(director.NotEnough([])))
        self.assertEqual(api._customer_reason(RuntimeError("ffmpeg failed")), api.GENERIC_FAILURE)

    def test_a_re_cut_of_a_job_made_before_versions_kept_their_parts(self):
        row = {"state": {"report": {"variations": [
            {"strategy": "Social proof", "reframe": "crop", "picks": [{"start": 1, "end": 9}]},
        ]}}}
        old = {"strategy": "Social proof", "active": 0, "versions": [{"n": 1, "title": "T", "logline": "L"}]}
        self.assertEqual(api._as_made(row, 0, old)["picks"], [{"start": 1, "end": 9}])
        new = {**old, "active": 1, "versions": [*old["versions"], {"n": 2, "title": "U", "picks": [{"start": 3, "end": 8}]}]}
        got = api._as_made(row, 0, new)
        self.assertEqual((got["title"], got["picks"]), ("U", [{"start": 3, "end": 8}]))

    def test_the_actions_on_offer_are_the_ones_the_dashboard_has(self):
        site = Path(__file__).resolve().parent.parent / "src/lib/refine.ts"
        if not site.exists():
            self.skipTest("the site is not beside the pipeline in the image")
        text = site.read_text(encoding="utf-8")
        for key in director.REFINE_INTENTS:
            self.assertIn(f'"{key}"', text)

    def test_the_site_turns_away_the_same_lengths_and_expects_the_same_count(self):
        site = Path(__file__).resolve().parent.parent / "src/lib/clips.ts"
        if not site.exists():
            self.skipTest("the site is not beside the pipeline in the image")
        text = site.read_text(encoding="utf-8")
        for name, value in [
            ("MIN_SECONDS", MIN_AD_SECONDS), ("MAX_SECONDS", 90), ("THREE_FROM_SECONDS", THREE_FROM),
        ]:
            self.assertIn(f"export const {name} = {value:g};", text)


if __name__ == "__main__":
    unittest.main()
