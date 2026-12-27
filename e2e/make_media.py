"""Makes the videos the browser tests play. Run from the project folder:

    python e2e/make_media.py

The cut goes through the pipeline's own code, so what the tests play is the
same kind of file a customer is given: the marked MP4, and the copy for
browsers that cannot play one. The rest are uploads. The results are
committed, so this only needs running again when either of those changes.
"""

import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "media"
sys.path.insert(0, str(HERE.parent / "spike"))

import render  # noqa: E402
from ffmpeg_tools import binary  # noqa: E402


def ffmpeg(*args: object) -> None:
    subprocess.run([binary("ffmpeg"), "-y", "-v", "error", *map(str, args)], check=True)


def picture(size: str, seconds: int) -> list[str]:
    """A slow gradient, which packs small, and a quiet tone."""
    return [
        "-f", "lavfi", "-i", f"gradients=s={size}:d={seconds}:r=24:speed=0.01:seed=4:c0=0x7a1f2b:c1=0x2b3a55",
        "-f", "lavfi", "-i", f"sine=f=330:d={seconds}",
        "-filter:a", "volume=0.2", "-shortest",
    ]


H264 = ["-c:v", "libx264", "-preset", "slow", "-crf", "32", "-pix_fmt", "yuv420p"]
AAC = ["-c:a", "aac", "-b:a", "48k"]

OUT.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory() as tmp:
    master = Path(tmp) / "cut.mp4"
    ffmpeg(*picture("1080x1920", 8), *H264, *AAC, "-movflags", "+faststart", master)
    marked = render.make_preview(master)
    (OUT / "cut.mp4").write_bytes(marked.read_bytes())
    render.make_open_copy(marked, OUT / "cut.webm")
    ffmpeg("-ss", 1, "-i", master, "-frames:v", 1, "-vf", "scale=360:-2", OUT / "poster.jpg")

# Long enough to be taken, and for three cuts. The other is too short for any.
LONG, SHORT = 26, 9
ffmpeg(*picture("360x640", LONG), *H264, *AAC, "-movflags", "+faststart", OUT / "ad.mp4")
ffmpeg(*picture("360x640", SHORT), *H264, *AAC, "-movflags", "+faststart", OUT / "short.mp4")
# No browser opens this one.
ffmpeg(*picture("360x640", LONG), "-c:v", "mpeg4", "-q:v", 24, "-c:a", "libmp3lame", OUT / "old-camera.avi")
# What an iPhone records. Some browsers open it and some do not.
ffmpeg(*picture("360x640", LONG), "-c:v", "libx265", "-x265-params", "log-level=error", "-crf", 34,
       "-tag:v", "hvc1", "-pix_fmt", "yuv420p", *AAC, OUT / "iphone.mov")

for file in sorted(OUT.iterdir()):
    print(f"{file.name:16} {file.stat().st_size / 1024:7.0f} KB")
