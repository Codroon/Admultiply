"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  Download,
  Droplet,
  Loader2,
  Lock,
  Play,
  Scissors,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { VideoPlayer } from "@/components/ui/video-player";
import { firstHdPlan } from "@/lib/plans";
import {
  MAX_REFINES,
  REFINE_INTENTS,
  useDashboard,
  type Job,
  type Variation,
} from "./dashboard-provider";

/* The three cuts as a deliverable, not a file listing.

   One hero player with the other two as a rail: three equal cards in a row is
   what a folder looks like, and it gives the customer no steer on where to
   start. A selected cut, large, with its reasoning beside it reads as
   something that was made for them. */
export function ResultsSection({ job, title }: { job: Job; title?: string }) {
  // Keyed on the job so a newly finished one remounts with its first cut
  // selected, rather than an effect resetting the index after render.
  return <ResultsInner key={job.id} job={job} title={title} />;
}

function ResultsInner({ job, title }: { job: Job; title?: string }) {
  const { hd, download, markPreviewPlayed, openUpgrade } = useDashboard();
  const [selected, setSelected] = useState(0);

  const active = job.variations[Math.min(selected, job.variations.length - 1)];
  if (!active) return null;

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="display-xs">
            {title ?? "Your 3 new micro-ads are ready"}
          </h2>
          <p className="mt-0.5 truncate text-xs text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
            From {job.fileName}
          </p>
        </div>
        <Badge tone="brand">{job.category}</Badge>
      </div>

      <div className="flex flex-col">
      <div className="order-2 grid gap-5 lg:order-1 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
        {/* Hero player */}
        <AnimatePresence mode="wait">
          <motion.div
            key={`${active.id}-${active.src}`}
            initial={{ opacity: 0, scale: 0.985 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="relative mx-auto w-full max-w-[320px] lg:mx-0"
          >
            <VideoPlayer
              src={active.src}
              poster={active.poster}
              watermarked={!hd}
              duration={active.duration}
              title={active.label || active.strategy}
              onPlay={markPreviewPlayed}
              className="aspect-[9/16] shadow-xl shadow-black/10 ring-1 ring-black/5 dark:ring-white/10"
            />
            {active.status === "refining" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-xl bg-black/65 backdrop-blur-sm">
                <Loader2 size={22} className="animate-spin text-white" />
                <p className="text-xs font-semibold text-white">Re-cutting…</p>
              </div>
            )}
          </motion.div>
        </AnimatePresence>

        {/* Detail + actions */}
        <div className="flex min-w-0 flex-col">
          <h3 className="text-xl font-bold tracking-tight">
            {active.label || active.strategy}
          </h3>
          {active.blurb && (
            <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
              {active.blurb}
            </p>
          )}

          <VersionPicker job={job} variation={active} />

          <div className="mt-5 flex flex-wrap gap-2">
            <Button size="md" onClick={() => download(job.id, active.id, "hd")}>
              {hd ? <Download size={14} /> : <Lock size={13} />}
              Download HD
            </Button>
            <Button
              variant="secondary"
              size="md"
              onClick={() => download(job.id, active.id, "preview")}
            >
              <Download size={13} />
              {hd ? "Watermarked" : "Low-res, watermarked (free)"}
            </Button>
            {active.downloaded && (
              <span className="inline-flex items-center gap-1.5 self-center text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                <Check size={13} strokeWidth={3} />
                Downloaded
              </span>
            )}
          </div>

          {!hd && <WatermarkPrompt onUpgrade={openUpgrade} />}

          <RefinePanel job={job} variation={active} />
        </div>
      </div>

      {/* Which cut.

          Order differs by screen on purpose. On a phone the player alone is
          most of the viewport, so a strip underneath it is a scroll away and
          invisible exactly when it needs to be found; it goes above. On a
          desktop both fit at once and it sits under the player, where the
          slots were while the job processed.

          These were text pills. The client took several seconds to work out
          that "Problem to Solution" and the rest were the videos rather than
          labels, and the reason is that the shape changed underneath her:
          while the job processes she watches three video slots fill in, then
          the moment it finishes those slots vanish and are replaced by words.

          So the three stay as pictures from start to finish. The one playing
          is marked, the others are obviously more videos, and clicking one
          brings it up into the player. */}
      <div className="order-1 mb-5 grid grid-cols-3 gap-2.5 lg:order-2 lg:mb-0 lg:mt-6 sm:max-w-md">
        {job.variations.map((v, i) => {
          const on = i === selected;
          const version = v.versions[v.active];
          return (
            <button
              key={v.id}
              onClick={() => setSelected(i)}
              aria-pressed={on}
              aria-label={`Show ${v.label || v.strategy}`}
              className="group min-w-0 text-left"
            >
              <span
                className={`relative block overflow-hidden rounded-lg ring-2 transition-all ${
                  on
                    ? "ring-brand-500"
                    : "opacity-70 ring-transparent group-hover:opacity-100 group-hover:ring-black/10 dark:group-hover:ring-white/20"
                }`}
              >
                <span className="block aspect-[9/16] bg-zinc-950">
                  {v.poster ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={v.poster}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : null}
                </span>

                {/* The one in the player, said plainly rather than by colour alone */}
                {on && (
                  <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-brand-500 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white">
                    <Play size={8} className="fill-white" />
                    Playing
                  </span>
                )}

                {v.status === "refining" && (
                  <span className="absolute inset-0 flex items-center justify-center bg-black/60">
                    <Loader2 size={14} className="animate-spin text-white" />
                  </span>
                )}

                {version && version.n > 1 && (
                  <span className="absolute right-1 top-1 rounded bg-black/65 px-1 text-[9px] font-bold text-white">
                    v{version.n}
                  </span>
                )}
              </span>

              <span
                className={`mt-1.5 block truncate text-[11px] font-semibold transition-colors ${
                  on
                    ? "text-brand-600 dark:text-brand-400"
                    : "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]"
                }`}
              >
                {v.strategy}
              </span>
            </button>
          );
        })}
      </div>
      </div>

    </section>
  );
}

/* ------------------------------------------------------------------------ */

/* The two limits of the free tier, said where the customer is looking at
   the result of them. Low res comes first because the client asked for it to
   be the one nobody can miss; the watermark is visible on the video anyway.
   It names the tier and its price rather than saying "upgrade", so the cost
   of being rid of both is known before anything is clicked. */
function WatermarkPrompt({ onUpgrade }: { onUpgrade: () => void }) {
  const entry = firstHdPlan();

  return (
    <div className="mt-5 flex flex-wrap items-center gap-3 rounded-xl bg-brand-500/[0.07] p-3.5 ring-1 ring-brand-500/20">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-500/15 text-brand-500">
        <Droplet size={15} />
      </span>
      <p className="min-w-[12rem] flex-1 text-xs leading-relaxed">
        <span className="font-bold">
          Free videos are low-res and carry the AdMultiply watermark.
        </span>{" "}
        <span className="text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
          {`${entry.name} gives you hi-res with no watermark, for $${entry.price} a month.`}
        </span>
      </p>
      <Button size="sm" className="shrink-0" onClick={onUpgrade}>
        Remove watermark
      </Button>
    </div>
  );
}

function VersionPicker({ job, variation }: { job: Job; variation: Variation }) {
  const { setVersion } = useDashboard();
  if (variation.versions.length < 2) return null;

  return (
    <div className="mt-4">
      <p className="text-[10px] font-mono font-medium uppercase tracking-[0.08em] text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
        Versions
      </p>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {variation.versions.map((v, i) => {
          const on = i === variation.active;
          return (
            <button
              key={v.n}
              onClick={() => setVersion(job.id, variation.id, v.n)}
              title={v.instruction ? `Asked for: ${v.instruction}` : "The original cut"}
              className={`rounded-lg px-2.5 py-1.5 text-left text-[11px] font-semibold transition-colors ${
                on
                  ? "bg-brand-500/12 text-brand-600 ring-1 ring-brand-500/30 dark:text-brand-400"
                  : "text-[var(--color-ink-muted)] ring-1 ring-black/10 hover:bg-black/[0.03] dark:text-[var(--color-ink-dark-muted)] dark:ring-white/10 dark:hover:bg-white/5"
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

function RefinePanel({ job, variation }: { job: Job; variation: Variation }) {
  const { hd, refine, openUpgrade } = useDashboard();
  const [open, setOpen] = useState(false);
  const [intent, setIntent] = useState<string>("");
  const [note, setNote] = useState("");

  const used = variation.refinesUsed;
  const left = MAX_REFINES - used;
  const busy = variation.status === "refining";
  const spent = left <= 0;

  const send = () => {
    if (!intent && !note.trim()) return;
    refine(job.id, variation.id, intent, note);
    setOpen(false);
    setIntent("");
    setNote("");
  };

  return (
    <div className="mt-6 border-t border-[var(--color-border-subtle)] pt-5 dark:border-[var(--color-border-dark-subtle)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="flex items-center gap-2 text-sm font-bold">
            <Scissors size={15} className="text-brand-500" />
            Not quite right?
            {!hd && (
              <span className="rounded-full bg-brand-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-brand-600 dark:text-brand-400">
                Plus &amp; up
              </span>
            )}
          </p>
          <p className="mt-0.5 text-xs text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
            {spent
              ? `You've re-cut this one ${MAX_REFINES} times. That is the limit.`
              : hd
                ? `Tell us what to change and we'll re-cut it. ${left} left on this variation.`
                : "Tell us what to change and we'll re-cut it. Upgrade to switch this on."}
          </p>
        </div>
        <Button
          variant={open ? "secondary" : "primary"}
          size="sm"
          disabled={busy || spent}
          onClick={() => (hd ? setOpen((o) => !o) : openUpgrade())}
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
        <p className="mt-2 text-xs font-medium text-red-500">{variation.refineError}</p>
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
            <div className="pt-4">
              {/* Quick actions first: most people don't know what to ask for,
                  and these map onto how the AI actually picks moments. */}
              <div className="flex flex-wrap gap-1.5">
                {REFINE_INTENTS.map((o) => {
                  const on = intent === o.id;
                  return (
                    <button
                      key={o.id}
                      onClick={() => setIntent(on ? "" : o.id)}
                      className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                        on
                          ? "bg-brand-500 text-white"
                          : "ring-1 ring-black/10 hover:bg-black/[0.03] dark:ring-white/15 dark:hover:bg-white/5"
                      }`}
                    >
                      {o.label}
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && send()}
                  placeholder="Or describe it: “open on the product, not the intro”"
                  className="min-w-0 flex-1 rounded-xl border border-[var(--color-border-subtle)] bg-transparent px-3.5 py-2.5 text-base outline-none transition-colors focus:border-brand-500 dark:border-[var(--color-border-dark-subtle)] sm:text-sm"
                />
                <Button size="md" disabled={!intent && !note.trim()} onClick={send}>
                  Re-cut
                </Button>
              </div>

              <p className="mt-2 text-[11px] text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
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
