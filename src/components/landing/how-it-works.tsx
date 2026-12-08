"use client";

import { type CSSProperties, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check } from "lucide-react";
import { viewportOnce } from "@/lib/motion";
import { FRAMES, STILLS } from "./demo";
import { ProductWindow } from "./product-window";

/* How It Works.

   Four steps, and the product itself showing each one.

   This was four rows down the page, a screenshot on one side and the words
   on the other, swapping sides each row. The screenshots were of a dashboard
   that has since been redesigned, and four pictures of four screens gave no
   sense that they are one thing happening to one ad.

   Now there is one window, and it stays where it is while the visitor
   scrolls. The window is the dashboard (see product-window.tsx) and the
   scroll walks it through one real upload: the file goes in, the ad is
   understood, the three cuts are made, they are taken home. The four names
   across the top say where in that story the window is, and pressing one
   goes there.

   How the staying put works: the panel is `position: sticky` inside a box
   much taller than itself. While that box crosses the screen the panel holds
   its place, and how far the box has travelled picks the moment to show.
   That is the whole mechanism. Nothing takes over the wheel, so scrolling
   feels exactly as it does on the rest of the page.

   It needs a wide and reasonably tall window. Anywhere else (a phone, a
   tablet, a short laptop, or a visitor who has asked their device for less
   motion) the same panel is shown without the pinning: the four steps side
   by side, moved between with a swipe or the names.

   The words are the client's, unchanged. */

type Step = {
  name: string;
  heading: string;
  /** One sentence under the heading. Only the first step has one. */
  lead?: string;
  bullets: string[];
};

const STEPS: Step[] = [
  {
    name: "Upload",
    heading: "Upload your winning ad",
    lead: "Simply drag and drop your best-performing video ad to get started.",
    bullets: ["Supported formats: MP4 & MOV (up to 90 seconds)", "No editing skills required"],
  },
  {
    name: "Analyse",
    heading: "AdMultiply AI identifies your winning formula",
    bullets: [
      "Analyses the creative elements behind your best-performing ad",
      "Identifies your strongest hooks and key moments",
      "Understands your ad's pacing, structure and messaging",
    ],
  },
  {
    name: "Generate",
    heading: "Generate 3 creative micro variations",
    bullets: [
      "Turn one winning ad into three fresh, ready-to-test creative variations in seconds",
      "Discover new hooks and angles inspired by your winning formula",
      "High-resolution, ready-to-launch creatives",
    ],
  },
  {
    name: "Launch",
    heading: "Download, Launch and Multiply Your Results",
    bullets: [
      "Export high-resolution, platform-ready creatives for TikTok, Instagram Reels & YouTube Shorts",
      "Keep winning campaigns fresh and extend the lifespan of your best-performing ads",
      "Launch new variations faster, reduce creative fatigue and keep your campaigns moving",
    ],
  },
];

/* Which moments belong to which step, worked out once from the list. */
const BY_STEP = STEPS.map((_, s) =>
  FRAMES.map((f, i) => (f.step === s ? i : -1)).filter((i) => i >= 0)
);

/* How far through the section, 0 to 1, to the moment to show. Each step gets
   an equal share of the scroll, and its moments share that equally. */
function frameAt(p: number) {
  const s = Math.min(STEPS.length - 1, Math.floor(p * STEPS.length));
  const within = p * STEPS.length - s;
  const list = BY_STEP[s];
  return list[Math.min(list.length - 1, Math.floor(within * list.length))];
}

/* Wide enough for the words beside the window, tall enough for the window,
   and no request for less motion. The same question is asked in globals.css
   (.hiw-hold), so change the two together. */
const PIN = "(min-width: 1280px) and (min-height: 680px) and (prefers-reduced-motion: no-preference)";

function usePinned() {
  return useSyncExternalStore(
    (changed) => {
      const mq = window.matchMedia(PIN);
      mq.addEventListener("change", changed);
      return () => mq.removeEventListener("change", changed);
    },
    () => window.matchMedia(PIN).matches,
    // The server cannot know the window, so it sends the version that works
    // everywhere and a wide screen swaps on arrival, below the first screen.
    () => false
  );
}

export function HowItWorks() {
  const pinned = usePinned();

  return (
    <section id="how-it-works" className="scroll-mt-24 px-4 pb-10 pt-16 sm:px-6 sm:pt-24">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={viewportOnce}
        transition={{ duration: 0.5 }}
        className="mx-auto max-w-2xl text-center"
      >
        <p className="label-caps text-brand-600 dark:text-brand-400">
          From one ad to three, in seconds
        </p>
        <h2 className="headline mt-4">How It Works</h2>
      </motion.div>

      <div className="hiw-hold mx-auto mt-10 max-w-[1392px] sm:mt-14" style={SIZES}>
        {pinned ? <Pinned /> : <Swiped />}
      </div>
    </section>
  );
}

/* The scroll each step is given, in pixels. Four of them is the distance the
   panel stays pinned for. */
const SPAN = 620;

/* The pinned panel is as tall as the window allows, and its track is that
   plus the scrolling for the four steps. Both are set on the wrapper, not
   on the track, because the wrapper is there before the track is: a wide
   screen first gets the swiped version the server sent, and globals.css
   holds the wrapper at the track's height (.hiw-hold) so that Pricing and
   the FAQ do not move down when the pinned version takes its place. Without
   that, a link to /#faq stops two screens short. */
const PANEL = "min(49.25rem, calc(100svh - 6.5rem))";
const SIZES = {
  "--panel": PANEL,
  "--track": `calc(${PANEL} + ${SPAN * STEPS.length}px)`,
} as CSSProperties;

/* ------------------------------------------------------------------ parts */

const shell =
  "relative isolate overflow-hidden rounded-[20px] bg-zinc-950 text-white ring-1 ring-white/10 sm:rounded-[28px]";

/* Warm light in one corner of the dark panel, the same light the hero has. */
function Glow() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
      <div className="absolute -right-40 -top-56 h-[26rem] w-[30rem] rounded-[50%] bg-brand-500/35 blur-[110px] sm:h-[34rem] sm:w-[52rem] sm:bg-brand-500/45 sm:blur-[130px]" />
      <div className="absolute -right-10 -top-40 hidden h-72 w-[30rem] rounded-[50%] bg-rose-400/25 blur-[110px] sm:block" />
      <div className="absolute -bottom-52 -left-40 h-96 w-[40rem] rounded-[50%] bg-amber-500/10 blur-[130px]" />
    </div>
  );
}

function Names({
  at,
  onPick,
  className = "",
}: {
  at: number;
  onPick: (i: number) => void;
  className?: string;
}) {
  return (
    <div className={`flex items-end gap-4 sm:gap-9 ${className}`}>
      {STEPS.map((s, i) => {
        const on = i === at;
        return (
          <button
            key={s.name}
            type="button"
            aria-current={on ? "step" : undefined}
            onClick={() => onPick(i)}
            className={`relative shrink-0 pb-2.5 font-[family-name:var(--font-display)] text-[1.0625rem] leading-none tracking-[-0.02em] outline-offset-4 transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-brand-500 sm:pb-3.5 sm:text-[2rem] sm:tracking-[-0.03em] ${
              on ? "text-white" : "text-white/35 hover:text-white/70"
            }`}
          >
            {s.name}
            {on && (
              <motion.span
                layoutId="hiw-underline"
                transition={{ type: "spring", stiffness: 420, damping: 38 }}
                className="absolute inset-x-0 bottom-0 h-px bg-white"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

function Words({ step, index }: { step: Step; index: number }) {
  return (
    <div>
      <p className="label-caps text-brand-400">
        Step {index + 1} · {step.name}
      </p>
      <h3 className="mt-3 font-[family-name:var(--font-display)] text-[1.625rem] font-medium leading-[1.12] tracking-[-0.025em] sm:text-[2rem]">
        {step.heading}
      </h3>
      {step.lead && <p className="mt-4 text-[15px] leading-relaxed text-white/70">{step.lead}</p>}
      <ul className="mt-6 flex flex-col gap-3.5">
        {step.bullets.map((b) => (
          <li key={b} className="flex items-start gap-3 text-[15px] leading-snug text-white/70">
            <span className="mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-white/10 text-white">
              <Check size={11} strokeWidth={3} />
            </span>
            {b}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ----------------------------------------------------------------- pinned */

function Pinned() {
  const track = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const [frame, setFrame] = useState(0);
  const step = FRAMES[frame].step;

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    let waiting = 0;

    const read = () => {
      waiting = 0;
      const p = progress(el);
      setFrame(frameAt(p));
      // The line under the names is moved by hand: it changes on every
      // frame of a scroll, and the window must not be redrawn that often.
      if (bar.current) bar.current.style.transform = `scaleX(${p})`;
    };
    const ask = () => {
      if (!waiting) waiting = requestAnimationFrame(read);
    };

    ask();
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask);
    return () => {
      window.removeEventListener("scroll", ask);
      window.removeEventListener("resize", ask);
      if (waiting) cancelAnimationFrame(waiting);
    };
  }, []);

  const goTo = (i: number) => {
    const el = track.current;
    if (!el) return;
    const { top, room } = measure(el);
    // A little past the start of the step, so it lands inside it.
    window.scrollTo({ top: window.scrollY + top + (i / STEPS.length) * room + 4, behavior: "smooth" });
  };

  return (
    <div
      ref={track}
      className="h-[var(--track)]"
    >
      <div className={`sticky top-[5.25rem] h-[var(--panel)] ${shell}`}>
        <Glow />
        <div className="flex h-full flex-col px-12 pb-11 pt-9">
          <div className="relative">
            <Names at={step} onPick={goTo} />
            <span aria-hidden className="absolute inset-x-0 bottom-0 h-px bg-white/10" />
            <span
              ref={bar}
              aria-hidden
              className="absolute inset-x-0 bottom-0 h-px origin-left scale-x-0 bg-white/30"
            />
          </div>

          <div className="mt-9 grid min-h-0 flex-1 grid-cols-[minmax(0,21.5rem)_minmax(0,1fr)] gap-14">
            <div className="pt-2">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={step}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                >
                  <Words step={STEPS[step]} index={step} />
                </motion.div>
              </AnimatePresence>
            </div>

            <ProductWindow
              scene={FRAMES[frame].scene}
              fill
              className="shadow-2xl shadow-black/50"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/* Where the tall box is against the screen: how far its top is from the line
   the panel sticks at, and how much scroll it has to give. */
function measure(el: HTMLElement) {
  const panel = el.firstElementChild as HTMLElement;
  const stick = parseFloat(getComputedStyle(panel).top) || 0;
  return {
    top: el.getBoundingClientRect().top - stick,
    room: el.offsetHeight - panel.offsetHeight,
  };
}

function progress(el: HTMLElement) {
  const { top, room } = measure(el);
  return room > 0 ? Math.min(1, Math.max(0, -top / room)) : 0;
}

/* ----------------------------------------------------------------- swiped */

function Swiped() {
  const strip = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);

  const goTo = (i: number) => {
    const el = strip.current;
    if (!el) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
  };

  return (
    <div className={shell}>
      <Glow />
      <div className="px-4 pt-5 sm:px-8 sm:pt-8">
        <div className="relative overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <Names at={at} onPick={goTo} />
          <span aria-hidden className="absolute inset-x-0 bottom-0 -z-10 h-px bg-white/10" />
        </div>
      </div>

      <div
        ref={strip}
        onScroll={(e) => {
          const el = e.currentTarget;
          const i = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
          if (i !== at) setAt(Math.min(STEPS.length - 1, Math.max(0, i)));
        }}
        className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {STEPS.map((s, i) => (
          <div
            key={s.name}
            className="w-full shrink-0 snap-center px-4 pb-8 pt-6 sm:px-8 sm:pb-10 sm:pt-8"
          >
            <ProductWindow scene={FRAMES[STILLS[i]].scene} className="shadow-2xl shadow-black/50" />
            <div className="mt-7 sm:mt-9 sm:max-w-2xl">
              <Words step={s} index={i} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
