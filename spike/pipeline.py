"""The pipeline as a function.

    result = run(Path("ad.mp4"), Path("out/"), on_progress=print_stage)

Everything the command line and the API both need lives here; run_pipeline.py
and api.py are thin wrappers round it. The progress callback is what lets a job
report "2 of 3 cuts ready" to a dashboard.

Stages, in order:
    probing -> analyzing -> transcribing -> understanding -> planning
    -> rendering -> ready   (or -> failed)

    analyzing      TwelveLabs watches it while Whisper listens and FFmpeg
    transcribing   measures it, all at once
    understanding  the ad is divided into lines
    planning       clips are written, reviewed and chosen, while the subtitles
                   that are burnt into the ad are taken out of a copy of it
    rendering      each clip is cut from that copy, then checked
"""

from __future__ import annotations

import json
import logging
import os
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

from ai import Spend
from analyze import VisualAnalysis, analyze
from assemble import Clip, to_variation
from check import faults, picture_id
from config import file_fingerprint, load_env
from director import Direction, direct, recut
from edl import EDL, Variation, overlap, validate
from ffmpeg_tools import (
    ContentCrop,
    SourceInfo,
    TextBand,
    detect_content_crop,
    detect_text_band,
    probe,
)
from lines import Line, read_lines
from look import Look, look
from net import ApiError
from render import TARGET_H, TARGET_W, RenderResult, render_variation
from subtitles import without_subtitles
from transcribe import Transcript, transcribe

log = logging.getLogger("admultiply")

Progress = Callable[[str, str], None]
# Fired once planning is done, with what each clip is, so a UI can name the
# slots before any render exists.
OnPlan = Callable[[list[dict], Direction], None]
# Fired after each clip is rendered and checked, so a UI can show them as they
# land.
OnClip = Callable[[int, RenderResult, dict], None]

STAGES = ["probing", "analyzing", "transcribing", "understanding", "planning", "rendering", "ready"]


def _render_workers() -> int:
    """How many cuts to render at once, from RENDER_WORKERS. Default 2.

    Measured, 16s cuts at 1080x1920 on the veryfast preset with 2 threads each:

        1 at a time    21s total (3 x 7s)   263 MB peak
        2 at a time    ~14s                 ~525 MB peak
        3 at a time    10.2s                786 MB peak

    Each render is a subprocess, so threads here only wait on them and the
    interpreter lock is not a factor. The ceiling is memory: three at once plus
    the API is about 850 MB, which fits a 1 GB container with little to spare
    and leaves nothing for a larger source. Two is the default because it takes
    most of the gain for two thirds of the memory; raise it where there is room.
    """
    raw = os.environ.get("RENDER_WORKERS", "").strip()
    return max(1, int(raw)) if raw.isdigit() else 2


class StageClock:
    """Seconds spent in each stage, accumulated as the pipeline moves.

    The client's first complaint about the deployed product was that it takes
    too long, and nothing recorded where the time went, so the only honest
    answer was a guess. Every stage change passes through `mark`, repeated
    stages accumulate rather than overwrite (rendering is announced once per
    cut), and the result rides along in the report. Costs nothing and means the
    next speed question is answered with a measurement.
    """

    def __init__(self) -> None:
        self._totals: dict[str, float] = {}
        self._stage: str | None = None
        self._since = time.perf_counter()

    def mark(self, stage: str) -> None:
        now = time.perf_counter()
        if self._stage and stage != self._stage:
            self._totals[self._stage] = self._totals.get(self._stage, 0.0) + (now - self._since)
            self._since = now
        elif self._stage is None:
            self._since = now
        self._stage = stage

    def close(self) -> dict[str, float]:
        self.mark("__done__")
        return {k: round(v, 2) for k, v in self._totals.items()}


@dataclass
class Options:
    visual: bool = True
    captions: bool = False
    watermark: str | None = None
    fit: str = "auto"  # auto | crop | blur
    keep_subtitles: bool = False
    force_transcript: bool = False
    force_visual: bool = False


@dataclass
class Footage:
    """Everything that is known about an ad before anything is decided."""
    source: SourceInfo
    transcript: Transcript
    visual: VisualAnalysis | None
    look: Look
    lines: list[Line]
    content_crop: ContentCrop | None
    fingerprint: str = ""
    # What the clips are cut from: the ad without its subtitles, or the ad.
    clean: SourceInfo | None = None
    seconds: dict[str, float] = field(default_factory=dict)

    @property
    def seen(self) -> str:
        return self.visual.for_prompt() if self.visual else ""


def _read(
    video: Path,
    openai_key: str,
    tl_key: str,
    opts: Options,
    spend: Spend,
    notes: list[str],
    progress: Progress,
) -> Footage:
    """Watch it, listen to it and measure it, all at the same time.

    One after another this was most of what a customer waited for, and none of
    the three needs the others. Only TwelveLabs may fail: it adds notes on the
    footage, and the frames are looked at either way.
    """
    progress("probing", "")
    source = probe(video)
    fingerprint = file_fingerprint(video)
    seconds: dict[str, float] = {}

    def timed(name: str, work: Callable):
        def go():
            began = time.perf_counter()
            try:
                return work()
            finally:
                seconds[name] = round(time.perf_counter() - began, 2)
        return go

    def watch() -> VisualAnalysis | None:
        if not opts.visual or not tl_key:
            return None
        try:
            return analyze(source, tl_key, force=opts.force_visual)
        except (ApiError, RuntimeError, OSError, TimeoutError) as e:
            log.warning("TwelveLabs was skipped: %s", e)
            notes.append("The written notes on the footage were not available, so it was read from the frames alone.")
            return None

    progress("analyzing", "")
    with ThreadPoolExecutor(max_workers=4) as pool:
        watching = pool.submit(timed("watching", watch))
        measuring = pool.submit(timed("measuring", lambda: look(source, fingerprint)))
        cropping = pool.submit(timed("bars", lambda: detect_content_crop(source)))
        listening = pool.submit(
            timed("listening", lambda: transcribe(source, openai_key, force=opts.force_transcript))
        )
        visual = watching.result()
        progress("transcribing", "")
        transcript = listening.result()
        seen = measuring.result()
        crop = cropping.result()

    progress("understanding", "")
    lines = read_lines(transcript, seen, source.duration, fingerprint, openai_key, spend)
    return Footage(
        source=source,
        transcript=transcript,
        visual=visual,
        look=seen,
        lines=lines,
        content_crop=crop if crop and crop.is_significant(source) else None,
        fingerprint=fingerprint,
        seconds=seconds,
    )


def _fit(footage: Footage, asked: str, reframe: str) -> str:
    """Fill the frame when that loses nothing; otherwise whatever was decided."""
    if asked != "auto":
        return asked
    crop = footage.content_crop
    width = crop.width if crop else footage.source.width
    height = crop.height if crop else footage.source.height
    if height and abs(width / height - TARGET_W / TARGET_H) < 0.03:
        return "crop"
    return reframe if reframe in ("crop", "blur") else "blur"


def _render(
    footage: Footage, variation: Variation, out_dir: Path, *,
    fit: str, opts: Options, text_band: TextBand | None, suffix: str = "",
) -> RenderResult:
    """Render one clip and look at what came out. A bad one is made again once;
    a second bad one is a fault of ours, not of the ad, and fails the job."""
    wrong: list[str] = []
    picture = footage.clean or footage.source
    crop = footage.content_crop
    for _ in range(2):
        clip = render_variation(
            variation, picture, out_dir,
            fit=fit,
            watermark=opts.watermark,
            content_crop=crop.at_size(footage.source, picture) if crop else None,
            avoid_text=text_band,
            suffix=suffix,
        )
        wrong = faults(clip.output, clip.duration, variation, footage.source)
        if not wrong:
            return clip
        log.warning("clip %s came out wrong: %s", variation.id, "; ".join(wrong))
    raise RuntimeError(f"Clip {variation.id} came out wrong twice: {'; '.join(wrong)}")


class _Cleaning:
    """Takes the subtitles out while something else goes on.

        with _Cleaning(footage, opts) as cleaning:
            ...plan the clips...
            cleaning.finish(progress)

    Leaving early, because the plan failed, calls it off."""

    def __init__(self, footage: Footage, opts: Options) -> None:
        self._footage, self._wanted = footage, not opts.keep_subtitles
        self._stop = threading.Event()
        self._pool = ThreadPoolExecutor(1)

    def __enter__(self) -> "_Cleaning":
        f = self._footage
        if self._wanted:
            self._job = self._pool.submit(
                without_subtitles, f.source, f.transcript, f.fingerprint, self._stop
            )
        return self

    def finish(self, progress: Progress) -> None:
        if self._wanted:
            began = time.perf_counter()
            if not self._job.done():
                progress("rendering", "subtitles")
            self._footage.clean = self._job.result()
            self._footage.seconds["waited_for_subtitles"] = round(time.perf_counter() - began, 2)

    def __exit__(self, *_exc) -> None:
        self._stop.set()
        self._pool.shutdown(wait=True)


def _describe(clip: Clip, reframe: str) -> dict:
    """What is recorded about a clip. `picks` is what a re-cut starts from."""
    return {
        "strategy": clip.purpose,
        "title": clip.title,
        "logline": clip.logline,
        "reframe": reframe,
        "blocks": [
            {"lines": [b.first, b.last], "why": b.why, "text": clip.said(b)}
            for b in clip.blocks
        ],
        "picks": [{"start": round(s.start, 2), "end": round(s.end, 2)} for s in clip.segments],
        "joins": clip.joins,
        "review": clip.review,
        "cuts": max(0, len(clip.segments) - 1),
    }


_SLUG = re.compile(r"[^a-z0-9]+")


def _key_for(index: int, clip: Clip) -> str:
    return f"{index + 1}-{_SLUG.sub('-', clip.purpose.lower()).strip('-')}"


@dataclass
class Result:
    footage: Footage
    direction: Direction
    variations: list[Variation]
    described: list[dict]
    clips: list[RenderResult]
    spend: Spend
    text_band: TextBand | None
    wall_s: float
    warnings: list[str] = field(default_factory=list)
    stage_seconds: dict[str, float] = field(default_factory=dict)

    @property
    def source(self) -> SourceInfo:
        return self.footage.source

    @property
    def ai_cost_usd(self) -> float:
        f = self.footage
        return f.transcript.cost_usd + self.spend.usd + (f.visual.cost_usd if f.visual else 0.0)

    def report(self) -> dict:
        """JSON-serialisable summary. This is what the API stores with a job and
        what report.json contains."""
        f, d = self.footage, self.direction
        review = sum(c["usd"] for c in self.spend.calls if c["name"] == "review")
        return {
            "source": f.source.path.name,
            "duration_s": round(f.source.duration, 2),
            "resolution": f"{f.source.width}x{f.source.height}",
            "wall_clock_s": round(self.wall_s, 1),
            "stage_seconds": self.stage_seconds,
            "read_seconds": f.seconds,
            "cost": {
                "twelvelabs_usd": round(f.visual.cost_usd, 5) if f.visual else 0.0,
                "whisper_usd": round(f.transcript.cost_usd, 5),
                # The admin pages know these two by these names.
                "brief_usd": round(self.spend.usd - review, 5),
                "plan_usd": round(review, 5),
                "ai_total_usd": round(self.ai_cost_usd, 5),
                "calls": self.spend.calls,
                "cached": {
                    "twelvelabs": bool(f.visual and f.visual.cached),
                    "whisper": f.transcript.cached,
                },
            },
            "mode": f.transcript.mode,
            "speech_seconds": round(f.transcript.speech_seconds, 1),
            "scene_cuts": len(f.look.cuts),
            "subtitles_removed": f.clean is not None and f.clean.path != f.source.path,
            "brief": {
                "product": d.product, "audience": d.audience, "format": d.format, "arc": d.arc,
            },
            "ideas": d.ideas,
            "lines": [
                {"n": x.n, "start": x.cut_in, "end": x.cut_out, "text": x.text} for x in f.lines
            ],
            "variations": [
                {
                    **why,
                    "file": clip.output.name,
                    "duration_s": round(clip.duration, 2),
                    "size_mb": round(clip.size_mb, 2),
                    "render_s": round(clip.seconds_taken, 1),
                }
                for why, clip in zip(self.described, self.clips)
            ],
            "overlap": [
                {"a": a.strategy, "b": b.strategy, "overlap": round(overlap(a.segments, b.segments), 2)}
                for i, a in enumerate(self.variations) for b in self.variations[i + 1:]
            ],
            "warnings": self.warnings,
        }


def _keys() -> tuple[str, str]:
    env = load_env()
    openai_key = env.get("OPENAI_API_KEY", "")
    if not openai_key:
        raise RuntimeError("OPENAI_API_KEY is not set in .env.local")
    return openai_key, env.get("TWELVELABS_API_KEY", "")


@dataclass
class RefineOutcome:
    clip: RenderResult
    reasoning: dict
    cost_usd: float
    seconds_taken: float


def refine(
    video: Path,
    out_dir: Path,
    current: dict,
    others: list[dict],
    *,
    slot: int = 0,
    intent: str = "",
    note: str = "",
    version: int = 2,
    opts: Options | None = None,
    on_progress: Progress | None = None,
) -> RefineOutcome:
    """Re-cut one clip to a customer instruction.

    `current` and `others` are what the job recorded about its clips, and `slot`
    is which one this is, so two clips with one name keep apart. Reading
    the ad is answered from the cache while the server still has it, so this
    usually costs one planning call and one short render.
    """
    opts = opts or Options()
    openai_key, tl_key = _keys()

    def progress(stage: str, detail: str = "") -> None:
        if on_progress:
            on_progress(stage, detail)

    started = time.perf_counter()
    spend = Spend()
    footage = _read(video, openai_key, tl_key, opts, spend, [], progress)

    with _Cleaning(footage, opts) as cleaning:
        progress("planning", "rewriting the cut")
        clip = recut(
            footage.source, footage.lines, footage.look, footage.seen, footage.transcript.language,
            current, others, openai_key, spend, intent=intent, note=note,
        )
        # It stays the clip the customer knows by this name, whatever changed in it.
        clip.purpose = current.get("strategy") or clip.purpose
        variation = to_variation(clip, _key_for(slot, clip), footage.transcript, opts.captions)
        wrong = validate(EDL(source=str(video), variations=[variation]), footage.source.duration)
        if wrong:
            raise RuntimeError("The re-cut cannot be rendered: " + "; ".join(wrong))

        cleaning.finish(progress)
        progress("rendering", "1 of 1")
        fit = _fit(footage, opts.fit, current.get("reframe", "blur"))
        done = _render(
            footage, variation, out_dir, fit=fit, opts=opts,
            text_band=detect_text_band(footage.clean or footage.source) if opts.captions else None,
            suffix=f"v{version}",
        )
    progress("ready")
    return RefineOutcome(
        clip=done,
        reasoning=_describe(clip, fit),
        cost_usd=spend.usd + footage.transcript.cost_usd + (footage.visual.cost_usd if footage.visual else 0.0),
        seconds_taken=time.perf_counter() - started,
    )


def run(
    video: Path,
    out_dir: Path,
    opts: Options | None = None,
    on_progress: Progress | None = None,
    on_plan: OnPlan | None = None,
    on_clip: OnClip | None = None,
) -> Result:
    opts = opts or Options()
    openai_key, tl_key = _keys()
    clock = StageClock()

    def progress(stage: str, detail: str = "") -> None:
        clock.mark(stage)
        if on_progress:
            on_progress(stage, detail)

    started = time.perf_counter()
    notes: list[str] = []
    spend = Spend()
    footage = _read(video, openai_key, tl_key, opts, spend, notes, progress)
    source = footage.source

    with _Cleaning(footage, opts) as cleaning:
        # ----------------------------------------------------------------- plan
        progress("planning", "")
        direction = direct(
            source, footage.lines, footage.look, footage.seen, footage.transcript.language, openai_key, spend,
        )
        if direction.note:
            notes.insert(0, direction.note)

        fit = _fit(footage, opts.fit, direction.reframe)
        variations = [
            to_variation(c, _key_for(i, c), footage.transcript, opts.captions)
            for i, c in enumerate(direction.clips)
        ]
        described = [_describe(c, fit) for c in direction.clips]
        # The planner cannot produce two clips that are the same, or one that will
        # not render. This is here so that stays true whoever changes it next.
        wrong = validate(EDL(source=str(source.path), variations=variations), source.duration)
        if wrong:
            raise RuntimeError("The plan cannot be delivered: " + "; ".join(wrong))

        if on_plan:
            on_plan(described, direction)

        # --------------------------------------------------------------- render
        #
        # The clips are independent, so they render together. Two things this has
        # to keep straight:
        #
        #   * `on_clip` carries the slot index, and a clip that finishes second may
        #     belong in slot three. Anything storing these has to place by index,
        #     not append, or the dashboard labels a clip with another one's name.
        #   * `progress` is called from worker threads, so it reports how many are
        #     done rather than which one is running.
        total = len(variations)
        results: list[RenderResult | None] = [None] * total
        finished = 0
        cleaning.finish(progress)
        progress("rendering", f"0 of {total}")

        # Only worth the pass when we are about to draw over the picture. Most ads
        # arrive with their own captions in it, and ours landing on top of theirs
        # is the thing that looks broken.
        text_band = detect_text_band(footage.clean or source) if opts.captions else None

        def render_one(index: int) -> RenderResult:
            return _render(
                footage, variations[index], out_dir, fit=fit, opts=opts, text_band=text_band,
            )

        seen_pictures: dict[str, int] = {}
        with ThreadPoolExecutor(max_workers=min(_render_workers(), total)) as pool:
            futures = {pool.submit(render_one, i): i for i in range(total)}
            for future in as_completed(futures):
                index = futures[future]
                clip = future.result()  # re-raise here, as a sequential loop would
                same = seen_pictures.setdefault(picture_id(clip.output), index)
                if same != index:
                    raise RuntimeError(f"Clips {same + 1} and {index + 1} came out identical.")
                results[index] = clip
                finished += 1
                progress("rendering", f"{finished} of {total}")
                if on_clip:
                    on_clip(index, clip, described[index])

    result = Result(
        footage=footage,
        direction=direction,
        variations=variations,
        described=described,
        clips=[c for c in results if c is not None],
        spend=spend,
        text_band=text_band,
        wall_s=time.perf_counter() - started,
        warnings=notes,
        stage_seconds=clock.close(),
    )

    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "report.json").write_text(
        json.dumps(result.report(), indent=2, ensure_ascii=False), encoding="utf-8"
    )
    progress("ready")
    return result
