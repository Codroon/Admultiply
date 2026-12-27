"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Download, Loader2, Lock, Play } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { VideoPlayer } from "@/components/ui/video-player";
import { firstHdPlan } from "@/lib/plans";
import { MAX_REFINES, REFINE_INTENTS } from "@/lib/refine";
import type { Job, Variation } from "./dashboard-provider";

/* The finished cuts as a deliverable, not a file listing. Three of them, or
   two when the ad had no third in it.

   One card. Across its top, the cuts as pictures to choose between.
   Under that, the chosen one at a size where it can be judged, with why it
   was made and the way to take it home beside it. Three equal players in a
   row is what a folder looks like, and it gives the customer no steer on
   where to start.

   The download buttons sit high in the right hand column on purpose. On a
   laptop the player is taller than what is left of the window, and the
   button the whole product leads to must not be under the fold.

   Everything it shows and does is handed to it, so it can be drawn anywhere,
   the landing page included. Its widths answer to the box it is in and not
   to the window, so it is right next to an open sidebar and inside a frame. */

export type ResultsProps = {
  job: Job;
  /** Whether this customer gets clean HD files, or the watermarked low-res. */
  hd: boolean;
  /** The heading. Left out, it announces the new micro-ads. */
  title?: string;
  /** The line under the heading. Left out, it names the file they came from. */
  note?: string;
  onDownload: (variationId: string, kind: "hd" | "preview") => void;
  /** Given, a button for taking all of them at once is shown by the heading. */
  onDownloadAll?: () => void;
  onPlay?: () => void;
  onUpgrade: () => void;
  onRefine?: (variationId: string, intent: string, note: string) => void;
  onVersion?: (variationId: string, n: number) => void;
  /** Asked for when this browser cannot play a cut's MP4. */
  onOpenCopy?: (variationId: string) => Promise<string>;
  /** The cut it opens on, counted from 0. Left out, the first. */
  pick?: number;
};

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";
const edge = "border-black/[0.08] dark:border-white/[0.08]";

export function ResultsView(props: ResultsProps) {
  // Keyed on the job so a newly finished one remounts with its first cut
  // selected, and no effect has to reset the choice after render.
  return <Inner key={`${props.job.id}:${props.pick ?? 0}`} {...props} />;
}

function Inner({
  job,
  hd,
  title,
  note,
  onDownload,
  onDownloadAll,
  onPlay,
  onUpgrade,
  onRefine,
  onVersion,
  onOpenCopy,
  pick = 0,
}: ResultsProps) {
  const [selected, setSelected] = useState(pick);

  const active = job.variations[Math.min(selected, job.variations.length - 1)];
  if (!active) return null;

  const name = active.label || active.strategy;
  const ready = job.variations.filter((v) => v.status === "ready").length;

  return (
    <section className="@container">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 className="title [overflow-wrap:anywhere]">
            {title ?? `Your ${job.variations.length} new micro-ads are ready`}
          </h2>
          <p className={`mt-1 truncate text-[13px] ${muted}`}>
            {note ?? `From ${job.fileName}`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {job.category && <Badge>{job.category}</Badge>}
          {onDownloadAll && (
            <Button variant="dark" size="md" onClick={onDownloadAll}>
              {hd ? <Download size={14} /> : <Lock size={13} />}
              {hd ? `Download all ${ready}` : "Unlock HD downloads"}
            </Button>
          )}
        </div>
      </div>

      <Card className="overflow-hidden">
        {/* Which cut.

            These were text pills once. The client took several seconds to
            work out that "Problem to Solution" and the rest were the videos
            and not labels, and the reason is that the shape changed
            underneath her: while the job ran she watched three video slots
            fill in, then they were replaced by words.

            So they stay as pictures from start to finish, and they sit
            above the player on every screen. On a phone the player alone is
            most of the window, so a row under it would be a scroll away and
            unseen exactly when it needs to be found. */}
        <div className={`grid grid-cols-3 gap-1.5 border-b p-1.5 @xl:gap-2 @xl:p-2 ${edge}`}>
          {job.variations.map((v, i) => (
            <CutTab key={v.id} v={v} on={i === selected} onPick={() => setSelected(i)} />
          ))}
          {/* Two cuts, and in the place of the third, why there is none. */}
          {job.variations.length < 3 && job.note && (
            <p
              className={`self-center px-1.5 text-[11px] leading-snug @xl:px-3 @xl:text-[13px] ${muted}`}
            >
              {job.note}
            </p>
          )}
        </div>

        <div className="grid gap-6 p-5 @3xl:grid-cols-[minmax(0,300px)_minmax(0,1fr)] @3xl:gap-8 @3xl:p-6">
          {/* The cut */}
          <AnimatePresence mode="wait">
            <motion.div
              key={`${active.id}-${active.src}`}
              initial={{ opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="relative mx-auto w-full max-w-[260px] @3xl:mx-0 @3xl:max-w-none"
            >
              <VideoPlayer
                src={active.src}
                poster={active.poster}
                watermarked={!hd}
                marked={active.marked}
                openCopy={onOpenCopy ? () => onOpenCopy(active.id) : undefined}
                duration={active.duration}
                title={name}
                onPlay={onPlay}
                className="aspect-[9/16] ring-1 ring-black/10 dark:ring-white/10"
              />
              {active.status === "refining" && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-xl bg-black/65 backdrop-blur-sm">
                  <Loader2 size={22} className="animate-spin text-white" />
                  <p className="text-xs font-semibold text-white">Re-cutting…</p>
                </div>
              )}
            </motion.div>
          </AnimatePresence>

          {/* Why it was made, and taking it home */}
          <div className="flex min-w-0 flex-col">
            {active.label && active.label !== active.strategy && (
              <p className={`label-caps mb-1.5 ${muted}`}>{active.strategy}</p>
            )}
            <h3 className="text-xl font-semibold tracking-tight">{name}</h3>
            {active.blurb && (
              <p className={`mt-2 max-w-prose text-sm leading-relaxed ${muted}`}>
                {active.blurb}
              </p>
            )}

            <Versions variation={active} onVersion={onVersion} />

            <div className="mt-5 flex flex-col gap-2 @md:flex-row @md:flex-wrap @md:items-center">
              <Button size="md" onClick={() => onDownload(active.id, "hd")}>
                {hd ? <Download size={14} /> : <Lock size={13} />}
                Download HD
              </Button>
              <Button
                variant="secondary"
                size="md"
                onClick={() => onDownload(active.id, "preview")}
              >
                <Download size={13} />
                {hd ? "Watermarked" : "Low-res, watermarked (free)"}
              </Button>
              {active.downloaded && (
                <span className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-emerald-600 @md:ml-1 dark:text-emerald-400">
                  <Check size={13} strokeWidth={3} />
                  Downloaded
                </span>
              )}
            </div>

            {!hd && <FreeNote onUpgrade={onUpgrade} />}

            {onRefine && (
              <Refine
                // A new cut starts with the panel shut and nothing picked.
                key={active.id}
                variation={active}
                hd={hd}
                onRefine={onRefine}
                onUpgrade={onUpgrade}
              />
            )}
          </div>
        </div>
      </Card>
    </section>
  );
}

/* ------------------------------------------------------------------------ */

/* One of the cuts, as something to press. A tall tile on a phone, where
   three across leaves no room for words beside a picture; a picture with its
   name beside it once there is. */
function CutTab({ v, on, onPick }: { v: Variation; on: boolean; onPick: () => void }) {
  const name = v.label || v.strategy;
  const version = v.versions[v.active];

  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={on}
      aria-label={`Show ${name}`}
      className={`group flex min-w-0 flex-col gap-2 rounded-lg p-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 @xl:flex-row @xl:items-center @xl:gap-3 @xl:p-2 ${
        on
          ? "bg-black/[0.05] dark:bg-white/[0.08]"
          : "hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
      }`}
    >
      <span
        className={`relative block w-full shrink-0 overflow-hidden rounded-md bg-zinc-950 ring-2 transition-shadow @xl:w-12 ${
          on ? "ring-[var(--color-ink)] dark:ring-white" : "ring-transparent"
        }`}
      >
        <span className="block aspect-[4/5] @xl:aspect-[9/16]">
          {v.poster ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={v.poster}
              alt=""
              className={`h-full w-full object-cover transition-opacity ${
                on ? "" : "opacity-75 group-hover:opacity-100"
              }`}
            />
          ) : null}
        </span>

        {/* The one in the player, said in words and not by an outline alone.
            On the picture where the tile is tall; beside it otherwise. */}
        {on && (
          <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-[var(--color-ink)] py-1 font-mono text-[9px] font-medium uppercase tracking-[0.08em] text-white @xl:hidden dark:bg-white dark:text-zinc-900">
            <Play size={7} className="fill-current" />
            Playing
          </span>
        )}

        {v.status === "refining" && (
          <span className="absolute inset-0 flex items-center justify-center bg-black/60">
            <Loader2 size={14} className="animate-spin text-white" />
          </span>
        )}

        {version && version.n > 1 && (
          <span className="absolute right-1 top-1 rounded bg-black/65 px-1 font-mono text-[9px] font-medium text-white">
            v{version.n}
          </span>
        )}
      </span>

      <span className="block min-w-0 @xl:flex-1">
        {/* Free to take a second line on a phone, where a third of the
            screen is too narrow for "Problem to Solution" on one. */}
        <span className={`label-caps block @xl:truncate ${on ? "" : muted}`}>{v.strategy}</span>
        {v.label && v.label !== v.strategy && (
          <span className="mt-0.5 hidden truncate text-sm font-medium @xl:block">{v.label}</span>
        )}
        <span className={`mt-0.5 hidden items-center gap-1.5 text-xs @xl:flex ${muted}`}>
          {on && (
            <span className="inline-flex items-center gap-1 font-medium text-[var(--color-ink)] dark:text-white">
              <Play size={8} className="fill-current" />
              Playing
            </span>
          )}
          {on && v.duration ? <span aria-hidden>·</span> : null}
          {v.duration}
        </span>
      </span>
    </button>
  );
}

/* The two limits of the free tier, said where the customer is looking at
   the result of them. Low res comes first because the client asked for it to
   be the one nobody can miss; the watermark is visible on the video anyway.
   It names the tier and its price and does not just say "upgrade", so the
   cost of being rid of both is known before anything is clicked. */
function FreeNote({ onUpgrade }: { onUpgrade: () => void }) {
  const entry = firstHdPlan();

  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg bg-black/[0.035] p-3.5 ring-1 ring-inset ring-black/[0.06] dark:bg-white/[0.05] dark:ring-white/[0.08]">
      <p className="min-w-[12rem] flex-1 text-[13px] leading-relaxed">
        <span className="font-semibold">
          Free videos are low-res and carry the AdMultiply watermark.
        </span>{" "}
        <span className={muted}>
          {`${entry.name} gives you hi-res with no watermark, for $${entry.price} a month.`}
        </span>
      </p>
      <Button variant="dark" size="sm" className="shrink-0" onClick={onUpgrade}>
        Remove watermark
      </Button>
    </div>
  );
}

function Versions({
  variation,
  onVersion,
}: {
  variation: Variation;
  onVersion?: (variationId: string, n: number) => void;
}) {
  if (variation.versions.length < 2) return null;

  return (
    <div className="mt-4">
      <p className={`label-caps ${muted}`}>Versions</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {variation.versions.map((v, i) => {
          const on = i === variation.active;
          return (
            <button
              key={v.n}
              type="button"
              aria-pressed={on}
              onClick={() => onVersion?.(variation.id, v.n)}
              title={v.instruction ? `Asked for: ${v.instruction}` : "The original cut"}
              className={`rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors ${
                on
                  ? "border-[var(--color-ink)] font-medium dark:border-white"
                  : `border-black/15 hover:border-black/30 dark:border-white/15 dark:hover:border-white/30 ${muted}`
              }`}
            >
              v{v.n} · {v.duration}
              <span className="ml-1.5 font-normal opacity-70">
                {v.instruction ?? "original"}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------ */

function Refine({
  variation,
  hd,
  onRefine,
  onUpgrade,
}: {
  variation: Variation;
  hd: boolean;
  onRefine: (variationId: string, intent: string, note: string) => void;
  onUpgrade: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [intent, setIntent] = useState<string>("");
  const [note, setNote] = useState("");

  const left = MAX_REFINES - variation.refinesUsed;
  const busy = variation.status === "refining";
  const spent = left <= 0;

  const send = () => {
    if (!intent && !note.trim()) return;
    onRefine(variation.id, intent, note);
    setOpen(false);
    setIntent("");
    setNote("");
  };

  return (
    <div className={`mt-6 border-t pt-5 ${edge}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold">
            Not quite right?
            {!hd && <Badge tone="brand">Plus &amp; up</Badge>}
          </p>
          <p className={`mt-1 text-[13px] ${muted}`}>
            {spent
              ? `You've re-cut this one ${MAX_REFINES} times. That is the limit.`
              : hd
                ? `Tell us what to change and we'll re-cut it. ${left} left on this variation.`
                : "Tell us what to change and we'll re-cut it. Upgrade to switch this on."}
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          disabled={busy || spent}
          onClick={() => (hd ? setOpen((o) => !o) : onUpgrade())}
        >
          {busy ? (
            <>
              <Loader2 size={13} className="animate-spin" />
              Re-cutting
            </>
          ) : (
            <>{open ? "Cancel" : "Re-cut this one"}</>
          )}
        </Button>
      </div>

      {variation.refineError && (
        <p role="alert" className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">
          {variation.refineError}
        </p>
      )}

      <AnimatePresence initial={false}>
        {open && hd && !spent && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            {/* The padding is on this inner box so the focus rings of the
                fields are not clipped by the box that animates its height. */}
            <div className="px-0.5 pb-0.5 pt-4">
              {/* Quick actions first: most people don't know what to ask for,
                  and these map onto how the AI actually picks moments. */}
              <div className="flex flex-wrap gap-1.5">
                {REFINE_INTENTS.map((o) => {
                  const on = intent === o.id;
                  return (
                    <button
                      key={o.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setIntent(on ? "" : o.id)}
                      className={`h-9 rounded-lg border px-3 text-[13px] transition-colors ${
                        on
                          ? "border-transparent bg-zinc-900 font-medium text-white dark:bg-white dark:text-zinc-900"
                          : "border-black/15 hover:border-black/30 dark:border-white/15 dark:hover:border-white/30"
                      }`}
                    >
                      {o.label}
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 flex flex-col gap-2 @md:flex-row">
                <Input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && send()}
                  placeholder="Or describe it: “open on the product, not the intro”"
                  aria-label="Describe the change"
                  className="min-w-0 flex-1"
                />
                <Button
                  variant="dark"
                  size="md"
                  disabled={!intent && !note.trim()}
                  onClick={send}
                >
                  Re-cut
                </Button>
              </div>

              <p className={`mt-2.5 text-xs ${muted}`}>
                Your original stays. A re-cut is added as a new version you can
                switch between. It doesn&apos;t cost a token.
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
