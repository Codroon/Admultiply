"""Listens to every edge of a chosen clip and moves the ones that clip a word.

The transcript says when each word was spoken, but only roughly: a cut placed
by it can turn "routine" into "route" or leave half of the word before. The
loudness helps and cannot tell a quiet "n" from a pause. What does settle it is
playing the first and last seconds of each piece to the same ear that wrote the
transcript and seeing whether it hears the right words.

So each edge is played once where it is. The few that come back wrong are tried
at several points nearby, all at once, and the best one is kept. This runs on
the clips that were chosen and nothing else, on two and a half seconds of sound
at a time, so it adds a few seconds and well under a cent.
"""

from __future__ import annotations

import logging
import re
import subprocess
import tempfile
import wave
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from difflib import SequenceMatcher
from pathlib import Path

from assemble import Block, Clip
from ffmpeg_tools import SourceInfo, binary
from lines import Line
from look import Look
from net import ApiError, post_multipart
from transcribe import MODEL, PRICE_PER_MINUTE

log = logging.getLogger("admultiply")

URL = "https://api.openai.com/v1/audio/transcriptions"
RATE = 16_000
HEAR = 2.6     # seconds of sound either side of an edge
WORDS = 3      # how many words next to the edge have to be right
AT_ONCE = 12

# Where else to try an edge, in seconds from where it is, nearest first.
START_TRIES = (0.05, -0.05, 0.10, -0.10, -0.16, 0.16)
END_TRIES = (0.05, 0.10, -0.05, 0.16, -0.10)

_NOT_WORD = re.compile(r"[^\w]+", re.UNICODE)


@dataclass
class Edge:
    clip: Clip
    block: Block
    at: float
    start: bool          # an edge into a block, or out of one
    words: list[str]     # what should be heard next to it
    unwanted: list[str]  # joining words that were cut off and must not be heard


def _bare(text: str) -> list[str]:
    return [w for w in (_NOT_WORD.sub("", t).lower() for t in text.split()) if w]


def _like(a: str, b: str) -> float:
    return 1.0 if a == b else SequenceMatcher(None, a, b).ratio()


def score(heard: list[str], edge: Edge) -> float:
    """How well what was heard matches the words at the edge, 1.0 for exactly.

    The word at the edge itself is worth as much as the ones behind it put
    together, since it is the one a bad cut damages.
    """
    wanted = edge.words
    if not wanted:
        return 1.0
    if not heard:
        return 0.0
    if not edge.start:
        heard, wanted = heard[::-1], wanted[::-1]
    wanted = wanted[:WORDS]

    # A word can be written as two ("all rounder") or two as one, so what
    # stands at the edge is compared as sound and not only word for word.
    first = _like(wanted[0], heard[0])
    # Unless what stands there is the next word, whole. Then the one before it
    # is gone, and a short one leaves no other trace: "decided" is nine tenths
    # of "I decided".
    missing = len(wanted) > 1 and _like(wanted[1], heard[0]) > max(first, 0.9)
    if not missing:
        first = max(first, _like(_joined(wanted[:2], edge), _joined(heard[:1], edge)),
                    _like(_joined(wanted[:1], edge), _joined(heard[:2], edge)))
    rest = [max((_like(w, h) for h in heard[: WORDS + 2]), default=0.0) for w in wanted[1:]]
    total = 0.5 * first + 0.5 * (sum(rest) / len(rest) if rest else first)
    if edge.start and edge.unwanted and heard[0] in edge.unwanted:
        total -= 0.4
    return max(0.0, total)


def _joined(words: list[str], edge: Edge) -> str:
    return "".join(words if edge.start else reversed(words))


GOOD = 0.93

# A line that starts without its joining words is played twice, the second time
# from this much later. Where there is a real gap that changes nothing. Where
# there is none, as in "which is why I decided", the first time can pass on the
# last trace of a word that nobody will hear in the clip.
MARGIN = 0.03
# Below this the joining words stay on.
KEEP = GOOD - 0.08

# Two seconds of speech is not much to recognise a language by, and a wrong
# guess comes back translated. The transcript already settled it, by name; the
# request takes a code. Anything not listed is left for it to work out.
CODES = {
    "english": "en", "spanish": "es", "french": "fr", "german": "de", "italian": "it",
    "portuguese": "pt", "dutch": "nl", "polish": "pl", "turkish": "tr", "arabic": "ar",
    "hindi": "hi", "urdu": "ur", "russian": "ru", "ukrainian": "uk", "japanese": "ja",
    "korean": "ko", "chinese": "zh", "indonesian": "id", "swedish": "sv", "danish": "da",
    "norwegian": "no", "finnish": "fi", "greek": "el", "romanian": "ro", "czech": "cs",
    "hungarian": "hu", "hebrew": "he", "thai": "th", "vietnamese": "vi",
}


class Ear:
    """The ad's sound, and a way to ask what is heard in a piece of it."""

    def __init__(self, source: SourceInfo, api_key: str, language: str) -> None:
        self.key = api_key
        code = CODES.get(language.lower())
        self.asked = {"model": MODEL, "response_format": "json", **({"language": code} if code else {})}
        self.seconds = 0.0
        self.pcm = subprocess.run(
            [
                binary("ffmpeg"), "-v", "error", "-i", str(source.path.resolve()),
                "-map", "0:a:0", "-af", "aresample=async=1:first_pts=0",
                "-ac", "1", "-ar", str(RATE), "-f", "s16le", "-",
            ],
            capture_output=True, check=True,
        ).stdout

    def hear(self, start: float, end: float) -> list[str]:
        a = max(0, int(start * RATE)) * 2
        b = min(len(self.pcm), int(end * RATE) * 2)
        self.seconds += (b - a) / 2 / RATE
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "edge.wav"
            with wave.open(str(path), "wb") as w:
                w.setnchannels(1)
                w.setsampwidth(2)
                w.setframerate(RATE)
                # A little silence either side, as a clip would have. Without
                # it the first word is often missed however clean the cut is.
                pad = b"\x00\x00" * int(0.25 * RATE)
                w.writeframes(pad + self.pcm[a:b] + pad)
            answer = post_multipart(
                URL, {"Authorization": f"Bearer {self.key}"},
                fields=self.asked,
                files={"file": path}, timeout=30, attempts=2,
            )
        return _bare(str(answer.get("text", "")))


def _edges(clip: Clip, by_n: dict[int, Line]) -> list[Edge]:
    out = []
    for block, shown in zip(clip.blocks, clip.segments):
        first, last = by_n[block.first], by_n[block.last]
        said = _bare(clip.said(block))
        if first.spoken:
            unwanted = _bare(first.lead) if block.drop_lead else []
            out.append(Edge(clip, block, shown.start, True, said, unwanted))
        if last.spoken:
            out.append(Edge(clip, block, shown.end, False, said, []))
    return out


def _tries(edge: Edge, by_n: dict[int, Line], look: Look, duration: float) -> list[float]:
    """Other places an edge could go."""
    if edge.start and edge.block.drop_lead:
        # The joining word may end well before or after it was said to, so try
        # every dip in the sound across the first second of the line.
        line = by_n[edge.block.first]
        points = [line.cut_in + 0.06 + i * 0.02 for i in range(55)]
        dips = [
            t for t in points
            if look.level(t) <= look.level(t - 0.02) and look.level(t) < look.level(t + 0.02)
        ]
        dips.sort(key=lambda t: abs(t - edge.at))
        near = [edge.at + 0.04, edge.at - 0.04]
        return [t for t in [*near, *dips[:7]] if abs(t - edge.at) > 0.015]
    steps = START_TRIES if edge.start else END_TRIES
    return [edge.at + s for s in steps if 0 <= edge.at + s <= duration]


def tune(
    clips: list[Clip],
    lines: list[Line],
    look: Look,
    source: SourceInfo,
    api_key: str,
    language: str,
    heard: set,
) -> float:
    """Move the edges that clip a word. Returns what it cost in dollars.

    `heard` remembers the edges already played, so none is paid for twice.

    `cut_in`, `cut_out` and `cut_past_lead` are changed on the lines themselves,
    so a line two clips share is cut the same way in both. A joining word that
    will not come off cleanly is put back.
    """
    if not source.has_audio or not any(x.spoken for c in clips for x in c.lines):
        return 0.0
    by_n = {x.n: x for x in lines}
    try:
        ear = Ear(source, api_key, language)
    except (OSError, subprocess.CalledProcessError):
        log.exception("could not read the sound to listen to it")
        return 0.0

    def ask(edge: Edge, at: float) -> float:
        span = (at, at + HEAR) if edge.start else (at - HEAR, at)
        mark = score(ear.hear(*span), edge)
        if edge.start and edge.block.drop_lead and mark >= KEEP:
            mark = min(mark, score(ear.hear(at + MARGIN, at + MARGIN + HEAR), edge))
        return mark

    # The same edge in two clips is one question.
    edges: dict[tuple, Edge] = {}
    for clip in clips:
        for e in _edges(clip, by_n):
            line = e.block.first if e.start else e.block.last
            key = (line, e.start, e.start and e.block.drop_lead)
            if key not in heard:
                edges.setdefault(key, e)

    try:
        with ThreadPoolExecutor(max_workers=AT_ONCE) as pool:
            as_is = dict(zip(edges, pool.map(lambda e: ask(e, e.at), edges.values())))
            wrong = {k: e for k, e in edges.items() if as_is[k] < GOOD}
            tries = [(k, e, t) for k, e in wrong.items() for t in _tries(e, by_n, look, source.duration)]
            marks = list(pool.map(lambda x: ask(x[1], x[2]), tries))
    except (ApiError, OSError, TimeoutError) as e:
        # Worth having, not worth failing a job for.
        log.warning("the cuts were not listened to: %s", e)
        return ear.seconds / 60 * PRICE_PER_MINUTE

    heard.update(edges)
    for key, edge in wrong.items():
        best, at = as_is[key], edge.at
        for (k, _, t), mark in zip(tries, marks):
            if k == key and mark > best + 0.02:
                best, at = mark, t
        line = by_n[key[0]]
        if edge.start and edge.block.drop_lead:
            if best < KEEP:
                line.lead, line.cut_past_lead = "", 0.0
            else:
                line.cut_past_lead = round(at, 3)
        elif edge.start:
            line.cut_in = round(at, 3)
        else:
            line.cut_out = round(at, 3)
        log.info("edge of line %d: %.2f to %.2f, %.2f to %.2f", key[0], edge.at, at, as_is[key], best)
    return ear.seconds / 60 * PRICE_PER_MINUTE
