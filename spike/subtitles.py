"""Takes the subtitles out of the picture.

Most ads arrive with their subtitles burnt in: they are part of the picture,
with nothing behind them to go back to. What was behind has to be drawn again.

    find     where the subtitles are, letter by letter
    erase    what was behind them, drawn by LaMa on this machine

Only words that are being spoken come off. A headline nobody says, a handle, a
price and the writing on the product are part of the ad, and stay. The product
is the reason this is careful: "firm collagen" is said out loud and is also
printed on the bottle, and wiping a brand off its own ad is far worse than
leaving a subtitle in.

What is behind a word now was often in plain sight a moment ago, before the
words changed, so that is used first. Only what never shows is made up, by LaMa
(Apache 2.0). It draws one still at a time and takes about a second for each,
so it draws a few frames and the ones between are carried across from them,
following the movement. That is quicker, and steadier too: drawn one by one,
the same patch comes out a little different every time and shimmers.

Nothing here may cost a customer their clips. Whatever goes wrong, the ad is
cut as it came. That is also why the work is done by a program of its own,
started for one ad and gone after it: the drawing model takes a few GB of
memory, and running out of that must not take the API with it.

    python subtitles.py fetch                    get the model, once
    python subtitles.py clean AD DESK OUT        what the pipeline starts, with
                                                 the words in DESK/words.json
"""

from __future__ import annotations

import difflib
import hashlib
import json
import logging
import os
import re
import signal
import subprocess
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, replace
from functools import lru_cache
from pathlib import Path

from config import CACHE_DIR
from ffmpeg_tools import SourceInfo, binary, probe
from transcribe import Transcript, Word

log = logging.getLogger("admultiply")

VERSION = 1
FPS = 30               # the clips are 30 too, so no frame is worked on for nothing
SHORT_SIDE = 1080      # nor is any pixel the finished clips cannot show
READ_WIDTH = 540       # how wide a frame is when it is searched for words
DRAW_WIDTH = 432       # and when the missing part is drawn: more takes longer and looks no better
FIRST_LOOKS = 16       # frames looked at to learn whether there are subtitles at all
READS_A_SECOND = 8     # at most, and only where the words change
KEY_EVERY = 30         # LaMa draws one frame a second, and more where it moves
TRUST_FOR = 5          # pixels of movement that cost a carried one two thirds of its trust
CARRY = 10             # how far off a carried frame may be before it is drawn
KEEP_CLEAN = 20        # cleaned ads kept for re-cuts, about 30 MB each
LONGEST_S = 600        # after this the ad is cut with its subtitles
CONTEXT = 96           # how much picture round the letters LaMa is shown
FADE = 10              # frames a word may take to come up or to go
SIZES = (0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 1.1, 1.15, 1.2, 1.3, 1.4, 1.5)  # and it may grow into place

MODEL_URL = "https://github.com/Sanster/models/releases/download/add_big_lama/big-lama.pt"
MODEL_SHA256 = "344c77bbcb158f17dd143070d1e789f38a66c04202311ae3a258ef66667a9ea9"


def _workers() -> int:
    raw = os.environ.get("SUBTITLE_WORKERS", "").strip()
    return max(1, int(raw)) if raw.isdigit() else 3


def model_path() -> Path:
    return Path(os.environ.get("LAMA_MODEL") or CACHE_DIR / "big-lama.pt")


# --------------------------------------------------------------------------- #
# Finding them
# --------------------------------------------------------------------------- #


@dataclass
class Box:
    """A line of text in one frame, in pixels of the frame as it is searched."""
    text: str
    x0: float
    y0: float
    x1: float
    y1: float

    @property
    def height(self) -> float:
        return self.y1 - self.y0

    @property
    def middle(self) -> tuple[float, float]:
        return (self.x0 + self.x1) / 2, (self.y0 + self.y1) / 2


@dataclass
class Subtitle:
    """One line of words that stays in one place, from one frame to another."""
    text: str
    box: Box
    first: int
    last: int


def _bare(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", text.lower())


def spoken(text: str, at: float, words: list[Word], slack: float = 3.5) -> float:
    """How much of this text is being said around this moment, 0 to 1. Readers
    drop spaces ("whichiswhy"), so whole runs are looked for as well as words."""
    near = [_bare(w.text) for w in words if w.start - slack < at < w.end + slack]
    tokens = [t for t in map(_bare, text.split()) if t]
    joined = "".join(tokens)
    if not joined:
        return 0.0
    # Whole words one after the other, however they were spaced: "outof".
    for i in range(len(near)):
        so_far = ""
        for word in near[i:]:
            so_far += word
            if so_far == joined:
                return 1.0
            if len(so_far) >= len(joined):
                break
    if len(joined) < 2:
        return 0.0
    run = "".join(near)
    if len(joined) > 5:
        if joined in run:
            return 1.0
        # A letter or two read wrongly is still the same line.
        m = difflib.SequenceMatcher(None, joined, run, autojunk=False)
        if sum(b.size for b in m.get_matching_blocks() if b.size > 2) >= 0.85 * len(joined):
            return 0.9
    said = set(near)
    return sum(len(t) for t in tokens if t in said) / len(joined)


class _Reader:
    """Reads the text in a frame. One per thread: the reader is not shared."""
    _own = threading.local()

    def __call__(self, frame) -> list[Box]:
        if not hasattr(self._own, "ocr"):
            from rapidocr_onnxruntime import RapidOCR
            # Left to itself it blows every frame up to at least 736 pixels
            # each way, which takes four times as long and reads no better.
            self._own.ocr = RapidOCR(
                intra_op_num_threads=1, inter_op_num_threads=1,
                det_limit_type="max", det_limit_side_len=960,
            )
        found, _ = self._own.ocr(frame, use_cls=False)
        out = []
        for corners, text, _score in found or []:
            xs, ys = [float(c[0]) for c in corners], [float(c[1]) for c in corners]
            out.append(Box(text, min(xs), min(ys), max(xs), max(ys)))
        return out

    def one(self, frame) -> str:
        """The text in a small piece of a frame. A letter on its own ("I") is
        too little for it to notice in a whole one."""
        self(frame[:32, :32]) if not hasattr(self._own, "ocr") else None
        found, _ = self._own.ocr(frame, use_det=False, use_cls=False)
        return found[0][0] if found and found[0][1] > 0.5 else ""


def _grab(path: Path, at: float, width: int, height: int):
    import numpy as np
    raw = subprocess.run(
        [binary("ffmpeg"), "-v", "error", "-ss", f"{at:.3f}", "-i", str(path), "-frames:v", "1",
         "-vf", f"scale={width}:{height}", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"],
        capture_output=True, timeout=60,
    ).stdout
    if len(raw) != width * height * 3:
        return None
    return np.frombuffer(raw, np.uint8).reshape(height, width, 3)


def _median(values: list[float]) -> float:
    v = sorted(values)
    return v[len(v) // 2]


def _strip(looks: list[tuple[float, list[Box]]], width: int, height: int) -> tuple[int, int, float] | None:
    """The rows subtitles sit in and how tall their letters are, or None.

    Subtitles keep their size and their place all through an ad. The same words
    on a product move about and change size with it, so what wins is the size
    and place that the most moments agree on.
    """
    lines = [(t, b) for t, boxes in looks for b in boxes]
    best: list[tuple[float, Box]] = []
    for _, a in lines:
        alike = [
            (t, b) for t, b in lines
            if abs(b.height - a.height) <= 0.25 * a.height
            and abs(b.middle[1] - a.middle[1]) <= 1.6 * a.height
            and abs(b.middle[0] - a.middle[0]) <= 0.08 * width
        ]
        if len({t for t, _ in alike}) > len({t for t, _ in best}):
            best = alike
    moments = {t for t, _ in best}
    if len(moments) < max(2, 0.25 * len(looks)):
        return None
    tall = _median([b.height for _, b in best])
    top = min(b.y0 for _, b in best) - 1.6 * tall
    bottom = max(b.y1 for _, b in best) + 1.6 * tall
    return max(0, int(top)), min(height, int(bottom)), tall


def find(source: SourceInfo, words: list[Word]) -> tuple[list[Subtitle], tuple[int, int]]:
    """Every subtitle in the ad, and the size of the frame they were read in."""
    width = READ_WIDTH
    height = round(source.height * width / source.width / 2) * 2
    nothing: list[Subtitle] = []
    if not words:
        return nothing, (width, height)

    # Most ads have none, and this is all they cost: a few frames taken from
    # where somebody is speaking.
    step = max(1, len(words) // FIRST_LOOKS)
    moments = [min(source.duration - 0.1, (w.start + w.end) / 2) for w in words[step // 2:: step]][:FIRST_LOOKS + 1]
    read = _Reader()

    def look_at(t: float) -> tuple[float, list[Box]]:
        frame = _grab(source.path, t, width, height)
        boxes = read(frame) if frame is not None else []
        return t, [b for b in boxes if spoken(b.text, t, words) >= 0.6]

    with ThreadPoolExecutor(_workers()) as pool:
        looks = list(pool.map(look_at, moments))
        strip = _strip(looks, width, height)
        if strip is None:
            return nothing, (width, height)
        top, bottom, tall = strip

        # Now only that strip, all the way through.
        import numpy as np
        raw = subprocess.run(
            [binary("ffmpeg"), "-v", "error", "-i", str(source.path),
             "-vf", f"fps={READS_A_SECOND}:start_time=0,scale={width}:{height},crop={width}:{bottom - top}:0:{top}",
             "-f", "rawvideo", "-pix_fmt", "bgr24", "-"],
            capture_output=True, timeout=240,
        ).stdout
        size = width * (bottom - top) * 3
        frames = np.frombuffer(raw[: len(raw) // size * size], np.uint8).reshape(-1, bottom - top, width, 3)

        def read_strip(i: int) -> list[Box]:
            out = []
            for b in read(frames[i]):
                b.y0, b.y1 = b.y0 + top, b.y1 + top
                if 0.65 * tall <= b.height <= 1.5 * tall and spoken(b.text, i / READS_A_SECOND, words) >= 0.6:
                    out.append(b)
            return out

        # Once a second first. In between, only where the words changed: a
        # subtitle that is the same on both sides was there all along. Some
        # ads show one word at a time, for less than a third of a second.
        reads: list = [None] * len(frames)
        gap = READS_A_SECOND
        todo = sorted({*range(0, len(frames), gap), len(frames) - 1}) if len(frames) else []
        while todo:
            for i, r in zip(todo, pool.map(read_strip, todo)):
                reads[i] = r
            known = [i for i, r in enumerate(reads) if r is not None]
            todo = []
            for a, b in zip(known, known[1:]):
                if b - a < 2:
                    continue
                if _same(reads[a], reads[b], tall) and (reads[a] or b - a <= 2):
                    for i in range(a + 1, b):
                        reads[i] = reads[a]
                else:
                    todo.append((a + b) // 2)

        # In an ad that shows one word at a time, some of them are "I" or "a".
        up = [b for r in reads for b in r or []]
        if up:
            x, y = _median([b.middle[0] for b in up]), _median([b.middle[1] for b in up])
            half = 0.75 * tall
            alone = [(w, _bare(w.text)) for w in words if len(_bare(w.text)) == 1]

            def read_one(i: int) -> None:
                t = i / READS_A_SECOND
                said = {letter for w, letter in alone if w.start - 0.4 < t < w.end + 0.4}
                if reads[i] or not said:
                    return
                a, b, c, d = (max(0, int(v)) for v in (y - top - half, y - top + half, x - half, x + half))
                if _bare(read.one(np.ascontiguousarray(frames[i][a:b, c:d]))) in said:
                    reads[i] = [Box(min(said), x - tall / 2, y - tall / 2, x + tall / 2, y + tall / 2)]

            list(pool.map(read_one, range(len(frames))))

    return _follow(reads, tall, width), (width, height)


def _same(a: list[Box], b: list[Box], tall: float) -> bool:
    return len(a) == len(b) and all(
        _bare(x.text) == _bare(y.text)
        and abs(x.middle[0] - y.middle[0]) + abs(x.middle[1] - y.middle[1]) < 0.25 * tall
        for x, y in zip(a, b)
    )


def _follow(reads: list[list[Box]], tall: float, width: int) -> list[Subtitle]:
    """Readings, four a second, to lines that each stay for a while.

    The words on a product fail one of these: a line keeps its place for as
    long as it is up, every line is centred on the same spot, and it is on a
    row that other lines use too.
    """
    tracks: list[list[tuple[int, Box]]] = []
    for i, boxes in enumerate(reads):
        for b in boxes:
            home = None
            for t in tracks:
                j, c = t[-1]
                if 0 < i - j <= 6 and abs(c.middle[1] - b.middle[1]) < 0.3 * tall:
                    x, y = sorted((_bare(b.text), _bare(c.text)), key=len)
                    alike = difflib.SequenceMatcher(None, x, y, autojunk=False).ratio() > 0.7
                    if alike or (len(x) > 3 and x in y):
                        home = t
            if home:
                home.append((i, b))
            else:
                tracks.append([(i, b)])

    lines: list[Subtitle] = []
    for t in tracks:
        # A reading can miss a word at either end, so the widest ones count.
        widest = max(b.x1 - b.x0 for _, b in t)
        full = [b for _, b in t if b.x1 - b.x0 > 0.93 * widest]
        x, y = _median([b.middle[0] for b in full]), _median([b.middle[1] for b in full])
        moved = sum(abs(b.middle[0] - x) + abs(b.middle[1] - y) > 0.35 * tall for b in full)
        if moved > 0.2 * len(full):
            continue
        box = Box(
            max((b.text for b in full), key=len),
            _median([b.x0 for b in full]), _median([b.y0 for b in full]),
            _median([b.x1 for b in full]), _median([b.y1 for b in full]),
        )
        each = FPS / READS_A_SECOND
        lines.append(Subtitle(box.text, box, round(t[0][0] * each), round(t[-1][0] * each)))
    if not lines:
        return []
    middle = _median([s.box.middle[0] for s in lines for _ in range(s.first, s.last + 8, 7)])
    lines = [s for s in lines if abs(s.box.middle[0] - middle) <= 0.035 * width]
    if len(lines) < 4:
        return lines

    # The rows subtitles really use are the ones words are on for much of the
    # ad. A line off them has to be the odd third line of one that is on them:
    # right above or below it, there and gone at the same moment.
    def on(y: float) -> int:
        return sum(s.last - s.first + 4 for s in lines if abs(s.box.middle[1] - y) < 0.3 * tall)

    most = max(on(s.box.middle[1]) for s in lines)
    main = [s for s in lines if on(s.box.middle[1]) >= 0.2 * most]
    beside = 1.5 * FPS / READS_A_SECOND
    return [
        s for s in lines
        if s in main or any(
            abs(s.first - o.first) <= beside and abs(s.last - o.last) <= beside
            and abs(s.box.middle[1] - o.box.middle[1]) < 1.6 * tall for o in main
        )
    ]


# --------------------------------------------------------------------------- #
# Letter by letter
# --------------------------------------------------------------------------- #


@dataclass
class Look:
    """What a line of subtitle looks like."""
    ink: object                          # colours of the letters, a few hundred pixels
    rim: object                          # and of what is right beside them
    clear: bool                          # whether this has the shape of a line of text

    @property
    def beside(self) -> float:
        """How bright it is right beside the letters."""
        import numpy as np
        return float(np.median(self.rim.max(axis=1)))


@dataclass
class Style:
    """What the subtitles of an ad look like. They all look alike, so what is
    hard to tell from one line is told by the others: a black plate cannot be
    seen on a black coat, and white letters with an outline on a white shirt
    could as well be black ones."""
    light: bool                          # letters brighter than what is round them
    colour: object                       # of the letters
    outline: object = None               # its colour, if they have one
    plate: tuple[int, int, int, int] | None = None  # how far a plate reaches past the words


def _round(n: int):
    import cv2
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n | 1, n | 1))


def _around(line: tuple[int, int, int, int], high: int, wide: int) -> tuple[int, int, int, int]:
    x0, y0, x1, y1 = line
    pad = max(2, round(0.12 * (y1 - y0)))
    return max(0, x0 - pad), max(0, y0 - pad), min(wide, x1 + pad), min(high, y1 + pad)


def _usually(frames):
    """The words stay still while the ad moves behind them, so in the middle
    value of every pixel over time the words are sharp and the ad is a blur."""
    import numpy as np
    return np.median(np.stack(frames), axis=0).astype(np.uint8)


def _strokes(part, tall: int, light: bool):
    """(the thin bright or dark strokes in it, whether they are shaped like a
    line of text). Letters are strokes, and so is little else."""
    import cv2
    import numpy as np
    op = cv2.MORPH_TOPHAT if light else cv2.MORPH_BLACKHAT
    hat = cv2.morphologyEx(part.max(axis=2), op, _round(max(5, round(0.42 * tall))))
    level, _ = cv2.threshold(hat, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    hit = hat > max(28, level * 0.8)
    if hit.any(axis=0).mean() >= 0.55 and 0.05 <= hit.mean() <= 0.6:
        return hit, True
    return hat >= max(1, np.quantile(hat, 0.9)), False


def _beside(ink, tall: int):
    import cv2
    import numpy as np
    return (cv2.dilate(ink.astype(np.uint8), _round(round(0.12 * tall))) > 0) & ~ink


def first_look(frames, line: tuple[int, int, int, int]) -> tuple[dict[bool, Look], tuple[int, int, int, int] | None]:
    """How a line looks if its letters are the light part and if they are the
    dark part, and how far the plate behind it reaches if there is one."""
    import cv2
    import numpy as np

    typical = _usually(frames)
    high, wide = typical.shape[:2]
    x0, y0, x1, y1 = _around(line, high, wide)
    tall = line[3] - line[1]
    part = typical[y0:y1, x0:x1]
    looks, inks = {}, {}
    for light in (True, False):
        ink, clear = _strokes(part, tall, light)
        if not ink.any():
            ink = np.ones_like(ink)
        ring = _beside(ink, tall)
        looks[light] = Look(*(
            c[:: max(1, len(c) // 400)].astype(np.int16) for c in (part[ink], part[ring] if ring.any() else part[ink])
        ), clear)
        inks[light] = ink

    # A plate: one flat colour behind the words that does not change while the
    # ad beside it does. Taking only the letters off would leave it.
    steady = np.abs(np.stack(frames).astype(np.int16) - typical).max(axis=3).mean(axis=0)
    for light in (True, False):
        if not looks[light].clear:
            continue
        near = cv2.dilate(inks[light].astype(np.uint8), _round(max(3, round(0.2 * tall)))) > 0
        if (~near).sum() <= 50:
            continue
        colour = np.median(part[~near], axis=0)
        off = np.abs(typical.astype(np.int16) - colour.astype(np.int16)).max(axis=2)
        flat = (off <= 14) & (steady <= 9)
        inside = flat[y0:y1, x0:x1][~near].mean()
        ry0, ry1, rx0, rx1 = max(0, y0 - tall), min(high, y1 + tall), max(0, x0 - tall), min(wide, x1 + tall)
        round_it = flat[ry0:ry1, rx0:rx1].copy()
        round_it[y0 - ry0: y1 - ry0, x0 - rx0: x1 - rx0] = False
        outside = round_it.sum() / max(1, round_it.size - (y1 - y0) * (x1 - x0))
        if inside > 0.85 and outside < 0.35:
            area = np.zeros((high, wide), np.uint8)
            area[ry0:ry1, rx0:rx1] = flat[ry0:ry1, rx0:rx1]
            area[y0:y1, x0:x1] = 1
            area = cv2.morphologyEx(area, cv2.MORPH_OPEN, _round(max(3, round(0.25 * tall))))
            area[y0:y1, x0:x1] = 1
            ys, xs = np.nonzero(area)
            return looks, (
                x0 - int(xs.min()), y0 - int(ys.min()), int(xs.max()) + 1 - x1, int(ys.max()) + 1 - y1,
            )
    return looks, None


def usual(values: list[float], seconds: list[float]) -> float:
    """What the lines show for most of the time."""
    half, run = sum(seconds) / 2, 0.0
    for v, s in sorted(zip(values, seconds)):
        run += s
        if run >= half:
            return v
    raise ValueError("no lines")


def style_of(looks: list[tuple[dict[bool, Look], tuple | None]], seconds: list[float]) -> Style:
    """What all the lines of an ad have in common."""
    import numpy as np

    plates = [p for _, p in looks if p]
    plate = tuple(int(_median([p[k] for p in plates])) + 4 for k in range(4)) if len(plates) > 0.5 * len(looks) else None

    colour = {
        light: np.array([usual([float(np.median(k[light].ink[:, n])) for k, _ in looks], seconds) for n in range(3)])
        for light in (True, False)
    }

    def share(pixels, of, within: int = 60) -> float:
        """How much of some pixels has a colour, over all lines."""
        each = [(np.abs(p - of).max(axis=1) < within).mean() for p in pixels]
        return float(sum(e * s for e, s in zip(each, seconds)) / sum(seconds))

    # Letters are the same colour in every line, and what is behind them is not.
    # An outline is the same in every line as well, but it goes all round the
    # letters, while the letters are only on one side of it.
    same = {k: share([look[k].ink for look, _ in looks], colour[k]) for k in (True, False)}
    outline = None
    if min(same.values()) >= 0.5:
        closed = {k: share([look[k].rim for look, _ in looks], colour[not k]) for k in (True, False)}
        light = closed[True] >= closed[False] - 0.1
        # A soft shadow is darker here and lighter there. An outline is not.
        if share([look[light].rim for look, _ in looks], colour[not light], 35) >= 0.6:
            outline = colour[not light]
    else:
        light = same[True] >= same[False]
    return Style(light, colour[light], outline, plate)


def odd_ones(looks: list[Look], colour, seconds: list[float]) -> set[int]:
    """Lines that do not look like the others: another colour of letter, or no
    outline where the rest have one. That is writing on something in the ad."""
    import numpy as np
    if len(looks) < 4:
        return set()
    dark = sum(s for k, s in zip(looks, seconds) if k.beside < 40)
    outlined = dark >= 0.8 * sum(seconds)
    return {
        i for i, k in enumerate(looks)
        # Pale things behind the words are taken for letters too, so it is
        # enough that a good part of them has the colour.
        if (np.abs(k.ink - colour).max(axis=1) < 60).mean() < 0.2 or (outlined and k.beside > 90)
    }


def letters(frames, line: tuple[int, int, int, int], style: Style):
    """Which pixels are subtitle, from frames that all show the same one.
    Returns (mask, the frame as it usually is, its strokes).

    Where the strokes do not make something shaped like a line of text the
    whole line is taken instead, and there are no strokes to follow."""
    import cv2
    import numpy as np

    typical = _usually(frames)
    high, wide = typical.shape[:2]
    mask = np.zeros((high, wide), np.uint8)
    x0, y0, x1, y1 = _around(line, high, wide)
    tall = line[3] - line[1]
    part = typical[y0:y1, x0:x1]
    if part.size == 0:
        return mask, typical, None
    if style.plate:
        left, up, right, down = style.plate
        mask[max(0, y0 - up): y1 + down, max(0, x0 - left): x1 + right] = 1
        return mask, typical, None

    ink, clear = _strokes(part, tall, style.light)
    # A gap between two lines is as thin as a letter, but not of its colour.
    ink &= np.abs(part.astype(np.int16) - style.colour).max(axis=2) < 75
    ring = _beside(ink, tall)
    if not clear or ink.any(axis=0).mean() < 0.4 or not ring.any():
        mask[y0:y1, x0:x1] = 1
        return cv2.dilate(mask, _round(max(5, round(0.2 * tall)))), typical, None
    # Out as far as a soft shadow and the smudge that compression leaves. An
    # outline is taken for what it is: a trace of it left at the edge, and what
    # is drawn in the hole comes out in its colour.
    mask[y0:y1, x0:x1] = ink
    if style.outline is None:
        return cv2.dilate(mask, _round(max(5, round(0.42 * tall)))), typical, (y0, x0, ink, ring)
    near = cv2.dilate(mask, _round(round(0.5 * tall))) > 0
    mask[near & (np.abs(typical.astype(np.int16) - style.outline).max(axis=2) < 70)] = 1
    return cv2.dilate(mask, _round(max(5, round(0.26 * tall)))), typical, (y0, x0, ink, ring)


def showing(frame, strokes: tuple, colour, size: float = 1.0) -> tuple[float, float]:
    """(how far the letters stand out from what is right beside them, how much
    of them has their colour). Both go down as they fade. `size` looks for them
    drawn smaller or larger than they are."""
    import cv2
    import numpy as np
    top, left, ink, ring = strokes
    high, wide = ink.shape
    if size != 1.0:
        turn = np.float32([[size, 0, wide / 2 * (1 - size)], [0, size, high / 2 * (1 - size)]])
        ink, ring = (cv2.warpAffine(m.astype(np.uint8), turn, (wide, high)) > 0 for m in (ink, ring))
        ring = ring & ~ink
    if not ink.any() or not ring.any():
        return 0.0, 0.0
    here = frame[top: top + high, left: left + wide]
    bright = here.max(axis=2)
    alike = np.abs(here[ink].astype(np.int16) - colour).max(axis=1) < 60
    return abs(float(bright[ink].mean()) - float(bright[ring].mean())), float(alike.mean())


# --------------------------------------------------------------------------- #
# Drawing what was behind
# --------------------------------------------------------------------------- #


_model = None
_model_lock = threading.Lock()


def _lama():
    global _model
    with _model_lock:
        if _model is None:
            import torch
            path = model_path()
            if not path.exists():
                raise FileNotFoundError(f"the drawing model is not at {path}")
            torch.set_num_threads(max(1, int(os.environ.get("SUBTITLE_THREADS", "2"))))
            _model = torch.jit.load(str(path), map_location="cpu").eval()
        return _model


def draw(picture, hole):
    """LaMa's idea of what is in the hole. Colours in any order, as bytes."""
    import numpy as np
    import torch
    model = _lama()
    with torch.inference_mode():
        x = torch.from_numpy(picture.astype(np.float32) / 255).permute(2, 0, 1)[None]
        m = torch.from_numpy((hole > 0).astype(np.float32))[None, None]
        y = model(x, m)[0].permute(1, 2, 0).clamp(0, 1).mul(255).round().byte().numpy()
    return np.where(hole[..., None] > 0, y, picture)


def _smooth_over(values, known, reach: int):
    """Fills in `values` where they are not known from the ones around."""
    import cv2
    import numpy as np
    k = known.astype(np.float32)
    size = (reach | 1, reach | 1)
    weight = cv2.blur(cv2.blur(k, size), size)
    if values.ndim == 3:
        k3, w3 = k[..., None], weight[..., None]
    else:
        k3, w3 = k, weight
    spread = cv2.blur(cv2.blur(values * k3, size), size)
    # Too far from anything known, a weight is only what rounding left of it.
    far = w3 < 2e-3
    filled = spread / np.maximum(w3, 2e-3)
    if far.any():
        everywhere = (values * k3).sum(axis=(0, 1)) / max(1.0, float(k.sum()))
        filled = np.where(far, everywhere, filled)
    return values * k3 + filled * (1 - k3)


class _Carry:
    """Carries a drawn frame to another one, by how the picture moved."""

    def __init__(self) -> None:
        import cv2
        self.flow = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_FAST)

    def __call__(self, drawn, sure, frame, hole):
        """(the drawn frame moved to where this one is, how sure each pixel of
        it is, how far off it is beside the hole from 0 to 255)."""
        import cv2
        import numpy as np
        h, w = hole.shape
        inside = hole > 0
        guess = _smooth_over(frame.astype(np.float32), ~inside, w // 12).astype(np.uint8)
        flow = self.flow.calc(cv2.cvtColor(guess, cv2.COLOR_RGB2GRAY), cv2.cvtColor(drawn, cv2.COLOR_RGB2GRAY), None)
        # What moved behind the words is not known, only what moved beside them.
        flow = _smooth_over(flow, ~(cv2.dilate(hole, np.ones((5, 5), np.uint8)) > 0), w // 14)
        gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
        to = gx + flow[..., 0].astype(np.float32), gy + flow[..., 1].astype(np.float32)
        moved = cv2.remap(drawn, *to, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
        known = cv2.remap(sure, *to, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        beside = (cv2.dilate(hole, np.ones((13, 13), np.uint8)) > 0) & ~inside
        off = frame.astype(np.float32) - moved
        apart = float(np.abs(off[beside]).mean()) if beside.any() else 0.0
        # The more moved, the less can be said about what moved behind them.
        travel = float(np.hypot(flow[..., 0], flow[..., 1])[beside].mean()) if beside.any() else 0.0
        known = known * np.exp(-travel / TRUST_FOR) * max(0.0, 1 - apart / CARRY)
        # Light changes from frame to frame: match it to what is beside the hole.
        moved += _smooth_over(off * beside[..., None], beside, w // 12) if beside.any() else 0
        return np.clip(moved, 0, 255), known, apart


def fill(frames, holes):
    """The same frames with their holes filled in. A change of shot is noticed,
    and nothing is carried across one."""
    import cv2
    import numpy as np

    n = len(frames)
    small = [
        cv2.resize(cv2.cvtColor(f, cv2.COLOR_RGB2GRAY), (64, 32), interpolation=cv2.INTER_AREA).astype(np.int16)
        for f in frames
    ]
    starts = [0] + [i for i in range(1, n) if np.abs(small[i] - small[i - 1]).mean() > 16] + [n]
    out: list = [None] * n
    # Of the frames others are carried from: 1 where a pixel was really seen,
    # less the longer ago that was, and 0 where it was made up.
    sure: dict[int, object] = {}
    carry = _Carry()

    def put(i: int, picture) -> None:
        out[i] = np.where(holes[i][..., None] > 0, picture, frames[i]).astype(np.uint8)

    def key(i: int, before: int | None, paint: bool = True) -> None:
        hole = holes[i] > 0
        # Right beside a letter there may be a trace of it left.
        sure[i] = 1 - cv2.dilate(holes[i], np.ones((7, 7), np.uint8)).astype(np.float32)
        if not hole.any():
            out[i] = frames[i]
            return
        moved = None
        if before is not None:
            moved, known, apart = carry(out[before], sure[before], frames[i], holes[i])
            if apart >= CARRY:
                moved = None
        if moved is not None:
            sure[i] = np.maximum(sure[i], known * 0.9)
            if not paint:
                return put(i, moved)
        fresh = draw(frames[i], holes[i]).astype(np.float32)
        if moved is not None:
            # Drawn twice, the same thing comes out a little different. Where
            # the last one still fits, most of it is kept.
            keep = np.clip(1 - np.abs(moved - fresh).mean(axis=2) / 45, 0, 1) * 0.7
            keep = np.maximum(keep, np.clip(known * 1.5, 0, 1))[..., None]
            fresh = fresh * (1 - keep) + moved * keep
        put(i, fresh)

    def look_back(i: int, after: int) -> None:
        """What only came into sight later on."""
        hole = holes[i] > 0
        if not hole.any():
            return
        moved, known, apart = carry(out[after], sure[after], frames[i], holes[i])
        if apart >= CARRY:
            return
        more = np.clip((known - sure[i]) * 1.5, 0, 1) * hole
        put(i, out[i] * (1 - more[..., None]) + moved * more[..., None])
        sure[i] = np.maximum(sure[i], known * 0.9)

    def between(p: int, q: int) -> None:
        """The frames between two drawn ones. When the middle one cannot be
        carried from either side it is drawn, and each half looked at again."""
        if q - p < 2:
            return
        middle = (p + q) // 2
        off = min(carry(out[k], sure[k], frames[middle], holes[middle])[2] for k in (p, q))
        if off > CARRY and q - p > 3:
            key(middle, p)
            between(p, middle)
            between(middle, q)
            return
        for i in range(p + 1, q):
            from_p, known_p, off_p = carry(out[p], sure[p], frames[i], holes[i])
            from_q, known_q, off_q = carry(out[q], sure[q], frames[i], holes[i])
            w = (i - p) / (q - p)
            wp = ((1 - w) / (1 + off_p) ** 2 * (0.1 + known_p))[..., None]
            wq = (w / (1 + off_q) ** 2 * (0.1 + known_q))[..., None]
            put(i, (from_p * wp + from_q * wq) / (wp + wq))

    for a, b in zip(starts, starts[1:]):
        painted = {*range(a, b, KEY_EVERY), b - 1}
        # Where the words change, the frames on both sides know most.
        changes = {k for i in range(a + 1, b) if not np.array_equal(holes[i], holes[i - 1]) for k in (i - 1, i)}
        keys = sorted(painted | changes)
        for before, k in zip([None, *keys], keys):
            key(k, before, paint=k in painted)
        for k, after in reversed(list(zip(keys, keys[1:]))):
            look_back(k, after)
        for p, q in zip(keys, keys[1:]):
            between(p, q)
    return out


# --------------------------------------------------------------------------- #
# The whole ad
# --------------------------------------------------------------------------- #


def _even(n: float) -> int:
    return max(2, round(n / 2) * 2)


@dataclass
class Seen:
    """A subtitle as it is in the ad, in pixels of the strip that is worked on."""
    mask: object
    first: int                     # the frames it is fully there in
    last: int
    edges: dict[int, float]        # frames it is coming or going in, and its size in them
    spare: dict[int, float]        # two more on each side, to be safe
    middle: tuple[float, float]


def erase(
    source: SourceInfo, subtitles: list[Subtitle], read_size: tuple[int, int], path: Path, desk: Path,
) -> int:
    """Writes the ad to `path` without its subtitles. Returns how many frames
    were changed. Every pixel that was not a subtitle is left as it was.
    `desk` is a folder for a working file, about 25 MB for a second of ad."""
    import cv2
    import numpy as np

    # Several of these run side by side. Each taking every processor for itself
    # as well made the whole thing four times slower.
    cv2.setNumThreads(1)
    shrink = min(1.0, SHORT_SIDE / min(source.width, source.height))
    width, height = _even(source.width * shrink), _even(source.height * shrink)
    scale = width / read_size[0]

    # The rows that hold every subtitle, with room round them.
    room = CONTEXT * max(1.0, width / DRAW_WIDTH) * 0.7
    top = int(max(0, min(s.box.y0 for s in subtitles) * scale - room)) // 2 * 2
    bottom = min(height, int(max(s.box.y1 for s in subtitles) * scale + room) // 2 * 2)
    rows = bottom - top
    base = f"fps={FPS}:start_time=0,scale={width}:{height}:flags=bicubic,format=yuv420p"

    # Those rows of the whole ad, on disk, where everybody can read any frame
    # and puts it back changed. Kept as they are, in YUV: turning them into RGB
    # and back would shift every colour in them a little.
    limit = ["-threads", str(min(8, _workers()))]
    strip = desk / "strip.yuv"
    subprocess.run(
        [binary("ffmpeg"), "-y", "-v", "error", *limit, "-i", str(source.path), "-an",
         "-vf", f"{base},crop={width}:{rows}:0:{top}", "-fps_mode", "passthrough", "-f", "rawvideo", str(strip)],
        check=True, timeout=240,
    )
    total = strip.stat().st_size // (width * rows * 3 // 2)
    film = np.memmap(strip, np.uint8, "r+", shape=(total, rows * 3 // 2, width))

    def rgb(frame):
        return cv2.cvtColor(frame, cv2.COLOR_YUV2RGB_I420)

    draw_w = _even(min(width, DRAW_WIDTH)) // 8 * 8
    small = draw_w / width
    draw_h = max(8, round(rows * small / 8) * 8)

    def where(s: Subtitle) -> tuple[int, int, int, int]:
        b = s.box
        return int(b.x0 * scale), int(b.y0 * scale) - top, int(b.x1 * scale) + 1, int(b.y1 * scale) + 1 - top

    def some(first: int, last: int, at=lambda i: rgb(film[i])) -> list:
        return [at(i) for i in range(first, last + 1, max(1, (last - first + 1) // 12))][:16]

    def measure(s: Subtitle) -> Seen | None:
        """It is read a few times a second, and can be missed for a while on a
        pale shirt, so where it starts and ends is looked for frame by frame."""
        at = lru_cache(maxsize=24)(lambda i: rgb(film[i]))
        first, last = max(0, s.first - FPS * 3 // 2), min(total - 1, s.last + FPS * 3 // 2)
        lo, hi = s.first, min(last, s.last)
        line = where(s)
        for _ in range(3):
            mask, typical, strokes = letters(some(lo, hi, at), line, style)
            core = cv2.erode(mask, np.ones((3, 3), np.uint8)) > 0
            if not core.any():
                return None
            usually = typical[core].astype(np.int16)
            full = showing(typical, strokes, style.colour)[0] if strokes else 0.0

            def shows(f) -> bool:
                if strokes:
                    strong, alike = showing(f, strokes, style.colour)
                    return alike > 0.75 and strong > 0.4 * full
                return (np.abs(f[core].astype(np.int16) - usually).max(axis=1) < 48).mean() > 0.62

            had = hi - lo
            while lo > first and shows(at(lo - 1)):
                lo -= 1
            while hi < last and shows(at(hi + 1)):
                hi += 1
            # A word that is up for a moment was read once, and one frame does
            # not tell the letters from the ad behind them. With the frames
            # beside it, it does.
            if hi - lo < had + 2 or had >= 12:
                break

        def best_size(f) -> tuple[float, float]:
            """(the size it is drawn at, how strongly), if it is there at all."""
            found = [(*showing(f, strokes, style.colour, v), v) for v in SIZES]
            strong, size = max(((a, v) for a, alike, v in found if alike > 0.6), default=(0.0, 1.0))
            return size, strong

        # Before and after that it may still be fading, or growing to its size.
        edges: dict[int, float] = {}
        spare: dict[int, float] = {}
        # A word up for a moment is measured while it grows, so it may be larger
        # or smaller in the frame right beside the one it was measured in.
        for k in range(lo, hi + 1) if strokes and hi - lo < 12 else ():
            plain = showing(at(k), strokes, style.colour)[0]
            if plain < 0.8 * full:
                size, strong = best_size(at(k))
                if strong > plain:
                    edges[k] = size
        for start, way in ((lo, -1), (hi, 1)):
            size, k, before = 1.0, start + way, full
            while strokes and abs(k - start) <= FADE and 0 <= k < total:
                plain = showing(at(k), strokes, style.colour)[0]
                if 0.35 * full < plain < before + 0.1 * full:
                    size, before = 1.0, plain
                else:
                    size_now, strong = best_size(at(k))
                    if strong < 0.5 * full:
                        break
                    size = size_now
                edges[k] = size
                k += way
            # One that is up for four frames, and grows in all of them, was
            # measured in only one or two.
            for k in range(k, k + way * (2 if hi - lo > 3 else 4), way):
                if 0 <= k < total:
                    spare[k] = size
        return Seen(mask, lo, hi, edges, spare, ((line[0] + line[2]) / 2, (line[1] + line[3]) / 2))

    subtitles = [s for s in subtitles if s.first < total]
    with ThreadPoolExecutor(_workers()) as pool:
        looks = list(pool.map(lambda s: first_look(some(s.first, min(total - 1, s.last)), where(s)), subtitles))
        seconds = [s.last - s.first + 4 for s in subtitles]
        style = style_of(looks, seconds)
        seen = list(pool.map(measure, subtitles))
        odd = set()
        if not style.plate:
            each = [k[style.light] for k, _ in looks]
            odd = odd_ones(each, style.colour, seconds)
            # A word that was only read while it grew looks like none of the
            # others, but it is on the row that most of them are on.
            row = usual([s.box.middle[1] for s in subtitles], seconds)
            odd = {i for i in odd if abs(subtitles[i].box.middle[1] - row) > 0.3 * subtitles[i].box.height}
        lines = [m for i, m in enumerate(seen) if m and i not in odd]
    # Which lines are up in each frame, and at what size.
    up: dict[int, set[tuple[int, float]]] = {}
    for n, m in enumerate(lines):
        for i in range(m.first, m.last + 1):
            up.setdefault(i, set()).add((n, 1.0))
    # Where words grow into place, the last one may still be going as well.
    grows = sum(any(z != 1.0 for z in m.edges.values()) for m in lines) > 0.3 * len(lines)
    settled = set() if grows else set(up)
    for n, m in enumerate(lines):
        for i, size in (*m.edges.items(), *((i, z) for i, z in m.spare.items() if i not in settled)):
            up.setdefault(i, set()).add((n, size))
    holes: dict[int, tuple[tuple[int, float], ...]] = {i: tuple(sorted(at)) for i, at in up.items()}
    if not holes:
        return 0

    def at_size(m: Seen, size: float):
        if size == 1.0:
            return cv2.dilate(m.mask, np.ones((9, 9), np.uint8)) if grows else m.mask
        x, y = m.middle
        turn = np.float32([[size, 0, x * (1 - size)], [0, size, y * (1 - size)]])
        moved = cv2.warpAffine(m.mask, turn, (width, rows), flags=cv2.INTER_NEAREST)
        # The outline does not shrink as much as the letters do.
        return cv2.dilate(moved, np.ones((9, 9), np.uint8))

    @lru_cache(maxsize=16)
    def soft_edge(which: tuple[tuple[int, float], ...]):
        """How much of each pixel is drawn, 0 to 1."""
        mask = np.maximum.reduce([at_size(lines[n], size) for n, size in which])
        return cv2.GaussianBlur(cv2.dilate(mask, np.ones((3, 3), np.uint8)).astype(np.float32), (7, 7), 0)

    masks: dict[tuple, object] = {}
    for which in set(holes.values()):
        mask = np.maximum.reduce([at_size(lines[n], size) for n, size in which])
        hole = cv2.resize(mask.astype(np.float32), (draw_w, draw_h), interpolation=cv2.INTER_AREA) > 0.05
        masks[which] = hole.astype(np.uint8)

    # Stretches that follow on from each other, in pieces for one worker each.
    pieces: list[list[int]] = []
    for i in sorted(holes):
        last = pieces[-1] if pieces else []
        full = 4 * FPS if last and holes[i] == holes.get(i - 1) else 2 * FPS
        if last and i == last[-1] + 1 and len(last) < full:
            last.append(i)
        else:
            pieces.append([i])

    def clean(piece: list[int]) -> None:
        # Only as much of the strip as these words need round them, and a frame
        # without any on either side, which shows what is behind the words.
        wanted = np.maximum.reduce([masks[w] for w in {holes[i] for i in piece}])
        ends = [i for i in (piece[0] - 1, piece[-1] + 1) if 0 <= i < total and i not in holes]
        piece = sorted([*piece, *ends])
        nothing = np.zeros((draw_h, draw_w), np.uint8)
        ys, xs = np.nonzero(wanted)
        near = CONTEXT * draw_w // DRAW_WIDTH // 2
        y0, x0 = (max(0, int(v.min()) - near) // 8 * 8 for v in (ys, xs))
        y1, x1 = (min(m, (int(v.max()) + near) // 8 * 8 + 8) for v, m in ((ys, draw_h), (xs, draw_w)))
        was = [rgb(film[i]) for i in piece]
        little = [cv2.resize(f, (draw_w, draw_h), interpolation=cv2.INTER_AREA) for f in was]
        drawn = fill(
            [f[y0:y1, x0:x1] for f in little],
            [(masks[holes[i]] if i in holes else nothing)[y0:y1, x0:x1] for i in piece],
        )
        for i, before, whole, part in zip(piece, was, little, drawn):
            if i not in holes:
                continue
            whole[y0:y1, x0:x1] = part
            soft = soft_edge(holes[i])
            now = cv2.resize(whole, (width, rows), interpolation=cv2.INTER_CUBIC).astype(np.float32)
            before = before.astype(np.float32)
            mixed = np.clip(before + (now - before) * soft[..., None], 0, 255).astype(np.uint8)
            new = cv2.cvtColor(mixed, cv2.COLOR_RGB2YUV_I420)
            # Only where a letter was. Everything else keeps its own bytes.
            there = soft > 0.004
            half = cv2.resize(soft, (width // 2, rows // 2), interpolation=cv2.INTER_AREA) > 0.004
            film[i, :rows][there] = new[:rows][there]
            colour = film[i, rows:].reshape(2, rows // 2, width // 2)
            colour[:, half] = new[rows:].reshape(2, rows // 2, width // 2)[:, half]

    with ThreadPoolExecutor(_workers()) as pool:
        list(pool.map(clean, pieces))
    film.flush()
    del film

    # Laid back over the ad. Both are said to hold their colours the same way,
    # because they do. A raw file cannot say so itself, and FFmpeg would turn
    # the strip into what it thinks the ad needs: a little darker, with an edge.
    alike = "setparams=" + ":".join(
        f"{name}={source.colours.get(name, 'unknown')}" for name in ("range", "colorspace", "color_primaries", "color_trc")
    )
    subprocess.run(
        [binary("ffmpeg"), "-y", "-v", "error", *limit, "-i", str(source.path),
         "-f", "rawvideo", "-pix_fmt", "yuv420p", "-s", f"{width}x{rows}", "-r", str(FPS), "-i", str(strip),
         "-filter_complex", f"[0:v]{base},{alike}[a];[1:v]{alike}[b];[a][b]overlay=0:{top}:shortest=1:format=yuv420,format=yuv420p[v]",
         "-map", "[v]", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "14",
         *limit, "-c:a", "aac", "-b:a", "256k", str(path)],
        check=True, timeout=300,
    )
    return len(holes)


def _tidy() -> None:
    """A cleaned ad is kept so that a re-cut does not have to wait for it. The
    newest few are enough for that, and all of them would fill the disk."""
    kept = sorted(CACHE_DIR.glob("*/clean-v*.mp4"), key=lambda p: p.stat().st_mtime, reverse=True)
    for old in kept[KEEP_CLEAN:]:
        old.unlink(missing_ok=True)


NOTHING_THERE = 3                  # how the program says the ad has no subtitles
_turn = threading.Lock()           # one ad at a time: each uses all it is given


def _run(command: list[str], stop: threading.Event) -> tuple[int, str]:
    """Runs a program that can be called off. (-1, why) when it was."""
    # It has no use for our keys, so it is not given them.
    env = {k: v for k, v in os.environ.items() if not re.search("KEY|SECRET|TOKEN|PASSWORD", k)}
    child = subprocess.Popen(
        command, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True,
    )
    said: list[bytes] = []
    listener = threading.Thread(target=lambda: said.append(child.stdout.read()), daemon=True)
    listener.start()
    until = time.monotonic() + LONGEST_S
    why = ""
    while child.poll() is None and not why:
        if stop.wait(0.2):
            why = "called off"
        elif time.monotonic() > until:
            why = f"not done after {LONGEST_S}s"
    if why:
        if hasattr(os, "killpg"):
            os.killpg(child.pid, signal.SIGKILL)  # and the FFmpegs it started
        else:
            child.kill()
    child.wait()
    listener.join(5)
    if not listener.is_alive():
        child.stdout.close()
    return (-1, why) if why else (child.returncode, b"".join(said).decode("utf-8", "replace").strip())


def without_subtitles(
    source: SourceInfo, transcript: Transcript, fingerprint: str, stop: threading.Event | None = None
) -> SourceInfo:
    """The ad without its subtitles, or the ad itself when it has none or they
    could not be taken out."""
    stop = stop or threading.Event()
    folder = CACHE_DIR / fingerprint
    path, none = folder / f"clean-v{VERSION}.mp4", folder / f"clean-v{VERSION}.none"

    def cleaned() -> SourceInfo:
        return replace(probe(path), duration=source.duration, has_audio=source.has_audio)

    try:
        if path.exists():
            return cleaned()
        if none.exists() or not transcript.words:
            return source
        folder.mkdir(parents=True, exist_ok=True)
        half = path.with_name(f"{path.stem}.{threading.get_ident()}.part.mp4")
        while not _turn.acquire(timeout=0.5):
            if stop.is_set():
                return source
        try:
            with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as desk:
                words = Path(desk) / "words.json"
                words.write_text(json.dumps([[w.text, w.start, w.end] for w in transcript.words]), encoding="utf-8")
                code, said = _run(
                    [sys.executable, str(Path(__file__).resolve()), "clean", str(source.path), desk, str(half)], stop,
                )
            if code == NOTHING_THERE:
                none.touch()
                return source
            if code != 0:
                if not stop.is_set():
                    log.warning("the subtitles were left in (%d): %s", code, said[-800:])
                return source
            clean = probe(half)
            if abs(clean.duration - source.duration) > 0.5:
                raise RuntimeError(f"the cleaned ad runs {clean.duration:.2f}s and the ad {source.duration:.2f}s")
            half.replace(path)
            log.info("%s", said)
        finally:
            _turn.release()
            half.unlink(missing_ok=True)
        _tidy()
        return cleaned()
    except Exception as e:  # noqa: BLE001 - the clips matter more than this does
        log.warning("the subtitles were left in: %s: %s", type(e).__name__, e)
        return source


def fetch_model(path: Path | None = None) -> Path:
    """Downloads the drawing model. Done once, when the server image is built."""
    import urllib.request
    path = path or model_path()
    if path.exists() and hashlib.sha256(path.read_bytes()).hexdigest() == MODEL_SHA256:
        return path
    path.parent.mkdir(parents=True, exist_ok=True)
    half = path.with_suffix(".part")
    urllib.request.urlretrieve(MODEL_URL, half)
    got = hashlib.sha256(half.read_bytes()).hexdigest()
    if got != MODEL_SHA256:
        half.unlink()
        raise RuntimeError(f"the model that came down is not the one that was tested ({got})")
    half.replace(path)
    return path


def _step_aside() -> None:
    """The API and the renders go first, and if the server runs out of memory
    this is what it should stop."""
    try:
        os.nice(5)
        Path("/proc/self/oom_score_adj").write_text("900")
    except (AttributeError, OSError):
        pass  # not Linux


def main(args: list[str]) -> int:
    if args == ["fetch"]:
        print(fetch_model())
        return 0
    if len(args) != 4 or args[0] != "clean":
        print(__doc__)
        return 2
    _step_aside()
    source, desk = probe(Path(args[1])), Path(args[2])
    words = [
        Word(text=text, start=start, end=end)
        for text, start, end in json.loads((desk / "words.json").read_text(encoding="utf-8"))
    ]
    began = time.perf_counter()
    subtitles, size = find(source, words)
    if not subtitles:
        return NOTHING_THERE
    found = time.perf_counter()
    if not erase(source, subtitles, size, Path(args[3]), desk):
        return NOTHING_THERE
    print(
        f"took out {len(subtitles)} subtitles, {found - began:.0f}s to find "
        f"and {time.perf_counter() - found:.0f}s to draw"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
