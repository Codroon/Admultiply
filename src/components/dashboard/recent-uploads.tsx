"use client";

import Link from "next/link";
import { ChevronRight, Film, Loader2 } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import type { Job } from "./dashboard-provider";

const SHOWN = 4;

const statusOf = (job: Job): { label: string; tone: BadgeTone; working: boolean } => {
  if (job.stage === "ready") return { label: "Ready", tone: "success", working: false };
  if (job.stage === "failed") return { label: "Failed", tone: "danger", working: false };
  if (job.stage === "queued") return { label: "Queued", tone: "neutral", working: true };
  return { label: "Processing", tone: "brand", working: true };
};

const when = (ms: number) =>
  new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/* The customer's latest uploads, under the upload box.

   Someone who has been here before came back for one of two things: to
   upload another ad, which is the box above, or to get at one they already
   made, which is this. Opening a row puts that upload where the box was,
   its three cuts if it is finished and its progress if it is still running,
   so Home is one place and not a way through to somewhere else. A failed
   upload has nothing to open, so its row goes to the library, where the
   reason is. */
export function RecentUploads({
  jobs,
  openId,
  onOpen,
}: {
  jobs: Job[];
  /** The upload currently open in the stage above, if any. */
  openId?: string;
  onOpen: (job: Job) => void;
}) {
  const recent = jobs.slice(0, SHOWN);
  if (recent.length === 0) return null;

  return (
    <section aria-labelledby="recent-title">
      <div className="flex items-baseline justify-between gap-4">
        <h2
          id="recent-title"
          className="text-sm text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]"
        >
          Recent uploads
        </h2>
        <Link
          href="/dashboard/library"
          className="text-[13px] font-medium underline-offset-4 hover:underline"
        >
          View all
        </Link>
      </div>

      <Card className="mt-3 divide-y divide-black/[0.07] overflow-hidden dark:divide-white/[0.07]">
        {recent.map((job) => {
          const s = statusOf(job);
          const poster = job.variations.find((v) => v.poster)?.poster || job.sourcePoster;
          const inner = (
            <>
              <span className="relative flex h-14 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-black/[0.06] text-[var(--color-ink-muted)] dark:bg-white/[0.07] dark:text-[var(--color-ink-dark-muted)]">
                {poster ? (
                  /* A signed address on our own storage, different for every
                     upload, so there is nothing for the image optimiser to
                     cache. */
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img src={poster} alt="" loading="lazy" className="h-full w-full object-cover" />
                ) : (
                  <Film size={16} />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{job.fileName}</span>
                <span className="mt-0.5 block truncate text-xs text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
                  {when(job.createdAt)}
                  {job.duration ? ` · ${job.duration}` : ""}
                  {job.category ? ` · ${job.category}` : ""}
                </span>
              </span>
              <Badge tone={s.tone}>
                {s.working && <Loader2 size={10} className="animate-spin" />}
                {s.label}
              </Badge>
              <ChevronRight
                size={16}
                className="shrink-0 text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]"
              />
            </>
          );
          const rowCls = `flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.04] sm:gap-4 sm:px-4 ${
            job.id === openId ? "bg-black/[0.03] dark:bg-white/[0.04]" : ""
          }`;
          return job.stage === "failed" ? (
            <Link key={job.id} href="/dashboard/library" className={rowCls}>
              {inner}
            </Link>
          ) : (
            <button
              key={job.id}
              type="button"
              aria-current={job.id === openId ? "true" : undefined}
              onClick={() => onOpen(job)}
              className={rowCls}
            >
              {inner}
            </button>
          );
        })}
      </Card>
    </section>
  );
}
