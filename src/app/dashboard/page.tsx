"use client";

import { useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDashboard, type Job } from "@/components/dashboard/dashboard-provider";
import { Examples } from "@/components/dashboard/examples";
import { HomeHead } from "@/components/dashboard/home-head";
import { ProcessingCard } from "@/components/dashboard/processing-card";
import { RecentUploads } from "@/components/dashboard/recent-uploads";
import { ResultsSection } from "@/components/dashboard/results-section";
import { UploadHero } from "@/components/dashboard/upload-hero";

const running = (j: Job) => j.stage !== "ready" && j.stage !== "failed";

/* Home.

   One column: a line to the customer, then a single stage, then what they
   might want next.

   The stage is one place that holds one thing at a time. With nothing going
   on it is the upload box. While an upload runs it is that upload's
   progress, and when the upload finishes its three cuts appear right there,
   where the customer was already looking. Opening a recent upload from the
   list underneath puts that one in the stage instead.

   Two pieces of memory decide what the stage holds:
     - `opened`, an upload the customer picked from the recent list
     - `watched`, the upload that was last seen running, so that when it
       finishes its results take its place and do not vanish into a list
   Both are forgotten when the customer asks for the upload box back. */
export default function DashboardHome() {
  const { jobs } = useDashboard();
  const stage = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [watched, setWatched] = useState<string | null>(null);
  const [calling, setCalling] = useState(0);
  const calm = useRef<ReturnType<typeof setTimeout> | null>(null);

  const active = jobs.find(running);
  // Remembered during render, not in an effect: it is derived from what just
  // rendered, and an effect would show one frame of the wrong thing first.
  if (active && watched !== active.id) setWatched(active.id);

  const byId = (id: string | null) => (id ? jobs.find((j) => j.id === id) : undefined);
  const openedJob = byId(opened);
  const watchedJob = byId(watched);
  const shown: Job | undefined =
    openedJob?.stage === "ready"
      ? openedJob
      : (active ?? (watchedJob?.stage === "ready" ? watchedJob : undefined));

  const toStage = () =>
    stage.current?.scrollIntoView({ behavior: "smooth", block: "center" });

  const open = (job: Job) => {
    setOpened(job.stage === "ready" ? job.id : null);
    toStage();
  };

  const backToUpload = () => {
    setOpened(null);
    setWatched(null);
  };

  // An example was picked: go to the upload box, light it up, and put the
  // keyboard on its button. The light is put out on a timer and not when the
  // animation ends, because the box can leave the screen mid-animation (a
  // file was chosen) and would then come back still lit.
  const callUpload = () => {
    toStage();
    setCalling((n) => n + 1);
    if (calm.current) clearTimeout(calm.current);
    calm.current = setTimeout(() => setCalling(0), 2400);
    document.getElementById("upload-choose")?.focus({ preventScroll: true });
  };

  return (
    <div className="mx-auto flex w-full max-w-[920px] flex-col gap-9">
      <HomeHead />

      <div ref={stage} className="scroll-mt-24">
        {!shown ? (
          <UploadHero returning={jobs.length > 0} calling={calling} />
        ) : shown.stage === "ready" ? (
          <>
            <ResultsSection
              job={shown}
              title={shown.id === watched ? undefined : "Your previous micro-ads"}
            />
            {!active && (
              <div className="mt-6 flex justify-center border-t border-black/[0.08] pt-6 dark:border-white/[0.08]">
                <Button variant="dark" size="lg" onClick={backToUpload}>
                  <Plus size={16} />
                  Multiply another ad
                </Button>
              </div>
            )}
          </>
        ) : (
          <ProcessingCard job={shown} />
        )}
      </div>

      {!shown && <Examples onPick={callUpload} />}

      <RecentUploads jobs={jobs} openId={shown?.id} onOpen={open} />
    </div>
  );
}
