"""Decides what the clips are.

Three steps, and the model never touches a timestamp in any of them:

  1. The DIRECTOR sees the whole ad, its numbered lines and a sheet of frames,
     and writes more than twice as many ideas as are needed. An idea is a choice of
     lines and the order they play in.
  2. The REVIEWER, a separate question that has not seen the reasons behind an
     idea, reads each one as a stranger scrolling past would, and says which
     ones hold up.
  3. This file CHOOSES. It takes the best set that open differently and share
     little, which is arithmetic, so it cannot be talked out of it.

If that leaves too few, the director is told exactly what was wrong and asked
once more. If two good, different clips still cannot be made, the customer is
told so and keeps their token. They are never given the same clip twice.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from itertools import combinations

from ai import Spend, ask, picture
from assemble import (
    Clip,
    clip_length,
    clips_wanted,
    make_clip,
    place,
    same_opening,
    shared,
    shared_body,
)
from edl import Segment
from ffmpeg_tools import SourceInfo
from lines import Line
from listen import tune
from look import Look

# What a clip is for, in words a customer reads on their screen. A closed list,
# so results can be compared across ads.
PURPOSES = {
    "The hook": "opens on the most arresting claim, number, question or picture in the ad and pays it off fast",
    "The problem": "opens on the pain the viewer feels, then shows the product as the answer",
    "The story": "one person's reason for using it, told from start to finish",
    "The benefits": "what the product does for you, one after another",
    "How it works": "shows the product being used, step by step",
    "Before and after": "opens on the change it makes. Only when the ad really shows one",
    "The proof": "opens on results, science, ingredients, numbers or what other people say",
    "The offer": "opens on the price, the deal or the reason to act now. Only when the ad has one",
    "Straight to the point": "who it is for, what it is, go and get it. The shortest way to say it",
}

# How long the director thinks.
EFFORT = "low"

# How much two clips may share, leaving out a closing line they both end on.
MAX_SHARED = 0.25
MAX_SHARED_AT_A_PUSH = 0.35
# And counting it. A closing line can be six seconds long, and then "only the
# closing line is the same" is half the clip.
MAX_SHARED_IN_ALL = 0.38
MAX_SHARED_IN_ALL_AT_A_PUSH = 0.45

# Shown to the customer beside their clips.
TWO_CLIPS_NOTE = (
    "We made two cuts from this ad. A third would have repeated what is already in these."
)
SHORT_AD_NOTE = "An ad this short has room for two different cuts."


class NotEnough(RuntimeError):
    """The ad does not hold two clips worth running, however it is cut. Its
    message says what became of every idea, because that is all there will be
    to go on when a customer asks why."""

    def __init__(self, ideas: list[dict], kept: int = 0) -> None:
        super().__init__(f"{kept} usable of {len(ideas)} ideas\n{listed(ideas)}")


def listed(ideas: list[dict]) -> str:
    """Every idea on a line of its own, with what the reviewer or the
    arithmetic had to say about it."""
    out = []
    for i in ideas:
        m = i["review"]
        said = f"hook {m['hook']} sense {m['sense']} sells {m['sells']}  {m['problem']}" if m else ""
        out.append(
            f"  {'*' if i['kept'] else ' '} {i['id']} {i['purpose']}, \"{i['title']}\" "
            f"{i['blocks']} {i['seconds']}s  {' '.join([*i['problems'], said])}".rstrip()
        )
    return "\n".join(out)


@dataclass
class Direction:
    product: str
    audience: str
    format: str
    arc: str
    reframe: str
    clips: list[Clip]
    note: str = ""
    # Every idea there was and what became of it, for whoever has to explain a
    # result later.
    ideas: list[dict] = field(default_factory=list)


# --------------------------------------------------------------------------- #
# The director
# --------------------------------------------------------------------------- #

FORMATS = ["talking-head", "tutorial", "lifestyle", "montage", "testimonial", "mixed"]

_BLOCKS = {
    "type": "array",
    "description": "In the order they play. One to four of them.",
    "items": {
        "type": "object",
        "properties": {
            "first": {"type": "integer", "description": "Number of the block's first line."},
            "last": {"type": "integer", "description": "Number of its last line. The same number for one line."},
            "drop_brackets": {
                "type": "boolean",
                "description": "Start this block without the words in brackets that its first line opens with.",
            },
            "why": {"type": "string", "description": "What this block does for the clip, in a few words."},
        },
        "required": ["first", "last", "drop_brackets", "why"],
        "additionalProperties": False,
    },
}
_IDEA = {
    "type": "object",
    "properties": {
        "purpose": {"type": "string", "enum": list(PURPOSES)},
        "blocks": _BLOCKS,
        "read_aloud": {
            "type": "string",
            "description": "Every word the viewer hears, in the order they hear it. Check that it makes sense.",
        },
        "seconds": {"type": "number", "description": "The lengths of the chosen lines added up."},
        "title": {"type": "string", "description": "Six words or fewer, in plain English. The idea of this clip, as a label."},
        "logline": {"type": "string", "description": "One plain English sentence: what the viewer sees and hears, start to finish."},
    },
    "required": ["purpose", "blocks", "read_aloud", "seconds", "title", "logline"],
    "additionalProperties": False,
}
_BRIEF_SCHEMA = {
    "type": "object",
    "properties": {
        "product": {"type": "string", "description": "What is being sold, in a few words, named as the pack or the screen names it. If nothing is, what the video is about. Only the name, no remarks."},
        "audience": {"type": "string", "description": "Who it is for."},
        "format": {"type": "string", "enum": FORMATS},
        "arc": {"type": "string", "description": "The shape of the ad in one sentence, and nothing about the clips."},
        "reframe": {
            "type": "string",
            "enum": ["crop", "blur"],
            "description": (
                "How to fill a tall screen when the ad is not tall. crop when one subject sits in "
                "the middle, blur when cropping the sides would lose text, packaging or action."
            ),
        },
    },
    "required": ["product", "audience", "format", "arc", "reframe", "ideas"],
    "additionalProperties": False,
}


def _ideas_schema(count: int) -> dict:
    """Asked in words alone for six ideas, a model sometimes stops at two."""
    ideas = {"type": "array", "items": _IDEA, "minItems": count, "maxItems": count}
    return {**_BRIEF_SCHEMA, "properties": {**_BRIEF_SCHEMA["properties"], "ideas": ideas}}


_CRAFT = """How a clip is made

You are given the ad as numbered LINES, in the order they play, each with its \
time, its length and the words spoken. A line marked ~ carries on from the \
middle of a sentence. A line marked [nobody speaks] is picture only. Some lines \
open with a joining word in brackets, such as (And) or (So). When a block \
starts on that line you can leave those words out, and nearly always should. \
You also get a sheet of frames, one for every second, with the second printed on each. \
Look at it properly: it shows you the product, who is on screen, what they are \
doing, and any words already in the picture.

You build a clip out of BLOCKS. A block is a run of lines that follow each \
other in the ad. Blocks play in the order you list them, and that does not \
have to be the order of the ad. The strongest line can come first wherever it \
was said.

What makes a clip worth paying to run

1. The first three seconds decide everything. Open on a line or a picture that \
makes someone stop: a bold claim, a number, a question, a problem they \
recognise, a striking image. Look at the frames for those seconds. A face, the \
product, something happening is a good first picture; a floor, a wall, a blur \
or an empty room loses the viewer however good the words are. Never open on a \
greeting or on the ad warming up.
2. The first words must make sense to someone who has heard nothing before \
them. Do not open on a leftover such as "which is why" or "because of that", \
or on "they" or "it" when nothing has said who or what.
3. One idea for each clip, carried to its end.
4. Read the whole clip aloud, block after block. It has to sound as if it was \
written that way. A block starts where a sentence starts and stops where one \
stops. A clause may stand on its own only when it is a complete thought \
without the rest: "you need to try it" is one, "without the long wait" \
is not.
5. End on the product, the offer or the call to action, on a finished \
sentence. The ad's own closing line can end more than one clip. Look at the \
frames for the last two seconds as well. The viewer should be left with the \
product or a face, not a floor, a wall or an empty room. When the words end \
well but the picture does not, add the ad's closing line.
6. No filler. Leave out anything that does not earn its seconds.
7. Do not skip a second or two in the middle of one continuous shot. It looks \
like a fault. Take the whole stretch or jump somewhere clearly different.
8. When nobody speaks, the picture is the story: open on the most striking \
shot, keep an order that makes sense, end on the product.

Only describe what is in the ad. Never promise something it does not say. Do \
not use dashes in titles or loglines."""

_DIRECTOR = f"""You are the creative director at a performance marketing \
agency. A client gives you one finished video ad. You turn it into short \
vertical ads for TikTok, Reels and Shorts that will run against each other to \
find the winner, so each one has to be a genuinely different ad and each one \
has to work on its own.

{_CRAFT}
9. Every idea opens on a different line, and apart from a shared closing line \
uses mostly different material. Two ideas may never have more than a third of \
their length in common, closing line and all. Someone who saw two of them should describe \
two different ads. Use a different purpose for each idea whenever the ad \
allows it.

The purposes

{chr(10).join(f'- {k}: {v}.' for k, v in PURPOSES.items())}"""


def _menu(lines: list[Line]) -> str:
    out = []
    for x in lines:
        mark = "" if x.opens else "~ "
        text = f"({x.lead}){x.text[len(x.lead):]}" if x.lead else x.text
        out.append(
            f"{x.n}. {x.cut_in:.1f} to {x.cut_out:.1f}, {x.length:.1f}s: "
            f"{mark}{text or '[nobody speaks]'}"
        )
    return "\n".join(out)


def _ad(source: SourceInfo, lines: list[Line], seen: str) -> str:
    out = f"The ad runs {source.duration:.1f} seconds.\n\nLines:\n\n{_menu(lines)}"
    if seen:
        out += f"\n\nNotes on the footage from someone who watched it:\n\n{seen}"
    return out


def _length_rule(length: tuple[float, float]) -> str:
    return (
        f"Every clip runs {length[0]:g} to {length[1]:g} seconds. Add the lengths of "
        f"its lines up and check. One second or two over is fine when that finishes a "
        f"sentence, and never cut a sentence short to fit."
    )


def _with_sheet(text: str, look: Look) -> list[dict]:
    parts: list[dict] = [{"type": "text", "text": text}]
    if look.sheet:
        parts.append(picture(look.sheet))
    return parts


# --------------------------------------------------------------------------- #
# The reviewer
# --------------------------------------------------------------------------- #

_REVIEWER = """You check short vertical ads that were cut from a longer one, \
before they are shown to the client who paid for the ad. For each clip you get \
exactly what a viewer hears, block by block, with where each block sits in the \
original, and a sheet of frames from the original with the second printed on \
each, so you can see what is on screen.

You are checking the CUTTING. The words are the client's own, already recorded \
and approved, and cannot be changed. Never mark a clip down for plain, vague or \
clumsy wording, for a word the transcript misheard, or for something the ad \
never says. A product counts as named when it can be seen on screen.

Read each clip straight through, across the cuts, as someone who has never \
seen the ad.

- opening_ok: false only if the first words start part way through a sentence \
or point back at something the viewer has not heard. If nobody speaks, judge \
the first picture.
- joins_ok: false only if a cut breaks a sentence, leaves half a thought \
hanging, or puts two things together that make no sense side by side.
- ending_ok: false only if it stops in the middle of a thought or on something \
that plainly still has more to come.

When nobody speaks in a clip there is no sentence to break. Cutting from shot \
to shot is how such an ad is made, and something still going on when the shot \
changes is normal. joins_ok is then false only if the order makes no sense, \
and ending_ok only if the last picture is empty, blurred or black.

- hook, 1 to 5: how likely the first three seconds are to stop someone, the \
picture as much as the words. Check the frames at the seconds the clip opens \
on. 3 is an ordinary ad, and a dull or empty first picture is never more than 2.
- sense, 1 to 5: how well it holds together as one short ad. 3 is fine.
- sells, 1 to 5: how much it makes you want the product, for an ad with this \
material. 3 is an ordinary ad. Check the frames at the seconds the clip ends \
on: closing on a floor, a wall or an empty picture is never more than 2.
- problem: what the cutting got wrong, naming the words at fault. Empty when \
nothing is wrong, which is common.

Also list pairs of clips that a viewer would call the same ad. Ending on the \
same closing line does not make two clips the same."""

_REVIEW_SCHEMA = {
    "type": "object",
    "properties": {
        "clips": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "string"},
                    "opening_ok": {"type": "boolean"},
                    "joins_ok": {"type": "boolean"},
                    "ending_ok": {"type": "boolean"},
                    "hook": {"type": "integer"},
                    "sense": {"type": "integer"},
                    "sells": {"type": "integer"},
                    "problem": {"type": "string"},
                },
                "required": ["id", "opening_ok", "joins_ok", "ending_ok", "hook", "sense", "sells", "problem"],
                "additionalProperties": False,
            },
        },
        "same_ad": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"a": {"type": "string"}, "b": {"type": "string"}},
                "required": ["a", "b"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["clips", "same_ad"],
    "additionalProperties": False,
}


def _for_review(clips: dict[str, Clip], product: str) -> str:
    return f"What is being sold: {product}\n\n" + "\n\n".join(
        f"CLIP {key}, {c.seconds:.0f} seconds\n{c.script()}" for key, c in clips.items()
    )


def _review(
    clips: dict[str, Clip], text: str, look: Look, api_key: str, spend: Spend
) -> set[frozenset[str]]:
    """Have every clip judged, and return the pairs that come over as one ad."""
    answer = ask(
        api_key, _REVIEWER, _with_sheet(text, look), _REVIEW_SCHEMA,
        name="review", spend=spend, effort="low",
    )
    for r in answer.get("clips", []):
        clip = clips.get(str(r.get("id", "")).replace("CLIP", "").strip())
        if clip is None:
            continue
        marks = {k: max(1, min(5, int(r[k]))) for k in ("hook", "sense", "sells")}
        clip.review = {
            **marks,
            "opening_ok": bool(r["opening_ok"]),
            "joins_ok": bool(r["joins_ok"]),
            "ending_ok": bool(r["ending_ok"]),
            "problem": str(r["problem"]).strip(),
        }
        # The hook counts most, because it is what decides whether the rest is
        # seen at all.
        clip.score = 1.5 * marks["hook"] + marks["sense"] + marks["sells"]
    return {
        frozenset((str(p["a"]), str(p["b"]))) for p in answer.get("same_ad", [])
    }


def _good(clip: Clip, *, strict: bool) -> bool:
    """Whether a reviewed clip may be delivered."""
    r = clip.review
    if clip.problems or not r:
        return False
    whole = r["opening_ok"] and r["joins_ok"] and r["ending_ok"]
    # With words, a clip that breaks a thought is never delivered. Where nobody
    # speaks there is no thought to break, and these are a matter of taste: a
    # reason to prefer another clip, not to send the customer away with none.
    if not whole and (strict or any(x.spoken for x in clip.lines)):
        return False
    # The marks rank clips against each other. They are not a bar to clear: a
    # quiet ad makes quiet clips, and turning those down only costs another
    # round that comes back with the same.
    return r["sense"] >= (3 if strict else 2) and (not strict or r["hook"] >= 2)


# --------------------------------------------------------------------------- #
# Choosing
# --------------------------------------------------------------------------- #


def choose(
    clips: dict[str, Clip],
    wanted: int,
    same_ad: set[frozenset[str]] = frozenset(),
    *,
    strict: bool = True,
) -> list[Clip]:
    """The best set of clips that are truly different, as many as `wanted` if
    the ad allows it. Best first."""
    limit = MAX_SHARED if strict else MAX_SHARED_AT_A_PUSH
    limit_in_all = MAX_SHARED_IN_ALL if strict else MAX_SHARED_IN_ALL_AT_A_PUSH
    good = {k: c for k, c in clips.items() if _good(c, strict=strict)}

    def differ(a: str, b: str) -> bool:
        x, y = good[a], good[b]
        return (
            frozenset((a, b)) not in same_ad
            and not same_opening(x, y)
            and shared_body(x, y) <= limit
            and shared(x, y) <= limit_in_all
        )

    def worth(group: tuple[str, ...]) -> float:
        total = sum(good[k].score for k in group)
        for a, b in combinations(group, 2):
            total -= 6 * shared_body(good[a], good[b]) + 6 * shared(good[a], good[b])
            if good[a].purpose == good[b].purpose:
                total -= 3  # two clips with one name on the same screen
        return total

    for size in range(min(wanted, len(good)), 0, -1):
        groups = [
            g for g in combinations(good, size)
            if all(differ(a, b) for a, b in combinations(g, 2))
        ]
        if groups:
            best = max(groups, key=worth)
            return sorted((good[k] for k in best), key=lambda c: -c.score)
    return []


def _more(missing: int) -> int:
    return missing * 2 + 1


def _feedback(clips: dict[str, Clip], kept: list[Clip], wanted: int, lines: list[Line]) -> str:
    out = ["You have already had these ideas:\n"]
    for key, c in clips.items():
        where = ", then ".join(
            f"lines {b.first} to {b.last}" if b.first != b.last else f"line {b.first}" for b in c.blocks
        )
        if c in kept:
            verdict = "KEPT."
        elif c.problems:
            verdict = "Could not be used. " + " ".join(c.problems)
        elif not _good(c, strict=True):
            verdict = f"Turned down by the reviewer. {c.review.get('problem') or 'Not strong enough.'}"
        else:
            verdict = "Fine, but too close to one that was kept."
        out.append(f"{key}. {c.purpose}, \"{c.title}\" ({where}). {verdict}")
    used = {x.n for c in kept for x in c.lines}
    spare = [str(x.n) for x in lines if x.n not in used]
    missing = wanted - len(kept)
    out.append(
        f"\n{missing} more {'is' if missing == 1 else 'are'} needed. Write {_more(missing)} new "
        f"ideas that fix what went wrong. They must open on different lines from the ones kept "
        f"and be different ads from them. Lines no kept clip uses: {', '.join(spare) or 'none'}."
    )
    return "\n".join(out)


def _listen(
    clips: list[Clip], everything: list[Clip], heard: set, lines: list[Line], look: Look,
    source: SourceInfo, language: str, api_key: str, spend: Spend,
) -> None:
    """Listen to every edge of these clips and move the ones that clip a word.
    A line may be in other clips too, so all of them are laid out again."""
    meant = {id(c): c.blocks[0].drop_lead for c in clips}
    spend.listened(tune(clips, lines, look, source, api_key, language, heard))
    for c in everything:
        if c.segments:
            place(c, lines, look, source.duration)
    for c in clips:
        if meant[id(c)] and not c.blocks[0].drop_lead and not c.lines[0].opens:
            c.problems.append("Its first line cannot be started cleanly without its joining words.")


def direct(
    source: SourceInfo,
    lines: list[Line],
    look: Look,
    seen: str,
    language: str,
    api_key: str,
    spend: Spend,
) -> Direction:
    """The clips for one ad."""
    length = clip_length(source.duration)
    wanted = clips_wanted(source.duration)
    ad = _ad(source, lines, seen)
    clips: dict[str, Clip] = {}
    same_ad: set[frozenset[str]] = set()
    chosen: list[Clip] = []
    brief: dict = {}

    heard: set = set()

    count = wanted * 2 + 1
    ask_for = f"Write {count} ideas."
    for _ in range(2):
        answer = ask(
            api_key, _DIRECTOR,
            _with_sheet(f"{ad}\n\n{_length_rule(length)}\n\n{ask_for}", look),
            _ideas_schema(count), name="ideas", spend=spend, effort=EFFORT,
        )
        brief = brief or answer
        fresh: dict[str, Clip] = {}
        for idea in answer.get("ideas", []):
            key = chr(ord("A") + len(clips) + len(fresh))
            fresh[key] = make_clip(idea, lines, look, source.duration, length)
        clips.update(fresh)

        usable = {k: c for k, c in fresh.items() if not c.problems}
        if usable:
            # Anything already kept goes in again, so that a new idea which is
            # really an old one is caught.
            again = {k: c for k, c in clips.items() if c in chosen}
            # Two questions that do not need each other's answer: do the clips
            # hold up as ads, and does any cut in them clip a word.
            judged = _for_review({**again, **usable}, brief["product"])
            with ThreadPoolExecutor(max_workers=2) as pool:
                review = pool.submit(_review, {**again, **usable}, judged, look, api_key, spend)
                listen = pool.submit(
                    _listen, list(usable.values()), list(clips.values()), heard,
                    lines, look, source, language, api_key, spend,
                )
                same_ad |= review.result()
                listen.result()
        chosen = choose(clips, wanted, same_ad)
        if len(chosen) == wanted:
            break
        ask_for = _feedback(clips, chosen, wanted, lines)
        count = _more(wanted - len(chosen))

    if len(chosen) < wanted:
        eased = choose(clips, wanted, same_ad, strict=False)
        if len(eased) > len(chosen):
            chosen = eased
    ideas = [
        {
            "id": key, "purpose": c.purpose, "title": c.title,
            "blocks": [[b.first, b.last] for b in c.blocks],
            "seconds": round(c.seconds, 1), "kept": c in chosen,
            "problems": c.problems, "review": c.review,
        }
        for key, c in clips.items()
    ]
    if len(chosen) < 2:
        raise NotEnough(ideas, len(chosen))

    return Direction(
        product=brief["product"],
        audience=brief["audience"],
        format=brief["format"],
        arc=brief["arc"],
        reframe=brief["reframe"],
        clips=chosen,
        note="" if len(chosen) == 3 else TWO_CLIPS_NOTE if wanted == 3 else SHORT_AD_NOTE,
        ideas=ideas,
    )


# --------------------------------------------------------------------------- #
# Changing one clip because the customer asked
# --------------------------------------------------------------------------- #

MAX_REFINES = 3

# Structured intents, because a bare text box is a bad interface here: people
# do not know what to ask for, and free text invites requests we cannot meet
# ("add my logo", "make it funnier"). These six cover most real asks. The keys
# are the dashboard's, in src/lib/refine.ts.
REFINE_INTENTS: dict[str, str] = {
    "shorter": "Make it noticeably shorter than it is now, by about a third.",
    "longer": "Make it longer than it is now, by about half again, with lines that earn their place.",
    "different_opening": "Open on a completely different line. The way it opens now does not work.",
    "different_ending": "End on a different line. The way it ends now does not land.",
    "more_product": "Show more of the product. Favour lines where it is on screen or being used.",
    "simpler": "Make it one clear idea with fewer cuts.",
}

_RECUT = f"""You are a video editor. A client has a short vertical ad cut from \
a longer one, and wants a change to it.

{_CRAFT}

This is a change to a clip they already have, not a fresh start. Do what they \
asked and keep the rest of what was working. If they ask for something the \
footage cannot give, such as new words, music or a logo, make the closest \
change that it can."""

_RECUT_SCHEMA = {
    "type": "object",
    "properties": {"idea": _IDEA},
    "required": ["idea"],
    "additionalProperties": False,
}


def _lines_in(spans: list[dict], lines: list[Line]) -> list[int]:
    """The lines a finished clip used, from the stretches of the ad it shows.
    Works for clips made before lines existed too."""
    out: list[int] = []
    for s in spans:
        start, end = float(s["start"]), float(s["end"])
        out += [
            x.n for x in lines
            if min(end, x.cut_out) - max(start, x.cut_in) >= 0.5 * x.length and x.n not in out
        ]
    return out


def recut(
    source: SourceInfo,
    lines: list[Line],
    look: Look,
    seen: str,
    language: str,
    current: dict,
    others: list[dict],
    api_key: str,
    spend: Spend,
    *,
    intent: str = "",
    note: str = "",
) -> Clip:
    """One clip, changed. `current` and `others` are what the job recorded
    about its clips: strategy, title, logline and picks."""
    now = _lines_in(current.get("picks") or [], lines)
    seconds = sum(lines[n - 1].length for n in now)
    # Lengths are said outright. Told only to go "shorter", a model makes a 13
    # second clip longer, because it does not know what it is starting from.
    if intent == "shorter":
        length = (max(5.0, seconds * 0.55), max(6.5, seconds * 0.8))
    elif intent == "longer":
        length = (seconds * 1.25, min(30.0, max(seconds * 1.7, seconds + 4)))
    else:
        length = (max(5.0, seconds * 0.75), min(30.0, seconds * 1.25))
    length = (round(length[0], 1), round(min(length[1], source.duration), 1))

    asks = [REFINE_INTENTS[intent]] if intent in REFINE_INTENTS else []
    if note.strip():
        asks.append(f'In their own words: "{note.strip()}"')
    request = "\n".join(f"- {a}" for a in asks)
    theirs = "\n".join(
        f"- {o.get('strategy', '')}, \"{o.get('title', '')}\": lines "
        f"{', '.join(map(str, _lines_in(o.get('picks') or [], lines)))}"
        for o in others
    )
    base = (
        f"{_ad(source, lines, seen)}\n\n"
        f"The clip as it is now: {current.get('strategy', '')}, \"{current.get('title', '')}\". "
        f"{current.get('logline', '')}\nIt plays lines {', '.join(map(str, now))} and runs "
        f"{seconds:.0f} seconds.\n\nWhat they asked for:\n{request}\n\n"
        f"The new version runs {length[0]:g} to {length[1]:g} seconds. Add its lines up and check."
        + (f"\n\nTheir other clips from this ad, which this one must stay different from:\n{theirs}" if theirs else "")
    )

    # Their other clips again, as footage, to hold the new one against.
    beside = [
        Clip(o.get("strategy", ""), o.get("title", ""), "", [], segments=[
            Segment(float(s["start"]), float(s["end"])) for s in o.get("picks") or []
        ])
        for o in others if o.get("picks")
    ]

    tried: list[tuple[bool, float, Clip]] = []
    heard: set = set()
    extra = ""
    for _ in range(2):
        answer = ask(
            api_key, _RECUT, _with_sheet(base + extra, look), _RECUT_SCHEMA,
            name="recut", spend=spend, effort="medium",
        )
        clip = make_clip(answer.get("idea", {}), lines, look, source.duration, length)
        if [x.n for x in clip.lines] == now:
            clip.problems.append("It is the same clip as before. Change what they asked about.")
        if not clip.problems:
            _listen([clip], [clip], heard, lines, look, source, language, api_key, spend)
        if not clip.problems:
            judged = _for_review({"A": clip}, current.get("title", "this product"))
            _review({"A": clip}, judged, look, api_key, spend)
            twin = next((
                b for b in beside
                if same_opening(clip, b) or shared(clip, b) > MAX_SHARED_IN_ALL_AT_A_PUSH
            ), None)
            if _good(clip, strict=True) and not twin:
                return clip
            tried.append((_good(clip, strict=False) and not twin, clip.score, clip))
            wrong = clip.review.get("problem") or (
                f"It is too close to their clip \"{twin.title}\"." if twin
                else "It is weak, the first three seconds above all."
            )
        else:
            wrong = " ".join(clip.problems)
        extra = f"\n\nYour last attempt was turned down. {wrong} Fix that."
    if not tried:
        raise RuntimeError("No usable version of the re-cut was found.")
    # Neither was all it should be. They asked for a change, so they get the
    # better of the two, and the version they had is still there.
    return max(tried, key=lambda t: t[:2])[2]
