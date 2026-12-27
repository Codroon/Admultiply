"use client";

import { useDashboard } from "./dashboard-provider";
import { FlowSteps } from "./flow-steps";

/* Where you are, right now.

   The old pills tracked lifetime onboarding: have you ever uploaded, have you
   ever previewed, have you ever downloaded. That answers a question nobody
   asks. What the customer wants to know standing on this page is which part
   of *this* job they are in and what happens next.

   Three steps, derived from the job itself so it cannot drift from what the
   page is actually showing. The line itself is drawn by FlowSteps. */
export function FlowRail() {
  const { jobs } = useDashboard();

  // Newest first, so this is the one the page is showing or last showed.
  const working = jobs.find((j) => j.stage !== "ready" && j.stage !== "failed");
  const done = jobs.find((j) => j.stage === "ready");

  return (
    <FlowSteps
      current={working ? 2 : done ? 3 : 1}
      cuts={(working ?? done)?.variations.length}
    />
  );
}
