"""The last look at a finished clip, before a customer gets one.

Reads the file that will be delivered, not the plan it came from, because this
is here for the day the two disagree.
"""

from __future__ import annotations

import hashlib
import subprocess
from pathlib import Path

from edl import Variation
from ffmpeg_tools import SourceInfo, binary, probe
from render import TARGET_H, TARGET_W

BLACK = 14      # mean brightness, 0 to 255, under which a frame reads as black
NOT_BLACK = 26  # and over which the original plainly was not


def _brightness(path: Path, at: float) -> float:
    raw = subprocess.run(
        [
            binary("ffmpeg"), "-v", "error", "-ss", f"{max(0.0, at):.3f}", "-i", str(path),
            "-frames:v", "1", "-vf", "scale=32:32:flags=area,format=gray", "-f", "rawvideo", "-",
        ],
        capture_output=True,
    ).stdout
    return sum(raw) / len(raw) if raw else 0.0


def _has_sound(path: Path, start: float = 0.0, length: float | None = None) -> bool:
    args = [binary("ffmpeg"), "-v", "error", "-ss", f"{start:.3f}"]
    if length:
        args += ["-t", f"{length:.3f}"]
    raw = subprocess.run(
        [*args, "-i", str(path), "-vn", "-ac", "1", "-ar", "8000", "-f", "s8", "-"],
        capture_output=True,
    ).stdout
    # Anything over one part in 128 is sound rather than the noise of encoding.
    return any(1 < b < 255 for b in raw)


def _picture_length(path: Path) -> float:
    """How long the picture itself runs. The file is as long as its longest
    part, so a picture that stops early hides behind the sound."""
    raw = subprocess.run(
        [
            binary("ffprobe"), "-v", "error", "-select_streams", "v:0",
            "-show_entries", "stream=duration", "-of", "csv=p=0", str(path),
        ],
        capture_output=True, text=True,
    ).stdout.strip()
    try:
        return float(raw)
    except ValueError:
        return 0.0


def picture_id(path: Path) -> str:
    """A fingerprint of the video stream, the same for two files that show the
    same thing whatever they are called."""
    raw = subprocess.run(
        [binary("ffmpeg"), "-v", "error", "-i", str(path), "-map", "0:v", "-c", "copy", "-f", "md5", "-"],
        capture_output=True,
    ).stdout
    return raw.decode("ascii", "replace").strip() or hashlib.md5(path.read_bytes()).hexdigest()


def faults(clip: Path, planned: float, variation: Variation, source: SourceInfo) -> list[str]:
    """What is wrong with a rendered clip. Empty when it is fit to deliver."""
    try:
        info = probe(clip)
    except (RuntimeError, ValueError, FileNotFoundError) as e:
        return [f"it cannot be read back: {e}"]

    out: list[str] = []
    if (info.width, info.height) != (TARGET_W, TARGET_H):
        out.append(f"it is {info.width}x{info.height}")
    if abs(info.duration - planned) > 0.4:
        out.append(f"it runs {info.duration:.2f}s and should run {planned:.2f}s")
    picture = _picture_length(clip)
    if abs(picture - planned) > 0.1:
        out.append(f"its picture runs {picture:.2f}s and should run {planned:.2f}s")

    first = variation.segments[0]
    if _brightness(clip, 0.0) < BLACK and _brightness(source.path, first.start - first.lead) > NOT_BLACK:
        out.append("it opens on a black frame")
    if source.has_audio:
        if not info.has_audio:
            out.append("it has no sound")
        elif not _has_sound(clip) and any(
            _has_sound(source.path, s.start, s.duration) for s in variation.segments
        ):
            out.append("it is silent where the ad is not")
    return out
