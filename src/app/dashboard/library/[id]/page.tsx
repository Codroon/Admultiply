"use client";

import { DashLink as Link } from "@/components/dashboard/dash-link";
import { useParams } from "next/navigation";
import { ArrowLeft, Loader2, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useDashboard, type Job } from "@/components/dashboard/dashboard-provider";
import { metaOf, statusOf, when } from "@/components/dashboard/job-status";
import { ProcessingCard } from "@/components/dashboard/processing-card";
import { ResultsSection } from "@/components/dashboard/results-section";

/* One upload, opened from the library.

   The same three screens Home shows for an upload, at an address of its own:
   its three cuts when it is finished, its progress while it is running, and
   the reason when it failed. Nothing here is a second version of those
   screens. It is the same pieces, so the two can never drift apart. */

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";

export default function UploadPage() {
  const { id } = useParams<{ id: string }>();
  const { jobs, syncing } = useDashboard();
  const job = jobs.find((j) => j.id === id);

  return (
    <div className="mx-auto flex w-full max-w-[920px] flex-col gap-5">
      <Link
        href="/dashboard/library"
        className={`inline-flex items-center gap-1.5 self-start text-[13px] font-medium underline-offset-4 transition-colors hover:text-[var(--color-ink)] hover:underline dark:hover:text-white ${muted}`}
      >
        <ArrowLeft size={14} />
        My Library
      </Link>

      {job ? (
        job.stage === "ready" ? (
          <ResultsSection
            job={job}
            title={job.fileName}
            // The kind of ad is the badge beside the heading, so this line
            // carries only the day and the length.
            note={[when(job.createdAt), job.duration].filter(Boolean).join(" · ")}
            all
          />
        ) : (
          <>
            <Head job={job} />
            {job.stage === "failed" ? <Failed job={job} /> : <ProcessingCard job={job} />}
          </>
        )
      ) : syncing ? (
        /* On its way. Saying the upload is not here for the moment that
           takes would be wrong for every upload that is. */
        <div aria-busy="true">
          <span className="sr-only">Loading your library</span>
          <Skeleton className="h-7 w-56 max-w-full" />
          <Skeleton className="mt-3 h-3 w-32" />
          <Skeleton className="mt-5 h-[420px] w-full rounded-xl" />
        </div>
      ) : (
        <Card className="flex flex-col items-center px-6 py-14 text-center">
          <h1 className="text-base font-semibold">This upload is not in your library</h1>
          <Link
            href="/dashboard/library"
            className={buttonClass({ variant: "secondary", size: "md", className: "mt-5" })}
          >
            <ArrowLeft size={14} />
            My Library
          </Link>
        </Card>
      )}
    </div>
  );
}

/* The name of the upload and where it has got to. A finished upload does not
   use this: its results bring a heading of their own. */
function Head({ job }: { job: Job }) {
  const s = statusOf(job);

  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="title [overflow-wrap:anywhere]">{job.fileName}</h1>
        <p className={`mt-1 truncate text-[13px] ${muted}`}>{metaOf(job)}</p>
      </div>
      <Badge tone={s.tone}>
        {s.working && <Loader2 size={10} className="animate-spin" />}
        {s.label}
      </Badge>
    </div>
  );
}

/* An upload that did not make it. The reason is whatever the pipeline gave,
   in its own words, and the one thing left to do is try another. */
function Failed({ job }: { job: Job }) {
  return (
    <Card className="p-5 sm:p-6">
      <p className={`label-caps ${muted}`}>What went wrong</p>
      <p className="mt-2 max-w-prose text-sm leading-relaxed">
        {job.substatus || "Processing failed"}
      </p>
      <Link
        href="/dashboard"
        className={buttonClass({ variant: "dark", size: "md", className: "mt-5" })}
      >
        <Plus size={15} />
        Multiply another ad
      </Link>
    </Card>
  );
}
