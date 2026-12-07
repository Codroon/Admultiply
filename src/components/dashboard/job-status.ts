import type { BadgeTone } from "@/components/ui/badge";
import type { Job } from "./dashboard-provider";

/* How the state of an upload is said in a badge. One place, so Home, the
   library and the upload's own page use the same word for the same thing. */
export const statusOf = (job: Job): { label: string; tone: BadgeTone; working: boolean } => {
  if (job.stage === "ready") return { label: "Ready", tone: "success", working: false };
  if (job.stage === "failed") return { label: "Failed", tone: "danger", working: false };
  if (job.stage === "queued") return { label: "Queued", tone: "neutral", working: true };
  return { label: "Processing", tone: "brand", working: true };
};

/* The day an upload was made, short: 8 Dec. */
export const when = (ms: number) =>
  new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/* The line under an upload's name: when, how long, what kind of ad. */
export const metaOf = (job: Job) =>
  [when(job.createdAt), job.duration, job.category].filter(Boolean).join(" · ");
