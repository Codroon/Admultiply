"""The edit list, the contract between planning a clip and rendering it.

The planner's only job is to produce one of these; FFmpeg's only job is to
carry it out. Three conventions matter:

  * Times are SOURCE time, seconds into the original video. Working out where
    something lands in the finished clip is the renderer's job, see `offsets`.

  * Segments play in the order they are listed, which need not be the order of
    the ad. Opening on the strongest line, wherever it was said, is most of
    what makes a clip worth running. Nothing here may sort them.

  * A segment's `start` and `end` are where its SOUND is cut. The picture may
    run a little past either end, `lead` and `tail`, which is how a join can
    dissolve for a quarter of a second without two people talking at once.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

# Shorter than this is a flash frame, not a shot.
MIN_SEGMENT_SECONDS = 0.6


@dataclass
class Segment:
    start: float
    end: float
    lead: float = 0.0  # picture shown before `start`; negative starts it later
    tail: float = 0.0  # picture shown after `end`; negative ends it sooner

    @property
    def duration(self) -> float:
        return self.end - self.start


@dataclass
class Caption:
    """A line of on-screen text, timed in SOURCE seconds."""
    start: float
    end: float
    text: str


@dataclass
class Variation:
    id: str
    strategy: str
    hook: str = ""
    segments: list[Segment] = field(default_factory=list)
    captions: list[Caption] = field(default_factory=list)
    # How long the sound of each join overlaps, one fewer than the segments.
    # Empty means the renderer's own default.
    joins: list[float] = field(default_factory=list)
    # How long the sound takes to fade at the very end. Short when the last
    # word runs right up to the cut, so it is not swallowed.
    settle: float = 0.30


@dataclass
class EDL:
    source: str
    variations: list[Variation] = field(default_factory=list)

    @staticmethod
    def from_dict(data: dict) -> "EDL":
        return EDL(
            source=data.get("source", ""),
            variations=[
                Variation(
                    id=str(v.get("id") or f"v{i + 1}"),
                    strategy=v.get("strategy", "Untitled"),
                    hook=v.get("hook", ""),
                    segments=[
                        Segment(
                            float(s["start"]), float(s["end"]),
                            float(s.get("lead", 0)), float(s.get("tail", 0)),
                        )
                        for s in v.get("segments", [])
                    ],
                    captions=[
                        Caption(float(c["start"]), float(c["end"]), str(c["text"]))
                        for c in v.get("captions", [])
                    ],
                    joins=[float(j) for j in v.get("joins", [])],
                    settle=float(v.get("settle", 0.30)),
                )
                for i, v in enumerate(data.get("variations", []))
            ],
        )

    @staticmethod
    def load(path: Path) -> "EDL":
        return EDL.from_dict(json.loads(Path(path).read_text(encoding="utf-8")))


# --------------------------------------------------------------------------- #
# Checking
# --------------------------------------------------------------------------- #


def shared_seconds(a: list[Segment], b: list[Segment]) -> float:
    """How much of the original two clips both show."""
    return sum(
        max(0.0, min(x.end, y.end) - max(x.start, y.start)) for x in a for y in b
    )


def overlap(a: list[Segment], b: list[Segment]) -> float:
    """Shared footage as a fraction of the shorter clip.

    The shorter one on purpose: a 12 second clip that sits entirely inside a
    22 second one is the same clip to a viewer, and this calls it 1.0.
    """
    shorter = min(sum(s.duration for s in a), sum(s.duration for s in b))
    return shared_seconds(a, b) / shorter if shorter > 0 else 0.0


# Two clips that share more than this are the same clip, whatever they are
# called. The planner aims far lower; this is the line nothing may cross.
SAME_CLIP = 0.6


def validate(edl: EDL, source_duration: float) -> list[str]:
    """What would make this unrenderable, or not worth delivering."""
    errors: list[str] = []
    if not edl.variations:
        errors.append("The edit has no clips in it.")

    seen: set[str] = set()
    for v in edl.variations:
        tag = f"clip '{v.id}'"
        if v.id in seen:
            errors.append(f"{tag}: duplicate id.")
        seen.add(v.id)
        if not v.segments:
            errors.append(f"{tag}: has no segments.")
            continue
        if v.joins and len(v.joins) != len(v.segments) - 1:
            errors.append(f"{tag}: {len(v.joins)} joins for {len(v.segments)} segments.")

        for i, s in enumerate(v.segments, 1):
            if s.start < 0 or s.end > source_duration + 0.05:
                errors.append(
                    f"{tag}: segment {i} runs {s.start:.2f} to {s.end:.2f}s, outside "
                    f"the {source_duration:.2f}s source."
                )
            if s.duration < MIN_SEGMENT_SECONDS:
                errors.append(
                    f"{tag}: segment {i} is {s.duration:.2f}s, too short to read as a shot."
                )
        for i, x in enumerate(v.segments):
            for y in v.segments[i + 1:]:
                if min(x.end, y.end) - max(x.start, y.start) > 0.05:
                    errors.append(f"{tag}: shows {max(x.start, y.start):.2f}s twice.")
        for c in v.captions:
            if c.end <= c.start or not c.text.strip():
                errors.append(f"{tag}: bad caption at {c.start:.2f}s.")

    for i, a in enumerate(edl.variations):
        for b in edl.variations[i + 1:]:
            if overlap(a.segments, b.segments) > SAME_CLIP:
                errors.append(f"clips '{a.id}' and '{b.id}' are the same clip.")
    return errors


# --------------------------------------------------------------------------- #
# Source time to clip time
# --------------------------------------------------------------------------- #


def offsets(durations: list[float], joins: list[float]) -> list[float]:
    """When each segment starts in the finished clip. Every join overlaps two
    segments, so everything after it happens that much sooner."""
    out = [0.0]
    for i, length in enumerate(durations[:-1]):
        out.append(out[-1] + length - joins[i])
    return out


def remap_captions(variation: Variation, starts: list[float]) -> list[Caption]:
    """Captions in clip time. One is kept where it overlaps a segment and
    trimmed to it, so text never lingers past the cut it belongs to."""
    out: list[Caption] = []
    for seg, at in zip(variation.segments, starts):
        for c in variation.captions:
            a, b = max(c.start, seg.start), min(c.end, seg.end)
            if b - a > 0.05:
                out.append(Caption(at + a - seg.start, at + b - seg.start, c.text))
    out.sort(key=lambda c: c.start)
    return out
