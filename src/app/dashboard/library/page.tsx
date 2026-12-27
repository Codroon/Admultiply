"use client";

import { DashLink as Link } from "@/components/dashboard/dash-link";
import { Loader2, Plus, UploadCloud, VideoOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useDashboard, type Job } from "@/components/dashboard/dashboard-provider";
import { metaOf, statusOf } from "@/components/dashboard/job-status";

/* The library.

   It used to be one long page with every upload opened out: three players,
   their download buttons and a side column, repeated for each upload. With
   two uploads that was already three screens of scrolling, and finding an
   older one meant passing every video on the way to it.

   Now it is a shelf. Each upload is one card, wearing its cuts as its
   cover, and the card opens the upload on a page of its own, where the cuts
   are large enough to judge and everything that can be done with them is.

   The page is the same width as Home and as an opened upload, so going from
   one to the next the left edge does not move. The columns answer to the
   width the page really has, so the shelf is right with the sidebar open or
   shut. */

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";

export default function LibraryPage() {
  const { jobs, syncing } = useDashboard();

  const cuts = jobs
    .filter((j) => j.stage === "ready")
    .reduce((sum, j) => sum + j.variations.length, 0);

  return (
    <div className="mx-auto flex w-full max-w-[920px] flex-col gap-6 @container">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <h1 className="title">My Library</h1>
          <p className={`mt-1.5 text-sm ${muted}`}>
            {jobs.length === 0
              ? "Keep all of your repurposed ads in one place, re-download when you need"
              : `${jobs.length} upload${jobs.length === 1 ? "" : "s"}, ${cuts} cut${cuts === 1 ? "" : "s"} ready to download.`}
          </p>
        </div>
        {jobs.length > 0 && (
          <Link href="/dashboard" className={buttonClass({ variant: "dark", size: "md" })}>
            <Plus size={15} />
            Multiply another ad
          </Link>
        )}
      </div>

      {syncing && jobs.length === 0 ? (
        /* The library is on its way. Saying "no videos yet" for the second
           that takes would be wrong for anyone who has some. */
        <div className={shelf} aria-busy="true">
          <span className="sr-only">Loading your library</span>
          {[0, 1, 2].map((n) => (
            <Card key={n} className="overflow-hidden" aria-hidden>
              <Skeleton className="aspect-[12/5] rounded-none @xl:aspect-[27/16]" />
              <div className="space-y-2.5 p-3.5">
                <Skeleton className="h-3 w-2/3" />
                <Skeleton className="h-2.5 w-1/3" />
              </div>
            </Card>
          ))}
        </div>
      ) : jobs.length === 0 ? (
        <Card className="flex flex-col items-center px-6 py-14 text-center">
          {/* What will be here: three cuts, side by side. */}
          <div aria-hidden className={`flex gap-1.5 font-mono text-xs ${muted}`}>
            {[1, 2, 3].map((n) => (
              <span
                key={n}
                className="flex h-[72px] w-10 items-center justify-center rounded-md border border-dashed border-black/20 dark:border-white/25"
              >
                {n}
              </span>
            ))}
          </div>
          {/* No sub-text. The line under the page title already says this,
              and saying it twice on one screen reads as padding. */}
          <h2 className="mt-5 text-base font-semibold">No videos in your library yet</h2>
          <Link href="/dashboard" className={buttonClass({ size: "lg", className: "mt-5" })}>
            <UploadCloud size={15} />
            Upload your first video
          </Link>
        </Card>
      ) : (
        <ul className={shelf}>
          {jobs.map((job) => (
            <li key={job.id} className="min-w-0">
              <UploadCard job={job} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const shelf = "grid gap-4 @xl:grid-cols-2 @3xl:grid-cols-3";

function UploadCard({ job }: { job: Job }) {
  const s = statusOf(job);

  return (
    <Link
      href={`/dashboard/library/${encodeURIComponent(job.id)}`}
      className="group block overflow-hidden rounded-xl bg-white ring-1 ring-black/[0.08] transition-shadow hover:ring-black/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:bg-[var(--color-surface-dark-card)] dark:ring-white/[0.08] dark:hover:ring-white/30"
    >
      <Cover job={job} />
      <div className="p-3.5">
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 truncate text-sm font-medium">{job.fileName}</p>
          <Badge tone={s.tone}>
            {s.working && <Loader2 size={10} className="animate-spin" />}
            {s.label}
          </Badge>
        </div>
        <p className={`mt-1 truncate text-xs ${muted}`}>{metaOf(job)}</p>
      </div>
    </Link>
  );
}

/* The cuts, edge to edge, as the face of the upload. A cut that is not
   made yet holds its place with its number, so the cover has the same shape
   from the minute the upload starts to the day it is opened again. On a phone
   the cuts are cropped shorter, or one card would fill the screen. Two cuts
   are cropped wider than three, so every cover is the same height.

   An upload that failed has no cuts, so its cover is the same three places
   left blank as one flat panel: the same height as its neighbours, so the
   names under a row of covers stay on one line. */
function Cover({ job }: { job: Job }) {
  const two = job.stage !== "failed" && job.variations.length === 2;
  const cell = `relative overflow-hidden ${
    two ? "aspect-[6/5] @xl:aspect-[27/32]" : "aspect-[4/5] @xl:aspect-[9/16]"
  }`;

  if (job.stage === "failed") {
    return (
      <div className={`relative grid grid-cols-3 gap-px bg-black/[0.04] dark:bg-white/[0.05] ${muted}`}>
        {[0, 1, 2].map((n) => (
          <div key={n} className={cell} />
        ))}
        <span className="absolute inset-0 flex items-center justify-center">
          <VideoOff size={20} strokeWidth={1.75} className="opacity-50" />
        </span>
      </div>
    );
  }

  return (
    <div
      className={`grid gap-px bg-black/[0.08] dark:bg-white/[0.08] ${two ? "grid-cols-2" : "grid-cols-3"}`}
    >
      {job.variations.map((v, i) => {
        const made = (v.status === "ready" || v.status === "refining") && v.poster;
        return (
          <div key={v.id} className={`${cell} bg-zinc-100 dark:bg-zinc-900`}>
            {made ? (
              /* A signed address on our own storage, different for every
                 cut, so there is nothing for the image optimiser to cache. */
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={v.poster}
                alt=""
                loading="lazy"
                className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
              />
            ) : (
              <span className="absolute inset-0 flex items-center justify-center">
                {v.status === "rendering" ? (
                  <Loader2 size={16} className="animate-spin text-brand-500" />
                ) : (
                  <span className={`font-mono text-sm opacity-50 ${muted}`}>{i + 1}</span>
                )}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
