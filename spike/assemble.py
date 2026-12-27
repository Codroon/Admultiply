"""An idea for a clip, turned into exact cuts. No model is asked anything here.

An idea is a list of blocks, and a block is a run of the ad's numbered lines.
This works out the sound and picture of every join from what the footage
allows, and says in plain words what is wrong with an idea that cannot be used,
because those words go back to the model that had it.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from edl import Caption, Segment, Variation, overlap
from lines import Line
from look import Look
from render import DISSOLVE, MIN_JOIN
from transcribe import Transcript

# How long a clip should be for an ad of a given length: seconds of ad, then
# the shortest and longest a clip should run. Between two rows it is worked out
# in proportion. A 90 second ad makes clips of 20 to 25 seconds, a minute 15 to
# 20, half a minute about 10.
LENGTHS = [
    (15.0, 6.5, 10.0),
    (30.0, 8.0, 13.0),
    (45.0, 12.0, 16.0),
    (60.0, 15.0, 20.0),
    (90.0, 20.0, 25.0),
]
# A clip may miss its length by this much, under or over, to finish a sentence.
UNDER, OVER = 1.0, 2.5

# Three clips from anything this long or longer, two from anything shorter.
THREE_FROM = 24.0

# A shot that shows for less than this at the edge of a cut is a flash of
# something that was not meant to be there.
FLASH = 0.35


def clip_length(ad_seconds: float) -> tuple[float, float]:
    rows = LENGTHS
    if ad_seconds <= rows[0][0]:
        return rows[0][1], rows[0][2]
    for (a, a_lo, a_hi), (b, b_lo, b_hi) in zip(rows, rows[1:]):
        if ad_seconds <= b:
            k = (ad_seconds - a) / (b - a)
            return round(a_lo + k * (b_lo - a_lo), 1), round(a_hi + k * (b_hi - a_hi), 1)
    return rows[-1][1], rows[-1][2]


# An ad shorter than this has nothing to cut. The site checks it before a token
# is used, and api.py checks it again. Half a second of grace, since a "15
# second" export is often 14.9.
MIN_AD_SECONDS = 15.0
GRACE = 0.5


def clips_wanted(ad_seconds: float) -> int:
    return 3 if ad_seconds >= THREE_FROM else 2


@dataclass
class Block:
    """A run of lines that follow each other in the ad."""
    first: int
    last: int
    # Start without the joining words the first line opens with.
    drop_lead: bool = False
    why: str = ""


@dataclass
class Clip:
    purpose: str
    title: str
    logline: str
    blocks: list[Block]
    lines: list[Line] = field(default_factory=list)
    segments: list[Segment] = field(default_factory=list)
    joins: list[float] = field(default_factory=list)
    settle: float = 0.30
    problems: list[str] = field(default_factory=list)
    review: dict = field(default_factory=dict)
    score: float = 0.0

    @property
    def seconds(self) -> float:
        return sum(s.duration for s in self.segments) - sum(self.joins)

    def said(self, block: Block) -> str:
        """The words heard in one block."""
        run = [x for x in self.lines if block.first <= x.n <= block.last]
        text = " ".join(x.text for x in run if x.spoken)
        if block.drop_lead and run[0].lead:
            text = text[len(run[0].lead):].lstrip(" ,")
            text = text[:1].upper() + text[1:]
        return text

    def script(self) -> str:
        """What a viewer hears and sees, block by block, as the reviewer reads it."""
        out = []
        for block, shown in zip(self.blocks, self.segments):
            text = self.said(block)
            silent = any(not x.spoken for x in self.lines if block.first <= x.n <= block.last)
            heard = f'"{text}"' if text else "(nobody speaks)"
            if text and silent:
                heard += " (with a stretch where nobody speaks)"
            out.append(f"    [{shown.start:.1f} to {shown.end:.1f}s] {heard}")
        return "\n    CUT\n".join(out)


# --------------------------------------------------------------------------- #
# Joins
# --------------------------------------------------------------------------- #


def _picture_join(x: Segment, y: Segment, sound: float, look: Look, duration: float) -> None:
    """Set how far the picture runs past the sound on both sides of a join.

    Aims for a dissolve of DISSOLVE. Neither side may show a scene that is not
    part of the clip: where the ad changes shot a moment before the join, the
    picture leaves early, and where it changes a moment after, the picture
    before it is held until the new shot starts.
    """
    need = DISSOLVE - sound
    gone = look.cut_near(x.end - FLASH, x.end + 0.02, x.end)
    comes = look.cut_near(y.start - 0.02, y.start + FLASH, y.start)

    tail = min(0.0, gone - x.end) if gone is not None else None
    lead = min(0.0, y.start - comes) if comes is not None else None
    if tail is None and lead is None:
        tail = look.clear_after(x.end, need / 2, duration)
        lead = look.clear_before(y.start, need - tail)
        tail = look.clear_after(x.end, need - lead, duration)
    elif tail is None:
        tail = look.clear_after(x.end, need - lead, duration)
    elif lead is None:
        lead = look.clear_before(y.start, need - tail)

    # The two pictures have to meet. If they cannot without a flash, the flash
    # is the lesser fault.
    short = MIN_JOIN - (sound + tail + lead)
    if short > 0 and lead < 0:
        give = min(short, -lead)
        lead += give
        short -= give
    if short > 0 and tail < 0:
        tail += min(short, -tail)
    x.tail, y.lead = round(tail, 3), round(lead, 3)


def place(clip: Clip, lines: list[Line], look: Look, duration: float) -> None:
    """Blocks of lines to segments of video. Done again whenever an edge of one
    of its lines has moved."""
    by_n = {x.n: x for x in lines}
    for b in clip.blocks:
        b.drop_lead = b.drop_lead and bool(by_n[b.first].lead)
    segments = [
        Segment(
            by_n[b.first].cut_past_lead if b.drop_lead else by_n[b.first].cut_in,
            by_n[b.last].cut_out,
        )
        for b in clip.blocks
    ]

    # Open and close on a clean shot. When nothing is said between the edge and
    # the change of shot the edge moves; otherwise only the picture does.
    first, last = segments[0], segments[-1]
    change = look.cut_near(first.start + 0.02, first.start + FLASH, first.start)
    if change and look.quiet_after(first.start, FLASH) >= change - first.start - 0.02:
        first.start = change
    elif change:
        first.lead = round(first.start - change, 3)
    change = look.cut_near(last.end - FLASH, last.end - 0.02, last.end)
    if change and look.quiet_before(last.end, FLASH) >= last.end - change - 0.02:
        last.end = change
    elif change:
        last.tail = round(change - last.end, 3)

    joins: list[float] = []
    pieces = list(zip(segments, clip.blocks))
    for (x, x_block), (y, y_block) in zip(pieces, pieces[1:]):
        # The sound overlaps only while both sides are quiet. Music with nobody
        # speaking over it can take the whole dissolve.
        a = look.quiet_before(x.end, DISSOLVE) if by_n[x_block.last].spoken else DISSOLVE
        b = look.quiet_after(y.start, DISSOLVE) if by_n[y_block.first].spoken else DISSOLVE
        sound = round(max(MIN_JOIN, min(DISSOLVE, a, b)), 3)
        joins.append(sound)
        _picture_join(x, y, sound, look, duration)

    end_line = by_n[clip.blocks[-1].last]
    if end_line.spoken:
        clip.settle = round(min(0.30, look.quiet_before(last.end, 0.30) + 0.05), 3)
    clip.segments, clip.joins = segments, joins


# --------------------------------------------------------------------------- #
# From an idea to a clip
# --------------------------------------------------------------------------- #


def _tidy(text: str) -> str:
    """Titles go on a customer's screen, where the house style has no dashes."""
    text = " ".join(str(text).split())
    return text.replace(" \u2014 ", ", ").replace(" \u2013 ", ", ") \
        .replace("\u2014", ", ").replace("\u2013", "-")


def make_clip(
    idea: dict,
    lines: list[Line],
    look: Look,
    duration: float,
    length: tuple[float, float],
) -> Clip:
    """Realise one idea, noting anything that rules it out in `problems`."""
    count = len(lines)
    blocks: list[Block] = []
    problems: list[str] = []
    for b in idea.get("blocks", []):
        first, last = sorted((int(b.get("first", 0)), int(b.get("last", 0))))
        if first < 1 or last > count:
            problems.append(f"There is no line {last if last > count else first}. Lines run 1 to {count}.")
            continue
        drop = bool(b.get("drop_brackets")) and bool(lines[first - 1].lead)
        if blocks and first == blocks[-1].last + 1 and not drop:
            # It simply carries on, so there is no cut here to make.
            blocks[-1].last = last
            continue
        blocks.append(Block(first, last, drop, _tidy(b.get("why", ""))))

    clip = Clip(
        purpose=str(idea.get("purpose", "")),
        title=_tidy(idea.get("title", "")).rstrip("."),
        logline=_tidy(idea.get("logline", "")),
        blocks=blocks,
        problems=problems,
    )
    if not blocks:
        problems.append("It has no usable blocks.")
        return clip

    used: set[int] = set()
    for b in blocks:
        run = set(range(b.first, b.last + 1))
        if run & used:
            problems.append(f"It uses line {min(run & used)} twice.")
        used |= run
    clip.lines = [x for b in blocks for x in lines[b.first - 1: b.last]]
    if problems:
        return clip

    place(clip, lines, look, duration)
    low, high = length
    if clip.seconds < low - UNDER:
        problems.append(
            f"It runs {clip.seconds:.1f}s, too short. It needs {low:g} to {high:g}s, so add a line."
        )
    elif clip.seconds > high + OVER:
        problems.append(
            f"It runs {clip.seconds:.1f}s, too long. It needs {low:g} to {high:g}s, so drop a line."
        )
    if not clip.lines[-1].closes:
        problems.append(f"It ends on line {clip.lines[-1].n}, in the middle of a sentence.")
    return clip


# --------------------------------------------------------------------------- #
# Comparing clips
# --------------------------------------------------------------------------- #


def shared_body(a: Clip, b: Clip) -> float:
    """What two clips have in common, as a share of the shorter one, leaving out
    a closing line they both end on. An advertiser wants every clip to end on
    the product; it is everything before that which has to be different."""
    closing = {a.lines[-1].n} if a.lines[-1].n == b.lines[-1].n else set()
    ours = {x.n: x for x in a.lines if x.n not in closing}
    both = sum(x.length for n, x in ours.items() if n in {y.n for y in b.lines})
    shorter = min(
        sum(x.length for x in a.lines if x.n not in closing),
        sum(x.length for x in b.lines if x.n not in closing),
    )
    return both / shorter if shorter > 0 else 1.0


def shared(a: Clip, b: Clip) -> float:
    """The same, with nothing left out."""
    return overlap(a.segments, b.segments)


def same_opening(a: Clip, b: Clip, seconds: float = 3.0) -> bool:
    """Whether the first three seconds of two clips show any of the same footage."""

    def opening(c: Clip) -> list[Segment]:
        left, out = seconds, []
        for s in c.segments:
            out.append(Segment(s.start, min(s.end, s.start + left)))
            left -= s.duration
            if left <= 0:
                break
        return out

    return any(
        min(x.end, y.end) - max(x.start, y.start) > 0.3
        for x in opening(a) for y in opening(b)
    )


# --------------------------------------------------------------------------- #
# For the renderer
# --------------------------------------------------------------------------- #


def _captions(segments: list[Segment], transcript: Transcript) -> list[Caption]:
    out: list[Caption] = []
    for seg in segments:
        said: list = []
        for w in [*transcript.words, None]:
            if w is not None and (w.end < seg.start + 0.05 or w.start > seg.end - 0.05):
                continue
            if w is not None:
                said.append(w)
            text = " ".join(x.text for x in said)
            if said and (w is None or len(said) >= 4 or len(text) >= 26):
                start, end = max(said[0].start, seg.start), min(said[-1].end, seg.end)
                if end - start > 0.05:
                    out.append(Caption(start, end, text))
                said = []
    return out


def to_variation(clip: Clip, key: str, transcript: Transcript, captions: bool) -> Variation:
    return Variation(
        id=key,
        strategy=clip.purpose,
        hook=clip.title,
        segments=clip.segments,
        captions=_captions(clip.segments, transcript) if captions else [],
        joins=clip.joins,
        settle=clip.settle,
    )
