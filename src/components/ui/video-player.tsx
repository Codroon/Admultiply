"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Loader2, Maximize2, Pause, Play, RotateCw, Volume2, VolumeX, X } from "lucide-react";
import { playsMp4 } from "@/lib/can-play";

/* The player.

   What was here could play and pause and nothing else. No scrubber, no time,
   no volume, no way to make it bigger. In the library that player renders at
   about 140px wide, and you cannot judge whether a cut works at 140px with no
   way to scrub to the part you want to check. This is the screen where the
   customer decides whether the product did its job, so it needs real
   controls.

   Sound stays on by default. Play is always user initiated here, so browsers
   allow it, and the whole point is hearing whether the cuts land. The mute
   control exists for when it is not.

   The enlarged view is portalled to the body on purpose. Several of these sit
   inside framer-motion cards, and an animated ancestor creates a containing
   block, which would trap a position-fixed overlay inside the card instead of
   covering the screen.

   One video plays at a time, anywhere on the page. Enlarging a video used to
   start a second player and leave the first one running behind it, so every
   customer heard it twice.

   And it does not give up. A load that failed used to leave a dead player
   until the page was refreshed. Now it tries again by itself, moves to the
   open format copy if this browser cannot play an MP4, and if nothing works
   it says so, with a button. */

const fmt = (s: number) => {
  if (!Number.isFinite(s) || s < 0) return "0:00";
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
};

/** Finds or makes the same video in a format every browser can play. */
type OpenCopy = () => Promise<string>;

type Props = {
  src: string;
  poster?: string;
  watermarked?: boolean;
  /** The word across the middle is in the video file itself, so it is only
      drawn here until the first frame of the video is on screen. */
  marked?: boolean;
  openCopy?: OpenCopy;
  /** Formatted fallback, used until the real metadata loads. */
  duration?: string;
  /** Shown in the enlarged view so you know which cut you are looking at. */
  title?: string;
  onPlay?: () => void;
  expandable?: boolean;
  className?: string;
};

/* The video now playing, or trying to, wherever it is. Starting another one
   makes it let go, which also stops one that is still loading from starting
   up later on over the video the customer moved on to. */
let floor: { video: HTMLVideoElement; letGo: () => void } | null = null;

function takeTheFloor(video: HTMLVideoElement, letGo: () => void) {
  if (floor && floor.video !== video) floor.letGo();
  floor = { video, letGo };
}

/* Which file to play.

   Starts with the MP4. If the browser turns out not to play those, or the
   MP4 will not load, it asks for the open format copy. That can take several
   seconds the first time, which is `preparing`. The small player and the
   enlarged one share the answer, so it is only ever asked for once. */
type Source = {
  url: string;
  state: "ready" | "preparing" | "failed";
  /** The file would not play, and trying the same one again did not help. */
  giveUp: () => void;
  /** From the "Try again" button. */
  again: () => void;
  /** Changes on every fresh start, so a player loads the file anew. */
  round: number;
};

function useSource(src: string, openCopy?: OpenCopy): Source {
  const [open, setOpen] = useState<string | null>(null);
  const [state, setState] = useState<Source["state"]>("ready");
  const [round, setRound] = useState(0);
  const ask = useRef(openCopy);
  const asked = useRef(false);

  useEffect(() => {
    ask.current = openCopy;
  }, [openCopy]);

  const change = useCallback(() => {
    if (!ask.current || asked.current) {
      setState("failed");
      return;
    }
    asked.current = true;
    setState("preparing");
    ask
      .current()
      .then((url) => {
        setOpen(url);
        setRound((n) => n + 1);
        setState("ready");
      })
      .catch(() => {
        asked.current = false;
        setState("failed");
      });
  }, []);

  const offered = Boolean(openCopy) && src !== "";
  useEffect(() => {
    if (!offered) return;
    let here = true;
    playsMp4().then((yes) => {
      if (here && !yes && !asked.current) change();
    });
    return () => {
      here = false;
    };
  }, [offered, change]);

  const again = useCallback(() => {
    asked.current = false;
    setOpen(null);
    setRound((n) => n + 1);
    setState("ready");
    playsMp4().then((yes) => {
      if (!yes) change();
    });
  }, [change]);

  return { url: open ?? src, state, giveUp: change, again, round };
}

/* Where a video was, handed from one player to the other. */
type Spot = { time: number; muted: boolean };

export function VideoPlayer(props: Props) {
  // A different video is a different player. Without this a new cut would
  // begin with what was learned about the last one.
  return <Player key={props.src.split("?")[0]} {...props} />;
}

function Player({
  src,
  poster,
  watermarked = false,
  marked = false,
  openCopy,
  duration,
  title,
  onPlay,
  expandable = true,
  className = "",
}: Props) {
  const source = useSource(src, openCopy);
  const small = useRef<HTMLVideoElement>(null);
  const [spot, setSpot] = useState<Spot | null>(null);

  const expand = () => {
    const v = small.current;
    v?.pause();
    setSpot({ time: v?.currentTime ?? 0, muted: v?.muted ?? false });
  };

  // Back in the small player, it waits where the large one was left.
  const close = useCallback((left: Spot | null) => {
    const v = small.current;
    if (v && left) {
      v.muted = left.muted;
      if (v.readyState > 0) v.currentTime = left.time;
    }
    setSpot(null);
  }, []);

  return (
    <>
      <Surface
        videoRef={small}
        source={source}
        poster={poster}
        watermarked={watermarked}
        marked={marked}
        duration={duration}
        onPlay={onPlay}
        className={className}
        onExpand={expandable ? expand : undefined}
      />

      {expandable && (
        <Lightbox
          open={spot !== null}
          from={spot}
          onClose={close}
          source={source}
          poster={poster}
          watermarked={watermarked}
          marked={marked}
          title={title}
          onPlay={onPlay}
        />
      )}
    </>
  );
}

/* A cut at thumbnail size.

   Under about 120px wide there is no room for a control bar anyone could
   use, so a small cut is a picture with a play mark on it, and pressing it
   opens the cut in the large view, where the real controls are. */
export function VideoThumb({
  src,
  poster,
  watermarked = false,
  marked = false,
  openCopy,
  title,
  onPlay,
  className = "",
}: Pick<
  Props,
  "src" | "poster" | "watermarked" | "marked" | "openCopy" | "title" | "onPlay" | "className"
>) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const source = useSource(src, openCopy);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={title ? `Play ${title}` : "Play"}
        className={`group relative block overflow-hidden rounded-lg bg-zinc-950 ${className}`}
      >
        {poster ? (
          /* A signed address on our own storage, different for every cut,
             so there is nothing for the image optimiser to cache. */
          /* eslint-disable-next-line @next/next/no-img-element */
          <img src={poster} alt="" className="h-full w-full object-cover" />
        ) : (
          <video
            src={source.url || undefined}
            muted
            playsInline
            preload="metadata"
            className="h-full w-full object-cover"
          />
        )}
        <span className="absolute inset-0 flex items-center justify-center bg-black/15 transition-colors group-hover:bg-black/30">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/90 shadow">
            <Play size={11} className="ml-px fill-brand-500 text-brand-500" />
          </span>
        </span>
      </button>

      <Lightbox
        open={open}
        onClose={close}
        source={source}
        poster={poster}
        watermarked={watermarked}
        marked={marked}
        title={title}
        onPlay={onPlay}
      />
    </>
  );
}

/* The video plus its control bar. Used at card size and again, larger, inside
   the enlarged view. */
function Surface({
  videoRef: ref,
  source,
  poster,
  watermarked,
  marked,
  duration,
  onPlay,
  onExpand,
  className = "",
  big = false,
  from,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  source: Source;
  poster?: string;
  watermarked?: boolean;
  marked?: boolean;
  duration?: string;
  onPlay?: () => void;
  onExpand?: () => void;
  className?: string;
  big?: boolean;
  /** Given, it starts by itself, from there. */
  from?: Spot | null;
}) {
  const [playing, setPlaying] = useState(false);
  /** Asked to play, and no moving picture yet. */
  const [waiting, setWaiting] = useState(false);
  /** A frame of the video itself has been on screen, not only its poster. */
  const [shown, setShown] = useState(false);
  const [muted, setMuted] = useState(from?.muted ?? false);
  const [time, setTime] = useState(0);
  const [total, setTotal] = useState(0);

  // What the customer wants, kept apart from what the video is doing, so a
  // reload picks up where it was and only plays if it was playing.
  const wanted = useRef(false);
  const resumeAt = useRef(from?.time ?? 0);
  const tries = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const { url, state, giveUp, again, round } = source;

  const letGo = useCallback(() => {
    wanted.current = false;
    clearTimeout(timer.current);
    setWaiting(false);
    ref.current?.pause();
  }, [ref]);

  const play = useCallback(() => {
    const v = ref.current;
    if (!v) return;
    takeTheFloor(v, letGo);
    wanted.current = true;
    setWaiting(true);
    v.play().catch((e: unknown) => {
      // The browser wants a press first. Not a fault: the button is there.
      if (e instanceof DOMException && e.name === "NotAllowedError") {
        wanted.current = false;
        setWaiting(false);
      }
      // Anything else also arrives as an error on the video, handled below.
    });
  }, [ref, letGo]);

  const toggle = useCallback(() => {
    const v = ref.current;
    if (!v || state === "failed") return;
    if (state === "preparing") {
      // Nothing to play yet. The press is kept, and it starts when it can.
      takeTheFloor(v, letGo);
      wanted.current = true;
      onPlay?.();
      return;
    }
    if (v.paused) {
      play();
      onPlay?.();
    } else {
      letGo();
    }
  }, [ref, state, play, letGo, onPlay]);

  /* Load the same file again, from the same second. Twice, a little later
     each time, because most failures are a connection that dropped for a
     moment. After that the file is the suspect and not the connection. */
  const retry = useCallback(() => {
    const v = ref.current;
    if (!v) return;
    clearTimeout(timer.current);
    if (v.currentTime > 0) resumeAt.current = v.currentTime;
    if (tries.current >= 2) {
      giveUp();
      return;
    }
    tries.current += 1;
    timer.current = setTimeout(() => {
      v.load();
      if (wanted.current) play();
    }, tries.current * 700);
  }, [ref, giveUp, play]);

  const onMoving = () => {
    clearTimeout(timer.current);
    tries.current = 0;
    setWaiting(false);
    setShown(true);
  };

  /* Stuck, with nothing arriving and no error to say so. */
  const onStuck = () => {
    setWaiting(wanted.current);
    clearTimeout(timer.current);
    if (!wanted.current) return;
    const at = ref.current?.currentTime;
    timer.current = setTimeout(() => {
      if (ref.current?.currentTime === at) retry();
      else onMoving();
    }, 12000);
  };

  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (floor?.letGo === letGo) floor = null;
    },
    [letGo]
  );

  // The large player starts by itself. In a layout effect, so it is still
  // part of the press that opened it: an iPhone allows sound only then.
  const autoStart = from !== undefined;
  useLayoutEffect(() => {
    const v = ref.current;
    if (!autoStart || !v) return;
    // Even with nothing to play yet, so the small one does not start instead.
    takeTheFloor(v, letGo);
    if (state !== "ready") return;
    if (from) v.muted = from.muted;
    play();
    // Once for each file it is given, not each time the page draws.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, state, round]);

  // A new file while the customer was waiting for one: carry on.
  useEffect(() => {
    if (round === 0) return;
    tries.current = 0;
    // The address may be the same as before, and then nothing else reloads it.
    ref.current?.load();
    if (wanted.current) play();
  }, [ref, round, play]);

  const seek = (value: number) => {
    const v = ref.current;
    if (!v || !Number.isFinite(v.duration)) return;
    v.currentTime = value;
    setTime(value);
  };

  const length = total || 0;
  const pct = length ? (time / length) * 100 : 0;
  const busy = state === "preparing" || waiting;

  return (
    <div
      className={`group relative overflow-hidden rounded-xl bg-zinc-950 ${className}`}
    >
      <video
        ref={ref}
        src={state === "preparing" ? undefined : url || undefined}
        poster={poster}
        playsInline
        loop
        preload="metadata"
        onClick={toggle}
        onPlay={(e) => {
          takeTheFloor(e.currentTarget, letGo);
          setPlaying(true);
        }}
        onPause={(e) => {
          const v = e.currentTarget;
          // Late news: it has been started again since.
          if (!v.paused) return;
          setPlaying(false);
          // Chrome also says "pause" when a video fails to load. That is not
          // the customer changing their mind, and the retry carries on.
          if (v.error || v.networkState === HTMLMediaElement.NETWORK_NO_SOURCE) return;
          wanted.current = false;
          clearTimeout(timer.current);
          setWaiting(false);
        }}
        onPlaying={onMoving}
        onSeeked={() => setShown(true)}
        onWaiting={onStuck}
        // Data is still coming, so a slow connection is given its time.
        onProgress={() => {
          if (waiting) onStuck();
        }}
        onStalled={(e) => {
          if (e.currentTarget.readyState < 3) onStuck();
        }}
        onError={() => {
          if (url && state === "ready") retry();
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          setTime(v.currentTime);
          if (!shown && !v.paused && v.currentTime > 0.2) setShown(true);
        }}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          setTotal(v.duration);
          if (resumeAt.current > 0 && resumeAt.current < v.duration) {
            v.currentTime = resumeAt.current;
          }
          resumeAt.current = 0;
        }}
        onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
        className={`h-full w-full cursor-pointer ${big ? "object-contain" : "object-cover"}`}
      />

      {/* The watermark.

          It used to be a small tilted lockup off to one side, which a free
          user could crop out in seconds and which barely read at library
          size. The client asked for the stock-photo treatment instead: dead
          centre, large, straight, across the middle of the frame.

          Both halves are sized as a percentage of the player rather than in
          pixels, so the same markup is right at 140px in the library and at
          420px in the lightbox. That is also why the wordmark is SVG text:
          font-size does not take a percentage, a viewBox does the scaling
          for free.

          Newer videos have the word in the file, in this exact place, so a
          download carries it too. For those this only covers the poster,
          until the video itself is on screen. The drawing they are made from
          is spike/assets/watermark-middle.html: change both or neither. */}
      {watermarked && !(marked && shown) && (
        <div
          aria-hidden
          /* A white watermark vanishes on a bright frame, and plenty of ads
             open on a white wall or a blown out sky. The dark drop shadow is
             what keeps it readable on those without having to turn the
             opacity up until it ruins the picture. */
          className="pointer-events-none absolute inset-0 opacity-50 drop-shadow-[0_2px_10px_rgba(0,0,0,0.75)]"
        >
          {/* The wordmark alone, no mark above it. The mark was tried here
              and could not be made to read: it is a thin angular glyph drawn
              to sit at 28px next to this word, and flattened to white at
              watermark opacity it blurs into whatever is behind it. The
              centre play button, which is opaque and sits in exactly the
              same spot, finished the job. A logo nobody can see is worse
              than no logo. */}
          {/* Just below the midline rather than on it. Dead centre is where
              the play button sits, and it is opaque, so a centred wordmark
              gets its middle letters punched out. Everything is a percentage
              so this holds at library size and in the lightbox alike. */}
          <svg
            viewBox="0 0 100 13"
            className="absolute left-1/2 top-[58%] w-[76%] max-w-[300px] -translate-x-1/2 -translate-y-1/2"
          >
            <text
              /* Letter spacing adds a gap after the final letter too, so a
                 centred string sits half a gap left of true centre. */
              x="50.9"
              y="10"
              textAnchor="middle"
              fill="#fff"
              fontSize="11"
              fontWeight="800"
              letterSpacing="1.8"
            >
              ADMULTIPLY
            </text>
          </svg>
        </div>
      )}

      {/* Big centre affordance while paused, so a still frame always reads as
          something you can start. */}
      <button
        type="button"
        aria-label={playing ? "Pause" : "Play"}
        aria-busy={busy}
        onClick={toggle}
        className={`absolute inset-0 flex items-center justify-center transition-opacity ${
          playing && !busy ? "pointer-events-none opacity-0" : "opacity-100"
        }`}
      >
        <span
          className={`flex items-center justify-center rounded-full bg-white/90 shadow-lg backdrop-blur ${
            big ? "h-16 w-16" : "h-11 w-11"
          }`}
        >
          {busy ? (
            <Loader2 size={big ? 26 : 18} className="animate-spin text-brand-500" />
          ) : (
            <Play
              size={big ? 24 : 15}
              className="ml-0.5 fill-brand-500 text-brand-500"
            />
          )}
        </span>
      </button>

      {state === "preparing" && (
        <p
          role="status"
          className="pointer-events-none absolute inset-x-3 top-3 rounded-lg bg-black/70 px-3 py-2 text-center text-xs font-medium leading-snug text-white"
        >
          Getting this video ready for your browser. This takes a few seconds.
        </p>
      )}

      {state === "failed" && (
        <div
          role="alert"
          className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-black/75 p-4 text-center"
        >
          <p className="text-sm font-semibold text-white">This video did not load.</p>
          <button
            type="button"
            onClick={() => {
              wanted.current = true;
              setWaiting(true);
              again();
            }}
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-white px-3.5 text-[13px] font-semibold text-zinc-900 transition-colors hover:bg-zinc-200"
          >
            <RotateCw size={14} />
            Try again
          </button>
        </div>
      )}

      {/* Control bar. Always visible on touch, where there is no hover to
          reveal it; fades in on pointer devices so it does not sit over the
          picture the whole time. */}
      <div
        className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-2 pb-2 pt-6 transition-opacity ${
          big ? "opacity-100" : "opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
        } ${playing ? "" : "sm:opacity-100"}`}
      >
        <input
          type="range"
          min={0}
          max={length}
          step={0.01}
          value={time}
          onChange={(e) => seek(Number(e.target.value))}
          aria-label="Seek"
          className="player-range w-full"
          style={{ "--pct": `${pct}%` } as React.CSSProperties}
        />

        <div className="mt-1 flex items-center gap-1.5 text-white">
          <button
            type="button"
            onClick={toggle}
            aria-label={playing ? "Pause" : "Play"}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-white/15"
          >
            {playing ? (
              <Pause size={14} className="fill-white" />
            ) : (
              <Play size={14} className="ml-px fill-white" />
            )}
          </button>

          <span className="shrink-0 font-mono text-[10px] tabular-nums text-white/80">
            {fmt(time)} / {length ? fmt(length) : (duration ?? "0:00")}
          </span>

          <span className="flex-1" />

          <button
            type="button"
            onClick={() => {
              const v = ref.current;
              if (v) v.muted = !v.muted;
            }}
            aria-label={muted ? "Unmute" : "Mute"}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-white/15"
          >
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>

          {onExpand && (
            <button
              type="button"
              onClick={onExpand}
              aria-label="Enlarge"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-white/15"
            >
              <Maximize2 size={13} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Lightbox({
  open,
  from = null,
  onClose,
  source,
  poster,
  watermarked,
  marked,
  title,
  onPlay,
}: {
  open: boolean;
  /** Where the small player was, to carry on from. */
  from?: Spot | null;
  /** Told where this one was left. */
  onClose: (left: Spot | null) => void;
  source: Source;
  poster?: string;
  watermarked?: boolean;
  marked?: boolean;
  title?: string;
  onPlay?: () => void;
}) {
  const large = useRef<HTMLVideoElement>(null);

  // Paused here and not when it leaves the page: it fades out first, and
  // would be heard for that long.
  const close = useCallback(() => {
    const v = large.current;
    v?.pause();
    onClose(v ? { time: v.currentTime, muted: v.muted } : null);
  }, [onClose]);

  // Escape to close, and the page behind must not scroll while it is open.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={close}
          role="dialog"
          aria-modal="true"
          aria-label={title ?? "Video"}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black/85 p-4 backdrop-blur-sm sm:p-8"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-full w-full max-w-[min(420px,92vw)] flex-col"
          >
            {title && (
              <p className="mb-2 shrink-0 truncate text-sm font-semibold text-white">
                {title}
              </p>
            )}
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.97, opacity: 0 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="min-h-0 flex-1"
            >
              <Surface
                videoRef={large}
                source={source}
                poster={poster}
                watermarked={watermarked}
                marked={marked}
                onPlay={onPlay}
                big
                from={from}
                className="aspect-[9/16] max-h-[78vh] w-full"
              />
            </motion.div>
          </div>

          <button
            type="button"
            onClick={close}
            aria-label="Close"
            className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur transition-colors hover:bg-white/20 sm:right-6 sm:top-6"
          >
            <X size={18} />
          </button>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
