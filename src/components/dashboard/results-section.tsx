"use client";

import { useDashboard, type Job } from "./dashboard-provider";
import { ResultsView } from "./results-view";

/* A finished upload, for the signed in dashboard. The screen itself is
   ResultsView; this ties its buttons to the account: downloading, re-cutting,
   switching versions, and the way to an upgrade. */
export function ResultsSection({
  job,
  title,
  note,
  all = false,
}: {
  job: Job;
  title?: string;
  note?: string;
  /** Show the button that takes all three cuts at once. */
  all?: boolean;
}) {
  const { hd, download, markPreviewPlayed, openUpgrade, refine, setVersion, openCopy } = useDashboard();

  const downloadAll = () => {
    if (!hd) {
      openUpgrade();
      return;
    }
    // Browsers drop downloads fired in the same tick, so they are spaced out.
    job.variations
      .filter((v) => v.status === "ready")
      .forEach((v, i) => {
        setTimeout(() => download(job.id, v.id, "hd"), i * 400);
      });
  };

  return (
    <ResultsView
      job={job}
      hd={hd}
      title={title}
      note={note}
      onDownload={(variationId, kind) => download(job.id, variationId, kind)}
      onDownloadAll={all ? downloadAll : undefined}
      onPlay={markPreviewPlayed}
      onUpgrade={openUpgrade}
      onRefine={(variationId, intent, text) => refine(job.id, variationId, intent, text)}
      onVersion={(variationId, n) => setVersion(job.id, variationId, n)}
      onOpenCopy={openCopy ? (variationId) => openCopy(job.id, variationId) : undefined}
    />
  );
}
