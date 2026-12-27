"""Render an EDL into finished 9:16 micro-ads.

The sound is put together here, sample by sample. The picture is one ffmpeg
invocation per variation, built as a single filter_complex: trim, join,
reframe, caption, encode. It is encoded once, which keeps quality up and
wall-clock down.

Text (captions *and* watermark) all goes through one ASS subtitle file rather
than drawtext. libass handles font fallback and outlines properly, and it
dodges drawtext's fontconfig dependency, which is a common failure on Windows.
"""

from __future__ import annotations

import math
import os
import shutil
import time
import wave
from array import array
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from edl import Caption, Segment, Variation, offsets, remap_captions
from ffmpeg_tools import ContentCrop, SourceInfo, TextBand, binary, ffmpeg_threads, run

TARGET_W = 1080
TARGET_H = 1920
TARGET_FPS = 30

# Transition lengths, in seconds.
#
# The picture dissolves at a join and the sound crossfades. Hard cutting the
# picture between two shots of the same person in the same room reads as a
# glitch, and dipping the sound down and up again is an audible stumble in the
# middle of a sentence. Overlapping removes both.
#
# The two overlaps are not the same length. DISSOLVE is for the picture. The
# sound may only overlap for as long as nobody is speaking on either side, so
# each join brings its own length (Variation.joins), often a few hundredths of
# a second. DISSOLVE is also the most a sound join may ever take.
DISSOLVE = 0.25
MIN_JOIN = 0.04

# A clip starts at full picture. It used to fade up from black over 0.3s, and
# in a feed the first third of a second is where a viewer decides to stay. The
# sound still rises over a blink so it cannot start with a click.
AUDIO_FADE_IN = 0.03
SOUND_RATE = 48_000
EDGE_FADE_OUT = 0.25  # the picture; the sound has its own, Variation.settle

# "crop" fills the frame and loses the sides; "blur" keeps the whole frame over
# a blurred backdrop. Which one wins is an open question we settle on real
# footage, subject-aware cropping is explicitly out of MVP scope.
FIT_MODES = ("crop", "blur")


@dataclass
class RenderResult:
    variation_id: str
    strategy: str
    output: Path
    duration: float
    seconds_taken: float
    size_mb: float


# --------------------------------------------------------------------------- #
# ASS subtitles
# --------------------------------------------------------------------------- #


# Captions and the watermark are drawn by libass, which needs the font as a
# file it can load. They used to name Arial Black and Arial, which exist on
# Windows and on nothing else: in a Linux container libass silently fell back
# to whatever font it could find, so every free plan render would have carried
# its watermark in the wrong face. Archivo Black is open licensed (OFL, see
# fonts/OFL.txt), close in weight and width to Arial Black, and ships with the
# code, so a render looks the same on a laptop and on the server.
FONTS_DIR = Path(__file__).resolve().parent / "fonts"
CAPTION_FONT = "Archivo Black"

# The free plan watermark is the logo and wordmark on a translucent capsule,
# not a line of text. It is a prepared image rather than something drawn at
# render time, so it is the brand's own lockup (the mark plus Inter Bold, as in
# the site header) and needs no font at all. Source and regeneration notes are
# in assets/watermark.html. The capsule is what keeps it readable over footage
# of any brightness; plain white text washed out over light kitchens.
WATERMARK_IMAGE = Path(__file__).resolve().parent / "assets" / "watermark.png"
WATERMARK_TOP = 44  # px from the top of the 1080x1920 frame

# The second half of it: the wordmark across the middle, which nobody can crop
# out. The dashboard's player used to draw this over the video, so a download
# never had it and neither did a browser that drew the page differently. It is
# in the file now. Same word, size and place as the player's own drawing; see
# assets/watermark-middle.html.
WATERMARK_MIDDLE_IMAGE = WATERMARK_IMAGE.with_name("watermark-middle.png")
WATERMARK_MIDDLE_Y = 0.58  # where its centre sits, as a share of the height

# What the Free plan receives: half the size each way, and the watermark.
# "Low res" has to be something a customer can see, or it is not a reason to
# pay for Free Plus+, and it has to stay good enough to judge the cut by,
# because it is also the trial. 540x960 is both: plainly soft on a full
# screen, perfectly watchable in a feed.
PREVIEW_W = 540
PREVIEW_H = 960
PREVIEW_CRF = 26

# The open format copy, for browsers with no H.264 or AAC decoder of their own.
# See make_open_copy.
OPEN_MAX_W = 720
OPEN_CRF = 34


def _preset() -> str:
    """x264 preset, from X264_PRESET. Default `veryfast`.

    Measured on a real cut, 16s at 1080x1920, against `medium` which this was:

        preset      time   speedup    size    SSIM      PSNR
        medium      7.7s     1.00x   7.86MB   0.99452   49.06 dB
        fast        6.0s     1.29x   8.28MB   0.99458   49.05 dB
        faster      4.7s     1.62x   7.96MB   0.99423   48.66 dB
        veryfast    2.8s     2.70x   6.95MB   0.99332   47.62 dB

    `veryfast` is 2.7 times faster, produces a smaller file, and gives up
    0.0012 of SSIM. Both ends of that range are far above visually lossless,
    and the platforms re-encode everything anyway, so the difference does not
    survive to the viewer. It also halves peak memory, 263 MB against 551 MB,
    which is what makes rendering the cuts in parallel affordable.
    """
    return os.environ.get("X264_PRESET", "").strip() or "veryfast"


def _stage_fonts(out_dir: Path) -> None:
    """Give libass the bundled fonts, next to the render.

    FFmpeg runs with its working directory set to `out_dir` so the subtitle
    file can be a bare name; Windows absolute paths need awkward escaping inside
    a filter graph. The fonts follow the same rule: copied into a `.fonts`
    folder there and referenced as `fontsdir=.fonts`. A dedicated folder rather
    than `fontsdir=.` matters, because libass reads every file in that folder
    trying to load it as a font, and the job folder holds the source video.

    Copied once per job folder and never removed, since a refine can render in
    the same folder while another render is still running.
    """
    target = out_dir / ".fonts"
    target.mkdir(exist_ok=True)
    for font in FONTS_DIR.glob("*.ttf"):
        dest = target / font.name
        if not dest.exists():
            shutil.copy2(font, dest)


def _ass_time(seconds: float) -> str:
    """ASS wants H:MM:SS.cc, centiseconds, single-digit hours."""
    seconds = max(0.0, seconds)
    h, rem = divmod(seconds, 3600)
    m, s = divmod(rem, 60)
    return f"{int(h)}:{int(m):02d}:{int(s):02d}.{int(round((s % 1) * 100)):02d}"


def _ass_escape(text: str) -> str:
    return (
        text.replace("\\", "\\\\")
        .replace("{", "\\{")
        .replace("}", "\\}")
        .replace("\n", "\\N")
    )


CAPTION_MARGIN_V = 300  # default, in PlayRes units up from the bottom
CAPTION_BLOCK = 190     # two lines of 74px plus outline, near enough


def caption_margin(avoid: TextBand | None) -> int:
    """How far up from the bottom to sit, given text already on the picture.

    With Alignment 2 the text occupies [H - margin - block, H - margin]. The
    ad's own captions are a band we have to miss, so this takes whichever side
    of them has more room and clamps the result to the lower half, where a
    caption belongs. Returns the default when there is nothing to avoid, which
    is also what happens when neither side fits: two sets of words is a worse
    outcome than one set in an odd spot, but a caption pinned to the very edge
    of the frame is worse than both.
    """
    if avoid is None:
        return CAPTION_MARGIN_V

    h = TARGET_H
    band_top = avoid.top * h
    band_bottom = avoid.bottom * h

    below = int(h - band_bottom - CAPTION_BLOCK)  # sit under their band
    above = int(h - band_top) + 30                # sit over it, with a gap
    options = [m for m in (below, above) if 110 <= m <= h * 0.62]
    if not options:
        return CAPTION_MARGIN_V
    # Prefer the lower position when both work; captions read best low.
    return min(options)


def build_ass(
    captions: list[Caption],
    total_duration: float,
    *,
    watermark: str | None = None,
    avoid: TextBand | None = None,
) -> str:
    """Caption track styled for paid social: big, high-contrast, lower third.

    WrapStyle 0 lets libass break a long line in two. It was 2, never wrap,
    which assumed a four word cue always fits; at 74px in a black weight face a
    32 character cue ran off both edges of a 1080 wide frame, in Arial Black
    as much as in Archivo Black. A cue that fits stays on one line either way.

    Colours are ASS's &HAABBGGRR, alpha first and inverted, so 00 is opaque.
    """
    margin_v = caption_margin(avoid)
    head = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {TARGET_W}
PlayResY: {TARGET_H}
WrapStyle: 0
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Caption,{CAPTION_FONT},74,&H00FFFFFF,&H000000FF,&H00000000,&H90000000,0,0,0,0,100,100,1,0,1,6,3,2,90,90,{margin_v},1
Style: Mark,{CAPTION_FONT},40,&H66FFFFFF,&H000000FF,&H66000000,&H00000000,0,0,0,0,100,100,2,0,1,3,0,8,60,60,70,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""

    lines = [
        f"Dialogue: 0,{_ass_time(c.start)},{_ass_time(c.end)},Caption,,0,0,0,,"
        f"{_ass_escape(c.text.upper())}"
        for c in captions
    ]

    if watermark:
        lines.append(
            f"Dialogue: 1,{_ass_time(0)},{_ass_time(total_duration)},Mark,,0,0,0,,"
            f"{_ass_escape(watermark)}"
        )

    return head + "\n".join(lines) + "\n"


# --------------------------------------------------------------------------- #
# Filter graph
# --------------------------------------------------------------------------- #


def _reframe_chain(fit: str, src: str = "[vcat]") -> tuple[str, str]:
    """Filters that take `src` to a 1080x1920 [vfit]."""
    if fit == "crop":
        return (
            "{src}scale={w}:{h}:force_original_aspect_ratio=increase,"
            "crop={w}:{h},fps={fps},setsar=1[vfit]".format(
                src=src, w=TARGET_W, h=TARGET_H, fps=TARGET_FPS
            ),
            "centre crop (fills the frame, loses the sides)",
        )

    # blur: whole frame preserved over a blurred, filled backdrop
    return (
        "{src}split=2[bgsrc][fgsrc];"
        "[bgsrc]scale={w}:{h}:force_original_aspect_ratio=increase,"
        "crop={w}:{h},gblur=sigma=30[bg];"
        "[fgsrc]scale={w}:{h}:force_original_aspect_ratio=decrease[fg];"
        "[bg][fg]overlay=(W-w)/2:(H-h)/2,fps={fps},setsar=1[vfit]".format(
            src=src, w=TARGET_W, h=TARGET_H, fps=TARGET_FPS
        ),
        "blur pad (keeps the whole frame, blurred backdrop)",
    )


def _clamped(variation: Variation, source: SourceInfo) -> list[Segment]:
    """The segments in playing order, kept inside the source."""
    out = []
    for s in variation.segments:
        start = max(0.0, s.start)
        end = max(start + 0.05, min(source.duration, s.end))
        out.append(Segment(
            start, end,
            min(s.lead, start),
            min(s.tail, max(0.0, source.duration - end)),
        ))
    if out:
        # There is nothing before the first or after the last to dissolve with.
        # A negative one is kept, see `hold` below.
        out[0].lead = min(0.0, out[0].lead)
        out[-1].tail = min(0.0, out[-1].tail)
    return out


def _read_from(seg: Segment) -> float:
    """Where in the ad to start reading for this segment: a second early, so
    the first frame it needs is there whatever the rounding."""
    return round(max(0.0, seg.start - max(0.0, seg.lead) - 1.0), 3)


def _joins(variation: Variation, durations: list[float]) -> list[float]:
    """How long the sound overlaps at each join, never a whole shot's worth."""
    n = max(0, len(durations) - 1)
    wanted = variation.joins if len(variation.joins) == n else [DISSOLVE] * n
    return [
        min(max(MIN_JOIN, j), DISSOLVE, durations[i] / 3, durations[i + 1] / 3)
        for i, j in enumerate(wanted)
    ]


def rendered_duration(variation: Variation, source: SourceInfo) -> float:
    """Final length. Each join overlaps two shots, so the clip shortens."""
    durations = [s.duration for s in _clamped(variation, source)]
    return sum(durations) - sum(_joins(variation, durations))


def _picture_times(
    segments: list[Segment], durations: list[float], joins: list[float]
) -> tuple[list[int], list[int]]:
    """The frame of the clip each shot's picture opens on, and the one it is
    gone by.

    In whole frames, because xfade works in them. A join can be little more than
    one frame long, and a shot that rounding leaves one frame short of its join
    makes xfade skip as far into the next shot as the clip had already run.

    The picture runs past the sound by `tail` on one side and `lead` on the
    other, so two shots overlap by that much more than their sound does.
    """
    n = len(segments)
    begins = offsets(durations, joins)
    opens = [0] + [
        round((begins[i] - segments[i].lead) * TARGET_FPS) for i in range(1, n)
    ]
    closes = [
        max(
            round((begins[i] + durations[i] + segments[i].tail) * TARGET_FPS),
            opens[i + 1] + 1,
        )
        for i in range(n - 1)
    ]
    closes.append(max(round((begins[-1] + durations[-1]) * TARGET_FPS), opens[-1] + 1))
    return opens, closes


def _write_sound(
    source: SourceInfo, segments: list[Segment], joins: list[float], settle: float, path: Path
) -> None:
    """The sound of the finished clip, as a WAV file.

    FFmpeg reads the ad's sound and that is all it does here. Its own filters
    for joining pieces cannot be trusted with a clip that plays a late line
    before an early one: `acrossfade` in version 7 and `amix` in version 9 both
    left silence behind, some of the time. This is adding up numbers, and gives
    the same answer everywhere.
    """
    whole = path.with_suffix(".whole.wav")
    run([
        binary("ffmpeg"), "-y", "-v", "error",
        "-t", f"{max(s.end for s in segments) + 0.5:.3f}", "-vn", "-i", str(source.path.resolve()),
        "-map", "0:a:0", "-af",
        # Starts at the same zero as the picture, and as what was listened to.
        f"aresample={SOUND_RATE}:async=1:first_pts=0,"
        "aformat=sample_fmts=s16:channel_layouts=mono|stereo",
        str(whole.resolve()),
    ])
    try:
        with wave.open(str(whole), "rb") as w:
            channels = w.getnchannels()
            ad = array("h", w.readframes(w.getnframes()))
    finally:
        whole.unlink(missing_ok=True)

    def samples(seconds: float) -> int:
        return round(seconds * SOUND_RATE)

    def fade(piece: array, first: int, frames: int, up: bool, curve: Callable[[float], float]) -> None:
        for k in range(frames):
            gain = curve((k if up else frames - k) / frames)
            for c in range(channels):
                at = (first + k) * channels + c
                piece[at] = int(piece[at] * gain)

    # Equal power. A straight crossfade of two sounds that have nothing to do
    # with each other dips about 6dB in the middle, an audible stumble.
    def even(x: float) -> float:
        return math.sin(x * math.pi / 2)

    durations = [s.duration for s in segments]
    total = samples(sum(durations) - sum(joins))
    out = array("h", bytes(2 * total * channels))
    for i, (seg, begins) in enumerate(zip(segments, offsets(durations, joins))):
        first, at = samples(seg.start) * channels, samples(begins)
        frames = min(samples(seg.duration), total - at)
        piece = ad[first: first + frames * channels]
        # An ad's sound can end before its picture does.
        piece.extend(array("h", bytes(2 * (frames * channels - len(piece)))))
        over = min(samples(joins[i - 1]), frames) if i > 0 else 0
        if over:
            fade(piece, 0, over, True, even)
        if i < len(joins):
            leaving = min(samples(joins[i]), frames)
            fade(piece, frames - leaving, leaving, False, even)
        for k in range(over * channels):
            both = out[at * channels + k] + piece[k]
            out[at * channels + k] = max(-32768, min(32767, both))
        out[(at + over) * channels: (at + frames) * channels] = piece[over * channels:]

    fade(out, 0, min(samples(AUDIO_FADE_IN), total), True, float)
    settling = min(samples(settle), total)
    fade(out, total - settling, settling, False, float)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(channels)
        w.setsampwidth(2)
        w.setframerate(SOUND_RATE)
        w.writeframes(out.tobytes())


def build_filtergraph(
    variation: Variation,
    source: SourceInfo,
    *,
    fit: str,
    ass_name: str | None,
    content_crop: ContentCrop | None = None,
    watermark_input: int | None = None,
) -> str:
    """The picture. Input number i is the ad, read from `_read_from` of segment i."""
    segments = _clamped(variation, source)
    durations = [s.duration for s in segments]
    joins = _joins(variation, durations)
    total = sum(durations) - sum(joins)
    n = len(segments)
    opens, closes = _picture_times(segments, durations, joins)
    parts: list[str] = []

    for i, seg in enumerate(segments):
        at = _read_from(seg)
        first = seg.start - (seg.lead if i > 0 else 0.0) - at
        # xfade demands both inputs share a frame rate, pixel format and aspect,
        # so each shot is normalised before the join rather than after. Trimmed
        # streams can be variable-frame-rate, which xfade silently mishandles.
        #
        # Every shot is then made exactly as many frames as it needs, holding
        # its first or last one to fill a gap. Usually that is one frame or
        # none. It is more when the ad changes shot just after the very first
        # word: the picture starts at the new shot and holds until the sound
        # catches up, because a few held frames cannot be seen, and a flash of
        # the wrong shot is the first thing anyone would see.
        frames = closes[i] - opens[i]
        parts.append(
            f"[{i}:v]trim=start={seg.start - seg.lead - at:.3f}:end={seg.end + seg.tail - at - 0.002:.3f},"
            f"setpts=PTS-{first:.3f}/TB,fps={TARGET_FPS}:start_time=0,"
            f"tpad=stop={frames}:stop_mode=clone,trim=end_frame={frames},"
            f"format=yuv420p,setsar=1[v{i}]"
        )

    # Chain the joins. xfade's offset is measured from the start of its first
    # input, which here is the start of the clip.
    v_prev = "[v0]"
    for i in range(1, n):
        v_out = f"[vx{i}]"
        parts.append(
            f"{v_prev}[v{i}]xfade=transition=fade:"
            f"duration={(closes[i - 1] - opens[i]) / TARGET_FPS:.4f}:"
            f"offset={opens[i] / TARGET_FPS:.4f}{v_out}"
        )
        v_prev = v_out
    last_v = v_prev

    # Strip baked-in letterbox/pillarbox bars before reframing, or we end up
    # scaling black and nesting one frame inside another.
    if content_crop is not None:
        parts.append(f"{last_v}{content_crop.as_filter()}[vtrim]")
        last_v = "[vtrim]"

    reframe, _ = _reframe_chain(fit, last_v)
    parts.append(reframe)
    last_v = "[vfit]"

    if ass_name:
        # Run with cwd set to the output directory so this is a bare filename;
        # Windows absolute paths need painful escaping inside a filter string.
        # The bundled fonts sit in `.fonts` there for the same reason.
        parts.append(f"{last_v}subtitles={ass_name}:fontsdir=.fonts[vsub]")
        last_v = "[vsub]"

    if watermark_input is not None:
        # A single still image. overlay repeats an input's last frame once it
        # runs out, so the badge holds for the whole clip.
        parts.append(f"[{watermark_input}:v]format=rgba[wmk]")
        parts.append(
            f"{last_v}[wmk]overlay=x=(W-w)/2:y={WATERMARK_TOP}:format=auto[vwm]"
        )
        last_v = "[vwm]"

    # Stopping dead is most of what separates "a clip someone extracted" from
    # "an ad someone made", so the end settles. The start does not fade.
    parts.append(
        f"{last_v}fade=t=out:st={max(0.0, total - EDGE_FADE_OUT):.3f}:"
        f"d={EDGE_FADE_OUT:.3f}[vout]"
    )
    return ";".join(parts)


# --------------------------------------------------------------------------- #
# Render
# --------------------------------------------------------------------------- #


def render_variation(
    variation: Variation,
    source: SourceInfo,
    out_dir: Path,
    *,
    fit: str = "crop",
    watermark: str | None = None,
    keep_ass: bool = False,
    content_crop: ContentCrop | None = None,
    suffix: str = "",
    avoid_text: TextBand | None = None,
) -> RenderResult:
    if fit not in FIT_MODES:
        raise ValueError(f"fit must be one of {FIT_MODES}, got {fit!r}")

    out_dir.mkdir(parents=True, exist_ok=True)
    # `suffix` keeps refined versions beside the original rather than over it.
    stem = f"{source.path.stem}__{variation.id}__{fit}" + (f"__{suffix}" if suffix else "")
    out_path = out_dir / f"{stem}.mp4"

    total = rendered_duration(variation, source)
    shots = _clamped(variation, source)
    durations = [s.duration for s in shots]
    captions = remap_captions(variation, offsets(durations, _joins(variation, durations)))

    # The badge image when it is there; the old text line only if the asset
    # has gone missing, so a render never silently ships unwatermarked.
    badge = bool(watermark) and WATERMARK_IMAGE.exists()
    text_mark = watermark if (watermark and not badge) else None

    ass_name: str | None = None
    if captions or text_mark:
        _stage_fonts(out_dir)
        ass_name = f"{stem}.ass"
        (out_dir / ass_name).write_text(
            build_ass(captions, total, watermark=text_mark, avoid=avoid_text),
            encoding="utf-8",
        )

    graph = build_filtergraph(
        variation,
        source,
        fit=fit,
        ass_name=ass_name,
        content_crop=content_crop,
        watermark_input=len(shots) + source.has_audio if badge else None,
    )

    threads = ffmpeg_threads()
    args = [binary("ffmpeg"), "-y"]
    if threads:
        args += ["-filter_complex_threads", str(threads)]
    # The picture once for every shot, each opened where that shot is. Opened
    # once for all of them, a clip that plays a late line first has to hold
    # every frame of the earlier ones until their turn: 3 GB for fifteen
    # seconds.
    for seg in shots:
        at = _read_from(seg)
        if threads:
            args += ["-threads", str(threads)]
        args += [
            "-ss", f"{at:.3f}", "-t", f"{seg.end + max(0.0, seg.tail) - at + 0.5:.3f}",
            "-an", "-i", str(source.path.resolve()),
        ]
    sound = out_dir / f"{stem}.wav"
    if source.has_audio:
        _write_sound(source, shots, _joins(variation, durations), variation.settle, sound)
        args += ["-i", sound.name]
    if badge:
        # An input, not a filter argument, so its absolute path needs none of
        # the escaping a path inside the filter graph would.
        args += ["-i", str(WATERMARK_IMAGE)]
    args += [
        "-filter_complex", graph,
        "-map", "[vout]",
    ]
    if source.has_audio:
        args += ["-map", f"{len(shots)}:a", "-c:a", "aac", "-b:a", "128k"]
    else:
        args += ["-an"]
    args += [
        "-c:v", "libx264",
        "-preset", _preset(),
        *(["-threads", str(threads)] if threads else []),
        "-crf", "20",
        "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        out_path.name,
    ]

    started = time.perf_counter()
    try:
        run(args, cwd=out_dir)
    finally:
        sound.unlink(missing_ok=True)
    elapsed = time.perf_counter() - started

    if ass_name and not keep_ass:
        (out_dir / ass_name).unlink(missing_ok=True)

    return RenderResult(
        variation_id=variation.id,
        strategy=variation.strategy,
        output=out_path,
        duration=total,
        seconds_taken=elapsed,
        size_mb=out_path.stat().st_size / (1024 * 1024),
    )


# --------------------------------------------------------------------------- #
# The Free plan's copy
# --------------------------------------------------------------------------- #


def make_preview(master: Path) -> Path:
    """The low res, watermarked copy of a finished cut.

    Every cut is rendered once, clean and at full size, and this is made from
    it. Both are kept. Which one a customer is handed is decided when they ask
    for it, from the plan on their account, so two things are true that were
    not before: a Free customer never holds a clean hi res file, and a
    customer who upgrades gets hi res, unwatermarked versions of everything
    they already made without anything being cut again.

    The badge at the top and the wordmark across the middle go on at full size
    and the frame is scaled afterwards, so they shrink with the picture.
    Sound is copied, not encoded a second time.

    A missing badge is an error, never a quiet fallback: the only thing worse
    than failing this job is handing a Free customer an unmarked file.
    """
    for image in (WATERMARK_IMAGE, WATERMARK_MIDDLE_IMAGE):
        if not image.exists():
            raise RuntimeError(f"Watermark image is missing: {image}")

    out = master.with_name(f"{master.stem}__preview.mp4")
    threads = ffmpeg_threads()

    args = [binary("ffmpeg"), "-y", "-v", "error"]
    if threads:
        args += ["-filter_complex_threads", str(threads)]
    args += [
        "-i", str(master.resolve()),
        "-i", str(WATERMARK_IMAGE),
        "-i", str(WATERMARK_MIDDLE_IMAGE),
        "-filter_complex",
        (
            "[1:v]format=rgba[wmk];[2:v]format=rgba[mid];"
            f"[0:v][wmk]overlay=x=(W-w)/2:y={WATERMARK_TOP}:format=auto[top];"
            f"[top][mid]overlay=x=(W-w)/2:y=H*{WATERMARK_MIDDLE_Y}-h/2:format=auto,"
            f"scale={PREVIEW_W}:{PREVIEW_H}:flags=bicubic,setsar=1[v]"
        ),
        "-map", "[v]",
        # The question mark keeps a silent source from failing the map.
        "-map", "0:a?",
        "-c:a", "copy",
        "-c:v", "libx264",
        "-preset", _preset(),
        *(["-threads", str(threads)] if threads else []),
        "-crf", str(PREVIEW_CRF),
        "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        str(out.resolve()),
    ]
    run(args)
    return out


def make_open_copy(clip: Path, out: Path) -> Path:
    """The same video as VP9 and Opus in a WebM file.

    MP4 with H.264 and AAC plays on every phone, and in Chrome, Edge and
    Safari. Those formats are patented though, so some browsers ship without a
    decoder and borrow the system's. On a Linux laptop there may be none to
    borrow: Firefox there showed our videos silent, or not at all. VP9 and
    Opus are free to ship, so every browser that plays video carries them.

    Only for watching on the page. A download stays an MP4, because that is
    what the social platforms take.

    `realtime` is the encoder's fast setting. On 20 seconds of video it takes
    about four, where the default takes minutes, and at this size on a page
    the difference cannot be seen.
    """
    threads = ffmpeg_threads()
    run([
        binary("ffmpeg"), "-y", "-v", "error",
        "-i", str(clip.resolve()),
        "-map", "0:v:0", "-map", "0:a:0?",
        "-vf", f"scale='min({OPEN_MAX_W},iw)':-2:flags=bicubic,setsar=1",
        "-c:v", "libvpx-vp9",
        "-deadline", "realtime", "-cpu-used", "7", "-row-mt", "1",
        *(["-threads", str(threads)] if threads else []),
        "-crf", str(OPEN_CRF), "-b:v", "0",
        "-pix_fmt", "yuv420p",
        "-c:a", "libopus", "-b:a", "96k",
        str(out.resolve()),
    ])
    return out
