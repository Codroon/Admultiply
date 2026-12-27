"""Command-line wrapper over pipeline.run().

    python spike/run_pipeline.py <video>
    python spike/run_pipeline.py <video> --visual off
    python spike/run_pipeline.py <video> --captions on

Reading an ad (TwelveLabs, Whisper, the scan) is cached by file, so running one
again only pays for the planning, a few cents.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from director import listed
from pipeline import Options, run

for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8", errors="replace")


def main() -> int:
    ap = argparse.ArgumentParser(description="AdMultiply pipeline.")
    ap.add_argument("video", type=Path)
    ap.add_argument("--out", type=Path, default=Path("spike/output"))
    ap.add_argument("--visual", choices=["on", "off"], default="on")
    ap.add_argument("--captions", choices=["on", "off"], default="off")
    ap.add_argument("--watermark", nargs="?", const="AdMultiply", default=None)
    ap.add_argument("--fit", choices=["auto", "crop", "blur"], default="auto")
    ap.add_argument("--retranscribe", action="store_true")
    ap.add_argument("--reanalyze", action="store_true")
    args = ap.parse_args()

    opts = Options(
        visual=args.visual == "on",
        captions=args.captions == "on",
        watermark=args.watermark,
        fit=args.fit,
        force_transcript=args.retranscribe,
        force_visual=args.reanalyze,
    )
    try:
        r = run(args.video, args.out, opts, lambda stage, detail: print(f"  {stage} {detail}".rstrip()))
    except (RuntimeError, FileNotFoundError, ValueError) as e:
        print(f"\nFAILED: {e}\n", file=sys.stderr)
        return 1

    d = r.direction
    print(f"\nTHE AD    {r.source.summary()}")
    print(f"          {d.product}, for {d.audience}")
    print(f"          {d.arc}\n\nLINES")
    for x in r.footage.lines:
        print(f"  {x.n:>3}  {x.cut_in:6.2f} to {x.cut_out:6.2f}  {'' if x.opens else '~ '}{x.text or '(nobody speaks)'}")

    print(f"\nCLIPS     {len(r.clips)} kept from {len(d.ideas)} ideas")
    for v, why, clip in zip(r.variations, r.described, r.clips):
        marks = why["review"]
        print(f"\n  {v.strategy}: \"{why['title']}\"  {clip.duration:.1f}s, {why['cuts']} cuts, "
              f"hook {marks['hook']} sense {marks['sense']} sells {marks['sells']}")
        print(f"    {why['logline']}")
        for b, s in zip(why["blocks"], v.segments):
            print(f"    {s.start:6.2f} to {s.end:6.2f}  {b['text'] or '(nobody speaks)'}")
        print(f"    -> {clip.output.name}  ({clip.size_mb:.1f} MB, {clip.seconds_taken:.1f}s)")

    print("\nIDEAS")
    print(listed(d.ideas))

    report = r.report()
    print("\n  shared between clips: " + ", ".join(
        f"{o['a']} / {o['b']} {o['overlap']:.0%}" for o in report["overlap"]
    ))
    print("\nCOST")
    for call in report["cost"]["calls"]:
        print(f"  {call['name']:<12} {call['model']:<14} {call['in']:>6} in {call['out']:>6} out  ${call['usd']:.4f}  {call.get('seconds', '')}s")
    print(f"  TwelveLabs ${report['cost']['twelvelabs_usd']:.4f}, Whisper ${report['cost']['whisper_usd']:.4f}, "
          f"all of it ${report['cost']['ai_total_usd']:.4f}")
    print(f"\nTIME      {r.wall_s:.0f}s  {report['stage_seconds']}  {report['read_seconds']}")
    for w in r.warnings:
        print(f"NOTE      {w}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
