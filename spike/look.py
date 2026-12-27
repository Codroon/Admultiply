"""One pass over the footage: where the picture changes, how loud it is at every
moment, and a contact sheet.

Everything that decides where a cut may land comes from here or from the
transcript, and none of it costs anything. FFmpeg decodes the video once and
hands back all three:

  * scene changes, so a cut can land where the ad itself already cuts;
  * loudness every 10 ms, so a cut in speech lands in the real gap between two
    words. A transcript's word times are only a hint: Whisper counts the pause
    before a word as part of it, which puts them up to half a second out;
  * a sheet of frames, one per second with the second printed on it, so the
    model that plans the clips sees the ad instead of reading about it.
"""

from __future__ import annotations

import array
import math
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path

from config import CACHE_DIR, cache_read, cache_write
from ffmpeg_tools import SourceInfo, binary, ffmpeg_threads

CACHE_VARIANT = "v1"

STEP = 0.01  # seconds of sound behind each loudness number
_RATE = 16_000
_CHUNK = int(_RATE * STEP)

# A frame that differs this much from the one before it, and several times more
# than its neighbours do, is a cut. The second half is what separates a real
# cut between two similar shots (score 0.15) from a hand held camera, which
# scores the same all the way through.
SCENE_FLOOR = 0.10
SCENE_CONTRAST = 3.0
SCENE_CERTAIN = 0.35
SCENE_NEIGHBOURS = 6
MIN_SHOT = 0.25

FONT = "ArchivoBlack-Regular.ttf"
FONTS_DIR = Path(__file__).resolve().parent / "fonts"

_SCORE = re.compile(r"pts_time:([0-9.]+)\s+lavfi\.scene_score=([0-9.]+)")


@dataclass
class Look:
    cuts: list[float]
    levels: list[int]
    sheet: Path | None

    # ------------------------------------------------------------------ #
    # Sound
    # ------------------------------------------------------------------ #

    def level(self, t: float) -> float:
        """Loudness around `t`, smoothed over 30 ms."""
        if not self.levels:
            return 0.0
        i = int(t / STEP)
        near = self.levels[max(0, i - 1): i + 2]
        return sum(near) / len(near) if near else 0.0

    def quietest(self, lo: float, hi: float, prefer: float) -> float:
        """The quietest moment between two times.

        Several points are often as good as each other, so distance from
        `prefer` counts a little: without that a cut drifts to the far end of a
        pause for the sake of one decibel.
        """
        if hi <= lo or not self.levels:
            return min(max(prefer, lo), hi) if hi > lo else lo
        steps = max(1, int((hi - lo) / STEP))
        points = [lo + i * STEP for i in range(steps + 1)]
        loud = max(self.level(p) for p in points) or 1.0
        span = max(hi - lo, STEP)
        return min(
            points,
            key=lambda p: self.level(p) / loud + 0.25 * abs(p - prefer) / span,
        )

    def _quiet_below(self, t: float) -> float:
        """The loudness under which nothing is being said, near `t`.

        Judged from the few seconds around it, because many ads have music all
        the way through and there the pauses are not silent, only quieter.
        """
        i = int(t / STEP)
        near = sorted(self.levels[max(0, i - 250): i + 250])
        if not near:
            return 0.0
        # Some people hardly pause, so the quietest few hundredths of a second
        # in five have to be enough to go by.
        floor = near[len(near) // 25]
        speech = near[len(near) * 8 // 10]
        if floor > 0.7 * speech:
            return -1.0  # one level all the way through: nothing here is quiet
        return floor + 0.22 * (speech - floor)

    def pause(self, lo: float, hi: float) -> tuple[float, float] | None:
        """The longest quiet stretch between two times, if there is one."""
        if not self.levels or hi <= lo:
            return None
        below = self._quiet_below((lo + hi) / 2)
        first, last = int(lo / STEP), min(int(hi / STEP), len(self.levels) - 1)
        best = (0, 0)
        run = None
        for i in range(first, last + 2):
            quiet = i <= last and self.level(i * STEP) <= below
            if quiet and run is None:
                run = i
            elif not quiet and run is not None:
                if i - run > best[1] - best[0]:
                    best = (run, i)
                run = None
        # Under 40 ms is the inside of a consonant, not a pause.
        return (best[0] * STEP, best[1] * STEP) if best[1] - best[0] >= 4 else None

    def quiet_before(self, t: float, limit: float = 0.3) -> float:
        """How long it has been quiet when the sound reaches `t`."""
        return self._quiet_run(t, -1, limit)

    def quiet_after(self, t: float, limit: float = 0.3) -> float:
        """How long it stays quiet from `t`."""
        return self._quiet_run(t, 1, limit)

    def _quiet_run(self, t: float, direction: int, limit: float) -> float:
        if not self.levels:
            return limit
        below = self._quiet_below(t)
        run = 0.0
        while run < limit:
            at = t + direction * (run + STEP / 2)
            if at < 0 or at > len(self.levels) * STEP or self.level(at) > below:
                break
            run += STEP
        return round(run, 3)

    # ------------------------------------------------------------------ #
    # Picture
    # ------------------------------------------------------------------ #

    def cut_near(self, lo: float, hi: float, prefer: float) -> float | None:
        """The scene change between two times nearest to `prefer`."""
        inside = [c for c in self.cuts if lo <= c <= hi]
        return min(inside, key=lambda c: abs(c - prefer)) if inside else None

    def clear_before(self, t: float, want: float) -> float:
        """How much of `want` can be shown before `t` without a scene change
        slipping in, which on screen is a flash of the wrong shot."""
        blocked = [c for c in self.cuts if c <= t + 0.02]
        room = t - blocked[-1] - 0.01 if blocked else t
        return max(0.0, min(want, room))

    def clear_after(self, t: float, want: float, duration: float) -> float:
        blocked = [c for c in self.cuts if c >= t - 0.02]
        room = blocked[0] - t - 0.04 if blocked else duration - t
        return max(0.0, min(want, room))


# --------------------------------------------------------------------------- #
# The pass itself
# --------------------------------------------------------------------------- #


def _scene_cuts(scores: list[tuple[float, float]], duration: float) -> list[float]:
    """Frame to frame differences, turned into the moments the ad cuts."""
    found: list[tuple[float, float]] = []
    values = [s for _, s in scores]
    for i, (t, score) in enumerate(scores):
        if score < SCENE_FLOOR or t < 0.2 or t > duration - 0.2:
            continue
        near = values[max(0, i - SCENE_NEIGHBOURS): i] + values[i + 1: i + 1 + SCENE_NEIGHBOURS]
        usual = sum(near) / len(near) if near else 0.0
        if score < SCENE_CERTAIN and score < SCENE_CONTRAST * max(usual, 0.01):
            continue
        if found and t - found[-1][0] < MIN_SHOT:
            # Two within a quarter of a second are one change; keep the stronger.
            if score > found[-1][1]:
                found[-1] = (t, score)
            continue
        found.append((t, score))
    return [round(t, 3) for t, _ in found]


def _levels(pcm: bytes) -> list[int]:
    samples = array.array("h")
    samples.frombytes(pcm[: len(pcm) - len(pcm) % 2])
    return [
        sum(map(abs, samples[i: i + _CHUNK])) // _CHUNK
        for i in range(0, len(samples) - _CHUNK + 1, _CHUNK)
    ]


def _grid(source: SourceInfo) -> tuple[int, int, int]:
    """Columns, rows and frame width, so a face and a label stay readable."""
    frames = math.ceil(source.duration) + 1
    tall = source.width <= source.height
    columns, width = (10, 176) if tall else (6, 300)
    columns = min(columns, frames)
    return columns, math.ceil(frames / columns), width


def look(source: SourceInfo, fingerprint: str) -> Look:
    folder = CACHE_DIR / fingerprint
    folder.mkdir(parents=True, exist_ok=True)
    sheet = folder / f"sheet-{CACHE_VARIANT}.jpg"

    saved = cache_read(fingerprint, "look", CACHE_VARIANT)
    if saved and sheet.exists():
        return Look(cuts=saved["cuts"], levels=saved["levels"], sheet=sheet)

    columns, rows, width = _grid(source)
    sound = folder / f"sound-{id(source)}.pcm"
    graph = (
        "[0:v]split=2[a][b];"
        # The first frame at or after each whole second.
        f"[a]select='gte(t,selected_n)',scale={width}:-2,"
        f"drawtext=fontfile={FONT}:text='%{{eif\\:floor(t+0.02)\\:d}}s':"
        "x=5:y=5:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.75:boxborderw=5,"
        f"tile={columns}x{rows}:padding=4:color=white[sheet];"
        # `gte(scene,0)` lets every frame through and scores it on the way.
        "[b]scale=240:-2,select='gte(scene,0)',metadata=mode=print:file=-[scored]"
    )
    threads = ffmpeg_threads()
    args = [binary("ffmpeg"), "-y", "-v", "error"]
    if threads:
        args += ["-threads", str(threads), "-filter_complex_threads", str(threads)]
    args += [
        "-i", str(source.path.resolve()),
        "-filter_complex", graph,
        "-map", "[sheet]", "-frames:v", "1", "-q:v", "4", str(sheet.resolve()),
        "-map", "[scored]", "-f", "null", "-",
    ]
    if source.has_audio:
        args += [
            "-map", "0:a:0", "-af", "aresample=async=1:first_pts=0", "-ac", "1", "-ar", str(_RATE),
            "-f", "s16le", str(sound.resolve()),
        ]

    # Run from the fonts folder: a font path inside a filter needs escaping on
    # Windows, and a bare file name does not.
    proc = subprocess.run(
        args, cwd=str(FONTS_DIR), capture_output=True,
        text=True, encoding="utf-8", errors="replace",
    )
    if proc.returncode != 0:
        sound.unlink(missing_ok=True)
        tail = "\n".join((proc.stderr or "").strip().splitlines()[-12:])
        raise RuntimeError(f"Could not read the footage ({proc.returncode}):\n{tail}")

    scores = [
        (float(t), float(s))
        for t, s in _SCORE.findall(proc.stdout.replace("\r", ""))
    ]
    levels = _levels(sound.read_bytes()) if sound.exists() else []
    sound.unlink(missing_ok=True)

    found = Look(
        cuts=_scene_cuts(scores, source.duration),
        levels=levels,
        sheet=sheet if sheet.exists() else None,
    )
    cache_write(fingerprint, "look", {"cuts": found.cuts, "levels": levels}, CACHE_VARIANT)
    return found
