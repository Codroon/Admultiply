"""The ad as a numbered list of lines, the only thing a clip is ever built from.

A line is one clause of speech, or one shot where nobody speaks. The list
covers the whole video, so a voiceover ad, an ad with two spoken words and a
silent one all go through the same steps afterwards.

Where the lines divide matters more than anything else in the pipeline. They
used to divide at punctuation alone, and a customer's 30 second ad came back
from transcription without a single comma. That made it one line, one line can
only be cut one way, and they were handed the whole ad three times. So there
are now three ways to find the divisions, each used when the one before it has
not done the job:

  1. the punctuation the transcript came with;
  2. punctuation put back by a model, of which only the marks are used, never
     the words;
  3. the pauses in the speech, which every recording has.

`build_lines` cannot return one long line, whatever it is given.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from difflib import SequenceMatcher

from ai import LIGHT, AiError, Spend, ask
from config import cache_read, cache_write
from look import Look
from transcribe import Transcript, Word

# A clause longer than this gives an editor nothing to choose between.
MAX_LINE = 6.5
# Shorter than this is a fragment ("In our 20s,"), so it joins its neighbour.
MIN_LINE = 1.1
# A sentence that runs longer than this is punctuation that went missing.
MAX_SENTENCE = 16.0
# Nobody speaking for this long is a shot in its own right, not a pause.
PICTURE_GAP = 1.6
MIN_PICTURE = 1.2
MAX_PICTURE = 4.0
# With no punctuation at all, a pause this long is taken as a full stop.
PAUSE_ENDS_SENTENCE = 0.45

# Room left around speech when the recording has it.
LEAD = 0.12
TAIL = 0.28

_ENDS_SENTENCE = re.compile(r"[.!?…]+[\"'’”)\]]*$")
_ENDS_CLAUSE = re.compile(r"[,;:\u2013\u2014][\"'’”)\]]*$")
_NOT_WORD = re.compile(r"[^\w]+", re.UNICODE)

# Words that hang a line on the one before it. "And you need to try it" is a
# weak way to end an ad and "you need to try it" is a strong one, so where the
# sound allows a clean cut after them, a clip may start the line without them.
_JOINING_WORDS = sorted(
    (
        "and", "and then", "and so", "and also", "so", "so then", "but", "but then",
        "because", "then", "now", "also", "plus", "well", "okay", "ok", "um", "erm", "uh",
        "which is why", "that's why", "and that's why",
    ),
    key=lambda p: -len(p.split()),
)


@dataclass
class Line:
    n: int
    start: float
    end: float
    text: str
    opens: bool   # a sentence starts here
    closes: bool  # a sentence ends here
    # Where a cut into and out of this line lands. Never inside a word.
    cut_in: float = 0.0
    cut_out: float = 0.0
    # The joining words it opens with, if there are any and they can be cut
    # off, and where the line starts without them.
    lead: str = ""
    cut_past_lead: float = 0.0

    @property
    def spoken(self) -> bool:
        return bool(self.text)

    @property
    def length(self) -> float:
        return self.cut_out - self.cut_in


def _bare(text: str) -> str:
    return _NOT_WORD.sub("", text).lower()


# --------------------------------------------------------------------------- #
# Clauses
# --------------------------------------------------------------------------- #


@dataclass
class Clause:
    first: int  # index of the first word
    last: int   # inclusive
    text: str
    closes: bool


def _match(tokens: list[str], words: list[Word]) -> list[int]:
    """Which timed word each written token belongs to.

    The transcript's text has the punctuation and its word list has the times.
    They nearly always agree, and where they do not ("all-rounder" against
    "all rounder", or a word dropped for having no length) the tokens around
    the difference still do, so the odd one takes its neighbour's place.
    """
    a = [_bare(t) for t in tokens]
    b = [_bare(w.text) for w in words]
    found: list[int | None] = [None] * len(a)
    for block in SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks():
        for k in range(block.size):
            found[block.a + k] = block.b + k

    out: list[int] = []
    for i, at in enumerate(found):
        if at is None:
            following = next((x for x in found[i:] if x is not None), len(b))
            previous = out[-1] if out else -1
            at = min(previous + 1, following - 1)
            at = max(at, previous, 0)
        out.append(at)
    return out


def _clauses(text: str, words: list[Word]) -> list[Clause]:
    """Divide the words wherever the text has a mark that divides."""
    tokens = [t for t in text.split() if _bare(t)]
    if not tokens or not words:
        return []
    at = _match(tokens, words)
    out: list[Clause] = []
    first = 0
    said: list[str] = []
    for i, token in enumerate(tokens):
        said.append(token)
        closes = bool(_ENDS_SENTENCE.search(token))
        is_last = i == len(tokens) - 1
        if not (closes or is_last or _ENDS_CLAUSE.search(token)):
            continue
        last = len(words) - 1 if is_last else at[i]
        if last < first:
            continue  # carried by a word already used; keep it for the next one
        out.append(Clause(first, last, " ".join(said), closes or is_last))
        first, said = last + 1, []
        if first >= len(words):
            break
    return out


def _seconds(c: Clause, words: list[Word]) -> float:
    return words[c.last].end - words[c.first].start


def _too_thin(clauses: list[Clause], words: list[Word]) -> bool:
    """Whether the punctuation is too sparse to cut by."""
    if not clauses:
        return True
    sentence = 0.0
    for c in clauses:
        sentence += _seconds(c, words)
        if _seconds(c, words) > MAX_LINE or sentence > MAX_SENTENCE:
            return True
        if c.closes:
            sentence = 0.0
    return False


def _join_fragments(clauses: list[Clause], words: list[Word]) -> list[Clause]:
    out: list[Clause] = []
    for c in clauses:
        before = out[-1] if out else None
        if (
            before
            and not before.closes
            and _seconds(before, words) < MIN_LINE
            and _seconds(before, words) + _seconds(c, words) <= MAX_LINE
        ):
            out[-1] = Clause(before.first, c.last, f"{before.text} {c.text}", c.closes)
        else:
            out.append(c)
    # And the other way: a scrap at the end of a sentence belongs to it.
    joined: list[Clause] = []
    for c in out:
        before = joined[-1] if joined else None
        if (
            before
            and not before.closes
            and _seconds(c, words) < MIN_LINE
            and _seconds(before, words) + _seconds(c, words) <= MAX_LINE
        ):
            joined[-1] = Clause(before.first, c.last, f"{before.text} {c.text}", c.closes)
        else:
            joined.append(c)
    return joined


def _split_long(c: Clause, words: list[Word]) -> list[Clause]:
    """Halve a clause that is still too long, at its widest gap near the middle."""
    if _seconds(c, words) <= MAX_LINE or c.last - c.first < 3:
        return [c]
    middle = (words[c.first].start + words[c.last].end) / 2
    half = _seconds(c, words) / 2

    def worth(i: int) -> float:
        gap = words[i + 1].start - words[i].end
        off = abs(words[i].end - middle) / half
        return gap - 0.6 * off * off

    at = max(range(c.first, c.last), key=worth)
    pause = words[at + 1].start - words[at].end
    left = " ".join(w.text for w in words[c.first: at + 1])
    right = " ".join(w.text for w in words[at + 1: c.last + 1])
    return (
        _split_long(Clause(c.first, at, left, pause >= PAUSE_ENDS_SENTENCE), words)
        + _split_long(Clause(at + 1, c.last, right, c.closes), words)
    )


# --------------------------------------------------------------------------- #
# Putting punctuation back
# --------------------------------------------------------------------------- #

_PUNCTUATE = """You put punctuation into a transcript that came back without \
it. Add full stops, question marks, commas and capital letters where a careful \
editor would, so that every sentence and every natural clause is marked. \
Prefer several clear sentences to one that runs on, and put a comma at every \
place a speaker would breathe. Do not add, remove, correct, join, reorder or \
respell a single word, even one that is plainly wrong. Return the same words."""

_PUNCTUATE_SCHEMA = {
    "type": "object",
    "properties": {"text": {"type": "string"}},
    "required": ["text"],
    "additionalProperties": False,
}

PUNCTUATED = "punctuated"
PUNCTUATED_VARIANT = "v3"


def carry_marks(said: str, marked: str) -> str:
    """The words of `said` with the punctuation of `marked`.

    Only marks and capitals ever cross over. A model asked to change nothing
    still tidies the odd word, and that must neither reach the ad's transcript
    nor cost us the rest of its answer. Nothing comes back when the two are too
    different to be the same speech.
    """
    ours, theirs = said.split(), marked.split()
    a, b = [_bare(t) for t in ours], [_bare(t) for t in theirs]
    out = list(ours)
    same = 0
    for block in SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks():
        same += block.size
        out[block.a: block.a + block.size] = theirs[block.b: block.b + block.size]
    return " ".join(out) if ours and same >= 0.75 * len(ours) else ""


def punctuate(said: str, api_key: str, spend: Spend) -> str:
    answer = ask(
        api_key, _PUNCTUATE, said, _PUNCTUATE_SCHEMA,
        name="punctuated", spend=spend, models=LIGHT, effort="low",
    )
    return carry_marks(said, str(answer.get("text", "")))


# --------------------------------------------------------------------------- #
# Lines
# --------------------------------------------------------------------------- #


def _picture(a: float, b: float, look: Look) -> list[tuple[float, float]]:
    """Divide a stretch with no speech into shots."""
    edges = [a]
    for c in look.cuts:
        if a + MIN_PICTURE <= c <= b - MIN_PICTURE and c - edges[-1] >= MIN_PICTURE:
            edges.append(c)
    edges.append(b)
    out: list[tuple[float, float]] = []
    for x, y in zip(edges, edges[1:]):
        # One long shot has no cut to use, so it is divided evenly.
        parts = max(1, round((y - x) / 3.0)) if y - x > MAX_PICTURE else 1
        step = (y - x) / parts
        out.extend((x + i * step, x + (i + 1) * step) for i in range(parts))
    return out


def _place_cuts(
    lines: list[Line], said: dict[int, list[Word]], look: Look, duration: float
) -> None:
    """Decide where a cut into and out of every line lands.

    Between two spoken lines there is one pause, and it is looked for in the
    sound, anywhere from inside the last word of one to inside the first word
    of the next. When it is short, both lines cut late in it: a word dies away
    slowly, and what sounds like a pause is often the end of an "n", while the
    next one starts sharply. When it is long, each keeps a little air and gives up the rest. A scene change inside
    the pause wins, because a cut that lands where the ad already cuts cannot
    be seen. `said` is each line's own words, by the line's id().
    """
    lines[0].cut_in = lines[0].start
    if lines[0].spoken:
        lines[0].cut_in = 0.0 if lines[0].start <= 0.5 else lines[0].start - LEAD
    lines[-1].cut_out = min(duration, lines[-1].end + (0.6 if lines[-1].spoken else 0.0))
    if duration - lines[-1].cut_out < 0.4:
        lines[-1].cut_out = duration

    for a, b in zip(lines, lines[1:]):
        if not a.spoken or not b.spoken:
            # Beside a silent shot the shot's own edge is clear of the words.
            a.cut_out = b.cut_in = a.end if not a.spoken else b.start
            continue

        last, first = said[id(a)][-1], said[id(b)][0]
        lo = max(a.end - 0.35, last.start + 0.12)
        hi = min(b.start + 0.6, first.end - 0.05)
        lo, hi = min(lo, a.end), max(hi, b.start + 0.05)
        pause = look.pause(lo, hi)
        if pause is None:
            # Run together, or music as loud as the voice.
            a.cut_out = b.cut_in = look.quietest(lo, hi, (a.end + b.start) / 2)
            continue

        begins, ends = pause
        long = ends - begins
        if long <= LEAD + TAIL:
            change = look.cut_near(begins + 0.03, ends + 0.02, ends)
            a.cut_out = change if change is not None else ends - 0.01
            b.cut_in = change if change is not None else max(begins + long / 2, ends - 0.05)
            continue
        a.cut_out = look.cut_near(begins + 0.05, min(ends, begins + 0.6), begins + TAIL) \
            or begins + TAIL
        b.cut_in = look.cut_near(max(begins, ends - 0.5), ends + 0.02, ends) or ends - LEAD

    for line in lines:
        line.cut_in = round(max(0.0, line.cut_in), 3)
        line.cut_out = round(min(duration, max(line.cut_out, line.cut_in + 0.1)), 3)


def _find_lead(line: Line, said: list[Word], look: Look) -> None:
    """See whether the line can start after its joining words.

    In speech "and you" often runs together, and cutting through the middle of
    it leaves half a sound behind. So it is only offered where the sound really
    does dip between the two.
    """
    spoken = [_bare(w.text) for w in said]
    for phrase in _JOINING_WORDS:
        n = len(phrase.split())
        if len(said) < n + 3 or spoken[:n] != [_bare(w) for w in phrase.split()]:
            continue
        before, after = said[n - 1], said[n]
        lo = max(before.end - 0.18, line.cut_in + 0.06)
        hi = min(after.start + 0.22, said[n + 1].start)
        if hi - lo < 0.05:
            return
        at = look.quietest(lo, hi, (before.end + after.start) / 2)
        here = look.level(at)
        earlier = max((look.level(line.cut_in + i / 100) for i in range(int((at - line.cut_in) * 100))), default=0.0)
        later = max(look.level(at + i / 100) for i in range(1, 26))
        if here <= 0.42 * min(earlier, later):
            line.lead = " ".join(line.text.split()[:n])
            line.cut_past_lead = round(at, 3)
        return


def build_lines(
    transcript: Transcript,
    look: Look,
    duration: float,
    *,
    text: str | None = None,
) -> list[Line]:
    """Divide the whole ad. `text` is a better punctuated version of the words."""
    words = transcript.words
    clauses = _clauses(text if text is not None else transcript.text, words)
    if words and not clauses:
        clauses = [Clause(0, len(words) - 1, " ".join(w.text for w in words), True)]
    clauses = [part for c in _join_fragments(clauses, words) for part in _split_long(c, words)]

    lines: list[Line] = []
    said: dict[int, list[Word]] = {}

    def add_picture(a: float, b: float) -> None:
        for x, y in _picture(a, b, look):
            lines.append(Line(0, round(x, 3), round(y, 3), "", True, True))

    opens = True
    spoken_until = 0.0
    for c in clauses:
        start, end = words[c.first].start, words[c.last].end
        silence_from = spoken_until + (TAIL if spoken_until else 0.0)
        silence_to = start - LEAD
        if silence_to - silence_from >= PICTURE_GAP:
            add_picture(silence_from, silence_to)
        lines.append(Line(0, start, end, c.text, opens, c.closes))
        said[id(lines[-1])] = words[c.first: c.last + 1]
        opens = c.closes
        spoken_until = end
    if not clauses:
        add_picture(0.0, duration)
    elif duration - spoken_until - TAIL >= PICTURE_GAP:
        add_picture(spoken_until + TAIL, duration)

    if lines:
        _place_cuts(lines, said, look, duration)
    for line in lines:
        if line.spoken:
            _find_lead(line, said[id(line)], look)
    for i, line in enumerate(lines, 1):
        line.n = i
    return lines


def read_lines(
    transcript: Transcript,
    look: Look,
    duration: float,
    fingerprint: str,
    api_key: str,
    spend: Spend,
) -> list[Line]:
    """`build_lines`, with the punctuation repaired first when it needs it."""
    if transcript.words and _too_thin(_clauses(transcript.text, transcript.words), transcript.words):
        saved = cache_read(fingerprint, PUNCTUATED, PUNCTUATED_VARIANT)
        text = str((saved or {}).get("text", ""))
        if saved is None:
            try:
                text = punctuate(transcript.text, api_key, spend)
                cache_write(fingerprint, PUNCTUATED, {"text": text}, PUNCTUATED_VARIANT)
            except AiError:
                text = ""  # the pauses are still there to divide by
        if text:
            return build_lines(transcript, look, duration, text=text)
    return build_lines(transcript, look, duration)
