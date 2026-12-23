"use client";

import { useDashboard, type Job } from "./dashboard-provider";
import { ProcessingView } from "./processing-view";

/* An upload that is still being worked on, for the signed in dashboard. The
   screen itself is ProcessingView; this only fills in what the account knows:
   whether cuts play clean, and that a cut was watched. */
export function ProcessingCard({ job }: { job: Job }) {
  const { hd, markPreviewPlayed, openCopy } = useDashboard();
  return (
    <ProcessingView
      job={job}
      hd={hd}
      onPlay={markPreviewPlayed}
      onOpenCopy={openCopy ? (id) => openCopy(job.id, id) : undefined}
    />
  );
}
