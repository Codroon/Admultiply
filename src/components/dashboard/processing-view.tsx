"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { VideoThumb } from "@/components/ui/video-player";
import { inWords } from "@/lib/clips";
import type { Job, Stage } from "./dashboard-provider";

/* The wait.

   This screen runs for one to two minutes, and what it used to show was a row
   of stepper pills and a spinner, the same wait any upload form gives you,
   which tells the customer nothing and quietly invites them to wonder whether
   a token just disappeared into a progress bar.

   Two things changed. Their own ad plays here, so the wait is visibly about
   their footage and not a generic job. And the brief is surfaced as it lands:
   what we think the ad is selling, what kind of ad it is, and the angles with
   the reasoning behind each. By the time the renders arrive the customer has
   already read why these, which is the question the client
   asked us to answer.

   It is laid out like the card that came before it, the one that asks
   "Multiply this ad": a strip saying what this is, their video on the left,
   the facts beside it. The customer presses the button and the same card
   starts working, instead of a different screen arriving.

   Everything it shows is handed to it, so it can be drawn anywhere, the
   landing page included. Its widths answer to the box it is in and not to
   the window, so it is right next to an open sidebar and inside a frame. */

const STAGES: { key: Stage; label: string }[] = [
  { key: "queued", label: "Queued" },
  { key: "analyzing", label: "Watching your ad" },
  { key: "planning", label: "Choosing angles" },
  { key: "rendering", label: "Cutting the edits" },
];

const order: Stage[] = ["queued", "analyzing", "planning", "rendering", "ready"];

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";
const edge = "border-black/[0.08] dark:border-white/[0.08]";

export function ProcessingView({
  job,
  hd,
  onPlay,
  onOpenCopy,
  tall = false,
}: {
  job: Job;
  /** Whether finished cuts play clean or with the watermark over them. */
  hd: boolean;
  onPlay?: () => void;
  onOpenCopy?: (variationId: string) => Promise<string>;
  /** The source is known to be upright before its video has loaded. */
  tall?: boolean;
}) {
  /* Source ads arrive in any shape. Forcing a portrait ad into a 16:9 frame
     buries it in pillarbox, so the frame follows the footage, read off the
     element itself, since this is the only place that cares. */
  const [portrait, setPortrait] = useState(tall);
  // Their own file, in a format this browser cannot show. The pipeline can.
  const [unseen, setUnseen] = useState(false);
  const at = order.indexOf(job.stage);
  // Loglines arrive with the plan; before that the slots are genuinely unknown.
  const planned = job.variations.some((v) => v.blurb);
  // Three, or two for a short ad or one that has no third angle in it.
  const count = job.variations.length;

  return (
    <div className="@container">
      <Card className="overflow-hidden">
        <div className={`flex items-center justify-between gap-4 border-b px-5 py-3 ${edge}`}>
          <p className={`label-caps shrink-0 ${muted}`}>The ad you uploaded</p>
          <p className={`min-w-0 truncate text-xs ${muted}`}>
            {job.fileName}
            {job.duration ? ` · ${job.duration}` : ""}
          </p>
        </div>

        {/* On a phone the video and what we understood sit side by side and
            the steps run full width under them. With room, the video takes
            the left and the steps lead the right. One set of elements, placed
            twice, so nothing is drawn two times. */}
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-5 p-5 @xl:grid-rows-[auto_1fr] @xl:gap-x-6">
          {/* Their ad, playing. The objectURL does not survive a reload by
              design, so fall back to the poster and then to a plain block. */}
          <div
            className={`@xl:row-span-2 ${
              portrait ? "w-[104px] @xl:w-[140px]" : "w-[150px] @xl:w-[280px]"
            }`}
          >
            <div
              className={`relative overflow-hidden rounded-lg bg-black ring-1 ring-black/10 dark:ring-white/10 ${
                portrait ? "aspect-[9/16]" : "aspect-video"
              }`}
            >
              {job.sourceUrl && !unseen ? (
                <video
                  src={job.sourceUrl}
                  muted
                  playsInline
                  loop
                  autoPlay
                  onLoadedMetadata={(e) =>
                    setPortrait(e.currentTarget.videoHeight > e.currentTarget.videoWidth)
                  }
                  onError={() => setUnseen(true)}
                  className="h-full w-full object-cover"
                />
              ) : job.sourcePoster ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={job.sourcePoster}
                  alt=""
                  className="h-full w-full object-cover opacity-70"
                />
              ) : (
                <Skeleton className="absolute inset-0 rounded-none" />
              )}
              {/* A scanning sweep, tied to nothing but the fact that we are
                  still working: honest as ambience, not as progress. */}
              {job.stage !== "ready" && (
                <motion.span
                  aria-hidden
                  initial={{ y: "-100%" }}
                  animate={{ y: "300%" }}
                  transition={{ duration: 2.6, repeat: Infinity, ease: "easeInOut" }}
                  className="pointer-events-none absolute inset-x-0 top-0 h-1/3 bg-gradient-to-b from-transparent via-brand-500/25 to-transparent"
                />
              )}
            </div>
          </div>

          {/* Where we are */}
          <div className="order-3 col-span-2 min-w-0 @xl:order-none @xl:col-span-1 @xl:col-start-2">
            <ol className="grid grid-cols-4 gap-1.5">
              {STAGES.map((s, i) => {
                const done = at > i;
                const active = at === i;
                return (
                  <li key={s.key} aria-current={active ? "step" : undefined} className="min-w-0">
                    <span
                      className={`relative block h-1 overflow-hidden rounded-full ${
                        done
                          ? "bg-[var(--color-ink)] dark:bg-white"
                          : active
                            ? "bg-brand-500/20"
                            : "bg-black/10 dark:bg-white/[0.12]"
                      }`}
                    >
                      {active && (
                        <motion.span
                          aria-hidden
                          initial={{ x: "-100%" }}
                          animate={{ x: "200%" }}
                          transition={{ duration: 1.5, repeat: Infinity, ease: "easeInOut" }}
                          className="absolute inset-y-0 left-0 w-1/2 rounded-full bg-brand-500"
                        />
                      )}
                    </span>
                    <span
                      className={`mt-2 flex items-start gap-1 text-[11px] leading-tight @xl:text-xs ${
                        active
                          ? "font-semibold text-[var(--color-ink)] dark:text-white"
                          : done
                            ? "text-[var(--color-ink)] dark:text-white"
                            : muted
                      }`}
                    >
                      {done && <Check size={11} strokeWidth={3} className="mt-px shrink-0" />}
                      {s.key === "planning" ? `Choosing ${count} angles` : s.label}
                    </span>
                  </li>
                );
              })}
            </ol>

            {/* Live narration from the pipeline */}
            <div className="mt-4 flex h-5 items-center gap-2">
              <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-brand-500" />
              <AnimatePresence mode="wait">
                <motion.span
                  key={job.substatus}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2 }}
                  className={`truncate text-[13px] ${muted}`}
                >
                  {job.substatus}
                </motion.span>
              </AnimatePresence>
            </div>
          </div>

          {/* What we understood */}
          <div className="min-w-0 @xl:col-start-2">
            <p className={`label-caps ${muted}`}>What we understood</p>
            <dl className="mt-2.5 space-y-2.5">
              <Fact term="Selling" value={job.product} pending="Still watching the ad…" />
              <Fact
                term="Format"
                value={job.category && job.category !== "Analysing…" ? job.category : null}
                pending="Still watching the ad…"
              />
            </dl>
          </div>
        </div>

        {/* The angles, with the reasoning, filling in as renders land.
            A list to read and not three columns of pictures: the pictures are
            shown at full size the moment the last one is done, and what the
            wait is for is the why. */}
        <div className={`border-t p-5 ${edge}`}>
          <p className={`label-caps ${muted}`}>
            {planned
              ? `Why these ${inWords(count)}`
              : `${count === 2 ? "Two" : "Three"} angles, being chosen`}
          </p>
          <ul className="mt-3.5 grid gap-4 @3xl:grid-cols-3 @3xl:gap-6">
            {job.variations.map((v, i) => {
              const name = v.label || v.strategy;
              return (
                <li key={v.id} className="flex min-w-0 gap-3.5">
                  <div className="w-14 shrink-0 @xl:w-16">
                    {v.status === "ready" || v.status === "refining" ? (
                      <motion.div
                        initial={{ opacity: 0, scale: 0.94 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                      >
                        <VideoThumb
                          src={v.src}
                          poster={v.poster}
                          watermarked={!hd}
                          marked={v.marked}
                          openCopy={onOpenCopy ? () => onOpenCopy(v.id) : undefined}
                          title={name}
                          onPlay={onPlay}
                          className="aspect-[9/16] w-full"
                        />
                      </motion.div>
                    ) : (
                      <div className="relative aspect-[9/16]">
                        <Skeleton className="absolute inset-0" />
                        <span className="absolute inset-0 flex items-center justify-center">
                          {v.status === "rendering" ? (
                            <Loader2 size={15} className="animate-spin text-brand-500" />
                          ) : (
                            <span className={`font-mono text-sm opacity-50 ${muted}`}>{i + 1}</span>
                          )}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 pt-0.5">
                    {v.strategy ? (
                      <>
                        <p className={`label-caps truncate ${muted}`}>{v.strategy}</p>
                        {v.label && v.label !== v.strategy && (
                          <p className="mt-1 line-clamp-2 text-sm font-medium leading-snug">
                            {v.label}
                          </p>
                        )}
                        {v.blurb && (
                          <p className={`mt-1 line-clamp-4 text-[13px] leading-snug ${muted}`}>
                            {v.blurb}
                          </p>
                        )}
                      </>
                    ) : (
                      /* Not chosen yet. Lines where the words will be, so the
                         row holds its place and nothing jumps when they land. */
                      <div aria-hidden className="space-y-2 pt-1">
                        <Skeleton className="h-2.5 w-20" />
                        <Skeleton className="h-2.5 w-full max-w-[180px]" />
                        <Skeleton className="h-2.5 w-2/3 max-w-[120px]" />
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </Card>
    </div>
  );
}

/* A fact we either know or are honest about not knowing yet. */
function Fact({
  term,
  value,
  pending,
}: {
  term: string;
  value: string | null;
  pending: string;
}) {
  return (
    <div className="flex flex-col gap-0.5 @xl:flex-row @xl:gap-3">
      <dt className={`shrink-0 text-xs @xl:w-16 @xl:text-sm ${muted}`}>{term}</dt>
      <dd className="min-w-0 flex-1 text-sm font-medium">
        {value ? (
          <motion.span
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
            className="block"
          >
            {value}
          </motion.span>
        ) : (
          <span className={`font-normal opacity-80 ${muted}`}>{pending}</span>
        )}
      </dd>
    </div>
  );
}
