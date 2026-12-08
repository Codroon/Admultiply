"use client";

import { memo, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, Coins, Home, Library, MousePointer2 } from "lucide-react";
import { LogoMark } from "@/components/logo";
import { FlowSteps } from "@/components/dashboard/flow-steps";
import { HomeHeadView } from "@/components/dashboard/home-head-view";
import { ProcessingView } from "@/components/dashboard/processing-view";
import { ResultsView } from "@/components/dashboard/results-view";
import { UploadBox } from "@/components/dashboard/upload-box";
import { UploadConfirm } from "@/components/dashboard/upload-confirm";
import { DEMO_FILE, DEMO_USER, type Scene } from "./demo";

/* The dashboard, shown on the landing page.

   It is not a screenshot and not a drawing of the product. The upload box,
   the progress card and the results are the same components a customer uses
   after signing in, given the words and pictures from one real upload (see
   demo.ts). When the dashboard changes, this changes with it, and it is
   sharp at any size because it is the page itself and not a picture of one.

   Two things here are the landing page's own. The frame around the screens,
   which is a still copy of the dashboard's sidebar and stays put while what
   is inside it changes. And the size: the dashboard is laid out at the width
   it is designed for and then scaled to whatever box it is given, the way a
   picture would be, so a narrow column shows the whole screen smaller and
   does not get the phone layout by accident. A box that really is phone
   sized gets the real phone layout, with the phone's bars.

   Nothing in it can be pressed. It is `inert`, so it takes no clicks, no tab
   stops and is not read out; the words beside it say what it shows. */

const WIDE = { w: 940, h: 640 };
const PHONE = { w: 384, h: 664 };

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";
const edge = "border-black/[0.08] dark:border-white/[0.08]";
const panel = "bg-white dark:bg-[var(--color-surface-dark-muted)]";
const canvas = "bg-[var(--color-canvas)] dark:bg-[var(--color-canvas-dark)]";

const nothing = () => {};

const fmtDuration = (s: number) =>
  `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const fmtSize = (b: number) => `${(b / (1024 * 1024)).toFixed(1)} MB`;

export const ProductWindow = memo(function ProductWindow({
  scene,
  fill = false,
  className = "",
}: {
  scene: Scene;
  /** Take the height of the box it is in. Left out, it sets its own height
      from its width. */
  fill?: boolean;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const phone = size ? size.w < 560 : false;
  const design = phone ? PHONE : WIDE;
  const scale = size ? size.w / design.w : 1;
  // The height of the screen in its own pixels, before it is scaled.
  const viewH = size ? (fill ? size.h / scale : design.h) : design.h;

  return (
    <div
      ref={box}
      inert
      aria-hidden
      className={`demo-window relative select-none overflow-hidden rounded-xl text-[var(--color-ink)] ring-1 ring-black/10 dark:text-[var(--color-ink-dark)] dark:ring-white/10 ${canvas} ${
        fill ? "h-full" : "aspect-[384/664] sm:aspect-[940/640]"
      } ${className}`}
      style={!fill && size ? { aspectRatio: `${design.w} / ${design.h}` } : undefined}
    >
      {size && size.w > 0 && (
        <div
          className="flex text-left"
          style={{
            width: design.w,
            height: viewH,
            transform: `scale(${scale})`,
            transformOrigin: "0 0",
          }}
        >
          {phone ? (
            <PhoneFrame scene={scene}>
              <Screen scene={scene} phone viewH={viewH - 114} scale={scale} />
            </PhoneFrame>
          ) : (
            <WideFrame scene={scene}>
              <Screen scene={scene} phone={false} viewH={viewH} scale={scale} />
            </WideFrame>
          )}
        </div>
      )}
    </div>
  );
});

/* ---------------------------------------------------------------- frames */

const PLACES = [
  { key: "home", label: "Home", icon: Home },
  { key: "library", label: "Library", icon: Library },
] as const;

const placeOf = (scene: Scene) => (scene.kind === "library" ? "library" : "home");

function Initial({ className = "" }: { className?: string }) {
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-full bg-zinc-900 font-semibold uppercase text-white dark:bg-white dark:text-zinc-900 ${className}`}
    >
      {DEMO_USER.charAt(0)}
    </span>
  );
}

/* The slim sidebar, as it stands on a laptop. */
function WideFrame({ scene, children }: { scene: Scene; children: ReactNode }) {
  const at = placeOf(scene);

  return (
    <>
      <div className={`flex w-[72px] shrink-0 flex-col items-center border-r pb-4 pt-5 ${panel} ${edge}`}>
        <LogoMark size={44} />
        <div className="mt-7 flex flex-col items-center gap-2">
          {PLACES.map((p) => {
            const on = p.key === at;
            return (
              <span
                key={p.key}
                className={`flex w-14 flex-col items-center gap-1 text-[10.5px] font-medium ${on ? "" : muted}`}
              >
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors duration-300 ${
                    on ? "bg-black/[0.07] dark:bg-white/[0.1]" : ""
                  }`}
                >
                  <p.icon size={18} strokeWidth={on ? 2.2 : 1.9} />
                </span>
                {p.label}
              </span>
            );
          })}
        </div>
        <div className="mt-auto flex flex-col items-center gap-3">
          <span className="flex w-12 flex-col items-center gap-0.5 py-1.5 text-xs font-semibold">
            <Coins size={17} className="text-brand-500" />
            {scene.tokens}
          </span>
          <Initial className="h-9 w-9 text-sm" />
        </div>
      </div>

      <div className="relative min-w-0 flex-1 overflow-hidden">
        <div className="px-8 py-9">{children}</div>
      </div>
    </>
  );
}

/* The same product on a phone: a bar along the top and one along the bottom. */
function PhoneFrame({ scene, children }: { scene: Scene; children: ReactNode }) {
  const at = placeOf(scene);

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className={`flex h-14 shrink-0 items-center justify-between border-b px-4 ${edge}`}>
        <LogoMark size={36} />
        <span className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold ${edge}`}>
          <Coins size={14} className="text-brand-500" />
          {scene.tokens} tokens
        </span>
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div className="px-4 py-6">{children}</div>
      </div>

      <div className={`flex shrink-0 items-stretch border-t ${panel} ${edge}`}>
        {PLACES.map((p) => {
          const on = p.key === at;
          return (
            <span
              key={p.key}
              className={`flex flex-1 flex-col items-center gap-1 pb-2 pt-2.5 text-[10.5px] font-medium ${on ? "" : muted}`}
            >
              <p.icon size={20} strokeWidth={on ? 2.2 : 1.9} />
              {p.label}
            </span>
          );
        })}
        <span className={`flex flex-1 flex-col items-center gap-1 pb-2 pt-2.5 text-[10.5px] font-medium ${muted}`}>
          <Initial className="h-5 w-5 text-[10px]" />
          Account
        </span>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- screens */

/* What is inside the frame. One screen leaves before the next arrives; a
   change within a screen (a fact landing, a cut finishing) is left to the
   component itself, which already animates it for a real customer. */
function Screen({
  scene,
  phone,
  viewH,
  scale,
}: {
  scene: Scene;
  phone: boolean;
  viewH: number;
  scale: number;
}) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={scene.kind}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -6 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      >
        {/* On a phone the way to take a cut home is under the player, a
            scroll away, so the last screen is shown scrolled to it. */}
        <Scrolled to={phone && scene.kind === "library" ? "Download HD" : null} viewH={viewH} scale={scale}>
          <Body scene={scene} />
        </Scrolled>
      </motion.div>
    </AnimatePresence>
  );
}

function Body({ scene }: { scene: Scene }) {
  switch (scene.kind) {
    case "upload":
      return (
        <div className="flex flex-col gap-9">
          <HomeHeadView greeting="Good morning" userName={DEMO_USER} started={false}>
            <FlowSteps current={1} />
          </HomeHeadView>
          <div className="relative">
            <UploadBox
              dragging={scene.dragging}
              returning={false}
              tokens={scene.tokens}
              onPick={nothing}
              onGetMore={nothing}
              onDragOver={nothing}
              onDragLeave={nothing}
              onDrop={nothing}
            />
            <AnimatePresence>{scene.dragging && <DraggedFile />}</AnimatePresence>
          </div>
        </div>
      );

    case "confirm":
      return (
        <UploadConfirm
          picked={{
            // Only the name and the size are read from it.
            file: { name: DEMO_FILE.name, size: DEMO_FILE.size } as File,
            url: DEMO_FILE.url,
            duration: DEMO_FILE.duration,
            width: DEMO_FILE.width,
            height: DEMO_FILE.height,
          }}
          hd
          captions={false}
          tokens={scene.tokens}
          onToggleCaptions={nothing}
          onUpgrade={nothing}
          onReplace={nothing}
          onSubmit={nothing}
          fmtDuration={fmtDuration}
          fmtSize={fmtSize}
        />
      );

    case "working":
      return <ProcessingView job={scene.job} hd tall />;

    case "results":
      return (
        <ResultsView
          job={scene.job}
          hd
          pick={scene.pick}
          onDownload={nothing}
          onUpgrade={nothing}
          onRefine={nothing}
        />
      );

    case "library":
      return (
        <div>
          <span className={`mb-5 inline-flex items-center gap-1.5 text-[13px] font-medium ${muted}`}>
            <ArrowLeft size={14} />
            My Library
          </span>
          <ResultsView
            job={scene.job}
            hd
            pick={scene.pick}
            title={scene.job.fileName}
            note={`8 Dec · ${scene.job.duration}`}
            onDownload={nothing}
            onDownloadAll={nothing}
            onUpgrade={nothing}
            onRefine={nothing}
          />
        </div>
      );
  }
}

/* A file on its way into the box, with the pointer that is carrying it. */
function DraggedFile() {
  return (
    <motion.div
      initial={{ opacity: 0, x: -90, y: -70, rotate: -10 }}
      animate={{ opacity: 1, x: 0, y: 0, rotate: -3 }}
      exit={{ opacity: 0, scale: 0.9 }}
      transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
      className="absolute left-[61%] top-[7%] z-10 flex items-center gap-2.5 rounded-lg bg-white py-2 pl-2 pr-4 shadow-xl shadow-black/15 ring-1 ring-black/10 dark:bg-zinc-800 dark:ring-white/10"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/product/demo/source.jpg" alt="" className="h-12 w-[27px] rounded object-cover" />
      <span>
        <span className="block text-[13px] font-semibold">{DEMO_FILE.name}</span>
        <span className={`block text-[11px] ${muted}`}>
          {fmtDuration(DEMO_FILE.duration)} · {fmtSize(DEMO_FILE.size)}
        </span>
      </span>
      <MousePointer2
        size={20}
        className="absolute -left-2.5 -top-3 fill-zinc-900 text-white dark:fill-white dark:text-zinc-900"
      />
    </motion.div>
  );
}

/* Shows its content moved up so that a named button sits in view, as if the
   screen had been scrolled to it. The move is written straight onto the
   element after layout, so it is right on the first frame and needs no state. */
function Scrolled({
  to,
  viewH,
  scale,
  children,
}: {
  to: string | null;
  viewH: number;
  scale: number;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let up = 0;
    if (to) {
      const target = Array.from(el.querySelectorAll("button")).find((b) =>
        b.textContent?.includes(to)
      );
      if (target) {
        const top = (target.getBoundingClientRect().top - el.getBoundingClientRect().top) / scale;
        up = Math.max(0, top - viewH * 0.46);
      }
    }
    el.style.transform = up ? `translateY(${-Math.round(up)}px)` : "";
  });

  return <div ref={ref}>{children}</div>;
}
