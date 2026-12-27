"""What is said in the ad, word by word, with times.

`whisper-1` specifically, not the cheaper gpt-4o-*-transcribe models. It is the
only one that returns word-level timestamps, and those are what let a cut land
between two words. A cut landing mid-word is the most obvious "a bot made this"
tell there is, so the cheaper model is a false economy.

Its word list has times and no punctuation, and its `text` has punctuation and
no times. lines.py puts the two together, and copes when `text` arrives with no
punctuation either, which it sometimes does.

The audio is extracted and compressed before upload. Whisper caps uploads at
25 MB and a raw video blows past that, but 16 kHz mono speech is tiny -- a 90
second ad lands around 350 KB.
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from pathlib import Path

from config import CACHE_DIR, cache_read, cache_write, file_fingerprint
from ffmpeg_tools import SourceInfo, binary, run
from net import post_multipart

MODEL = "whisper-1"
CACHE_VARIANT = f"{MODEL}-v6"  # v6: keeps the words Whisper gives no length
PRICE_PER_MINUTE = 0.006  # USD, verified 2026


@dataclass
class Word:
    start: float
    end: float
    text: str


@dataclass
class Transcript:
    text: str
    words: list[Word]
    language: str
    duration: float
    cost_usd: float
    cached: bool
    seconds_taken: float
    # How much of the ad is spoken: "speech" all the way through, "sparse" for
    # a line or two over a mostly visual ad, "none" for no usable speech.
    mode: str = "speech"
    speech_seconds: float = 0.0


# --------------------------------------------------------------------------- #
# Hallucination filter and speech classification
# --------------------------------------------------------------------------- #

# Whisper invents text on silence and music -- a token at the very end, a
# "thanks for watching", a phantom sentence. Its own per-segment confidence
# marks them: high no_speech_prob, low average log-probability. These are the
# thresholds the community has converged on.
NO_SPEECH_PROB = 0.6
MIN_AVG_LOGPROB = -1.0

# Below this, the words cannot carry an edit. 20% of a 60s ad is 12s of speech.
SPEECH_DENSITY = 0.20
MIN_SPEECH_WORDS = 8
MIN_SPEECH_SECONDS = 3.0

# A transcript with fewer words than this is Whisper's hallucination zone and
# gets the confidence filter; anything denser is real dialogue and is trusted.
SPARSE_WORDS = 30


def _drop_hallucinations(words: list[Word], segments: list[dict]) -> list[Word]:
    """Remove words inside segments Whisper itself does not believe in."""
    bad: list[tuple[float, float]] = [
        (float(sg.get("start", 0)), float(sg.get("end", 0)))
        for sg in segments
        if float(sg.get("no_speech_prob", 0)) > NO_SPEECH_PROB
        or float(sg.get("avg_logprob", 0)) < MIN_AVG_LOGPROB
    ]
    kept = []
    for w in words:
        if w.end - w.start <= 0.02:  # zero-length token: an artefact, not a word
            continue
        if any(a - 0.05 <= w.start and w.end <= b + 0.05 for a, b in bad):
            continue
        kept.append(w)
    return kept


def classify(words: list[Word], duration: float) -> tuple[str, float]:
    speech = sum(w.end - w.start for w in words)
    if len(words) < MIN_SPEECH_WORDS or speech < MIN_SPEECH_SECONDS:
        return "none", speech
    if duration > 0 and speech / duration < SPEECH_DENSITY:
        return "sparse", speech
    return "speech", speech


def silent(source: SourceInfo) -> Transcript:
    """The transcript of a video with no audio track: nothing, honestly."""
    return Transcript(
        text="", words=[], language="?", duration=source.duration,
        cost_usd=0.0, cached=False, seconds_taken=0.0,
        mode="none", speech_seconds=0.0,
    )


# --------------------------------------------------------------------------- #
# API
# --------------------------------------------------------------------------- #


def extract_audio(source: SourceInfo, fingerprint: str) -> Path:
    """16 kHz mono MP3 -- Whisper downsamples to this anyway."""
    out = CACHE_DIR / fingerprint / "audio.mp3"
    if out.exists():
        return out
    out.parent.mkdir(parents=True, exist_ok=True)
    run([
        binary("ffmpeg"), "-y",
        "-i", str(source.path.resolve()),
        "-vn",
        # Sound that starts after the picture keeps its place, so a word's time
        # here is its time in the video.
        "-af", "aresample=async=1:first_pts=0",
        "-ac", "1", "-ar", "16000", "-b:a", "32k",
        str(out),
    ])
    return out


def transcribe(source: SourceInfo, api_key: str, *, force: bool = False) -> Transcript:
    if not source.has_audio:
        return silent(source)

    fingerprint = file_fingerprint(source.path)

    if not force:
        cached = cache_read(fingerprint, "transcript", CACHE_VARIANT)
        if cached:
            words = [Word(**w) for w in cached["words"]]
            return Transcript(
                text=cached["text"],
                words=words,
                language=cached.get("language", "?"),
                duration=cached.get("duration", source.duration),
                cost_usd=0.0,
                cached=True,
                seconds_taken=0.0,
                mode=cached.get("mode", "speech"),
                speech_seconds=cached.get("speech_seconds", 0.0),
            )

    audio = extract_audio(source, fingerprint)
    started = time.perf_counter()

    data = post_multipart(
        "https://api.openai.com/v1/audio/transcriptions",
        {"Authorization": f"Bearer {api_key}"},
        fields={
            "model": MODEL,
            "response_format": "verbose_json",
            "timestamp_granularities[]": ["word", "segment"],
        },
        files={"file": audio},
    )
    elapsed = time.perf_counter() - started

    words = [
        Word(start=float(w["start"]), end=float(w["end"]), text=str(w["word"]).strip())
        for w in data.get("words", [])
    ]
    text = data.get("text", "")
    duration = float(data.get("duration") or source.duration)
    # Only police a transcript that is already thin. Whisper hallucinates on
    # silence and music, where it returns a handful of tokens; on real
    # dialogue its per-segment confidence dips for accents, speed and music
    # beds, and filtering on it ate half of a genuine voiceover.
    if len(words) < SPARSE_WORDS:
        kept = _drop_hallucinations(words, data.get("segments", []))
        if len(kept) != len(words):
            # The written text still has what was dropped. Keep the two the same.
            text = " ".join(w.text for w in kept)
        words = kept
    # Whisper gives some real words a length of zero ("me", "chore"). In a dense
    # transcript they are kept: they were said, they are only badly timed.
    mode, speech_seconds = classify(words, duration)
    if mode == "none":
        words, text = [], ""

    cache_write(
        fingerprint,
        "transcript",
        {
            "text": text,
            "language": data.get("language", "?"),
            "duration": duration,
            "words": [{"start": w.start, "end": w.end, "text": w.text} for w in words],
            "mode": mode,
            "speech_seconds": round(speech_seconds, 2),
        },
        CACHE_VARIANT,
    )

    return Transcript(
        text=text,
        words=words,
        language=data.get("language", "?"),
        duration=duration,
        cost_usd=(duration / 60.0) * PRICE_PER_MINUTE,
        cached=False,
        seconds_taken=elapsed,
        mode=mode,
        speech_seconds=speech_seconds,
    )
